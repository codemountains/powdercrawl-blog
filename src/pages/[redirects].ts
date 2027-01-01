import type { APIRoute } from 'astro';
import { bcLog, previousBcLog } from '../lib/categories';
import { listPath, PAGE_SIZE } from '../lib/pagination';
import { getPosts, postPath } from '../lib/posts';

// Astro は _ で始まるソースを除外するため、Cloudflare 用の _redirects を動的ルートで出力する。
export function getStaticPaths() {
  return [{ params: { redirects: '_redirects' } }];
}

export const GET: APIRoute = async () => {
  const all = await getPosts();
  const posts = all.filter(post => post.lang === 'ja');
  const currentIds = new Set(posts.map(post => post.setId));
  const rules = posts.filter(post => !currentIds.has(post.id)).flatMap(post => [
    `/posts/${post.id}/ ${postPath(post)} 301`,
    `/posts/${post.id} ${postPath(post)} 301`,
  ]);
  for (const lang of ['ja', 'en'] as const) {
    const count = all.filter(post => post.lang === lang && post.category[0] === bcLog[lang]).length;
    for (let page = 1; page <= Math.ceil(count / PAGE_SIZE); page++) {
      const from = encodeURI(listPath(page, previousBcLog[lang], lang));
      const to = encodeURI(listPath(page, bcLog[lang], lang));
      rules.push(`${from} ${to} 301`, `${from.slice(0, -1)} ${to} 301`);
    }
  }
  return new Response(rules.join('\n') + '\n');
};
