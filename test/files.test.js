import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserEngine } from '../scripts/build-engine.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the browser copy of the code is up to date (run "npm run build" if this fails)', () => {
  assert.equal(fs.readFileSync(path.join(root, 'site/shared/engine.js'), 'utf8'), browserEngine());
});

test('the browser copy plans and logs runs like the server', () => {
  const window = {};
  new Function('window', 'crypto', 'btoa', fs.readFileSync(path.join(root, 'site/shared/engine.js'), 'utf8'))(window, globalThis.crypto, globalThis.btoa);
  const E = window.TouchlineEngine;
  const store = new E.Store('demo', { now: () => Date.parse('2026-12-22T09:00:00Z') });
  assert.equal(E.handle(store, 'PUT', '/api/profile', { goal: '10k', raceDate: '2027-03-14', days: [1, 3, 6], weeklyKm: 15 }).status, 200);
  const r = E.handle(store, 'POST', '/api/runs', { date: '2026-12-22', km: 5, rpe: 5, pain: 'none' });
  assert.equal(r.status, 201);
  assert.match(r.data.change, /stays as planned/);
  assert.equal(E.appState(store).runs.length, 1);
  assert.equal(E.handle(store, 'GET', '/api/nothing', {}), null);
});

test('the app builds its pages without inserting HTML from data', () => {
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(fs.readFileSync(path.join(root, 'site/app/app.js'), 'utf8')));
});
