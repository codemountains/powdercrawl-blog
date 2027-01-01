import { simplify } from '@turf/simplify';
import { routeBounds, type Route } from './schema.ts';

// 公開用には区間別の平面座標と種別のみを新しく組み立てる。
// 小数点以下5桁は約1m、間引きの許容差は日本国内で約2m。
export function publicRoute(route: Route) {
  return {
    type: 'FeatureCollection' as const,
    features: route.features.map(({ geometry, properties }) => {
      const coordinates = geometry.coordinates.map(([lon, lat]): [number, number] => [
        Number(lon.toFixed(5)), Number(lat.toFixed(5)),
      ]);
      return {
        type: 'Feature' as const,
        properties: { activity: properties.activity },
        geometry: simplify({ type: 'LineString' as const, coordinates }, {
          tolerance: 0.00002, highQuality: true, mutate: true,
        }),
      };
    }),
  };
}

export function mapRoute(source: Route) {
  const { camera, stats } = source.properties;
  const data = publicRoute(source);
  // 表示範囲も公開用の座標から算出し、元の精度や時刻を HTML に渡さない。
  const bounds = routeBounds(data.features.map(f => f.geometry.coordinates));
  return { camera, stats, bounds, data };
}
