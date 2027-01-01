import { addProtocol, AttributionControl, Map, ScaleControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import type { Camera } from '../routes/schema';
import type { publicRoute } from '../routes/optimize';
import { addControls } from './controls';
import { routeStyle } from './style';
import { loadElevation } from './terrain';

export interface RouteMapOptions {
  data: string | ReturnType<typeof publicRoute>;
  lang: 'ja' | 'en';
  camera: Camera;
  bounds: [number, number, number, number];
}

async function markEndpoints(map: Map) {
  const track = await map.getSource<GeoJSONSource>('track')!.getData();
  if (track.type !== 'FeatureCollection') return;
  const first = track.features[0]?.geometry;
  const last = track.features.at(-1)?.geometry;
  if (first?.type !== 'LineString' || last?.type !== 'LineString') return;
  const points = [first.coordinates[0], last.coordinates.at(-1)!];
  await map.getSource<GeoJSONSource>('endpoints')?.setData({
    type: 'FeatureCollection',
    features: points.map((coordinates, index) => ({
      type: 'Feature', properties: { start: index === 0 }, geometry: { type: 'Point', coordinates },
    })),
  });
}

// ブログとローカルの公開前プレビューで同じスタイル、カメラ、コントロールを使う。
export function createMap(container: HTMLElement, { lang, data, camera, bounds }: RouteMapOptions, workerUrl: string): Map {
  // MapLibre のモジュール Worker を、各ビルドが生成した URL から読み込む。
  setWorkerUrl(workerUrl);
  addProtocol('gsj-dem', loadElevation);
  const en = lang === 'en';
  const attribution = [
    '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">' + (en ? 'GSI Japan' : '国土地理院') + '</a>',
    '<a href="https://gbank.gsj.jp/seamless/elev/" target="_blank">' + (en ? 'Terrain via AIST' : '産総研標高タイルを加工') + '</a>',
  ];
  const framing = { padding: 54, maxZoom: 16, pitch: camera.pitch, bearing: camera.bearing };
  const map = new Map({
    container, bounds, fitBoundsOptions: framing, minZoom: 9, maxZoom: 18, maxPitch: 80,
    style: routeStyle(data, camera.exaggeration),
    renderWorldCopies: false, scrollZoom: false, cooperativeGestures: true,
    attributionControl: false,
    locale: en ? { 'Map.Title': 'Route Map' } : {
      'Map.Title': 'ルートマップ',
      'NavigationControl.ZoomIn': '拡大',
      'NavigationControl.ZoomOut': '縮小',
      'NavigationControl.ResetBearing': 'ドラッグで方角を変更、クリックで北を上にする',
      'FullscreenControl.Enter': '全画面表示',
      'FullscreenControl.Exit': '全画面表示を終了',
      'CooperativeGesturesHandler.MobileHelpText': '地図の移動には指を2本使います',
    },
  });
  container.classList.add('ski-map');
  map.addControl(new ScaleControl({ maxWidth: 72 }), 'bottom-left');
  // 狭い画面では長い航空写真の出典が軌跡を隠さないように地図の直下へ配置する。
  const credits = new AttributionControl({ customAttribution: attribution, compact: false });
  container.after(credits.onAdd(map));
  map.once('remove', () => credits.onRemove());

  const status = document.createElement('div');
  status.className = 'ski-map-status';
  status.setAttribute('role', 'status');
  container.append(status);
  const routeError = () => {
    status.textContent = en ? 'Could not load the route.' : 'ルートを読み込めませんでした。';
  };
  map.once('style.load', () => {
    void markEndpoints(map).catch(routeError);
    const { relief, pale, photo, reset, toggle } = addControls(map, en, camera.bearing);
    relief.onclick = () => setTerrain(!map.getTerrain());
    pale.onclick = () => setPhoto(false);
    photo.onclick = () => setPhoto(true);
    function fitRoute() {
      map.fitBounds(bounds, { ...framing, pitch: map.getTerrain() ? camera.pitch : 0, animate: false });
    }
    // 全画面の切り替えや端末の回転後も、手動で変えた視点は維持する。
    map.on('resize', () => {
      if (reset.hidden && !map.isMoving()) fitRoute();
    });
    reset.onclick = () => {
      setTerrain(!relief.disabled);
      fitRoute();
      if (document.activeElement === reset) toggle.focus({ preventScroll: true });
      reset.hidden = true;
    };
    function setPhoto(show: boolean) {
      photo.setAttribute('aria-pressed', String(show));
      pale.setAttribute('aria-pressed', String(!show));
      map.setLayoutProperty('photo', 'visibility', show ? 'visible' : 'none');
      map.setLayoutProperty('pale', 'visibility', show ? 'none' : 'visible');
      map.setLayoutProperty('shade', 'visibility', !show && !relief.disabled ? 'visible' : 'none');
    }
    function setTerrain(enabled: boolean) {
      if (enabled === Boolean(map.getTerrain())) return;
      relief.setAttribute('aria-checked', String(enabled));
      map.setTerrain(enabled ? { source: 'terrain', exaggeration: camera.exaggeration } : null);
      map.setMaxPitch(enabled ? 80 : 0);
      map.setPitch(enabled ? camera.pitch : 0);
    }

    // 海域の欠測や一時的な1枚の失敗で3Dを無効化しない。表示に使える標高がない場合に2Dに戻す。
    let hasElevation = false;
    map.on('sourcedata', ({ sourceId, tile }) => {
      if (sourceId === 'terrain' && tile?.dem) hasElevation = true;
    });
    function fallback() {
      if (relief.disabled) return;
      relief.disabled = true;
      setTerrain(false);
      map.setLayoutProperty('shade', 'visibility', 'none');
      status.textContent ||= en ? 'Terrain unavailable. Showing 2D.' : '標高を取得できないため2Dで表示しています。';
    }
    map.on('idle', () => {
      if (map.getTerrain() && !hasElevation) fallback();
    });
    map.on('error', event => {
      if (!('sourceId' in event)) return;
      const { sourceId } = event;
      if (sourceId === 'track') routeError();
      if (sourceId === 'pale' || sourceId === 'photo') {
        status.textContent ||= en ? 'Some map tiles could not be loaded.' : '背景地図の一部を読み込めませんでした。';
      }
    });
  });
  return map;
}
