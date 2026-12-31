import { createClient, isMicroCMSRequestError } from 'microcms-js-sdk';
import { z } from 'zod';

export const articleSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  publishedAt: z.iso.datetime({ offset: true }),
  revisedAt: z.iso.datetime({ offset: true }).optional(),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  category: z.tuple([z.string().trim().min(1)]),
  eyecatch: z.object({
    url: z.union([z.url({ protocol: /^https$/ }), z.string().regex(/^\/images\/[\w-]+\.webp$/)]),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  alt: z.string().nullish(),
  content: z.string().min(1),
});

const referenceSchema = articleSchema.pick({ id: true });
export const blogSetSchema = referenceSchema.extend({
  // 公開終了した参照先は公開 API から取得できない。
  blog_ja: articleSchema.nullish(),
  blog_en: articleSchema.nullish(),
}).refine(set => 'blog_ja' in set || 'blog_en' in set, {
  message: 'blog-sets の参照フィールドがありません。取得先を確認してください。',
});

export type BlogSet = z.infer<typeof blogSetSchema>;
export type Lang = 'ja' | 'en';
export type Post = z.infer<typeof articleSchema> & { setId: string; lang: Lang };

const englishCategories = new Map([
  ['使い方', 'Guides'],
  ['雪の知識', 'Snow science'],
  ['開発ノート', 'Dev notes'],
]);

export function postsFromSets(sets: BlogSet[]): Post[] {
  const posts: Post[] = [];
  const seen = new Set<string>();
  for (const set of sets) {
    // blogs.locale は編集用。公開言語はセット内の参照位置で決める。
    for (const lang of ['ja', 'en'] as const) {
      const article = set[`blog_${lang}`];
      if (!article) continue;
      if (seen.has(article.id)) throw new Error(`ブログ記事の参照が重複しています: ${article.id}`);
      seen.add(article.id);
      const category = article.category[0];
      posts.push({
        ...article, setId: set.id, lang,
        category: [lang === 'en' ? englishCategories.get(category) ?? category : category],
      });
    }
  }
  return posts.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

export const homepageSchema = z.object({
  featuredPost: referenceSchema.nullish(),
});

const responseSchema = z.object({
  contents: blogSetSchema.array(),
  totalCount: z.number().int().nonnegative(),
});

function clientFor(domain: string, apiKey: string, endpoint: string) {
  if (!/^[a-z0-9-]+$/.test(domain) || !apiKey || !/^[a-z0-9_-]{3,32}$/.test(endpoint)) {
    throw new Error('microCMS のサービス ID、API キー、エンドポイントを確認してください。');
  }
  return createClient({ serviceDomain: domain, apiKey });
}

export async function fetchFeaturedPostId(domain: string, apiKey: string, endpoint: string) {
  const client = clientFor(domain, apiKey, endpoint);
  try {
    const response = await client.getObject({
      endpoint,
      queries: { fields: 'featuredPost', depth: 0 },
      customRequestInit: { redirect: 'error', signal: AbortSignal.timeout(15_000) },
    });
    return homepageSchema.parse(response).featuredPost?.id;
  } catch (error) {
    if (isMicroCMSRequestError(error) && error.status) {
      // トップページの設定がまだ公開されていない場合は一覧のみ表示する。
      if (error.status === 404) return undefined;
      throw new Error(`microCMS のトップページ設定の取得に失敗しました (HTTP ${error.status})`);
    }
    throw error;
  }
}

export async function fetchPosts(domain: string, apiKey: string, endpoint: string) {
  const client = clientFor(domain, apiKey, endpoint);
  const sets: BlogSet[] = [];
  // ページごとにタイムアウトを設定し、途中で空ページが返った場合も検知する。
  do {
    const response = await client.getList<BlogSet>({
      endpoint,
      queries: { depth: 1, limit: 50, offset: sets.length, orders: '-publishedAt' },
      customRequestInit: { redirect: 'error', signal: AbortSignal.timeout(15_000) },
    }).catch((error: unknown) => {
      if (isMicroCMSRequestError(error) && error.status) {
        throw new Error(`microCMS の記事取得に失敗しました (HTTP ${error.status})`);
      }
      throw error;
    });
    const { contents, totalCount } = responseSchema.parse(response);
    sets.push(...contents);
    if (sets.length >= totalCount) return postsFromSets(sets);
    if (!contents.length) throw new Error('microCMS からブログセットを全件取得できませんでした。');
  } while (true);
}
