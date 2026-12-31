import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { getPosts, title, description, postPath } from '../lib/posts';

export const GET: APIRoute = async ({ site }) => {
  const posts = await getPosts();
  const response = await rss({
    site: site!,
    title,
    description,
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>ja</language>
      <atom:link href="${new URL('/rss.xml', site)}" rel="self" type="application/rss+xml"/>`,
    items: posts.slice(0, 30).map(post => ({
      title: post.title,
      description: post.description,
      link: postPath(post),
      pubDate: new Date(post.publishedAt),
    })),
  });
  response.headers.set('Content-Type', 'application/rss+xml; charset=utf-8');
  return response;
};
