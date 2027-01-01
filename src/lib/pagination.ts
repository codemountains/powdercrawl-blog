import type { Lang } from './microcms';

export const PAGE_SIZE = 12;

// microCMS のカテゴリー名を常に URL の 1 セグメントに収める。
function categorySlug(name: string, lang: Lang) {
  if (lang === 'en' && /^[A-Za-z ]+$/.test(name)) return name.toLowerCase().replaceAll(' ', '-');
  const slug = name.replaceAll(' ', '-');
  return /^[\p{L}\p{M}\p{N}_-]+$/u.test(slug) ? slug : `~${Buffer.from(name).toString('base64url')}`;
}

export function listSlug(page: number, category?: string, lang: Lang = 'ja') {
  const base = category ? `category/${categorySlug(category, lang)}` : '';
  return [lang === 'en' && 'en', base, page > 1 && `page/${page}`].filter(Boolean).join('/');
}

export function listPath(page: number, category?: string, lang: Lang = 'ja') {
  const slug = listSlug(page, category, lang);
  return slug ? `/${slug}/` : '/';
}

export function pageNumbers(current: number, last: number) {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, '…', last];
  if (current >= last - 3) return [1, '…', last - 4, last - 3, last - 2, last - 1, last];
  return [1, '…', current - 1, current, current + 1, '…', last];
}
