import { routeIdSchema, routeSchema, type Route } from './schema.ts';

// CLI、静的ビルド、プレビューで保存先と検証を共有し、Worker には AWS SDK を含めない。
export const routePrefix = 'v1/';
export const routeKey = (id: string) => routePrefix + routeIdSchema.parse(id) + '.geojson';

export function parseRoute(id: string, body: string): Route {
  try {
    const route = routeSchema.parse(JSON.parse(body));
    if (route.properties.id === id) return route;
  } catch {
    // JSON や Zod の例外に非公開の座標を含めない。
  }
  throw new Error(`ルートの形式または ID が不正です (${id})`);
}

export function r2Config(read: (name: string) => string | undefined) {
  const account = read('R2_ACCOUNT_ID')?.trim();
  const bucket = read('R2_BUCKET_NAME')?.trim();
  const accessKeyId = read('R2_ACCESS_KEY_ID')?.trim();
  const secretAccessKey = read('R2_SECRET_ACCESS_KEY')?.trim();
  if (!account || !/^[a-f0-9]{32}$/.test(account) || !bucket || !/^[a-z0-9-]{3,63}$/.test(bucket)
      || !accessKeyId || !secretAccessKey) {
    throw new Error('R2 の接続設定を確認してください (.env.example 参照)。');
  }
  return {
    endpoint: `https://${account}.r2.cloudflarestorage.com`,
    bucket, credentials: { accessKeyId, secretAccessKey },
  };
}
