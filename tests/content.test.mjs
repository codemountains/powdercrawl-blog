import assert from 'node:assert/strict';
import test from 'node:test';
import samples from '../fixtures/blog-sets.json' with { type: 'json' };
import blogSets from '../microcms/blog-sets.json' with { type: 'json' };
import { prepareArticle, searchRecord } from '../src/lib/article.ts';
import { blogSetSchema, fetchDraft, fetchDraftSet, fetchFeaturedPostId, fetchPosts, postsFromSets } from '../src/lib/microcms.ts';

const load = () => fetchPosts('example', 'test-key', 'blog-sets');
const preview = (query = 'id=article&draftKey=draft') =>
  fetchDraft('example', 'test-key', 'blogs', new URLSearchParams(query));
const page = (contents, totalCount = contents.length) => Response.json({ contents, totalCount });

test('サンプル全件が記事スキーマに一致し、記事IDが重複しない', () => {
  const posts = postsFromSets(blogSetSchema.array().min(1).parse(samples));
  assert.equal(new Set(posts.map((post) => post.id)).size, posts.length);
});

test('ブログセットの全選択肢を日本語版と英語版のカテゴリーに反映する', () => {
  const labels = {
    アップデート情報: 'Updates',
    活用方法: 'Guides',
    開発ノート: 'Dev notes',
    'BC ログ': 'Backcountry logs',
  };
  const field = blogSets.apiFields.find(field => field.fieldId === 'category');
  assert.deepEqual(field.selectItems.map(item => item.value), Object.keys(labels));
  for (const [ja, en] of Object.entries(labels)) {
    const set = blogSetSchema.parse({ ...samples[0], category: [ja] });
    const posts = postsFromSets([set]);
    assert.deepEqual(posts.find(post => post.lang === 'ja').category, [ja]);
    assert.deepEqual(posts.find(post => post.lang === 'en').category, [en]);
  }
});

test('旧カテゴリーの公開記事も日英の BC ログに含め、ルートマップを維持する', () => {
  const log = samples.find(set => set.routeId);
  const legacy = blogSetSchema.parse({ ...log, category: ['スキーレポート'] });
  assert.deepEqual(postsFromSets([legacy]), postsFromSets([blogSetSchema.parse(log)]));
});

test('記事に旧フィールドがあってもセットには選択肢のうち1件が必須', () => {
  const blog_ja = { ...samples[0].blog_ja, category: ['開発ノート'] };
  for (const category of [undefined, null, [], ['使い方'], ['活用方法', '開発ノート']]) {
    assert.equal(blogSetSchema.safeParse({ id: 'set', category, blog_ja }).success, false);
  }
});

test('ルートマップIDは「BC ログ」に限り日英で共有し、未設定や空白なら地図を省く', () => {
  const report = samples.find(set => set.routeId);
  const posts = routeId => postsFromSets([blogSetSchema.parse({ ...report, routeId })]);
  assert.deepEqual(posts(' ' + report.routeId + ' ').map(p => p.routeId), [report.routeId, report.routeId]);
  for (const empty of [undefined, null, '', '  ']) assert.ok(posts(empty).every(p => p.routeId === undefined));
  assert.throws(() => posts('../invalid'), { name: 'ZodError' });
  assert.throws(() => blogSetSchema.parse({ ...report, category: ['開発ノート'] }), /BC ログ/);
});

test('公開記事が0件でも取得に成功する', async t => {
  t.mock.method(globalThis, 'fetch', async () => page([]));
  assert.deepEqual(await load(), []);
});

test('管理用 locale に依存せず参照位置で言語を決め、各記事の公開日時で並べる', async t => {
  const ja = { ...samples[0].blog_ja, locale: ['en_US'], category: ['開発ノート'] };
  const en = { ...samples[0].blog_en, locale: null, publishedAt: '2027-01-01T00:00:00Z' };
  const next = { ...samples[1].blog_ja, publishedAt: '2026-12-31T00:00:00Z' };
  t.mock.method(globalThis, 'fetch', async () => page([
    { id: 'both', category: ['活用方法'], blog_ja: ja, blog_en: en },
    { id: 'japanese', category: ['BC ログ'], blog_ja: next },
    { id: 'unpublished', category: ['開発ノート'], blog_ja: null, blog_en: null },
  ]));
  const posts = await load();
  assert.deepEqual(posts.map(({ setId, id, lang }) => [setId, id, lang]), [
    ['both', en.id, 'en'], ['japanese', next.id, 'ja'], ['both', ja.id, 'ja'],
  ]);
  assert.equal(posts[0].category[0], 'Guides');
  assert.equal(posts[2].category[0], '活用方法');
  const record = searchRecord(posts[0], '/en/posts/both/');
  assert.equal(record.language, 'en');
  assert.equal(record.meta.category, 'Guides');
});

