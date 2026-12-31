import { articleSchema, fetchPosts, type Post } from './microcms';

const domain = import.meta.env.MICROCMS_SERVICE_DOMAIN?.trim();
const apiKey = import.meta.env.MICROCMS_API_KEY?.trim();
const endpoint = import.meta.env.MICROCMS_ENDPOINT?.trim() || 'blogs';
export const sampleMode = !domain && !apiKey;

async function loadPosts() {
  if (sampleMode) {
    console.warn('microCMS 未設定のため、サンプル記事でプレビューします (noindex)。');
    const { default: posts } = await import('../../fixtures/posts.json');
    return articleSchema.array().parse(posts);
  }
  return fetchPosts(domain ?? '', apiKey ?? '', endpoint);
}

// Use one snapshot for the index, article pages, search and feeds in each static build.
let snapshot: Promise<Post[]> | undefined;
export function getPosts() {
  if (import.meta.env.DEV && !sampleMode) return loadPosts();
  return snapshot ??= loadPosts();
}

export const title = 'Powdercrawl Blog';
export const description = 'スキーやスノーボードで次に滑る場所を探す人へ。雪のデータの読み方、Powdercrawl の使い方や開発の裏側をお届けします。';
export const postPath = (post: Post) => `/posts/${post.id}/`;

const dateFormat = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tokyo',
});
export const formatDate = (date: string) => dateFormat.format(new Date(date)).replaceAll('/', '.');
