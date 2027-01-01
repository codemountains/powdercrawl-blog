import { createClient, isMicroCMSRequestError } from 'microcms-js-sdk';
import { z } from 'zod';
import { routeIdSchema } from './routes/schema.ts';

export const articleSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  publishedAt: z.iso.datetime({ offset: true }),
  revisedAt: z.iso.datetime({ offset: true }).optional(),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  eyecatch: z.object({
    url: z.union([z.url({ protocol: /^https$/ }), z.string().regex(/^\/images\/[\w-]+\.webp$/)]),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  alt: z.string().nullish(),
  content: z.string().min(1),
});

const englishCategories = new Map([
  ['アップデート情報', 'Updates'],
  ['活用方法', 'Guides'],
  ['開発ノート', 'Dev notes'],
  ['スキーレポート', 'Ski reports'],
] as const);
export const categoryLabels = {
  ja: [...englishCategories.keys()],
  en: [...englishCategories.values()],
};

const referenceSchema = articleSchema.pick({ id: true });
export const blogSetSchema = referenceSchema.extend({
  routeId: z.string().trim().pipe(z.union([routeIdSchema, z.literal('')])).nullish(),
  category: z.tuple([z.enum(categoryLabels.ja)]),
  // 公開終了した参照先は公開 API から取得できない。
  blog_ja: articleSchema.nullish(),
  blog_en: articleSchema.nullish(),
}).refine(set => 'blog_ja' in set || 'blog_en' in set, {
  message: 'blog-sets の参照フィールドがありません。取得先を確認してください。',
}).refine(set => !set.routeId || set.category[0] === 'スキーレポート', {
  message: '滑走ルートIDはスキーレポートだけに指定できます。',
});

export type BlogSet = z.infer<typeof blogSetSchema>;
export type Lang = 'ja' | 'en';
export type Post = z.infer<typeof articleSchema> & {
  setId: string;
  routeId?: string;
  lang: Lang;
  category: [(typeof categoryLabels)[Lang][number]];
};

export function postsFromSets(sets: BlogSet[]): Post[] {
  const posts: Post[] = [];
  const seen = new Set<string>();
  for (const set of sets) {
    const [category] = set.category;
    // blogs.locale は編集用。公開言語はセット内の参照位置で決める。
    for (const lang of ['ja', 'en'] as const) {
      const article = set[`blog_${lang}`];
      if (!article) continue;
      if (seen.has(article.id)) throw new Error(`ブログ記事の参照が重複しています: ${article.id}`);
      seen.add(article.id);
      posts.push({
        ...article, setId: set.id, lang,
        routeId: set.routeId || undefined,
        category: [lang === 'en' ? englishCategories.get(category)! : category],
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

// セットに紐づく前の下書きは記事の locale で表示言語を決める。未入力の項目も許容する。
const draftSchema = referenceSchema.extend({
  locale: z.array(z.enum(['ja_JP', 'en_US'])).max(1).nullish(),
  publishedAt: articleSchema.shape.publishedAt.nullish(),
  title: z.string().trim().nullish(),
  description: z.string().trim().nullish(),
  eyecatch: articleSchema.shape.eyecatch.nullish(),
  alt: articleSchema.shape.alt,
  content: z.string().nullish(),
}).transform(({ locale, title, description, content, ...article }) => {
  const lang: Lang = locale?.[0] === 'en_US' ? 'en' : 'ja';
  return {
    ...article, lang,
    title: title ?? '',
    description: description ?? '',
    content: content ?? '',
  };
});
export type DraftPost = z.infer<typeof draftSchema>;

export async function fetchDraft(
  domain: string, apiKey: string, endpoint: string, query: URLSearchParams,
): Promise<DraftPost | 400 | 404 | 502 | 503> {
  const ids = query.getAll('id');
  const keys = query.getAll('draftKey');
  if (ids.length !== 1 || !articleSchema.shape.id.safeParse(ids[0]).success ||
      keys.length !== 1 || !keys[0].trim()) return 400;

  let client;
  try {
    client = clientFor(domain.trim(), apiKey.trim(), endpoint);
  } catch {
    return 503;
  }

  try {
    const response = await client.getListDetail({
      endpoint, contentId: ids[0],
      queries: { draftKey: keys[0], depth: 0 },
      customRequestInit: { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000) },
    });
    const draft = draftSchema.parse(response);
    return draft.id === ids[0] ? draft : 502;
  } catch (error) {
    // SDK のエラーにはリクエストやレスポンスの詳細が含まれるため、ステータスだけを返す。
    return isMicroCMSRequestError(error) && error.status === 404 ? 404 : 502;
  }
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
