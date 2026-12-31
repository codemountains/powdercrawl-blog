import { getSecret } from 'astro:env/server';
import { blogSetSchema, fetchFeaturedPostId, fetchPosts, homepageSchema, postsFromSets, type Lang, type Post } from './microcms';

const domain = getSecret('MICROCMS_SERVICE_DOMAIN')?.trim();
const apiKey = getSecret('MICROCMS_API_KEY')?.trim();
const endpoint = import.meta.env.MICROCMS_BLOG_SETS_ENDPOINT?.trim() || 'blog-sets';
const homepageEndpoint = import.meta.env.MICROCMS_HOMEPAGE_ENDPOINT?.trim() || 'homepage';
export const sampleMode = !domain && !apiKey;

async function loadPosts() {
  if (sampleMode) {
    console.warn('microCMS 未設定のため、サンプル記事でプレビューします (noindex)。');
    const { default: sets } = await import('../../fixtures/blog-sets.json');
    return postsFromSets(blogSetSchema.array().parse(sets));
  }
  return fetchPosts(domain ?? '', apiKey ?? '', endpoint);
}

async function loadFeaturedPostId() {
  if (sampleMode) {
    const { default: homepage } = await import('../../fixtures/homepage.json');
    return homepageSchema.parse(homepage).featuredPost?.id;
  }
  return fetchFeaturedPostId(domain ?? '', apiKey ?? '', homepageEndpoint);
}

// 一覧、記事詳細、検索、RSS で同じビルド時のデータを使う。
function snapshot<T>(load: () => Promise<T>) {
  let cached: Promise<T> | undefined;
  return () => {
    if (import.meta.env.DEV && !sampleMode) return load();
    return cached ??= load();
  };
}

export const getPosts = snapshot(loadPosts);
export const getListings = snapshot(async () => {
  const [all, featuredId] = await Promise.all([getPosts(), loadFeaturedPostId()]);
  const languages: Lang[] = all.some(post => post.lang === 'en') ? ['ja', 'en'] : ['ja'];
  return languages.map(lang => {
    const posts = all.filter(post => post.lang === lang);
    const featured = posts.find(post => post.setId === featuredId);
    const cards = featured ? posts.filter(post => post !== featured) : posts;
    return { lang, posts, featured, cards };
  });
});

export const title = 'Powdercrawl Blog';
export const description = {
  ja: 'スキーやスノーボードで次に滑る場所を探す人へ。雪のデータの読み方、Powdercrawl の使い方や開発の裏側をお届けします。',
  en: 'Learn how to read snow data and use Powdercrawl to plan your next ski or snowboard trip, and see how we build the tools.',
};
export const homePath = (lang: Lang) => lang === 'en' ? '/en/' : '/';
export const postPath = (post: Post) => `${homePath(post.lang)}posts/${post.setId}/`;

const dateFormat = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tokyo',
});
export const formatDate = (date: string) => dateFormat.format(new Date(date)).replaceAll('/', '.');
