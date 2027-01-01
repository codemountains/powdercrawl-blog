import { z } from 'zod';

export const routeIdSchema = z.string().max(64)
  .regex(/^\d{8}-[a-z0-9]+(?:-[a-z0-9]+)*-[a-f0-9]{6}$/)
  .refine(id => z.iso.date().safeParse(dateFromId(id)).success);

export function dateFromId(id: string) {
  return `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`;
}

const longitude = z.number().min(-180).max(180);
const latitude = z.number().min(-90).max(90);
const elevation = z.number().min(-500).max(9000);
const position = z.union([
  z.tuple([longitude, latitude, elevation]),
  z.tuple([longitude, latitude]),
]);
export type Position = z.infer<typeof position>;

export function routeBounds(lines: Position[][]): [number, number, number, number] {
  let west = 180, south = 90, east = -180, north = -90;
  for (const line of lines) {
    for (const [lon, lat] of line) {
      west = Math.min(west, lon);
      south = Math.min(south, lat);
      east = Math.max(east, lon);
      north = Math.max(north, lat);
    }
  }
  return [west, south, east, north];
}

export const cameraSchema = z.strictObject({
  pitch: z.number().min(0).max(80),
  bearing: z.number().min(-180).max(180),
  exaggeration: z.number().min(0.1).max(3),
});
export type Camera = z.infer<typeof cameraSchema>;

const statsSchema = z.strictObject({
  distance: z.number().positive(),
  duration: z.number().nonnegative().nullable(),
  elevationMin: elevation.nullable(),
  elevationMax: elevation.nullable(),
  ascent: z.number().nonnegative().nullable(),
  descent: z.number().nonnegative().nullable(),
}).refine(s => s.elevationMin === null || s.elevationMax === null || s.elevationMin <= s.elevationMax);
export type Stats = z.infer<typeof statsSchema>;

const segment = z.strictObject({
  type: z.literal('Feature'),
  properties: z.strictObject({
    segmentId: z.int().nonnegative(),
    activity: z.literal('unknown'),
    elapsedSeconds: z.array(z.number().nonnegative().nullable()),
  }),
  geometry: z.strictObject({
    type: z.literal('LineString'),
    coordinates: z.array(position).min(2),
  }),
});

// R2 専用。位置と時刻の対応を保ち、公開範囲外の座標を含む bounds も拒否する。
export const routeSchema = z.strictObject({
  type: z.literal('FeatureCollection'),
  properties: z.strictObject({
    version: z.literal(1),
    id: routeIdSchema,
    date: z.iso.date(),
    source: z.literal('yamap'),
    stats: statsSchema,
    camera: cameraSchema,
    bounds: z.tuple([longitude, latitude, longitude, latitude]),
  }),
  features: z.array(segment).min(1),
}).refine(({ properties, features }) => {
  if (properties.date !== dateFromId(properties.id)) return false;
  const bounds = routeBounds(features.map(f => f.geometry.coordinates));
  if (!bounds.every((v, i) => v === properties.bounds[i])) return false;
  let last = 0;
  return features.every(({ properties: p, geometry }, i) => {
    if (p.segmentId !== i || p.elapsedSeconds.length !== geometry.coordinates.length) return false;
    for (const t of p.elapsedSeconds) {
      if (t !== null) {
        if (t < last) return false;
        last = t;
      }
    }
    return true;
  });
}, 'ルートの日付・範囲・区間または経過時間が一致しません。');

export type Route = z.infer<typeof routeSchema>;
