import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import samples from '../fixtures/blog-sets.json' with { type: 'json' };
import { publicRoute } from '../src/lib/routes/optimize.ts';
import { getPreviewRoute } from '../src/lib/routes/preview.ts';
import { assertNotPublished, createStorage } from '../src/lib/routes/storage.ts';

const sample = samples.find(set => set.routeId);
const id = sample.routeId;
const other = '20270115-other-012abc';
const route = JSON.parse(readFileSync(new URL('../fixtures/routes/' + id + '.geojson', import.meta.url)));
const settings = {
  R2_ACCOUNT_ID: 'a'.repeat(32), R2_BUCKET_NAME: 'routes',
  R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test',
};
const storage = createStorage(name => settings[name]);

test('プレビューは読み取り専用の署名付き GET で毎回取得し、公開用の座標から範囲も作り直す', async t => {
  const source = structuredClone(route);
  source.features[0].geometry.coordinates[0][0] = source.properties.bounds[2] = 137.813456789;
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(source));
  const read = name => settings[name];
  const preview = await getPreviewRoute(id, read);
  assert.deepEqual(preview.data, publicRoute(source));
  assert.deepEqual(preview.camera, source.properties.camera);
  assert.deepEqual(preview.stats, source.properties.stats);
  assert.equal(preview.bounds[2], 137.81346);
  assert.doesNotMatch(JSON.stringify(preview), /137\.813456789|elapsedSeconds|segmentId|yamap|Signature=/);

  source.properties.camera.pitch = 40;
  assert.equal((await getPreviewRoute(id, read)).camera.pitch, 40);
  assert.equal(fetch.mock.callCount(), 2);
  for (const call of fetch.mock.calls) {
    const [request] = call.arguments;
    assert.equal(request.method, 'GET');
    assert.equal(request.url, `https://${settings.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/routes/v1/${id}.geojson`);
    assert.equal(request.cache, 'no-store');
    assert.equal(request.redirect, 'error');
    assert.match(request.headers.get('authorization'), /^AWS4-HMAC-SHA256 Credential=test\/\d{8}\/auto\/s3\/aws4_request,/);
  }
});

test('プレビューは不正なキーや接続先を拒否し、R2 エラーや不正データの詳細を返さない', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(route));
  const error = { message: 'プレビュー用のルートマップを取得できません。' };
  const read = name => settings[name];
  await assert.rejects(getPreviewRoute('../' + id, read), error);
  for (const override of [{ R2_ACCOUNT_ID: 'invalid' }, { R2_BUCKET_NAME: '../' }, { R2_SECRET_ACCESS_KEY: '' }]) {
    await assert.rejects(getPreviewRoute(id, name => ({ ...settings, ...override })[name]), error);
  }
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(getPreviewRoute(other, read), error);
  for (const status of [200, 403, 404, 500]) {
    fetch.mock.mockImplementationOnce(async () => new Response('private data', { status }));
    await assert.rejects(getPreviewRoute(id, read), error);
  }
  fetch.mock.mockImplementationOnce(async () => { throw new Error('private data'); });
  await assert.rejects(getPreviewRoute(id, read), error);
  assert.equal(fetch.mock.callCount(), 6);
});

test('R2 の同一キーで保存・取得・削除し、同じ ID の上書きは拒否する', async t => {
  const key = { Bucket: settings.R2_BUCKET_NAME, Key: 'v1/' + id + '.geojson' };
  const send = t.mock.method(S3Client.prototype, 'send', async () => ({}));
  await storage.put(route);
  const [put] = send.mock.calls[0].arguments;
  assert.ok(put instanceof PutObjectCommand);
  assert.deepEqual(put.input, {
    ...key, IfNoneMatch: '*', ContentType: 'application/geo+json', Body: JSON.stringify(route),
  });
  send.mock.mockImplementationOnce(async () => { throw new Error('PreconditionFailed'); });
  await assert.rejects(storage.put(route), /PreconditionFailed/);
  assert.equal(send.mock.callCount(), 2);

  send.mock.mockImplementationOnce(async () => ({ Body: { transformToString: () => put.input.Body } }));
  assert.deepEqual(await storage.get(id), route);
  await storage.delete(id);
  const [get, del] = send.mock.calls.slice(2).map(call => call.arguments[0]);
  assert.ok(get instanceof GetObjectCommand);
  assert.ok(del instanceof DeleteObjectCommand);
  for (const command of [get, del]) assert.deepEqual(command.input, key);
});

test('R2 の取得結果が別 ID や不正な JSON の場合、内容をエラーに含めない', async t => {
  const bodies = [JSON.stringify(route), 'private data'];
  t.mock.method(S3Client.prototype, 'send', async () => ({ Body: { transformToString: () => bodies.shift() } }));
  for (let i = 0; i < 2; i++) {
    await assert.rejects(storage.get(other), { message: `ルートの形式または ID が不正です (${other})` });
  }
});

test('R2 一覧は継続トークンをたどり、対象プレフィックスの有効なルートだけを返す', async t => {
  const pages = [
    {
      Contents: [{ Key: 'v1/' + id + '.geojson', Size: 123 }, { Key: 'v1/invalid.geojson' }],
      NextContinuationToken: 'next',
    },
    { Contents: [
      { Key: 'v1/' + other + '.geojson', Size: 456 },
      { Key: 'v2/' + other + '.geojson' }, { Key: 'v1/' + other + '.gpx' },
    ] },
  ];
  const send = t.mock.method(S3Client.prototype, 'send', async command => {
    assert.ok(command instanceof ListObjectsV2Command);
    return pages.shift();
  });
  assert.deepEqual(await storage.list(), [{ id, size: 123 }, { id: other, size: 456 }]);
  assert.deepEqual(send.mock.calls.map(call => call.arguments[0].input), [undefined, 'next'].map(token => ({
    Bucket: settings.R2_BUCKET_NAME, Prefix: 'v1/', ContinuationToken: token,
  })));
});

test('削除は microCMS に参照がなく、本番の HEAD で 404 を確認できた場合だけ許可する', async t => {
  const env = {};
  t.mock.property(process, 'env', env);
  let contents = [sample], status = 200;
  const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method === 'GET') {
      assert.equal(new URL(url).hostname, 'example.microcms.io');
      return Response.json({ contents, totalCount: contents.length });
    }
    assert.equal(options.method, 'HEAD');
    assert.equal(url, `https://blog.powdercrawl.com/routes/${id}.geojson`);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    return new Response(null, { status });
  });
  await assert.rejects(assertNotPublished(id), /接続設定/);
  assert.equal(request.mock.callCount(), 0);
  Object.assign(env, { MICROCMS_SERVICE_DOMAIN: 'example', MICROCMS_API_KEY: 'test' });
  await assert.rejects(assertNotPublished(id), /公開記事が参照/);
  assert.equal(request.mock.callCount(), 1);
  contents = [{ ...sample, routeId: other }];
  for (status of [200, 403, 503]) await assert.rejects(assertNotPublished(id), /本番/);
  status = 404;
  await assertNotPublished(id);
  request.mock.mockImplementationOnce(async () => new Response(null, { status: 403 }));
  await assert.rejects(assertNotPublished(id), /HTTP 403/);
});
