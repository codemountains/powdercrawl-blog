import type { StyleSpecification, RasterDEMSourceSpecification, GeoJSONSourceSpecification } from 'maplibre-gl';

// 産総研シームレス標高タイル v2 が配信する地理院 DEM10B。陰影と地形で解像度を独立させる。
const elevation: RasterDEMSourceSpecification = {
  type: 'raster-dem',
  tiles: ['gsj-dem://{z}/{x}/{y}.webp'],
  tileSize: 512, maxzoom: 13, encoding: 'mapbox',
};
const gsi = 'https://cyberjapandata.gsi.go.jp/xyz/';
export const basemaps = {
  pale: gsi + 'pale/{z}/{x}/{y}.png',
  photo: gsi + 'seamlessphoto/{z}/{x}/{y}.jpg',
};
const line = { 'line-cap': 'round', 'line-join': 'round' } as const;

export function routeStyle(data: GeoJSONSourceSpecification['data'], exaggeration: number): StyleSpecification {
  return {
    version: 8,
    sources: {
      pale: { type: 'raster', tiles: [basemaps.pale], tileSize: 256, minzoom: 9, maxzoom: 18 },
      photo: {
        type: 'raster', tiles: [basemaps.photo], tileSize: 256, minzoom: 9, maxzoom: 18,
        attribution: 'Landsat8 (GSI, TSIC, GEO Grid/AIST), Landsat8 courtesy of the U.S. Geological Survey, GEBCO, GRUS © Axelspace',
      },
      terrain: { ...elevation },
      shade: { ...elevation },
      track: { type: 'geojson', data },
      endpoints: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    terrain: { source: 'terrain', exaggeration },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#e8f5f8' } },
      { id: 'pale', type: 'raster', source: 'pale' },
      { id: 'photo', type: 'raster', source: 'photo', layout: { visibility: 'none' } },
      {
        id: 'shade', type: 'hillshade', source: 'shade',
        paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#244c64' },
      },
      { id: 'outline', type: 'line', source: 'track', layout: line, paint: { 'line-color': '#fff', 'line-width': 7 } },
      { id: 'route', type: 'line', source: 'track', layout: line, paint: { 'line-color': '#096d86', 'line-width': 4 } },
      {
        id: 'endpoints', type: 'circle', source: 'endpoints',
        paint: {
          'circle-color': ['case', ['get', 'start'], '#00815e', '#cf4926'],
          'circle-stroke-color': '#fff', 'circle-stroke-width': 2, 'circle-radius': 6,
        },
      },
    ],
  };
}
