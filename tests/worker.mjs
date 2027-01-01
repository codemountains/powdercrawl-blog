import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { readBuildOutput } from '@cloudflare/build-output-utils';
import { Miniflare } from 'miniflare';

test('本番用 Worker と静的ファイルを組み合わせて記事とカタログを配信する', async t => {
  const { config, assetsDir, bundleDir } = (await readBuildOutput('.')).workers.default;
  assert.equal(config.name, 'powdercrawl-blog');
  const { mainModule, modules } = config.manifest;
  for (const [file, module] of Object.entries(modules)) {
    module.contents = readFileSync(join(bundleDir, file));
  }
  const worker = new Miniflare({
    cf: false,
    enableDevRegistry: false,
    workers: [{
      config: {
        ...config, manifest: { mainModule, modules },
        assets: { ...config.assets, directory: assetsDir, hasUserWorker: true },
      },
    }],
  });
  t.after(() => worker.dispose());

  const fetch = (path, accept = '*/*', method = 'GET') => worker.dispatchFetch(
    'https://blog.powdercrawl.com' + path, { headers: { accept }, method, redirect: 'manual' },
  );
  const html = await fetch('/');
  assert.match(html.headers.get('link'), /<\/\.well-known\/ai-catalog\.json>; rel="ai-catalog"/);
  assert.match(html.headers.get('link'), /<\/\.well-known\/api-catalog>; rel="api-catalog"/);
  const robots = await (await fetch('/robots.txt')).text();
  if ((await html.text()).includes('name="robots" content="noindex"')) {
    assert.equal(robots, 'User-agent: *\nDisallow: /\n');
  } else {
    assert.match(robots, /^Content-Signal: search=yes, ai-input=yes, ai-train=yes$/m);
    assert.match(robots, /^Sitemap: https:\/\/blog\.powdercrawl\.com\/sitemap-index\.xml$/m);
  }

  // 公開記事がないビルドでも動作するように、各ルートの代表例を生成物から選ぶ。
  for (const pattern of ['index.md', 'posts/*/index.md', 'category/*/index.md', 'page/*/index.md']) {
    for (const prefix of ['', 'en/']) {
      const [file] = globSync(prefix + pattern, { cwd: assetsDir });
      if (!file) continue;
      const path = '/' + file.slice(0, -'index.md'.length);
      const page = await fetch(path);
      assert.equal(page.status, 200);
      assert.match(page.headers.get('content-type'), /^text\/html/);
      assert.match(page.headers.get('vary'), /Accept/i);
      assert.ok(page.headers.get('link').includes(`</${prefix}rss.xml>`));
      const md = await fetch(path, 'text/markdown');
      assert.equal(md.status, 200);
      assert.equal(md.headers.get('content-type'), 'text/markdown; charset=utf-8');
      assert.match(md.headers.get('vary'), /Accept/i);
      assert.match(md.headers.get('x-robots-tag'), /noindex/);
      assert.notEqual(page.headers.get('etag'), md.headers.get('etag'));
      assert.equal(await md.text(), readFileSync(join(assetsDir, file), 'utf8'));
    }
  }
  for (const accept of ['text/html, */*', 'text/markdown;q=0', 'text/html, text/markdown;q=0.5']) {
    assert.match((await fetch('/', accept)).headers.get('content-type'), /^text\/html/);
  }
  const head = await fetch('/', 'text/markdown, text/html;q=0.5', 'HEAD');
  assert.equal(head.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(await head.text(), '');
  assert.equal((await fetch('/posts/does.not.exist/', 'text/markdown')).status, 404);
  const [route] = globSync('routes/*.geojson', { cwd: assetsDir });
  if (route) {
    const response = await fetch('/' + route);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/geo\+json/);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.match(response.headers.get('cache-control'), /must-revalidate/);
    assert.equal((await response.json()).type, 'FeatureCollection');
    assert.equal((await fetch('/' + route, '*/*', 'HEAD')).status, 200);
  }
  assert.equal((await fetch('/routes/missing.geojson', '*/*', 'HEAD')).status, 404);
  const redirects = readFileSync(join(assetsDir, '_redirects'), 'utf8').trim();
  if (redirects) {
    const [from, to] = redirects.split(' ');
    const redirect = await fetch(from, 'text/markdown');
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('location'), to);
  }
  for (const [from, to] of [
    ['/category/スキーレポート/', '/category/BC-ログ/'],
    ['/en/category/ski-reports/', '/en/category/backcountry-logs/'],
  ]) {
    if (!globSync(to.slice(1) + 'index.md', { cwd: assetsDir }).length) continue;
    const redirect = await fetch(from);
    assert.equal(redirect.status, 301, from);
    assert.equal(decodeURI(redirect.headers.get('location')), to);
    assert.equal((await fetch(to)).status, 200);
  }

  const catalog = await fetch('/.well-known/ai-catalog.json');
  assert.equal(catalog.headers.get('content-type'), 'application/ai-catalog+json');
  assert.equal(catalog.headers.get('access-control-allow-origin'), '*');
  const api = await fetch('/.well-known/api-catalog', '*/*', 'HEAD');
  assert.equal(api.headers.get('content-type'), 'application/linkset+json');
  assert.match(api.headers.get('link'), /rel="api-catalog"/);
  const { skills: [skill] } = await (await fetch('/.well-known/agent-skills/index.json')).json();
  const guide = await fetch(new URL(skill.url).pathname);
  assert.match(guide.headers.get('content-type'), /^text\/markdown/);
  assert.match(await guide.text(), /^---\nname: powdercrawl-blog/);
});
