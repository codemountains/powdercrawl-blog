import sanitize from 'sanitize-html';
import type { CustomRecord } from 'pagefind';
import type { Post } from './microcms';

export function searchRecord(post: Post, url: string): CustomRecord {
  const { title, description, category: [category] } = post;
  const text = sanitize(post.content, {
    allowedTags: [],
    allowedAttributes: {},
    // Keep words in adjacent headings, paragraphs and table cells separate.
    textFilter: value => value + ' ',
  });
  return {
    language: post.lang,
    url,
    content: [title, category, description, text].join(' ').normalize('NFKC').trim(),
    meta: { title, category },
    sort: { date: new Date(post.publishedAt).toISOString() },
  };
}

export function prepareArticle(content: string) {
  const headings: { id: string; text: string }[] = [];
  let section = 0;
  const html = sanitize(content, {
    allowedTags: [
      'p', 'br', 'hr', 'h2', 'h3', 'h4', 'a', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
      'ul', 'ol', 'li', 'pre', 'code', 'blockquote', 'img', 'figure', 'figcaption',
      'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col',
    ],
    allowedAttributes: {
      h2: ['id'],
      a: ['href', 'title'],
      img: ['src', 'width', 'height', 'alt', 'loading'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan', 'scope'],
      ol: ['start'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['https'] },
    allowProtocolRelative: false,
    transformTags: {
      h2: (tagName) => ({ tagName, attribs: { id: `section-${++section}` } }),
      img: sanitize.simpleTransform('img', { loading: 'lazy' }),
    },
    exclusiveFilter(frame) {
      if (frame.tag === 'h2' && frame.text.trim()) {
        headings.push({ id: frame.attribs.id!, text: frame.text.trim() });
      }
      return false;
    },
  });
  return { html, headings };
}
