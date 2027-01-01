import { readFile } from 'node:fs/promises';
import { getSecret } from 'astro:env/server';
import { sampleMode } from '../posts';
import { routeIdSchema } from './schema.ts';
import { mapRoute } from './optimize.ts';
import { parseRoute } from './r2.ts';
import { createStorage } from './storage.ts';

let storage: ReturnType<typeof createStorage> | undefined;

async function load(id: string) {
  routeIdSchema.parse(id);
  const source = sampleMode
    ? parseRoute(id, await readFile(`fixtures/routes/${id}.geojson`, 'utf8'))
    : await (storage ??= createStorage(getSecret)).get(id).catch(() => {
        throw new Error(`R2 のルート ${id} を取得・検証できません。ID、データ、読み取り権限を確認してください。`);
      });
  const { camera, stats, bounds, data } = mapRoute(source);
  return { camera, stats, bounds, url: `/routes/${id}.geojson`, json: JSON.stringify(data) };
}

// 日英記事と GeoJSON エンドポイントで同じビルド結果を使う。
const cache = new Map<string, ReturnType<typeof load>>();
export function getRoute(id: string) {
  if (import.meta.env.DEV) return load(id);
  if (!cache.has(id)) cache.set(id, load(id));
  return cache.get(id)!;
}
