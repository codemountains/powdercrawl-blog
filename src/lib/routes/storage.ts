import {
  DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { fetchPosts } from '../microcms.ts';
import { routeIdSchema, routeSchema, type Route } from './schema.ts';

const prefix = 'v1/';
const key = (id: string) => prefix + routeIdSchema.parse(id) + '.geojson';

export function parseRoute(id: string, body: string): Route {
  try {
    const route = routeSchema.parse(JSON.parse(body));
    if (route.properties.id === id) return route;
  } catch {
    // JSON や Zod の例外に非公開の座標を含めない。
  }
  throw new Error(`ルートの形式または ID が不正です (${id})`);
}

export function createStorage(read: (name: string) => string | undefined = name => process.env[name]) {
  const account = read('R2_ACCOUNT_ID')?.trim();
  const bucket = read('R2_BUCKET_NAME')?.trim();
  const accessKeyId = read('R2_ACCESS_KEY_ID')?.trim();
  const secretAccessKey = read('R2_SECRET_ACCESS_KEY')?.trim();
  if (!account || !/^[a-f0-9]{32}$/.test(account) || !bucket || !/^[a-z0-9-]{3,63}$/.test(bucket)
      || !accessKeyId || !secretAccessKey) {
    throw new Error('R2 の接続設定を確認してください (.env.example 参照)。');
  }
  const client = new S3Client({
    endpoint: `https://${account}.r2.cloudflarestorage.com`,
    region: 'auto', forcePathStyle: true, maxAttempts: 3,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  return {
    async get(id: string) {
      const Key = key(id);
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key }),
        { abortSignal: AbortSignal.timeout(30_000) });
      if (!result.Body) throw new Error(`ルートを取得できません (${id})`);
      return parseRoute(id, await result.Body.transformToString());
    },
    async put(route: Route) {
      const data = routeSchema.parse(route);
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: key(data.properties.id), IfNoneMatch: '*',
        ContentType: 'application/geo+json', Body: JSON.stringify(data),
      }));
    },
    async list() {
      const items: { id: string; size: number }[] = [];
      let token: string | undefined;
      do {
        const page = await client.send(new ListObjectsV2Command({
          Bucket: bucket, Prefix: prefix, ContinuationToken: token,
        }));
        for (const { Key, Size } of page.Contents ?? []) {
          if (!Key?.startsWith(prefix) || !Key.endsWith('.geojson')) continue;
          const id = routeIdSchema.safeParse(Key.slice(prefix.length, -'.geojson'.length));
          if (id.success) items.push({ id: id.data, size: Size ?? 0 });
        }
        token = page.NextContinuationToken;
      } while (token);
      return items;
    },
    async delete(id: string) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(id) }));
    },
  };
}

// CMS の公開設定と、最後にデプロイされたブログの両方を確認する。
export async function assertNotPublished(id: string) {
  routeIdSchema.parse(id);
  const { MICROCMS_SERVICE_DOMAIN, MICROCMS_API_KEY, MICROCMS_BLOG_SETS_ENDPOINT } = process.env;
  if (!MICROCMS_SERVICE_DOMAIN || !MICROCMS_API_KEY) {
    throw new Error('削除前の公開確認には microCMS の接続設定が必要です。');
  }
  const posts = await fetchPosts(MICROCMS_SERVICE_DOMAIN, MICROCMS_API_KEY, MICROCMS_BLOG_SETS_ENDPOINT || 'blog-sets');
  if (posts.some(post => post.routeId === id)) throw new Error('公開記事が参照しているため削除できません。');
  const live = await fetch(`https://blog.powdercrawl.com/routes/${id}.geojson`, {
    method: 'HEAD', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000),
  });
  if (live.status !== 404) throw new Error('本番で非公開になったことを確認できないため削除できません。');
}
