import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { readBuildOutput } from '@cloudflare/build-output-utils';
import { Miniflare, resolveLocalBindings } from 'miniflare';

test('ステージングの Worker が下書きだけを取得し、成功時もエラー時もプレビューを保護する', async t => {
  const { config, assetsDir, bundleDir } = (await readBuildOutput('.')).workers.default;
  assert.equal(config.name, 'powdercrawl-blog-staging');
  assert.equal(config.env.MICROCMS_SERVICE_DOMAIN.type, 'secret');
  assert.equal(config.env.MICROCMS_API_KEY.type, 'secret');
  assert.equal(config.observability.redactQueryString, true);
  const { mainModule, modules } = config.manifest;
  for (const [file, module] of Object.entries(modules)) {
    module.contents = readFileSync(join(bundleDir, file));
  }
  const env = resolveLocalBindings(config.env, {
    workerName: config.name, mode: 'staging', logger: console,
    localEnv: { MICROCMS_SERVICE_DOMAIN: 'preview-test', MICROCMS_API_KEY: 'test-api-secret' },
  });

  // Worker の外向き通信をすべて受け取り、実際の microCMS には接続しない。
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
  const worker = new Miniflare({
    cf: false,
    enableDevRegistry: false,
    workers: [{
      config: {
        ...config, env, manifest: { mainModule, modules },
        assets: { ...config.assets, directory: assetsDir, hasUserWorker: true },
      },
      dev: { outboundService: { type: 'fetcher', handler: microCMS } },
    }],
  });
  t.after(() => worker.dispose());

  async function preview(query, status) {
    const response = await worker.dispatchFetch('https://example.test/preview/?' + query);
    const html = await response.text();
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.doesNotMatch(html, /test-api-secret|test-draft-secret|internal-error-detail|unsafeScript/);
    assert.doesNotMatch(html, /<button class="copy|search-open|search-dialog|rel="canonical"|property="og:url"/);
    return html;
  }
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
