import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readGpx, haversine } from '../src/gpx.js';
import { gpx } from './helpers.js';

test('a GPX run gives its distance, moving time and start', () => {
  const r = readGpx(gpx(10, 50));
  assert.ok(Math.abs(r.km - 10) < 0.05, `km ${r.km}`);
  assert.equal(r.minutes, 50);
  assert.equal(r.start, '2026-12-22T07:30:00.000Z');
});

test('pauses and lost signal are left out, and other layouts are read', () => {
  const t = (s) => new Date(Date.parse('2026-12-22T07:00:00Z') + s * 1000).toISOString();
  const text = `<gpx><trk><trkseg>
    <trkpt lat='51.5' lon='-0.12'><time>${t(0)}</time></trkpt>
    <trkpt lat='51.5045' lon='-0.12'><time>${t(30)}</time></trkpt>
    <trkpt lat='51.5090' lon='-0.12'><time>${t(600)}</time></trkpt>
    <trkpt lat='51.7' lon='-0.12'><time>${t(630)}</time></trkpt>
    <gpxtpx:trkpt lat="51.7045" lon="-0.12"><time>${t(660)}</time></gpxtpx:trkpt>
  </trkseg></trk></gpx>`;
  const r = readGpx(text);
  assert.ok(Math.abs(r.km - 1.5) < 0.05, `km ${r.km}`);
  assert.equal(r.minutes, 1); // the 9-minute pause and the jump are left out
});

test('files that aren\'t runs are refused in plain words', () => {
  assert.throws(() => readGpx('hello'), /isn't a GPX file/);
  assert.throws(() => readGpx('<gpx><trk></trk></gpx>'), /no track/);
  assert.ok(Math.abs(haversine({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 111.195) < 0.01);
});
