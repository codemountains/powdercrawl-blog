import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { readBuildOutput } from '@cloudflare/build-output-utils';
import { Miniflare, resolveLocalBindings } from 'miniflare';

const localEnv = {
  MICROCMS_SERVICE_DOMAIN: 'preview-test',
  MICROCMS_API_KEY: 'test-api-secret',
  MICROCMS_SET_PREVIEW_API_KEY: 'test-set-secret',
  R2_ACCOUNT_ID: 'a'.repeat(32),
  R2_BUCKET_NAME: 'routes',
  R2_ACCESS_KEY_ID: 'test-r2-key',
  R2_SECRET_ACCESS_KEY: 'test-r2-secret',
};
const setsEndpoint = process.env.MICROCMS_BLOG_SETS_ENDPOINT?.trim() || 'blog-sets';

// 外向き通信はすべてテスト内で受け取り、実際の microCMS や R2 へ接続しない。
async function staging(t, handler, path) {
  const { config, assetsDir, bundleDir } = (await readBuildOutput('.')).workers.default;
  assert.equal(config.name, 'powdercrawl-blog-staging');
  for (const name of Object.keys(localEnv)) assert.equal(config.env[name]?.type, 'secret', name);
  assert.equal(config.observability.redactQueryString, true);
  const { mainModule, modules } = config.manifest;
  for (const [file, module] of Object.entries(modules)) {
    module.contents = readFileSync(join(bundleDir, file));
  }
  const env = resolveLocalBindings(config.env, {
    workerName: config.name, mode: 'staging', logger: console,
    localEnv,
  });

  const worker = new Miniflare({
    cf: false,
    enableDevRegistry: false,
    workers: [{
      config: {
        ...config, env, manifest: { mainModule, modules },
        assets: { ...config.assets, directory: assetsDir, hasUserWorker: true },
      },
      dev: { outboundService: { type: 'fetcher', handler } },
    }],
  });
  t.after(() => worker.dispose());

  async function preview(query, status) {
    const response = await worker.dispatchFetch('https://example.test' + path + '?' + query);
    const html = await response.text();
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.doesNotMatch(html, /test-api-secret|test-set-secret|test-draft-secret|test-r2-|r2\.cloudflarestorage|internal-error-detail|unsafeScript/);
    assert.doesNotMatch(html, /<button class="copy|search-open|search-dialog|rel="canonical"|property="og:url"/);
    return html;
  }
  return { worker, preview };
}

test('ステージングの Worker が下書きだけを取得し、成功時もエラー時もプレビューを保護する', async t => {
  const requests = [];
  function microCMS(request) {
    const url = new URL(request.url);
    const id = url.pathname.split('/').at(-1);
    requests.push(id);
    if (request.method !== 'GET' || url.origin !== 'https://preview-test.microcms.io'
        || request.headers.get('X-MICROCMS-API-KEY') !== 'test-api-secret'
        || url.searchParams.get('draftKey') !== 'test-draft-secret') {
      return new Response(null, { status: 403 });
    }
    if (id === 'missing') return Response.json({ message: 'internal-error-detail' }, { status: 404 });
    if (id === 'new') return Response.json({ id, title: '書きかけの記事' });
    if (id === 'images') return Response.json({
      id,
      eyecatch: { url: 'https://images.microcms-assets.io/assets/cover.jpg', width: 1800, height: 1200 },
      content: '<img src="https://images.microcms-assets.io/assets/body.png" width="1200" height="800">',
    });
    return Response.json({
      id, locale: ['en_US'], title: 'Snow report', category: ['開発ノート'],
      eyecatch: { url: 'https://example.com/snow.jpg', width: 800, height: 600 },
      content: '<h2>First</h2><p>Fresh powder</p><h2>Second</h2><script>unsafeScript()</script>',
    });
  }
  const { worker, preview } = await staging(t, microCMS, '/preview/');
  const en = await preview('id=snow&draftKey=test-draft-secret', 200);
  assert.match(en, /<html lang="en"/);
  assert.match(en, /Draft preview/);
  assert.doesNotMatch(en, /開発ノート|Dev notes/);
  assert.match(en, /<h1[^>]*>.*Snow report/);
  assert.match(en, /href="#section-1"/);
  assert.match(en, /src="https:\/\/example.com\/snow.jpg"/);
  assert.match(en, /<p>Fresh powder<\/p>/);
  const images = await preview('id=images&draftKey=test-draft-secret', 200);
  assert.match(images, /<source[^>]*type="image\/avif"[^>]*srcset="[^"]*cover\.jpg\?[^"]*fm=avif[^"]* \d+w/);
  assert.match(images, /<img[^>]*src="[^"]*cover\.jpg\?[^"]*fm=webp[^>]*srcset="[^"]*fm=webp[^"]* \d+w/);
  assert.match(images, /<img[^>]*src="[^"]*body\.png\?[^"]*fm=webp[^>]*srcset="[^"]*fm=webp[^"]* \d+w/);
  const ja = await preview('id=new&draftKey=test-draft-secret', 200);
  assert.match(ja, /<html lang="ja"/);
  assert.match(ja, /書きかけの記事/);
  assert.doesNotMatch(ja, /<time\b|Snow report|Fresh powder/);
  assert.match(await preview('id=missing&draftKey=test-draft-secret', 404), /下書きが見つかりません/);
  assert.match(await preview('id=snow', 400), /URL が不正/);
  assert.match(await preview('id=snow&draftKey=invalid', 502), /読み込めませんでした/);
  const robots = await worker.dispatchFetch('https://example.test/robots.txt');
  assert.match(await robots.text(), /Disallow: \/$/m);
  assert.deepEqual(requests, ['snow', 'images', 'new', 'missing', 'snow']);
});

