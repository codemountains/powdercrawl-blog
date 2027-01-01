import type { AddProtocolAction } from 'maplibre-gl';

// 産総研の数値タイルは符号付き24ビットのcm。Terrain-RGB は -10,000 m 起点のdm。
// https://tiles.gsj.jp/tiles/elev2/index.html
export function toTerrainRGB(rgba: Uint8ClampedArray) {
  let valid = false;
  for (let i = 0; i < rgba.length; i += 4) {
    const rgb = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    const missing = rgba[i + 3] === 0 || rgb === 0x800000;
    // 海域などの欠測値を海抜0mに置換し、巨大なスパイクを防ぐ。
    const cm = missing ? 0 : rgb >= 0x800000 ? rgb - 0x1000000 : rgb;
    if (!missing) valid = true;
    const encoded = 100000 + Math.round(cm / 10);
    rgba[i] = encoded >> 16;
    rgba[i + 1] = (encoded >> 8) & 255;
    rgba[i + 2] = encoded & 255;
    rgba[i + 3] = 255;
  }
  return valid;
}

export const loadElevation: AddProtocolAction = async ({ url }, { signal }) => {
  const path = url.slice('gsj-dem://'.length);
  const response = await fetch('https://gbank.gsj.jp/seamless/elev2/gsidem/' + path, { signal });
  if (response.status === 404 || response.status === 204) return { data: new ArrayBuffer(0) };
  if (!response.ok) throw new Error('DEM ' + response.status);

  // 色変換を避け、PNG 等への再エンコードも挟まずに MapLibre に渡す。
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  try {
    signal.throwIfAborted();
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(image, 0, 0);
  } finally {
    image.close();
  }
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  if (!toTerrainRGB(pixels.data)) return { data: new ArrayBuffer(0) };
  return { data: await createImageBitmap(pixels) };
};