test('同じ記事の二重参照を検出する', () => {
  assert.throws(() => postsFromSets([samples[0], { ...samples[0], id: 'other' }]), /重複/);
});

test('プレビューは記事IDと draftKey で下書きを直接取得し、記事側の旧カテゴリーを無視する', async t => {
  const article = { ...samples[0].blog_ja, id: 'article', locale: ['en_US'], category: ['開発ノート'] };
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(article));
  const draft = await preview('id=article&draftKey=key%2B%26x&fields=title&depth=3');
  assert.equal(request.mock.callCount(), 1);
  const [input, options] = request.mock.calls[0].arguments;
  const url = new URL(input);
  assert.equal(url.origin + url.pathname, 'https://example.microcms.io/api/v1/blogs/article');
  assert.deepEqual(Object.fromEntries(url.searchParams), { draftKey: 'key+&x', depth: '0' });
  assert.equal(new Headers(options.headers).get('X-MICROCMS-API-KEY'), 'test-key');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(draft.lang, 'en');
  assert.ok(!('category' in draft));
  assert.equal(draft.publishedAt, article.publishedAt);
  assert.equal(draft.content, article.content);
});

test('新規下書きに公開日時や入力途中の項目がなくてもプレビューでき、公開時の検証は維持する', async t => {
  const article = { id: 'article', locale: [], title: null, eyecatch: null };
  t.mock.method(globalThis, 'fetch', async () => Response.json(article));
  const draft = await preview();
  assert.deepEqual(draft, {
    id: 'article', lang: 'ja', title: '', description: '', eyecatch: null, content: '',
  });
  assert.equal(blogSetSchema.safeParse({ ...samples[0], blog_ja: article }).success, false);
});

test('IDや draftKey の不足・重複・不正、接続設定の不備があれば microCMS を呼ばない', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => page([]));
  for (const query of [
    'id=article', 'draftKey=draft', 'id=&draftKey=draft', 'id=article&draftKey=%20',
    'id=../blogs&draftKey=draft', 'id=a&id=b&draftKey=draft', 'id=a&draftKey=x&draftKey=y',
  ]) assert.equal(await preview(query), 400);
  const query = new URLSearchParams('id=article&draftKey=draft');
  assert.equal(await fetchDraft('', 'test-key', 'blogs', query), 503);
  assert.equal(await fetchDraft('example', ' ', 'blogs', query), 503);
  assert.equal(await fetchDraft('example', 'test-key', '../blogs', query), 503);
  assert.equal(request.mock.callCount(), 0);
});

test('対象のない下書きは404、API障害・不正なデータは詳細を含めず502を返す', async t => {
  const responses = [
    Response.json({ message: 'draft' }, { status: 404 }),
    Response.json({ message: 'test-key' }, { status: 401 }),
    Response.json({ id: 'different' }),
    Response.json({ id: 'article', eyecatch: { url: 'javascript:alert(1)', width: 10, height: 10 } }),
  ];
  t.mock.method(globalThis, 'fetch', async () => {
    if (!responses.length) throw new Error('test-key');
    return responses.shift();
  });
  assert.equal(await preview(), 404);
  for (let i = 0; i < 4; i++) assert.equal(await preview(), 502);
});

test('セットの下書きキーを照合できなければ参照記事を要求しない', async t => {
  const query = new URLSearchParams({ id: 'set', draftKey: 'draft' });
  const load = () => fetchDraftSet('example', 'set-only', 'blog-sets', query);
  const responses = [
    Response.json({ id: 'other', draftKey: 'draft' }),
    Response.json({ id: 'set', draftKey: null }),
    Response.json({ id: 'set', draftKey: 'different' }),
    new Response(null, { status: 403 }),
    new Response(null, { status: 502 }),
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift());
  for (const status of [404, 404, 404, 503, 502]) assert.equal(await load(), status);
  assert.equal(fetch.mock.callCount(), 5);
  for (const call of fetch.mock.calls) {
    const [url, options] = call.arguments;
    assert.equal(url, 'https://example.microcms-management.io/api/v1/contents/blog-sets/set');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
  }
});

