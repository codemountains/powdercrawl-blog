import { addProtocol, FullscreenControl, Map, NavigationControl, ScaleControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import type { Camera } from '../routes/schema';
import { routeStyle } from './style';
import { loadElevation } from './terrain';

export interface RouteMapOptions {
  url: string;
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
export function createMap(container: HTMLElement, { lang, url, camera, bounds }: RouteMapOptions, workerUrl: string): Map {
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
    style: routeStyle(url, camera.exaggeration),
    renderWorldCopies: false, scrollZoom: false, cooperativeGestures: true,
    attributionControl: { customAttribution: attribution },
    locale: en ? { 'Map.Title': 'Ski route' } : {
      'Map.Title': '滑走ルート',
      'NavigationControl.ZoomIn': '拡大',
      'NavigationControl.ZoomOut': '縮小',
      'NavigationControl.ResetBearing': 'ドラッグで方角と傾斜を変更、クリックで北を上にする',
      'FullscreenControl.Enter': '全画面表示',
      'FullscreenControl.Exit': '全画面表示を終了',
      'CooperativeGesturesHandler.MobileHelpText': '地図の移動には指を2本使います',
      'AttributionControl.ToggleAttribution': '地図の出典を表示',
    },
  });
  container.classList.add('ski-map');
  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new FullscreenControl(), 'top-right');
  map.addControl(new ScaleControl({ maxWidth: 72 }), 'bottom-left');

  const status = document.createElement('div');
  status.className = 'ski-map-status';
  status.setAttribute('role', 'status');
  container.append(status);
  const routeError = () => {
    status.textContent = en ? 'Could not load the route.' : 'ルートを読み込めませんでした。';
  };
  map.once('style.load', () => {
    void markEndpoints(map).catch(routeError);
    const controls = document.createElement('div');
    controls.className = 'maplibregl-ctrl ski-map-controls';
    map.addControl({ onAdd: () => controls, onRemove: () => controls.remove() }, 'top-left');
    function button(label: string, onClick: () => void) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', onClick);
      return button;
    }
    const relief = button('3D', () => setTerrain(true));
    const flat = button('2D', () => setTerrain(false));
    const pale = button(en ? 'Map' : '地形図', () => setPhoto(false));
    const photo = button(en ? 'Aerial' : '航空写真', () => setPhoto(true));
    const reset = button(en ? 'Reset view' : '初期位置に戻る', () => {
      setTerrain(!relief.disabled);
      map.fitBounds(bounds, { ...framing, pitch: relief.disabled ? 0 : camera.pitch, animate: false });
    });
    for (const group of [[relief, flat], [pale, photo], [reset]]) {
      const row = document.createElement('div');
      row.append(...group);
      controls.append(row);
    }
    function pressed(first: HTMLButtonElement, second: HTMLButtonElement, active: boolean) {
      first.setAttribute('aria-pressed', String(active));
      second.setAttribute('aria-pressed', String(!active));
    }
    pressed(relief, flat, true);
    pressed(pale, photo, true);
    function setPhoto(show: boolean) {
      pressed(photo, pale, show);
      map.setLayoutProperty('photo', 'visibility', show ? 'visible' : 'none');
      map.setLayoutProperty('pale', 'visibility', show ? 'none' : 'visible');
      map.setLayoutProperty('shade', 'visibility', !show && !relief.disabled ? 'visible' : 'none');
    }
    function setTerrain(enabled: boolean) {
      if (enabled === Boolean(map.getTerrain())) return;
      pressed(relief, flat, enabled);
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
    map.once('idle', () => {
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
