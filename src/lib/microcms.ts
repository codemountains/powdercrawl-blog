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

export type Post = z.infer<typeof articleSchema>;

export const homepageSchema = z.object({
  featuredPost: articleSchema.pick({ id: true }).nullish(),
});

const responseSchema = z.object({
  contents: articleSchema.array(),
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
  const posts: Post[] = [];
  // ページごとにタイムアウトを設定し、途中で空ページが返った場合も検知する。
  do {
    const response = await client.getList<Post>({
      endpoint,
      queries: { limit: 50, offset: posts.length, orders: '-publishedAt' },
      customRequestInit: { redirect: 'error', signal: AbortSignal.timeout(15_000) },
    }).catch((error: unknown) => {
      if (isMicroCMSRequestError(error) && error.status) {
        throw new Error(`microCMS の記事取得に失敗しました (HTTP ${error.status})`);
      }
      throw error;
    });
    const { contents, totalCount } = responseSchema.parse(response);
    posts.push(...contents);
    if (posts.length >= totalCount) return posts;
    if (!contents.length) throw new Error('microCMS から記事を全件取得できませんでした。');
  } while (true);
}
