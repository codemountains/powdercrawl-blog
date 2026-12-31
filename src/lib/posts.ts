import { articleSchema, fetchFeaturedPostId, fetchPosts, homepageSchema, type Post } from './microcms';

const domain = import.meta.env.MICROCMS_SERVICE_DOMAIN?.trim();
const apiKey = import.meta.env.MICROCMS_API_KEY?.trim();
const endpoint = import.meta.env.MICROCMS_ENDPOINT?.trim() || 'blogs';
const homepageEndpoint = import.meta.env.MICROCMS_HOMEPAGE_ENDPOINT?.trim() || 'homepage';
export const sampleMode = !domain && !apiKey;

async function loadPosts() {
  if (sampleMode) {
    console.warn('microCMS 未設定のため、サンプル記事でプレビューします (noindex)。');
    const { default: posts } = await import('../../fixtures/posts.json');
    return articleSchema.array().parse(posts);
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
export const getPostListing = snapshot(async () => {
  const [posts, featuredId] = await Promise.all([getPosts(), loadFeaturedPostId()]);
  const featured = posts.find(post => post.id === featuredId);
  const cards = featured ? posts.filter(post => post.id !== featured.id) : posts;
  return { posts, featured, cards };
});

export const title = 'Powdercrawl Blog';
export const description = 'スキーやスノーボードで次に滑る場所を探す人へ。雪のデータの読み方、Powdercrawl の使い方や開発の裏側をお届けします。';
export const postPath = (post: Post) => `/posts/${post.id}/`;

const dateFormat = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tokyo',
});
export const formatDate = (date: string) => dateFormat.format(new Date(date)).replaceAll('/', '.');
