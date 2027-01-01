import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { build } from 'esbuild';
import { cameraSchema, type Camera, type Route } from '../../src/lib/routes/schema.ts';
import { publicRoute } from '../../src/lib/routes/optimize.ts';

function openBrowser(url: string) {
  console.log('プレビューを開いてください。中断するには Ctrl+C\n' + url);
  const [command, ...args] = process.platform === 'darwin' ? ['open', url]
    : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : ['xdg-open', url];
  execFile(command, args, () => { /* 自動起動できない場合は表示したURLから開く。 */ });
}

// 開発サーバーを使わず、メモリー上の地図資産と公開予定の軌跡だけを配信する。
export async function preview(route: Route, importing: boolean, open = openBrowser) {
  const bundle = await build({
    entryPoints: {
      preview: join(import.meta.dirname, 'preview-client.ts'),
      worker: 'maplibre-gl/dist/maplibre-gl-worker.mjs',
    },
    outdir: 'output', write: false, bundle: true, minify: true, format: 'esm', splitting: true,
  });
  const files = new Map<string, [string, string | Uint8Array]>();
  for (const file of bundle.outputFiles) {
    files.set(basename(file.path), [file.path.endsWith('.css') ? 'text/css' : 'text/javascript', file.contents]);
  }
  const { camera, bounds, stats, date } = route.properties;
  files.set('', ['text/html', await readFile(join(import.meta.dirname, 'preview.html'), 'utf8')]);
  files.set('settings.json', ['application/json', JSON.stringify({ camera, bounds, stats, date, importing })]);
  files.set('route.geojson', ['application/geo+json', JSON.stringify(publicRoute(route))]);

  const path = '/' + randomUUID() + '/';
  const result = Promise.withResolvers<Camera | null>();
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    if (req.headers.host !== host || !req.url?.startsWith(path)) return res.writeHead(404).end();
    const key = req.url.slice(path.length);
    const file = files.get(key);
    if (req.method === 'GET' && file) {
      return res.writeHead(200, { 'Content-Type': file[0] + '; charset=utf-8' }).end(file[1]);
    }
    if (req.method !== 'POST' || key !== 'finish' || req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json') return res.writeHead(403).end();
    try {
      let json = '';
      for await (const chunk of req) {
        json += chunk;
        if (json.length > 512) return res.writeHead(413).end();
      }
      const settings = cameraSchema.nullable().parse(JSON.parse(json));
      res.writeHead(204).end();
      result.resolve(settings);
    } catch {
      res.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let host: string;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('プレビューを開始できません。');
    host = '127.0.0.1:' + address.port;
    open('http://' + host + path);
    return await result.promise;
  } finally {
    server.close();
  }
}
