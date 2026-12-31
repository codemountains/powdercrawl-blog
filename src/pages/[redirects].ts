import type { APIRoute } from 'astro';
import { getPosts, postPath } from '../lib/posts';

// Astro は _ で始まるソースを除外するため、Cloudflare 用の _redirects を動的ルートで出力する。
export function getStaticPaths() {
  return [{ params: { redirects: '_redirects' } }];
}

export const GET: APIRoute = async () => {
  const posts = (await getPosts()).filter(post => post.lang === 'ja');
  const currentIds = new Set(posts.map(post => post.setId));
  const rules = posts.filter(post => !currentIds.has(post.id)).flatMap(post => [
    `/posts/${post.id}/ ${postPath(post)} 301`,
    `/posts/${post.id} ${postPath(post)} 301`,
  ]);
  return new Response(rules.join('\n') + '\n');
};
