import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { S3ServiceException } from '@aws-sdk/client-s3';
import { z } from 'zod';
import { dateFromId, routeIdSchema, routeSchema, type Route } from '../../src/lib/routes/schema.ts';
import { assertNotPublished, createStorage } from '../../src/lib/routes/storage.ts';
import { activityDate, convertGpx } from './convert.ts';
import { preview } from './preview.ts';

const usage = `npm run route -- <command>
  import <file.gpx>       3D表示を確認してR2に登録
  preview <file>          GPXまたは保存用GeoJSONをローカルで確認
  list                    R2にあるルートを一覧表示
  info <id>               統計情報を確認
  download <id>           output/routes/ に保存用GeoJSONを取得
  delete <id>             未使用のルートを削除

GPX用オプション
  --name hakuba           IDの識別名（既定は route）
  --date YYYY-MM-DD       活動日（既定は記録開始日の日本時間）
  --trim-start 300        除外する開始地点からの距離（m）
  --trim-end 200          除外する終了地点までの距離（m）`;

async function ask(message: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(message)).trim();
  } finally {
    rl.close();
  }
}

function copy(id: string) {
  const commands = process.platform === 'darwin' ? [['pbcopy']]
    : process.platform === 'win32' ? [['clip']] : [['wl-copy'], ['xclip', '-selection', 'clipboard']];
  for (const [bin, ...args] of commands) {
    try {
      execFileSync(bin, args, { input: id, stdio: ['pipe', 'ignore', 'ignore'], timeout: 3000 });
      return true;
    } catch { /* クリップボードが使えなくてもIDはターミナルに表示する。 */ }
  }
  return false;
}

function describe({ properties: p, features }: Route) {
  console.log(p.id, p.date);
  console.log('記録点', features.reduce((n, f) => n + f.geometry.coordinates.length, 0));
  console.log('移動距離', (p.stats.distance / 1000).toFixed(2), 'km');
  const { elevationMin, elevationMax, ascent, descent } = p.stats;
  const meters = (n: number | null) => n === null ? '—' : Math.round(n) + ' m';
  console.log('標高', meters(elevationMin), '–', meters(elevationMax));
  console.log('累積上昇', meters(ascent), '累積下降', meters(descent));
}

function trim(value: string | undefined) {
  if (value === undefined) return 0;
  if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
    throw new Error('トリミング距離は0以上の数値をm単位で入力してください。');
  }
  return Number(value);
}

const defaults = { ask, copy, preview, assertNotPublished, createStorage };

export async function run(args: string[], services = defaults) {
  const { positionals, values } = parseArgs({
    args, allowPositionals: true, options: {
      name: { type: 'string' }, date: { type: 'string' }, help: { type: 'boolean', short: 'h' },
      'trim-start': { type: 'string' }, 'trim-end': { type: 'string' },
    },
  });
  const [command, target] = positionals;
  if (values.help || !args.length) return console.log(usage);
  if (positionals.length !== (command === 'list' ? 1 : 2)) throw new Error(usage);

  const geojson = command === 'preview' && /\.geojson$/i.test(target);
  if (command === 'import' || (command === 'preview' && !geojson)) {
    if (!/\.gpx$/i.test(target)) throw new Error('GPX ファイルを指定してください。');
    const xml = await readFile(target, 'utf8');
    const date = values.date ?? activityDate(xml);
    if (!z.iso.date().safeParse(date).success) throw new Error('活動日を --date YYYY-MM-DD で指定してください。');
    const nextId = () => `${date.replaceAll('-', '')}-${values.name ?? 'route'}-${randomBytes(3).toString('hex')}`;
    let id = nextId();
    if (!routeIdSchema.safeParse(id).success) throw new Error('--name は半角英小文字・数字をハイフンで区切り48文字以内にしてください。');
    const route = convertGpx(xml, { id, trimStart: trim(values['trim-start']), trimEnd: trim(values['trim-end']) });
    describe(route);
    const storage = command === 'import' ? services.createStorage() : null;
    const camera = await services.preview(route, command === 'import');
    if (!storage || !camera) return;
    if ((await services.ask('このルートを非公開のR2に保存しますか？ [y/N] ')).toLowerCase() !== 'y') return;
    route.properties.camera = camera;
    // R2 の条件付き作成で衝突した場合だけ別の ID でやり直す。
    for (let attempt = 0; ; attempt++) {
      try {
        await storage.put(routeSchema.parse(route));
        break;
      } catch (error) {
        if (!(error instanceof S3ServiceException) || error.$metadata.httpStatusCode !== 412 || attempt >= 2) throw error;
        do { id = nextId(); } while (id === route.properties.id);
        route.properties.id = id;
      }
    }
    console.log('microCMS のルートマップID', id);
    if (services.copy(id)) console.log('クリップボードにコピーしました。');
    return;
  }

  if (Object.keys(values).length) throw new Error('GPX用のオプションはこの操作には使用できません。');
  if (geojson) {
    const raw = await readFile(target, 'utf8');
    let route: Route;
    try {
      route = routeSchema.parse(JSON.parse(raw));
    } catch {
      // JSON の構文エラーに含まれるファイルの内容は出力しない。
      throw new Error('保存用 GeoJSON の形式を確認してください。');
    }
    describe(route);
    await services.preview(route, false);
    return;
  }
  if (command === 'list') {
    for (const { id, size } of await services.createStorage().list()) {
      console.log(dateFromId(id), id, Math.ceil(size / 1024), 'KB');
    }
    return;
  }
  if (!['info', 'download', 'delete'].includes(command)) throw new Error(usage);
  if (!routeIdSchema.safeParse(target).success) throw new Error('ルートマップIDが不正です。');
  const storage = services.createStorage();
  if (command === 'delete') {
    if (await services.ask(`${target} を削除するには同じIDを入力してください。\n> `) !== target) return;
    await services.assertNotPublished(target);
    await storage.delete(target);
    console.log('削除しました。', target);
    return;
  }
  const route = await storage.get(target);
  if (command === 'info') return describe(route);
  const path = `output/routes/${target}.geojson`;
  await mkdir('output/routes', { recursive: true });
  await writeFile(path, JSON.stringify(route), { flag: 'wx', mode: 0o600 });
  console.log('保存しました。', path);
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  run(process.argv.slice(2)).catch(error => {
    console.error(error instanceof z.ZodError ? 'ルートデータが不正です。' : error.message);
    process.exitCode = 1;
  });
}
