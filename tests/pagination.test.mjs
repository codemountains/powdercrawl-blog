import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import samples from '../fixtures/blog-sets.json' with { type: 'json' };
import { listPath, pageNumbers } from '../src/lib/pagination.ts';

test('ページ番号は先頭、現在地とその前後、末尾を残して省略する', () => {
  assert.deepEqual(pageNumbers(2, 3), [1, 2, 3]);
  assert.deepEqual(pageNumbers(1, 10), [1, 2, 3, 4, 5, '…', 10]);
  assert.deepEqual(pageNumbers(5, 10), [1, '…', 4, 5, 6, '…', 10]);
  assert.deepEqual(pageNumbers(10, 10), [1, '…', 6, 7, 8, 9, 10]);
});

test('カテゴリーに区切り文字を含んでも URL の階層が変わらない', () => {
  assert.match(listPath(2, '雪/気温'), /^\/category\/[\w~-]+\/page\/2\/$/);
});

function checkImagePriority(page, count) {
  const main = page.match(/<main[\s\S]*?<\/main>/)[0];
  const images = main.match(/<img\b[^>]*>/g) ?? [];
  assert.equal(images.length, count);
  assert.equal(page.match(/<img\b[^>]*\bfetchpriority="high"/g)?.length, 1);
  assert.match(images[0], /fetchpriority="high"/);
  assert.match(images[0], /loading="eager"/);
  for (const image of images.slice(1)) assert.match(image, /loading="lazy"/);
  return main;
}

