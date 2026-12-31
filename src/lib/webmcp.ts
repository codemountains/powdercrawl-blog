export type Match = { data(): Promise<{ url: string; meta: { title: string; category: string } }> };
type Registry = { registerTool(tool: object, options?: { signal: AbortSignal }): Promise<void> };
type Browser = Window & { toolManager?: Registry; document: Document & { modelContext?: Registry } };

export async function registerArticleSearch(
  browser: Browser, search: (query: string) => Promise<{ results: Match[] }>,
) {
  const { toolManager, document } = browser;
  if (!toolManager?.registerTool && !document.modelContext?.registerTool) return;

  const en = document.documentElement.lang === 'en';
  const name = 'search_articles';
  const limit = 10;
  const maxLength = 200;
  const properties = {
    title: en ? 'Search articles' : '記事を検索',
    description: en
      ? 'Search English articles on Powdercrawl Blog by keyword. Returns the newest matches first.'
      : 'Powdercrawl Blog の日本語記事をキーワードで検索し、新着順に返します。',
    inputSchema: {
      type: 'object', required: ['query'], additionalProperties: false,
      properties: { query: { type: 'string', minLength: 1, maxLength } },
    },
    outputSchema: {
      type: 'object', required: ['total', 'articles'],
      properties: {
        total: { type: 'integer', minimum: 0 },
        articles: {
          type: 'array', maxItems: limit,
          items: {
            type: 'object', required: ['title', 'category', 'url'],
            properties: { title: { type: 'string' }, category: { type: 'string' }, url: { type: 'string', format: 'uri' } },
          },
        },
      },
    },
  };

  async function execute({ query }: { query: string }, { signal }: { signal?: AbortSignal } = {}) {
    signal?.throwIfAborted();
    if (typeof query !== 'string' || !query.trim() || [...query].length > maxLength) {
      throw new TypeError(en ? 'Enter 1–200 characters.' : 'キーワードを1〜200文字で入力してください。');
    }
    const { results } = await search(query.normalize('NFKC').trim());
    signal?.throwIfAborted();
    const articles = await Promise.all(results.slice(0, limit).map(async match => {
      const { url, meta: { title, category } } = await match.data();
      return { title, category, url: new URL(url, browser.location.origin).href };
    }));
    return { total: results.length, articles };
  }

  const controller = new AbortController();
  const { signal } = controller;
  browser.addEventListener('pagehide', event => {
    if (!event.persisted) controller.abort();
  });

  // 草案の ToolManager と Chrome の modelContext では登録形式と読み取り専用の指定が異なる。
  if (toolManager?.registerTool) {
    const naturalLanguageProperties = { ...properties, annotations: { effectHint: 'none' } };
    await toolManager.registerTool({ name, naturalLanguageProperties, execute, signal });
  } else {
    await document.modelContext?.registerTool({
      name, ...properties, annotations: { readOnlyHint: true }, execute,
    }, { signal });
  }
}
