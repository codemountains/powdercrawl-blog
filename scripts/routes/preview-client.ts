import { createMap } from '../../src/lib/map/create-map';
import '../../src/lib/map/map.css';
import type { Camera, Route } from '../../src/lib/routes/schema';

const save = document.querySelector<HTMLButtonElement>('#save')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const status = document.getElementById('status')!;
const scale = document.querySelector<HTMLInputElement>('#scale')!;
let activeMap: ReturnType<typeof createMap> | undefined;

async function finish(camera: Camera | null) {
  const response = await fetch('./finish', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(camera),
  }).catch(() => null);
  if (!response?.ok) {
    status.textContent = '設定を送信できませんでした。ターミナルを確認してください。';
    return;
  }
  activeMap?.remove();
  document.body.textContent = camera ? 'ターミナルに戻ってアップロードを確認してください。' : 'プレビューを終了しました。';
}

cancel.onclick = () => finish(null);
try {
  const settings: Pick<Route['properties'], 'camera' | 'bounds' | 'date' | 'stats'> & { importing: boolean } =
    await (await fetch('./settings.json')).json();
  const { camera, bounds, stats, date, importing } = settings;
  document.getElementById('summary')!.textContent = [date, '移動距離 ' + (stats.distance / 1000).toFixed(2) + ' km',
    stats.elevationMax != null && '最高標高 ' + Math.round(stats.elevationMax) + ' m',
    stats.descent != null && '累積下降 ' + Math.round(stats.descent) + ' m'].filter(Boolean).join('　');
  save.hidden = !importing;
  if (importing) cancel.textContent = 'キャンセル';

  const map = createMap(document.getElementById('map')!, {
    data: new URL('route.geojson', location.href).href, lang: 'ja', camera, bounds,
  }, new URL('worker.js', location.href).href);
  activeMap = map;
  const current = () => ({
    bearing: Math.round(map.getBearing()), pitch: map.getTerrain() ? Math.round(map.getPitch()) : camera.pitch,
    exaggeration: scale.valueAsNumber,
  });
  function display() {
    const { bearing, pitch, exaggeration } = current();
    document.getElementById('view')!.textContent = '方角 ' + bearing + '°　3D表示時の傾斜 ' + pitch + '°';
    document.getElementById('value')!.textContent = exaggeration.toFixed(2) + ' 倍';
  }
  scale.valueAsNumber = camera.exaggeration;
  scale.disabled = true;
  map.on('moveend', display);
  map.on('terrain', () => { scale.disabled = !map.getTerrain(); });
  map.on('load', () => {
    status.textContent = importing ? '方角・傾斜・地形の強調を保存します。表示範囲は軌跡全体から自動で決まります。' : '';
    save.disabled = false;
    scale.disabled = !map.getTerrain();
    display();
  });
  scale.oninput = () => {
    camera.exaggeration = scale.valueAsNumber;
    map.setTerrain({ source: 'terrain', exaggeration: camera.exaggeration });
    display();
  };
  save.onclick = () => finish(current());
} catch {
  status.textContent = '地図を表示できません。WebGL 対応ブラウザーで開いてください。';
}
