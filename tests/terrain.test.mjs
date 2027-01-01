import assert from 'node:assert/strict';
import test from 'node:test';
import { loadElevation, toTerrainRGB } from '../src/lib/map/terrain.ts';
import { routeStyle } from '../src/lib/map/style.ts';

test('標高を符号付きcmからTerrain-RGBに変換し、欠測・透明画素は海抜0mにする', () => {
  const pixels = new Uint8ClampedArray([
    0x01, 0x86, 0xa6, 255, // 1000.06m
    0xff, 0xfe, 0xd4, 255, // -3m
    0, 0, 0, 255,
    128, 0, 0, 255,
    255, 255, 0, 0,
  ]);
  assert.equal(toTerrainRGB(pixels), true);
  const heights = [];
  for (let i = 0; i < pixels.length; i += 4) {
    heights.push((65536 * pixels[i] + 256 * pixels[i + 1] + pixels[i + 2] - 100000) / 10);
    assert.equal(pixels[i + 3], 255);
  }
  assert.deepEqual(heights, [1000.1, -3, 0, 0, 0]);
  assert.equal(toTerrainRGB(new Uint8ClampedArray([128, 0, 0, 255, 0, 0, 0, 0])), false);
  assert.equal(toTerrainRGB(new Uint8ClampedArray([0, 0, 0, 255])), true);
});

test('地形と陰影は産総研の標準WebPを参照し、配信範囲外を空タイルとして扱う', async t => {
  const style = routeStyle('/routes/example.geojson', 1.3);
  const dem = style.sources[style.terrain.source];
  assert.deepEqual(style.sources.shade, dem);
  assert.equal(style.terrain.exaggeration, 1.3);
  assert.equal(dem.encoding, 'mapbox');
  assert.equal(dem.tileSize, 512);
  assert.equal(dem.maxzoom, 13);
  const url = dem.tiles[0].replace('{z}', 13).replace('{x}', 7231).replace('{y}', 3196);
  const controller = new AbortController();
  let status = 404;
  t.mock.method(globalThis, 'fetch', async (source, { signal }) => {
    assert.equal(source, 'https://gbank.gsj.jp/seamless/elev2/gsidem/13/7231/3196.webp');
    assert.equal(signal, controller.signal);
    return new Response(null, { status });
  });
  assert.equal((await loadElevation({ url }, controller)).data.byteLength, 0);
  status = 204;
  assert.equal((await loadElevation({ url }, controller)).data.byteLength, 0);
  status = 500;
  await assert.rejects(loadElevation({ url }, controller), /DEM 500/);
});
