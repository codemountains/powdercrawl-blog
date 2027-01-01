import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { activityDate, convertGpx } from '../scripts/routes/convert.ts';
import { publicRoute } from '../src/lib/routes/optimize.ts';
import { routeIdSchema, routeSchema } from '../src/lib/routes/schema.ts';

const id = '20270115-hakuba-a8f32c';
const fixture = file => readFileSync(new URL('../fixtures/routes/' + file, import.meta.url), 'utf8');
const track = (...lines) => '<gpx><trk>' + lines.map(line => '<trkseg>' + line + '</trkseg>').join('') + '</trk></gpx>';
const point = (lon, ele, time) => `<trkpt lat="36" lon="${lon}">` +
  (ele == null ? '' : `<ele>${ele}</ele>`) + (time ? `<time>${time}</time>` : '') + '</trkpt>';
const at = s => '2027-01-14T16:00:' + String(s).padStart(2, '0') + 'Z';

test('サンプルの GPX と保存用 GeoJSON は同じ軌跡と集計値を持つ', () => {
  const route = convertGpx(fixture('sample.gpx'), { id });
  const stored = routeSchema.parse(JSON.parse(fixture(id + '.geojson')));
  assert.ok(Math.abs(route.properties.stats.distance - stored.properties.stats.distance) < 0.001);
  assert.deepEqual(route.features, stored.features);
  assert.equal(route.properties.stats.duration, 1770);
  assert.equal(route.properties.stats.ascent, 1000);
  assert.equal(route.properties.stats.descent, 1019);
});

test('JST の活動日を使い、位置情報以外のメタデータやウェイポイントを取り込まない', () => {
  const xml = `<g:gpx xmlns:g="http://www.topografix.com/GPX/1/1" xmlns:h="urn:test" creator="private">
    <g:metadata><g:time>2027-01-18T01:00:00Z</g:time></g:metadata>
    <g:wpt lat="1" lon="1"><g:name>private</g:name></g:wpt>
    <g:trk><g:trkseg>
      <g:trkpt lat="36.123456789" lon="137">
        <g:ele>801.2</g:ele><g:time>${at(0)}</g:time>
        <g:extensions><h:hr>private</h:hr><h:time>private</h:time></g:extensions>
      </g:trkpt>
      <g:trkpt lat="36.2" lon="137.1"><g:time>2027-01-15T01:00:10.4+09:00</g:time></g:trkpt>
    </g:trkseg></g:trk>
  </g:gpx>`;
  assert.equal(activityDate(xml), '2027-01-15');
  const route = convertGpx(xml, { id });
  assert.deepEqual(route.features[0].geometry.coordinates, [[137, 36.123456789, 801.2], [137.1, 36.2]]);
  assert.deepEqual(route.features[0].properties.elapsedSeconds, [0, 10.4]);
  assert.equal(route.properties.stats.descent, null);
  assert.doesNotMatch(JSON.stringify(route), /private|2027-01-14/);
});

test('標高・時刻の欠損はゼロで補わず、活動日は ID から決定する', () => {
  const xml = track(point(137) + point(137.001));
  assert.equal(activityDate(xml), '');
  assert.equal(activityDate(xml.replace('<gpx>', '<gpx><metadata><time>' + at(3) + '</time></metadata>')), '2027-01-15');
  const route = convertGpx(xml, { id });
  assert.equal(route.properties.date, '2027-01-15');
  assert.deepEqual(route.features[0].properties.elapsedSeconds, [null, null]);
  const { distance, ...stats } = route.properties.stats;
  assert.ok(distance > 89 && distance < 91);
  assert.deepEqual(stats, { elevationMin: null, elevationMax: null, duration: null, ascent: null, descent: null });
});

test('記録中断区間を接続せずに合算し、小さな標高の揺れを除く', () => {
  const xml = track(
    point(137, 905, at(0)) + point(137.001, 915, at(1)) + point(137.002, 912) + point(137.003, 917, at(3)),
    point(140, 1001, at(9)) + point(140.001, 923, at(11)),
  );
  const route = convertGpx(xml, { id });
  const { distance, ascent, descent, duration } = route.properties.stats;
  assert.ok(distance > 359 && distance < 361);
  assert.equal(duration, 11);
  assert.equal(ascent, 12);
  assert.equal(descent, 78);
  assert.deepEqual(route.features.map(f => f.properties.elapsedSeconds), [[0, 1, null, 3], [9, 11]]);
  assert.deepEqual(route.properties.bounds, [137, 36, 140.001, 36]);
  assert.equal(publicRoute(route).features.length, 2);
});

