import type { APIRoute, GetStaticPathsOptions, InferGetStaticPropsType } from 'astro';
import { NodeHtmlMarkdown } from 'node-html-markdown';
import { prepareArticle } from '../../lib/article';
import { listPath } from '../../lib/pagination';
import type { Post } from '../../lib/microcms';
import { description, formatDate, getListings, homePath, listPages, postPath, title } from '../../lib/posts';

export async function getStaticPaths(options: GetStaticPathsOptions) {
  const listings = await getListings();
  const articles = listings.flatMap(({ lang, posts, translated }) => posts.map(post => ({
    params: { page: postPath(post).slice(1, -1) },
    props: { lang, post, bilingual: translated.has(post.setId) },
  })));
  return [...listPages(options, listings), ...articles];
}

function plain(text: string) {
  return text.replace(/\s+/g, ' ').replace(/[\\`*_~\[\]<>]/g, '\\$&');
}

const markdown = new NodeHtmlMarkdown({ bulletMarker: '-' });
type Props = InferGetStaticPropsType<typeof getStaticPaths>;

export const GET: APIRoute<Props> = ({ site, props }) => {
  const { lang, bilingual } = props;
  const en = lang === 'en';
  const other = en ? 'ja' : 'en';
  const link = (label: string, path: string) => `[${plain(label)}](${new URL(path, site)})`;
  const summary = (post: Post) =>
    `- ${link(post.title, postPath(post))} — ${formatDate(post.publishedAt)} JST · ${post.category[0]}\n  ${plain(post.description)}`;
  const home = homePath(lang);
  const lines: string[] = [];

  if ('post' in props) {
    const { post } = props;
    lines.push(
      `# ${plain(post.title)}`,
      `${formatDate(post.publishedAt)} JST · ${link(post.category[0], listPath(1, post.category[0], lang))}`,
      link(en ? 'Original article' : '元記事', postPath(post)),
    );
    if (bilingual) lines.push(link(en ? '日本語' : 'English', postPath({ ...post, lang: other })));
    lines.push(plain(post.description), markdown.translate(prepareArticle(post.content).html));
  } else {
    const { page: { currentPage, lastPage, data }, featured, category, categories } = props;
    lines.push(`# ${title}${category ? ' — ' + plain(category) : ''}`, description[lang]);
    if (bilingual) lines.push(link(en ? '日本語' : 'English', homePath(other)));
    if (categories.length) lines.push(categories.map(name => link(name, listPath(1, name, lang))).join(' · '));
    if (featured) lines.push(`## ${en ? 'Featured' : 'おすすめ記事'}`, summary(featured));
    if (!featured && !data.length) lines.push('記事はただいま準備中です。');
    if (data.length) {
      lines.push(`## ${en ? 'Articles' : '記事一覧'} (${currentPage}/${lastPage})`);
      lines.push(data.map(summary).join('\n'));
    }
    if (currentPage > 1) lines.push(link(en ? 'Previous' : '前のページ', listPath(currentPage - 1, category, lang)));
    if (currentPage < lastPage) lines.push(link(en ? 'Next' : '次のページ', listPath(currentPage + 1, category, lang)));
  }
  lines.push(`${link(title, home)} · ${link('RSS', home + 'rss.xml')}`);
  return new Response(lines.join('\n\n') + '\n', { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
