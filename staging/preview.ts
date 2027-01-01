import { getSecret } from 'astro:env/server';
import { fetchDraft, fetchDraftSet } from '../src/lib/microcms';

export async function loadPreview(source: 'blogs' | 'blog-sets', query: URLSearchParams, response: ResponseInit & { headers: Headers }) {
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  response.headers.set('Referrer-Policy', 'no-referrer');
  const domain = getSecret('MICROCMS_SERVICE_DOMAIN') ?? '';
  const apiKey = getSecret('MICROCMS_API_KEY') ?? '';
  if (source === 'blog-sets') {
    return fetchDraftSet(
      domain, getSecret('MICROCMS_SET_PREVIEW_API_KEY') || apiKey,
      import.meta.env.MICROCMS_BLOG_SETS_ENDPOINT?.trim() || 'blog-sets', query,
    );
  }
  const post = await fetchDraft(
    domain, apiKey, import.meta.env.MICROCMS_BLOGS_ENDPOINT?.trim() || 'blogs', query,
  );
  return typeof post === 'number' ? post : { post, bilingual: false, routeId: undefined, invalidRoute: false };
}