test('ブログセットの下書きキーを照合し、日英で同じ軽量なルートマップを表示する', async t => {
  const routeId = '20270115-hakuba-a8f32c';
  const route = JSON.parse(readFileSync('fixtures/routes/' + routeId + '.geojson', 'utf8'));
  const r2 = `https://${localEnv.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/routes/v1/${routeId}.geojson`;
  const set = {
    id: 'report', category: ['BC ログ'], routeId,
    // 表示言語は記事の locale よりセットの参照位置を優先する。
    blog_ja: { id: 'ja-post', locale: ['en_US'], title: '白馬の下書き', content: '<p>新雪</p>' },
    blog_en: { id: 'en-post', locale: ['ja_JP'], title: 'Hakuba draft', content: '<p>Fresh snow</p>' },
  };
  const draftKey = 'test-draft-secret';
  const query = `id=${set.id}&draftKey=${draftKey}`;
  const requests = [];
  let r2Failed = false;
  function outbound(request) {
    const url = new URL(request.url);
    const key = request.headers.get('X-MICROCMS-API-KEY');
    if (request.method === 'GET' && request.url === r2 && !key &&
        request.headers.get('Authorization')?.startsWith('AWS4-HMAC-SHA256 Credential=test-r2-key/')) {
      requests.push('r2');
      return r2Failed ? new Response('internal-error-detail', { status: 500 }) : Response.json(route);
    }
    if (request.method === 'GET' && key === localEnv.MICROCMS_SET_PREVIEW_API_KEY) {
      if (request.url === `https://preview-test.microcms-management.io/api/v1/contents/${setsEndpoint}/report`) {
        requests.push('metadata');
        return Response.json({ id: set.id, status: ['DRAFT'], draftKey });
      }
      if (url.origin + url.pathname === `https://preview-test.microcms.io/api/v1/${setsEndpoint}/report`
          && url.searchParams.get('draftKey') === draftKey && url.searchParams.get('depth') === '1') {
        requests.push('set');
        return Response.json(set);
      }
    }
    requests.push('unexpected');
    return new Response(null, { status: 403 });
  }
  const { preview } = await staging(t, outbound, '/preview/blog-sets/');
  for (const invalid of ['id=report', 'id=../x&draftKey=x', query + '&id=other', query + '&draftKey=x',
    query + '&lang=fr', query + '&lang=ja&lang=en']) {
    await preview(invalid, 400);
  }
  assert.deepEqual(requests, []);
  await preview('id=report&draftKey=invalid', 404);
  assert.deepEqual(requests.splice(0), ['metadata']);

  const ja = await preview(query + '&routeId=20270115-other-012abc', 200);
  // microCMS で選択肢の名前を変更する前のセットも同じ地図と新しいラベルで表示する。
  set.category = ['スキーレポート'];
  const en = await preview(query + '&lang=en', 200);
  assert.deepEqual(requests.splice(0), ['metadata', 'set', 'r2', 'metadata', 'set', 'r2']);
  assert.match(ja, /<html lang="ja"/);
  assert.match(ja, /白馬の下書き/);
  assert.match(ja, /BC ログ/);
  assert.match(ja, /移動距離/);
  assert.match(ja, /class="language"[^>]+href="\?lang=en"/);
  assert.doesNotMatch(ja, /Hakuba draft|20270115-other-012abc/);
  assert.match(en, /<html lang="en"/);
  assert.match(en, /Hakuba draft/);
  assert.match(en, /Backcountry logs/);
  assert.match(en, /Distance/);
  assert.match(en, /class="language"[^>]+href="\?lang=ja"/);
  assert.doesNotMatch(en, /白馬の下書き/);
  for (const html of [ja, en]) {
    assert.match(html, /data-route-map="[^"]*FeatureCollection/);
    assert.match(html, /8\.6\s*<small[^>]*>km/);
    assert.doesNotMatch(html, /elapsedSeconds|segmentId|yamap|AWS4-HMAC|\/routes\/|137\.81289,36\.69984,820/);
  }

  r2Failed = true;
  const failed = await preview(query, 200);
  assert.match(failed, /白馬の下書き/);
  assert.doesNotMatch(failed, /data-route-map=/);
  assert.deepEqual(requests.splice(0), ['metadata', 'set', 'r2']);

  set.routeId = '';
  set.blog_ja = null;
  const single = await preview(query + '&routeId=' + routeId, 200);
  assert.match(single, /<html lang="en"/);
  assert.match(single, /Hakuba draft/);
  assert.doesNotMatch(single, /class="language"|data-route-map=/);
  assert.deepEqual(requests.splice(0), ['metadata', 'set']);

  set.blog_en = null;
  set.routeId = routeId;
  await preview(query, 422);
  assert.deepEqual(requests, ['metadata', 'set']);
});
