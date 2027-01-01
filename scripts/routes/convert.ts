import { distance } from '@turf/distance';
import { SaxesParser } from 'saxes';
import { z } from 'zod';
import {
  dateFromId, routeBounds, routeIdSchema, routeSchema, type Position, type Route, type Stats,
} from '../../src/lib/routes/schema.ts';

type TrackPoint = { position: Position; time?: number; meters: number };
const pointPath = 'gpx/trk/trkseg/trkpt';
const timestamp = z.iso.datetime({ offset: true });

function decimal(input: string | undefined, min: number, max: number) {
  const text = input?.trim() ?? '';
  const value = Number(text);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) || !(value >= min && value <= max)) {
    throw new Error('GPX の経度・緯度・標高を確認してください。');
  }
  return value;
}

// trk の直下にある trkseg だけを読む。ウェイポイントや拡張データは取り込まない。
function readGpx(xml: string) {
  const parser = new SaxesParser({ xmlns: true });
  const paths: string[] = [];
  const segments: TrackPoint[][] = [];
  let namespace = '', text = '', meters = 0;
  let metadataTime: number | undefined;
  let point: TrackPoint;
  parser.on('doctype', () => { throw new Error('DOCTYPE を含む GPX は読み込めません。'); });
  parser.on('error', () => { throw new Error('GPX の XML が不正です。'); });
  parser.on('opentag', tag => {
    if (!paths.length) {
      if (tag.local !== 'gpx') throw new Error('GPX ファイルを指定してください。');
      namespace = tag.uri;
    }
    const path = paths.length ? paths.at(-1) + '/' + (tag.uri === namespace ? tag.local : '_') : 'gpx';
    paths.push(path);
    text = '';
    if (path === 'gpx/trk/trkseg') segments.push([]);
    if (path === pointPath) {
      const position: Position = [
        decimal(tag.attributes.lon?.value, -180, 180),
        decimal(tag.attributes.lat?.value, -90, 90),
      ];
      const segment = segments.at(-1)!;
      const prev = segment.at(-1);
      if (prev) meters += distance(prev.position, position, { units: 'meters' });
      point = { position, meters };
      segment.push(point);
    }
  });
  parser.on('text', value => { text += value; });
  parser.on('cdata', value => { text += value; });
  parser.on('closetag', () => {
    const path = paths.pop();
    if (path === pointPath + '/ele') {
      point.position[2] = decimal(text, -500, 9000);
    }
    if (path === pointPath + '/time' || path === 'gpx/metadata/time' || path === 'gpx/time') {
      if (!timestamp.safeParse(text.trim()).success) throw new Error('GPX の時刻が不正です。');
      if (path === pointPath + '/time') point.time = Date.parse(text.trim());
      else metadataTime = Date.parse(text.trim());
    }
    text = '';
  });
  parser.write(xml).close();
  return { segments, meters, metadataTime };
}

export function activityDate(xml: string): string {
  const { segments, metadataTime } = readGpx(xml);
  const time = segments.flat().find(p => p.time !== undefined)?.time ?? metadataTime;
  return time === undefined ? '' : new Date(time + 9 * 3600_000).toISOString().slice(0, 10);
}

function statistics(lines: TrackPoint[][]): Stats {
  const first = lines[0][0].time, last = lines.at(-1)!.at(-1)!.time;
  let distance = 0, ascent = 0, descent = 0;
  let min = Infinity, max = -Infinity, missing = false;
  for (const line of lines) {
    distance += line.at(-1)!.meters - line[0].meters;
    // 標高はそのまま保存し、累積値の計算時だけ5m未満の方向転換をノイズとみなす。
    let extreme = line[0].position[2], direction = 0;
    for (const { position: [, , elevation] } of line) {
      if (elevation === undefined) { missing = true; continue; }
      min = Math.min(min, elevation);
      max = Math.max(max, elevation);
      if (extreme === undefined) continue;
      const change = elevation - extreme;
      if (Math.abs(change) < 5 && Math.sign(change) !== direction) continue;
      if (change > 0) ascent += change;
      if (change < 0) descent -= change;
      direction = Math.sign(change);
      extreme = elevation;
    }
  }
  return {
    distance,
    duration: first === undefined || last === undefined ? null : (last - first) / 1000,
    elevationMin: Number.isFinite(min) ? min : null,
    elevationMax: Number.isFinite(max) ? max : null,
    ascent: missing ? null : ascent,
    descent: missing ? null : descent,
  };
}

type Options = { id: string; trimStart?: number; trimEnd?: number };

export function convertGpx(xml: string, { id, trimStart = 0, trimEnd = 0 }: Options): Route {
  routeIdSchema.parse(id);
  if (![trimStart, trimEnd].every(v => Number.isFinite(v) && v >= 0)) {
    throw new Error('トリミング距離は0以上のメートル数を指定してください。');
  }
  const { segments, meters } = readGpx(xml);
  // 除外する側にはみ出さないよう、指定距離の内側の記録点から始める。
  const lines = segments
    .map(line => line.filter(p => p.meters >= trimStart && p.meters <= meters - trimEnd))
    .filter(line => line.length >= 2 && line.at(-1)!.meters > line[0].meters);
  if (!lines.length) throw new Error('表示できる軌跡がありません。GPX とトリミング距離を確認してください。');
  const start = lines.flat().find(p => p.time !== undefined)?.time;
  const features = lines.map((line, segmentId) => ({
    type: 'Feature',
    properties: {
      segmentId,
      activity: 'unknown',
      elapsedSeconds: line.map(p => p.time === undefined || start === undefined ? null : (p.time - start) / 1000),
    },
    geometry: { type: 'LineString', coordinates: line.map(p => p.position) },
  }));
  return routeSchema.parse({
    type: 'FeatureCollection',
    properties: {
      version: 1, id, source: 'yamap', date: dateFromId(id),
      stats: statistics(lines),
      bounds: routeBounds(features.map(f => f.geometry.coordinates)),
      camera: { pitch: 55, bearing: 0, exaggeration: 1.15 },
    },
    features,
  });
}
