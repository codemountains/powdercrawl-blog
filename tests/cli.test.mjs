import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { S3ServiceException } from '@aws-sdk/client-s3';
import { run } from '../scripts/routes/cli.ts';
import { preview } from '../scripts/routes/preview.ts';
import { convertGpx } from '../scripts/routes/convert.ts';

const id = '20270115-hakuba-a8f32c';
const camera = { pitch: 45, bearing: -35, exaggeration: 1.4 };
const xml = `<gpx><trk><trkseg>
  <trkpt lon="137.81" lat="36.7"><time>2027-01-14T18:00:00Z</time></trkpt>
  <trkpt lon="137.82" lat="36.7"><time>2027-01-14T18:10:00Z</time></trkpt>
  <trkpt lon="137.83" lat="36.7"><time>2027-01-14T18:20:00Z</time></trkpt>
  <trkpt lon="137.84" lat="36.7"><time>2027-01-14T18:30:00Z</time></trkpt>
</trkseg></trk></gpx>`;
const route = convertGpx(xml, { id });

async function sample(t, content = xml) {
  const folder = await mkdtemp(join(tmpdir(), 'route-'));
  t.after(() => rm(folder, { recursive: true }));
  t.mock.method(console, 'log', () => {});
  const path = join(folder, 'file.gpx');
  await writeFile(path, content);
  return path;
}

test('import は公開区間のプレビューとCLIの確認後にだけ登録し、設定とIDを受け渡す', async t => {
  const file = await sample(t);
  const put = t.mock.fn(), copy = t.mock.fn();
  const args = ['import', file, '--name', 'hakuba', '--trim-start', '50', '--trim-end', '80'];
  const services = { createStorage: () => ({ put }), copy };
  await run(args, { ...services, preview: () => null });
  await run(args, { ...services, preview: () => camera, ask: () => '' });
  assert.equal(put.mock.callCount(), 0);
  assert.equal(copy.mock.callCount(), 0);
  await run(args, {
    ...services, ask: () => 'y',
    preview(data, importing) {
      assert.equal(importing, true);
      assert.deepEqual(data.properties.bounds, [137.82, 36.7, 137.83, 36.7]);
      return camera;
    },
  });
  assert.equal(put.mock.callCount(), 1);
  const { properties } = put.mock.calls[0].arguments[0];
  assert.match(properties.id, /^20270115-hakuba-[a-f0-9]{6}$/);
  assert.deepEqual(properties.camera, camera);
  assert.deepEqual(copy.mock.calls[0].arguments, [properties.id]);
});

test('条件付き書き込みでIDが衝突した場合のみ別のIDで再試行する', async t => {
  const file = await sample(t);
  const ids = [];
  const copy = t.mock.fn();
  const put = data => {
    ids.push(data.properties.id);
    if (ids.length === 1) {
      throw new S3ServiceException({ name: 'PreconditionFailed', $metadata: { httpStatusCode: 412 }, $fault: 'client' });
    }
  };
  await run(['import', file], { createStorage: () => ({ put }), copy, preview: () => camera, ask: () => 'y' });
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  assert.deepEqual(copy.mock.calls[0].arguments, [ids[1]]);
});

test('日時欠損時は活動日を要求し、preview はR2の設定がなくても使える', async t => {
  const file = await sample(t, xml.replaceAll(/<time>.*?<\/time>/g, ''));
  await assert.rejects(run(['preview', file], {}), /--date/);
  const args = ['preview', file, '--date', '2027-02-01'];
  await assert.rejects(run([...args, '--name', '../invalid'], {}), /--name/);
  await assert.rejects(run([...args, '--trim-start=NaN'], {}), /距離/);
  await run(args, {
    preview(data, importing) {
      assert.equal(importing, false);
      assert.equal(data.properties.date, '2027-02-01');
    },
  });
});

test('list / info / download で確認した保存用ファイルを再プレビューでき、上書きはしない', async t => {
  const cwd = process.cwd();
  const file = await sample(t);
  process.chdir(join(file, '..'));
  t.after(() => process.chdir(cwd));
  const storage = { list: () => [{ id, size: 1234 }], get: () => route };
  const services = { createStorage: () => storage };
  await run(['list'], services);
  assert.ok(console.log.mock.calls[0].arguments.includes(id));
  await run(['info', id], services);
  await run(['download', id], services);
  await assert.rejects(run(['download', id], services), { code: 'EEXIST' });
  const path = 'output/routes/' + id + '.geojson';
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), route);
  const check = t.mock.fn();
  await run(['preview', path], { preview: check });
  assert.deepEqual(check.mock.calls[0].arguments, [route, false]);
});

test('delete はIDの再入力と未使用の確認が必須', async t => {
  const del = t.mock.fn();
  const services = { createStorage: () => ({ delete: del }), ask: () => id };
  await assert.rejects(run(['delete', '../'], services), /不正/);
  await run(['delete', id], { ...services, ask: () => 'y' });
  await assert.rejects(run(['delete', id], {
    ...services, assertNotPublished() { throw new Error('確認失敗'); },
  }), /確認失敗/);
  assert.equal(del.mock.callCount(), 0);
  await run(['delete', id], { ...services, assertNotPublished: () => {} });
  assert.deepEqual(del.mock.calls[0].arguments, [id]);
});

test('プレビューは公開用GeoJSONだけを配信し、別オリジンと不正なカメラを拒否する', async t => {
  const opened = Promise.withResolvers();
  const completed = preview(route, true, opened.resolve);
  const url = await Promise.race([opened.promise, completed]);
  const origin = new URL(url).origin;
  const finish = (data, from = origin) => fetch(url + 'finish', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: from }, body: JSON.stringify(data),
  });
  t.after(() => finish(null).catch(() => {}));
  const page = await (await fetch(url)).text();
  assert.match(page, /class="route-viewer".*class="route-heading".*id="map"/s);
  for (const asset of ['preview.js', 'preview.css', 'worker.js', 'settings.json']) {
    const response = await fetch(url + asset);
    assert.equal(response.status, 200, asset);
    await response.body.cancel();
  }
  const data = await fetch(url + 'route.geojson');
  assert.equal(data.headers.get('cache-control'), 'no-store');
  const feature = (await data.json()).features[0];
  assert.deepEqual(feature.properties, { activity: 'unknown' });
  assert.equal(feature.geometry.coordinates[0].length, 2);
  assert.equal((await fetch(origin + '/route.geojson')).status, 404);
  assert.equal((await fetch(url + '.env')).status, 403);
  assert.equal((await finish(camera, 'https://example.com')).status, 403);
  assert.equal((await finish({ ...camera, pitch: 90 })).status, 400);
  assert.equal((await finish(camera)).status, 204);
  assert.deepEqual(await completed, camera);
});
