import { Compass, Layers, LocateFixed, Maximize, Minimize, Minus, Plus, createElement, type IconNode } from 'lucide';
import { FullscreenControl, MercatorCoordinate, NavigationControl, type Map } from 'maplibre-gl';
import { basemaps } from './style';

function icon(node: IconNode) {
  return createElement(node, { width: 20, height: 20, 'aria-hidden': 'true' });
}

function button(label: string, symbol?: IconNode) {
  const button = document.createElement('button');
  button.type = 'button';
  if (symbol) {
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(icon(symbol));
  } else {
    button.textContent = label;
  }
  return button;
}

// MapLibre のズーム制限、コンパスのドラッグ、疑似全画面への切り替えを見出しでも使う。
function mount(map: Map, control: NavigationControl | FullscreenControl, ...icons: IconNode[]) {
  const group = control.onAdd(map);
  group.className = 'route-buttons';
  group.querySelectorAll('.maplibregl-ctrl-icon').forEach((span, i) => span.append(icon(icons[i])));
  map.once('remove', () => control.onRemove());
  return group;
}

function layerMenu(map: Map, en: boolean, signal: AbortSignal) {
  const menu = document.createElement('div');
  menu.className = 'route-layers';
  const toggle = button(en ? 'Map layers' : '地図のレイヤー', Layers);
  const panel = document.createElement('div');
  panel.className = 'route-panel';
  panel.hidden = true;
  toggle.setAttribute('aria-expanded', 'false');
  const pale = button(en ? 'Map' : '地形図');
  const photo = button(en ? 'Aerial' : '航空写真');
  pale.setAttribute('aria-pressed', 'true');
  photo.setAttribute('aria-pressed', 'false');
  const relief = button(en ? '3D terrain' : '3D 地形');
  relief.setAttribute('role', 'switch');
  relief.setAttribute('aria-checked', 'true');
  panel.append(pale, photo, relief);
  menu.append(toggle, panel);

  function show(open: boolean) {
    // 初めて開いたときだけ、表示地点の地理院タイルをサムネイルに使う。
    if (open && !pale.style.backgroundImage) {
      const { x, y } = MercatorCoordinate.fromLngLat(map.getCenter());
      const tile = [14, Math.floor(x * 2 ** 14), Math.floor(y * 2 ** 14)].join('/');
      pale.style.backgroundImage = 'url(' + basemaps.pale.replace('{z}/{x}/{y}', tile) + ')';
      photo.style.backgroundImage = 'url(' + basemaps.photo.replace('{z}/{x}/{y}', tile) + ')';
    }
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
  toggle.onclick = () => show(Boolean(panel.hidden));
  const closeOutside = (e: Event) => {
    if (!panel.hidden && !menu.contains(e.target as Node)) show(false);
  };
  document.addEventListener('pointerdown', closeOutside, { signal });
  document.addEventListener('focusin', closeOutside, { signal });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      show(false);
      toggle.focus({ preventScroll: true });
    }
  }, { signal });
  return { menu, panel, toggle, pale, photo, relief };
}

export function addControls(map: Map, en: boolean, bearing: number) {
  const viewer = map.getContainer().parentElement!;
  const toolbar = document.createElement('div');
  toolbar.className = 'route-controls';
  viewer.querySelector('.route-heading')!.append(toolbar);

  const events = new AbortController();
  const layers = layerMenu(map, en, events.signal);
  const zoom = mount(map, new NavigationControl({ showCompass: false }), Plus, Minus);
  const compass = mount(map, new NavigationControl({ showZoom: false }), Compass);
  const reset = button(en ? 'Reset view' : '初期位置に戻る', LocateFixed);
  reset.hidden = compass.hidden = true;
  const fullscreen = new FullscreenControl({ container: viewer });
  const expand = mount(map, fullscreen, Maximize);
  toolbar.append(compass, reset, layers.menu, expand);

  const desktop = matchMedia('(min-width: 34rem) and (hover: hover) and (pointer: fine)');
  zoom.classList.add('route-zoom');
  function placeZoom() {
    if (desktop.matches) layers.menu.before(zoom);
    else layers.panel.append(zoom);
  }
  placeZoom();
  desktop.addEventListener('change', placeZoom, { signal: events.signal });
  const expandButton = expand.querySelector('button')!;
  function setFullscreen(active: boolean) {
    viewer.classList.toggle('is-fullscreen', active);
    expandButton.replaceChildren(icon(active ? Minimize : Maximize));
    if (active) map.scrollZoom.enable();
    else map.scrollZoom.disable();
    map.resize();
  }
  fullscreen.on('fullscreenstart', () => setFullscreen(true));
  fullscreen.on('fullscreenend', () => setFullscreen(false));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && viewer.classList.contains('maplibregl-pseudo-fullscreen')) {
      expandButton.click();
    }
  }, { signal: events.signal });

  // 初期の標高読み込みや画面サイズ変更ではリセットを出さない。
  map.on('move', event => {
    if (reset.hidden && (event.originalEvent || map.scrollZoom.isActive())) reset.hidden = false;
  });
  map.on('rotateend', () => {
    const angle = map.getBearing();
    compass.hidden = Math.abs(angle) < 0.1 || Math.abs(angle - bearing) < 0.1;
    if (compass.hidden && compass.contains(document.activeElement)) reset.focus({ preventScroll: true });
  });
  map.once('remove', () => {
    events.abort();
    toolbar.remove();
  });
  return { ...layers, reset };
}
