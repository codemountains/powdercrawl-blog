import type { APIRoute } from 'astro';
import { getPosts } from '../../lib/posts';
import { getRoute } from '../../lib/routes/load';

export async function getStaticPaths() {
  const posts = await getPosts();
  const ids = new Set(posts.flatMap(post => post.routeId ? [post.routeId] : []));
  return Array.from(ids, id => ({ params: { id } }));
}

export const GET: APIRoute = async ({ params }) => {
  const { json } = await getRoute(params.id!);
  return new Response(json, { headers: { 'Content-Type': 'application/geo+json; charset=utf-8' } });
};