test('指定距離より内側の実測点のみを残し、公開範囲で再集計する', () => {
  const xml = track(Array.from({ length: 6 }, (_, i) => point(137 + i / 1000, 1000 + 10 * i, at(i))).join(''));
  const route = convertGpx(xml, { id, trimStart: 100, trimEnd: 50 });
  assert.deepEqual(route.properties.bounds, [137.002, 36, 137.004, 36]);
  assert.deepEqual(route.features[0].properties.elapsedSeconds, [0, 1, 2]);
  assert.equal(route.properties.stats.duration, 2);
  assert.equal(route.properties.stats.elevationMin, 1020);
  assert.equal(route.properties.stats.elevationMax, 1040);
  assert.equal(route.properties.stats.ascent, 20);
  assert.ok(Math.abs(route.properties.stats.distance - 180) < 1);
  for (const trimStart of [-1, 375, NaN, Infinity]) assert.throws(() => convertGpx(xml, { id, trimStart }));
});

test('公開時にだけ間引き・丸めを適用し、端点と区間を保ち公開項目に絞る', () => {
  const xml = track(point(137.1234567, 2345, at(2)) + point(137.2, 2100, at(4)) + point(137.311111, 2000, at(5)));
  const stored = convertGpx(xml, { id });
  const json = JSON.stringify(stored);
  assert.deepEqual(publicRoute(stored), {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature', properties: { activity: 'unknown' },
      geometry: { type: 'LineString', coordinates: [[137.12346, 36], [137.31111, 36]] },
    }],
  });
  assert.equal(JSON.stringify(stored), json);
});

test('不正な記録や座標の誤りを見逃さない', () => {
  const valid = point(137);
  const invalid = [
    '<gpx>', '<gpx/>', '<!DOCTYPE gpx>' + track(valid + point(138)), track(valid), track(valid + valid),
    track(valid + '<trkpt lat="36"/>'), track(valid + point(181)), track(valid + point('')),
    track(valid + point('0x25')), track(valid + point('NaN')), track(valid + point('1.23foo')),
    track(valid + point(138, 'Infinity')), track(valid + point(138, 99999)),
    track(valid + point(138, 42, '2027-02-30T12:00:00Z')),
    track(point(137, 42, at(10)) + point(138, 32, at(2))),
    track(valid + point(138)).replace('lat="36"', 'lat="-91"'),
  ];
  for (const xml of invalid) assert.throws(() => convertGpx(xml, { id }), xml);
});

test('ルート ID は有効な日付、最大48文字のスラッグ、末尾の小文字16進6桁に限定する', () => {
  assert.ok(routeIdSchema.safeParse('20280229-hakuba-47-1dcfc3').success);
  for (const invalid of [
    '20270229-test-eedaf2', '20270115-a--b-f40db0', '20270115-a-b-65432Z', id + '/..', id + '.geojson',
    '20270115-' + 'a'.repeat(49) + '-000123',
  ]) assert.equal(routeIdSchema.safeParse(invalid).success, false);
});

test('R2 のバージョン違い・余分な情報・位置と時刻の不整合を拒否する', () => {
  const base = convertGpx(track(point(137, 100, at(1)) + point(138, 110, at(2)) + point(139, 120, at(3))), { id });
  for (const change of [
    ({ properties }) => properties.version++,
    ({ properties }) => properties.date = '2027-01-16',
    ({ properties }) => properties.camera.pitch = 90,
    ({ properties }) => properties.bounds[0] = 0,
    ({ features }) => features[0].properties.hr = 150,
    ({ features }) => features[0].properties.elapsedSeconds.pop(),
    ({ features }) => features[0].properties.elapsedSeconds[2] = 0,
    ({ features }) => features[0].geometry.coordinates[0][1] = -91,
  ]) {
    const route = structuredClone(base);
    change(route);
    assert.equal(routeSchema.safeParse(route).success, false);
  }
});
