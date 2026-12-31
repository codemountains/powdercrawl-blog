import assert from 'node:assert/strict';
import test from 'node:test';
import { registerArticleSearch } from '../src/lib/webmcp.ts';

function browser(lang) {
  const page = new EventTarget();
  page.document = { documentElement: { lang } };
  page.location = new URL('https://blog.powdercrawl.com/');
  return page;
}

test('ToolManager を優先し、実行時にだけ検索して先頭10件のメタデータを返す', async t => {
  const page = browser('ja');
  const registerTool = t.mock.fn();
  page.toolManager = { registerTool };
  page.document.modelContext = { registerTool: assert.fail };
  const results = Array.from({ length: 12 }, (_, i) => ({
    data: t.mock.fn(async () => ({
      url: `/posts/${i}/`, meta: { title: `記事${i}`, category: '活用方法' }, content: '本文',
    })),
  }));
  const search = t.mock.fn(async () => ({ results }));
  await registerArticleSearch(page, search);
  assert.equal(search.mock.callCount(), 0);
  const [tool] = registerTool.mock.calls[0].arguments;
  assert.equal(tool.name, 'search_articles');
  const properties = tool.naturalLanguageProperties;
  assert.equal(properties.annotations.effectHint, 'none');
  assert.match(properties.description, /日本語/);
  assert.deepEqual(properties.inputSchema.required, ['query']);
  assert.equal(properties.outputSchema.properties.articles.maxItems, 10);
  const { total, articles } = await tool.execute({ query: '  ＡＩ　と雪 ' });
  assert.deepEqual(search.mock.calls[0].arguments, ['AI と雪']);
  assert.equal(total, 12);
  assert.equal(articles.length, 10);
  assert.deepEqual(articles[0], {
    title: '記事0', category: '活用方法', url: 'https://blog.powdercrawl.com/posts/0/',
  });
  assert.equal(results[10].data.mock.callCount(), 0);
  page.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
  assert.equal(tool.signal.aborted, false);
  page.dispatchEvent(new Event('pagehide'));
  assert.equal(tool.signal.aborted, true);
});

test('Chrome の modelContext に英語で登録し、空の結果と無効な入力を区別する', async t => {
  const page = browser('en');
  const registerTool = t.mock.fn();
  page.document.modelContext = { registerTool };
  const search = t.mock.fn(async () => ({ results: [] }));
  await registerArticleSearch(page, search);
  const [tool, options] = registerTool.mock.calls[0].arguments;
  assert.equal(tool.name, 'search_articles');
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.match(tool.description, /English/);
  assert.equal(tool.inputSchema.properties.query.type, 'string');
  for (const query of [null, 12, '　', 'a'.repeat(201)]) {
    await assert.rejects(tool.execute({ query }), TypeError);
  }
  await assert.rejects(tool.execute({ query: 'snow' }, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(search.mock.callCount(), 0);
  assert.deepEqual(await tool.execute({ query: 'snow' }), { total: 0, articles: [] });
  page.dispatchEvent(new Event('pagehide'));
  assert.equal(options.signal.aborted, true);
});

test('WebMCP 非対応のブラウザーでは検索を実行しない', async () => {
  await registerArticleSearch(browser('ja'), assert.fail);
});