function buildBlog(t, homepage, translations = 0, count = 25, prepareFixtures) {
  const root = mkdtempSync(join(tmpdir(), 'powdercrawl-pagination-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync('src', join(root, 'src'), { recursive: true });
  cpSync('astro.config.mjs', join(root, 'astro.config.mjs'));
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction');
  const posts = Array.from({ length: count }, (_, i) => ({
    ...samples[0].blog_ja,
    id: `post-${i + 1}`,
    publishedAt: new Date(Date.UTC(2026, 11, 31 - i)).toISOString(),
  }));
  const sets = posts.map((post, i) => ({
    id: post.id,
    category: [i < 13 ? 'BC ログ' : '活用方法'],
    blog_ja: { ...post, id: `ja-${post.id}` },
    blog_en: i < translations ? { ...post, id: `en-${post.id}`, title: `English ${post.id}`, content: '<p>Powder</p>' } : null,
  }));
  mkdirSync(join(root, 'fixtures'));
  prepareFixtures?.(sets, join(root, 'fixtures'));
  writeFileSync(join(root, 'fixtures/blog-sets.json'), JSON.stringify(sets));
  writeFileSync(join(root, 'fixtures/homepage.json'), JSON.stringify(homepage));
  execFileSync(process.execPath, [resolve('node_modules/astro/bin/astro.mjs'), 'build', '--silent'], {
    cwd: root,
    env: { ...process.env, MICROCMS_SERVICE_DOMAIN: '', MICROCMS_API_KEY: '' },
    stdio: 'pipe',
  });

  const read = path => readFileSync(join(root, 'dist', path), 'utf8');
  const html = path => read(join(path, 'index.html'));
  function checkPage(path, expected) {
    const main = checkImagePriority(html(path), expected.length);
    const ids = Array.from(main.matchAll(/href="\/posts\/([^/]+)\/"/g), match => match[1]);
    assert.deepEqual(ids, expected.map(post => post.id), path);
    const md = read(join(path, 'index.md'));
    const linked = Array.from(md.matchAll(/\]\(https:\/\/blog\.powdercrawl\.com\/posts\/([^/]+)\/\)/g), match => match[1]);
    assert.deepEqual(linked, ids, path);
    return main;
  }
  const exists = path => existsSync(join(root, 'dist', path));
  return { posts, read, html, checkPage, exists };
}

test('13番目の記事をトップのおすすめ枠と新着順の一覧の2ページ目に表示する', t => {
  const { posts, read, html, checkPage } = buildBlog(t, { featuredPost: { id: 'post-13' } });
  const first = checkPage('/', [posts[12], ...posts.slice(0, 12)]);
  const second = checkPage('/page/2/', posts.slice(12, 24));
  const last = checkPage('/page/3/', posts.slice(24));
  assert.match(first, /class="featured"/);
  assert.doesNotMatch(first, /rel="prev"/);
  assert.match(first, /rel="next" href="\/page\/2\/"/);
  assert.doesNotMatch(second, /class="featured"/);
  assert.match(second, /rel="prev" href="\/"/);
  assert.match(second, /rel="next" href="\/page\/3\/"/);
  assert.doesNotMatch(last, /rel="next"/);
  assert.match(read('index.md'), /\[次のページ\]\(https:\/\/blog\.powdercrawl\.com\/page\/2\/\)/);
  assert.match(read('page/2/index.md'), /\[前のページ\]\(https:\/\/blog\.powdercrawl\.com\/\)/);
  const article = checkImagePriority(html('/posts/post-13/'), 4);
  assert.match(article, /class="back" href="\/page\/2\/"/);
  assert.match(html('/posts/post-25/'), /class="back" href="\/page\/3\/"/);

  const filters = Array.from(first.matchAll(/data-filter="([^"]+)"/g), match => match[1]);
  assert.deepEqual(filters, ['活用方法', 'BC ログ']);
  assert.match(first, /href="\/category\/BC-ログ\/" data-filter="BC ログ"/);
  const category = checkPage('/category/BC-ログ/', posts.slice(0, 12));
  assert.match(category, /rel="next" href="\/category\/BC-ログ\/page\/2\/"/);
  checkPage('/category/BC-ログ/page/2/', posts.slice(12, 13));
  const single = checkPage('/category/活用方法/', posts.slice(13));
  assert.doesNotMatch(single, /記事一覧のページ送り/);
  assert.match(read('rss.xml'), /\/posts\/post-13\/<\/link>/);
  assert.equal(JSON.parse(read('pagefind/pagefind-entry.json')).languages.ja.page_count, posts.length);
});

for (const [label, homepage] of [
  ['未設定である', {}],
  ['公開記事に存在しない', { featuredPost: { id: 'missing' } }],
]) {
  test(`おすすめが${label}場合は、全25件を新着順に12件ずつ表示する`, t => {
    const { posts, html, checkPage } = buildBlog(t, homepage);
    const first = checkPage('/', posts.slice(0, 12));
    const second = checkPage('/page/2/', posts.slice(12, 24));
    const last = checkPage('/page/3/', posts.slice(24));
    assert.doesNotMatch(first, /class="featured"/);
    assert.match(second, /rel="next" href="\/page\/3\/"/);
    assert.doesNotMatch(last, /rel="next"/);
    assert.match(html('/posts/post-25/'), /class="back" href="\/page\/3\/"/);
  });
}

test('セットIDで日英の記事とおすすめを対応付け、一覧・検索・RSSを言語ごとに生成する', t => {
  const { routeId } = samples.find(set => set.routeId);
  const unused = '20270115-unused-000001';
  const { read, html, exists } = buildBlog(t, { featuredPost: { id: 'post-2' } }, 14, 25, (sets, dir) => {
    // 移行中は旧カテゴリーの地図付き記事と新しい BC ログが同じ一覧に並ぶ。
    sets[1].category = ['スキーレポート'];
    sets[1].routeId = routeId;
    sets[1].blog_en.content += '<h2 id="ski-route-heading">Conditions</h2>';
    sets.push({ id: 'hidden', category: ['BC ログ'], blog_ja: null, blog_en: null, routeId: unused });
    const route = JSON.parse(readFileSync(`fixtures/routes/${routeId}.geojson`, 'utf8'));
    // 公開用の丸め前の端点が地図の表示範囲にも残らないことを確認する。
    route.features[0].geometry.coordinates[0][0] = route.properties.bounds[2] = 137.813456789;
    mkdirSync(join(dir, 'routes'));
    for (const id of [routeId, unused]) {
      route.properties.id = id;
      writeFileSync(join(dir, 'routes', id + '.geojson'), JSON.stringify(route));
    }
  });
  const url = `/routes/${routeId}.geojson`;
  const data = JSON.parse(read(url));
  assert.deepEqual(Object.keys(data).sort(), ['features', 'type']);
  assert.deepEqual(data.features[0].properties, { activity: 'unknown' });
  assert.deepEqual(data.features[0].geometry.coordinates[0], [137.81346, 36.69984]);
  assert.ok(!exists(`/routes/${unused}.geojson`));
  assert.ok(!exists('/en' + url));
  for (const [prefix, label] of [['', '移動距離'], ['/en', 'Distance']]) {
    const page = html(prefix + '/posts/post-2/');
    assert.ok(page.includes(url) && page.includes(label));
    // 全画面化する領域に、操作ボタンを置く見出しと地図が両方あること。
    const viewer = page.match(/class="route-viewer"[^>]*>([\s\S]*?)<noscript>/)?.[1];
    assert.match(viewer, /class="route-heading".*id="ski-route-heading".*data-route-map=/s);
    const title = prefix ? 'Route Map' : 'ルートマップ';
    assert.ok(viewer.includes(title));
    const toc = page.match(/<aside\b[^>]*>(.*?)<\/aside>/s)[1];
    const targets = Array.from(page.matchAll(/<h2 id="([^"]+)"/g), match => match[1]);
    assert.deepEqual(targets, prefix
      ? ['ski-route-heading', 'section-1']
      : ['ski-route-heading', 'section-1', 'section-2', 'section-3']);
    assert.deepEqual(Array.from(toc.matchAll(/href="#([^"]+)"/g), match => match[1]), targets);
    assert.ok(toc.includes('href="#ski-route-heading"') && toc.includes(title));
    assert.doesNotMatch(page, /137\.813456789|elapsedSeconds|segmentId|yamap/);
    assert.doesNotMatch(html(prefix + '/posts/post-1/'), /data-route-map=|ski-route-heading/);
  }
  const home = html('/en/');
  assert.ok(read('_redirects').includes('/posts/ja-post-2/ /posts/post-2/ 301'));
  assert.ok(decodeURI(read('_redirects')).includes('/category/スキーレポート/page/2/ /category/BC-ログ/page/2/ 301'));
  assert.ok(read('_redirects').includes('/en/category/ski-reports/ /en/category/backcountry-logs/ 301'));
  assert.doesNotMatch(read('_redirects'), /en-post-/);
  assert.match(home, /<html lang="en"/);
  assert.match(home, /class="featured" href="\/en\/posts\/post-2\/"/);
  const main = checkImagePriority(home, 13);
  assert.equal(main.match(/href="\/en\/posts\/post-2\/"/g)?.length, 2);
  assert.match(home, /rel="next" href="\/en\/page\/2\/"/);
  assert.match(home, /href="\/en\/category\/guides\/"/);
  assert.match(html('/en/category/guides/'), /English post-14/);
  assert.match(home, /href="\/en\/category\/backcountry-logs\/"/);
  assert.match(html('/en/category/backcountry-logs/page/2/'), /English post-13/);
  assert.match(html('/en/posts/post-14/'), /class="back" href="\/en\/page\/2\/"/);
  assert.match(html('/en/posts/post-2/'), /hreflang="ja" href="https:\/\/blog.powdercrawl.com\/posts\/post-2\/"/);
  assert.match(html('/posts/post-2/'), /hreflang="en" href="https:\/\/blog.powdercrawl.com\/en\/posts\/post-2\/"/);
  assert.match(html('/posts/post-2/'), /リンクをコピー/);
  assert.doesNotMatch(html('/posts/post-2/'), /下書きプレビュー/);
  assert.ok(!exists('/preview/'));
  assert.doesNotMatch(html('/posts/post-15/'), /hreflang|English post-/);
  assert.ok(!exists('/en/posts/post-15/'));
  const article = read('en/posts/post-2/index.md');
  assert.ok(decodeURI(read('posts/post-2/index.md')).includes('[BC ログ](https://blog.powdercrawl.com/category/BC-ログ/)'));
  assert.ok(article.includes('[Backcountry logs](https://blog.powdercrawl.com/en/category/backcountry-logs/)'));
  assert.match(article, /^# English post-2\n/);
  assert.match(article, /2026\.12\.30 JST/);
  assert.match(article, /\[日本語\]\(https:\/\/blog\.powdercrawl\.com\/posts\/post-2\/\)/);
  assert.match(article, /\nPowder\n/);
  assert.match(read('posts/post-2/index.md'), /^## 今夜、雪が降り始めた場所を探す/m);
  assert.match(read('en/category/backcountry-logs/page/2/index.md'), /English post-13/);
  assert.doesNotMatch(read('posts/post-15/index.md'), /\/en\/posts\//);
  assert.ok(!exists('/en/posts/post-15/index.md'));
  assert.doesNotMatch(read('sitemap-0.xml'), /index\.md/);
  assert.doesNotMatch(read('rss.xml'), /English post-/);
  assert.match(read('en/rss.xml'), /<language>en<\/language>/);
  assert.equal(read('en/rss.xml').match(/<item>/g).length, 14);
  assert.match(read('en/rss.xml'), /\/en\/posts\/post-2\/<\/link>/);
  const { languages } = JSON.parse(read('pagefind/pagefind-entry.json'));
  assert.equal(languages.ja.page_count, 25);
  assert.equal(languages.en.page_count, 14);
});

test('おすすめセットが未翻訳なら英語版は通常の一覧だけを出す', t => {
  const { html } = buildBlog(t, { featuredPost: { id: 'post-2' } }, 1, 2);
  assert.match(html('/'), /class="featured"/);
  assert.doesNotMatch(html('/en/'), /class="featured"|post-2/);
  assert.match(html('/en/'), /English post-1/);
});

test('日本語のおすすめ1件のみならトップを生成し英語版を作らない', t => {
  const { html, read, exists, posts, checkPage } = buildBlog(t, { featuredPost: { id: 'post-1' } }, 0, 1);
  checkPage('/', [posts[0], posts[0]]);
  assert.match(html('/'), /class="featured"/);
  assert.doesNotMatch(html('/'), /hreflang|準備中/);
  assert.doesNotMatch(read('index.md'), /\/en\/|準備中/);
  assert.ok(!exists('/en/'));
});
