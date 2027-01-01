import { AwsClient } from 'aws4fetch';
import { mapRoute } from './optimize.ts';
import { parseRoute, r2Config, routeKey } from './r2.ts';

// 下書きで参照したオブジェクトだけをリクエストごとに読み、署名は Worker 内で完結させる。
export async function getPreviewRoute(id: string, read: (name: string) => string | undefined) {
  try {
    const key = routeKey(id);
    const { endpoint, bucket, credentials } = r2Config(read);
    const client = new AwsClient({ ...credentials, service: 's3', region: 'auto', retries: 0 });
    const response = await client.fetch(`${endpoint}/${bucket}/${key}`, {
      method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error();
    return mapRoute(parseRoute(id, await response.text()));
  } catch {
    // R2 の応答、署名、未公開の ID を返さない。
    throw new Error('プレビュー用のルートマップを取得できません。');
  }
}
