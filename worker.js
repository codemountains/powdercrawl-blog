// ブラウザーの */* では HTML のまま。明示された Markdown が優先される場合だけ切り替える。
function prefersMarkdown(accept) {
  if (!accept?.toLowerCase().includes('text/markdown')) return false;
  const ranges = accept.toLowerCase().split(',').map((range, index) => {
    const [type, ...params] = range.split(';').map(part => part.trim());
    const weight = params.find(param => param.startsWith('q='));
    const q = weight ? Number(weight.slice(2)) : 1;
    return { type, q: q >= 0 && q <= 1 ? q : 0, index };
  });
  const best = type => ranges.filter(range => range.type === type).sort((a, b) => b.q - a.q)[0];
  const md = best('text/markdown');
  if (!md?.q) return false;
  const html = best('text/html') ?? best('text/*') ?? best('*/*');
  return !html || md.q > html.q || (md.q === html.q && md.index < html.index);
}

export default {
  async fetch(request, { ASSETS }) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.endsWith('/') || !['GET', 'HEAD'].includes(request.method)) return ASSETS.fetch(request);

    const markdown = prefersMarkdown(request.headers.get('Accept'));
    if (markdown) url.pathname += 'index.md';
    const asset = await ASSETS.fetch(markdown ? new Request(url, request) : request);
    // 旧記事 URL の 301 やカスタム 404 は元のリクエストで解決する。
    if (markdown && asset.status === 404) {
      await asset.body?.cancel();
      return ASSETS.fetch(request);
    }
    if (!asset.ok && asset.status !== 304) return asset;

    const response = new Response(asset.body, asset);
    response.headers.append('Vary', 'Accept');
    if (markdown) {
      response.headers.set('Content-Type', 'text/markdown; charset=utf-8');
      response.headers.set('X-Robots-Tag', 'noindex, follow');
    }
    const feed = path.startsWith('/en/') ? '/en/rss.xml' : '/rss.xml';
    response.headers.append('Link', [
      `<${path}>; rel="canonical"`,
      `<${path}index.md>; rel="alternate"; type="text/markdown"`,
      `<${feed}>; rel="alternate"; type="application/rss+xml"`,
      '</.well-known/api-catalog>; rel="api-catalog"',
      '</.well-known/ai-catalog.json>; rel="ai-catalog"',
    ].join(', '));
    return response;
  },
};