test('入力途中のセットは記事を残し、無効なルートや「BC ログ」以外のカテゴリーからは地図を要求しない', async t => {
  const query = new URLSearchParams({ id: 'set', draftKey: 'key+&x' });
  const set = { id: 'set', blog_ja: { id: 'ja', title: '編集中' }, category: [], routeId: '' };
  t.mock.method(globalThis, 'fetch', async url => {
    if (new URL(url).hostname === 'example.microcms-management.io') {
      return Response.json({ id: 'set', draftKey: 'key+&x' });
    }
    assert.equal(new URL(url).searchParams.get('draftKey'), 'key+&x');
    return Response.json(set);
  });
  const load = () => fetchDraftSet('example', 'set-only', 'blog-sets', query);
  const draft = await load();
  assert.equal(draft.post.title, '編集中');
  assert.equal(draft.post.category, undefined);
  assert.equal(draft.bilingual, false);
  assert.equal(draft.invalidRoute, false);
  for (const [category, id] of [['開発ノート', '20270115-hakuba-a8f32c'], ['BC ログ', '../other']]) {
    set.category = [category];
    set.routeId = id;
    const result = await load();
    assert.equal(result.post.title, '編集中');
    assert.equal(result.invalidRoute, true);
    assert.equal(result.routeId, undefined);
  }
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
    ...samples[0].blog_ja,
    lang: 'ja',
    title: 'ＡＩと雪',
    category: ['活用方法'],
    description: '白馬の降雪量',
    publishedAt: '2026-12-30T08:00:00+09:00',
    content: '<h2>Powdercrawl</h2><p>Open-Meteo</p><script>非表示</script>',
  }, '/posts/snow/');
  assert.deepEqual(record, {
    url: '/posts/snow/',
    language: 'ja',
    content: 'AIと雪 活用方法 白馬の降雪量 Powdercrawl Open-Meteo',
    meta: { title: 'ＡＩと雪', category: '活用方法' },
    sort: { date: '2026-12-29T23:00:00.000Z' },
  });
});

test('各ページに認証と公開日降順を指定し、50件を超える記事を順番どおりに取得する', async t => {
  const posts = Array.from({ length: 51 }, (_, i) => ({
    ...samples[0].blog_ja,
    id: `post-${i}`,
    publishedAt: new Date(Date.UTC(2026, 11, 31 - i)).toISOString(),
  }));
  const sets = posts.map((blog_ja, i) => ({
    id: `set-${i}`, category: ['アップデート情報'], blog_ja, blog_en: i === 0 ? samples[0].blog_en : null,
  }));
  const offsets = [];
  const signals = new Set();
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://example.microcms.io/api/v1/blog-sets');
    assert.equal(url.searchParams.get('depth'), '1');
    assert.equal(new Headers(options.headers).get('X-MICROCMS-API-KEY'), 'test-key');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    signals.add(options.signal);
    assert.equal(url.searchParams.get('orders'), '-publishedAt');
    assert.equal(url.searchParams.get('limit'), '50');
    offsets.push(url.searchParams.get('offset'));
    return page(offsets.length === 1 ? sets.slice(0, 50) : sets.slice(50), sets.length);
  });
  const result = await load();
  assert.deepEqual(offsets, ['0', '50']);
  assert.equal(signals.size, 2);
  assert.equal(result.length, 52);
  assert.deepEqual(result.filter(p => p.lang === 'ja').map(p => p.id), posts.map(p => p.id));
});

test('HTTPエラー、不正な記事、総件数に満たない空ページを失敗として扱う', async t => {
  const pages = [
    Response.json({ message: 'Forbidden' }, { status: 403 }),
    page([{ ...samples[0], id: '../invalid' }]),
    page([{ ...samples[0], blog_ja: { id: '../invalid' } }]),
    page([{ ...samples[0].blog_ja, category: ['活用方法'] }]),
    page([samples[0]], 2),
    page([], 2),
  ];
  t.mock.method(globalThis, 'fetch', async () => pages.shift());
  await assert.rejects(load(), /HTTP 403/);
  for (let i = 0; i < 3; i++) await assert.rejects(load(), { name: 'ZodError' });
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
