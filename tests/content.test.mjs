import assert from 'node:assert/strict';
import test from 'node:test';
import samples from '../fixtures/posts.json' with { type: 'json' };
import { prepareArticle, searchRecord } from '../src/lib/article.ts';
import { articleSchema, fetchFeaturedPostId, fetchPosts } from '../src/lib/microcms.ts';

const load = () => fetchPosts('example', 'test-key', 'articles');
const page = (contents, totalCount = contents.length) => Response.json({ contents, totalCount });

test('サンプル全件が記事スキーマに一致し、記事IDが重複しない', () => {
  const posts = articleSchema.array().min(1).parse(samples);
  assert.equal(new Set(posts.map((post) => post.id)).size, posts.length);
});

test('公開記事が0件でも取得に成功する', async t => {
  t.mock.method(globalThis, 'fetch', async () => page([]));
  assert.deepEqual(await load(), []);
});

test('トップページのオブジェクトからおすすめ記事の参照IDだけを取得する', async t => {
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://example.microcms.io/api/v1/homepage');
    assert.equal(url.searchParams.get('fields'), 'featuredPost');
    assert.equal(url.searchParams.get('depth'), '0');
    assert.equal(new Headers(options.headers).get('X-MICROCMS-API-KEY'), 'test-key');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ featuredPost: { id: 'hakuba' } });
  });
  assert.equal(await fetchFeaturedPostId('example', 'test-key', 'homepage'), 'hakuba');
});

test('おすすめ設定の未公開や参照なしは許容し、権限不足や不正な参照は失敗とする', async t => {
  const responses = [
    Response.json({ message: 'Not Found' }, { status: 404 }),
    Response.json({ featuredPost: null }),
    Response.json({ message: 'Forbidden' }, { status: 403 }),
    Response.json({ featuredPost: [{ id: 'hakuba' }] }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const loadFeatured = () => fetchFeaturedPostId('example', 'test-key', 'homepage');
  assert.equal(await loadFeatured(), undefined);
  assert.equal(await loadFeatured(), undefined);
  await assert.rejects(loadFeatured(), /HTTP 403/);
  await assert.rejects(loadFeatured(), { name: 'ZodError' });
});

test('Pagefind用の記事は検索対象を正規化し、表示用のタイトルと並べ替え用の公開日時を保つ', () => {
  const record = searchRecord({
    ...samples[0],
    title: 'ＡＩと雪',
    category: ['使い方'],
    description: '白馬の降雪量',
    publishedAt: '2026-12-30T08:00:00+09:00',
    content: '<h2>Powdercrawl</h2><p>Open-Meteo</p><script>非表示</script>',
  }, '/posts/snow/');
  assert.deepEqual(record, {
    url: '/posts/snow/',
    language: 'ja',
    content: 'AIと雪 使い方 白馬の降雪量 Powdercrawl Open-Meteo',
    meta: { title: 'ＡＩと雪', category: '使い方' },
    sort: { date: '2026-12-29T23:00:00.000Z' },
  });
});

test('各ページに認証と公開日降順を指定し、50件を超える記事を順番どおりに取得する', async t => {
  const posts = Array.from({ length: 51 }, (_, i) => ({
    ...samples[0],
    id: `post-${i}`,
    publishedAt: new Date(Date.UTC(2026, 11, 31 - i)).toISOString(),
  }));
  const offsets = [];
  const signals = new Set();
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://example.microcms.io/api/v1/articles');
    assert.equal(new Headers(options.headers).get('X-MICROCMS-API-KEY'), 'test-key');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    signals.add(options.signal);
    assert.equal(url.searchParams.get('orders'), '-publishedAt');
    assert.equal(url.searchParams.get('limit'), '50');
    offsets.push(url.searchParams.get('offset'));
    return page(offsets.length === 1 ? posts.slice(0, 50) : posts.slice(50), posts.length);
  });
  const result = await load();
  assert.deepEqual(offsets, ['0', '50']);
  assert.equal(signals.size, 2);
  assert.deepEqual(result, posts);
});

test('HTTPエラー、不正な記事、総件数に満たない空ページを失敗として扱う', async t => {
  const pages = [
    Response.json({ message: 'Forbidden' }, { status: 403 }),
    page([{ ...samples[0], id: '../invalid' }]),
    page([samples[0]], 2),
    page([], 2),
  ];
  t.mock.method(globalThis, 'fetch', async () => pages.shift());
  await assert.rejects(load(), /HTTP 403/);
  await assert.rejects(load(), { name: 'ZodError' });
  await assert.rejects(load(), /全件取得/);
});

test('本文では書式や安全なリンクを保ち、スクリプト・イベント属性・不正なURLを除く', () => {
  const { html } = prepareArticle(
    '<script>alert(1)</script><p onclick="alert(2)"><strong>雪</strong></p>' +
    '<a href="javascript:alert(3)">例</a><a href="//example.com/">例</a>' +
    '<a href="https://powdercrawl.com/">本体</a>' +
    '<img src="https://example.com/snow.webp" alt="雪山" onerror="alert(4)">',
  );
  assert.doesNotMatch(html, /script|alert|onclick|onerror|href="\/\//i);
  assert.ok(html.includes('<p><strong>雪</strong></p>'));
  assert.ok(html.includes('<a href="https://powdercrawl.com/">本体</a>'));
  assert.ok(html.includes('src="https://example.com/snow.webp"'));
  assert.ok(html.includes('loading="lazy"'));
});

test('目次には空でないh2のテキストと本文中の一意なIDが対応する', () => {
  const { html, headings } = prepareArticle(
    '<h2 id="old"> 雪と<strong>風</strong> &amp; 気温 </h2><h3>補足</h3><h2> </h2><h2>雪と風 &amp; 気温</h2>',
  );
  assert.deepEqual(headings.map(({ text }) => text), ['雪と風 & 気温', '雪と風 & 気温']);
  assert.equal(new Set(headings.map(({ id }) => id)).size, 2);
  for (const { id } of headings) assert.ok(html.includes(`<h2 id="${id}">`));
  assert.doesNotMatch(html, /id="old"/);
});
