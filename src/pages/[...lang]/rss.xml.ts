import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { getListings, title, description, postPath, homePath } from '../../lib/posts';
import type { Lang, Post } from '../../lib/microcms';

export async function getStaticPaths() {
  return (await getListings()).map(({ lang, posts }) => ({
    params: { lang: lang === 'en' ? lang : undefined },
    props: { lang, posts: posts.slice(0, 30) },
  }));
}

export const GET: APIRoute<{ lang: Lang; posts: Post[] }> = async ({ site, props }) => {
  const { lang, posts } = props;
  const home = new URL(homePath(lang), site);
  const response = await rss({
    site: home,
    title,
    description: description[lang],
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>${lang}</language>
      <atom:link href="${new URL('rss.xml', home)}" rel="self" type="application/rss+xml"/>`,
    items: posts.map(post => ({
      title: post.title,
      description: post.description,
      link: postPath(post),
      pubDate: new Date(post.publishedAt),
    })),
  });
  response.headers.set('Content-Type', 'application/rss+xml; charset=utf-8');
  return response;
};
