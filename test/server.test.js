import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, fakeAi, KEY, OPENAI, GOAL, gpx } from './helpers.js';
import { staticFile, SAFETY } from '../server.mjs';

const at = (iso) => () => Date.parse(iso);
const NOW = at('2026-12-22T09:00:00Z'); // a Tuesday

test('set a goal, log a run with a GPX file, miss one and change a week, all without an AI key', async () => {
  const s = await start({ now: NOW });
  try {
    assert.match((await s.api('POST', '/api/runs', { date: '2026-12-22', km: 5, rpe: 5 })).data.error, /Set your goal first/);
    let r = await s.api('PUT', '/api/profile', { ...GOAL, today: '2026-12-22' });
    assert.equal(r.status, 200);
    assert.equal(r.data.plan.weeks.at(-1).sessions.at(-1).kind, 'race');
    assert.equal(r.data.plan.weeks[0].sessions[0].date, '2026-12-22');
    r = await s.api('POST', '/api/gpx', { text: gpx(5.2, 31) });
    assert.ok(Math.abs(r.data.run.km - 5.2) < 0.05);
    assert.equal((await s.api('POST', '/api/gpx', { text: 'nope' })).data.error, 'That isn\'t a GPX file.');
    r = await s.api('POST', '/api/runs', { date: '2026-12-22', km: r.data.run.km, minutes: r.data.run.minutes, rpe: 9, pain: 'none', today: '2026-12-22' });
    assert.equal(r.status, 201);
    assert.match(r.data.change, /harder than planned, so Thursday is a little shorter/);
    assert.match(r.data.feedback, /5\.2 km at 5:5\d \/km/);
    assert.equal(r.data.runs[0].by, 'touchline');
    assert.match((await s.api('POST', '/api/runs', { date: '2026-12-22', km: 3, rpe: 4 })).data.error, /already logged/);
    assert.match((await s.api('POST', '/api/runs', { date: '2026-12-30', km: 3, rpe: 4 })).data.error, /once you've done it/);
    assert.match((await s.api('POST', '/api/runs', { date: '2026-12-21', km: 3, rpe: 11 })).data.error, /from 1 to 10/);
    r = await s.api('POST', '/api/skip/2026-12-24');
    assert.match(r.data.change, /nothing piles up/);
    r = await s.api('POST', '/api/weeks/2026-12-28/days', { days: [2, 6] });
    assert.match(r.data.change, /long run on Sunday/);
    // Removing a run puts the planned run back.
    r = await s.api('DELETE', '/api/runs/2026-12-22');
    assert.equal(r.data.runs.length, 0);
    assert.equal(r.data.plan.weeks[0].sessions[0].status, 'planned');
    // Without a key the coach says what to do.
    await s.api('POST', '/api/runs', { date: '2026-12-22', km: 5, rpe: 5, pain: 'none' });
    assert.match((await s.api('POST', '/api/runs/2026-12-22/coach')).data.error, /Add an AI key/);
    assert.match((await s.api('POST', '/api/ask', { question: 'How fast should easy runs be?' })).data.error, /Add an AI key/);
  } finally { await s.close(); }
});

test('with a Claude key the coach writes feedback and answers questions, but never about pain', async () => {
  const ai = fakeAi();
  const s = await start({ now: NOW, fetch: ai.fetch, env: { TOUCHLINE_AI_KEY: KEY, TOUCHLINE_AI_BASE: 'http://ai.test' } });
  try {
    await s.api('PUT', '/api/profile', GOAL);
    await s.api('POST', '/api/runs', { date: '2026-12-22', km: 5, minutes: 30, rpe: 5, pain: 'none', note: 'Windy but fine' });
    let r = await s.api('POST', '/api/runs/2026-12-22/coach');
    assert.equal(r.data.runs[0].by, 'ai');
    assert.match(r.data.runs[0].feedback, /steady run/);
    const call = ai.calls[0];
    assert.equal(call.body.model, 'claude-opus-5-5');
    assert.equal(call.body.fallbacks, 'default');
    assert.match(call.body.system, /Don't change the plan/);
    assert.match(call.body.system, /Never give medical advice/);
    assert.match(call.body.messages[0].content, /Windy but fine/);
    assert.match(call.body.messages[0].content, /What the app changed: That felt about right/);
    r = await s.api('POST', '/api/ask', { question: 'How fast should my easy runs be?' });
    assert.equal(r.data.questions[0].by, 'ai');
    assert.match(r.data.questions[0].a, /chat the whole way/);
    // Pain or a worrying question never goes to the AI.
    const before = ai.calls.length;
    r = await s.api('POST', '/api/ask', { question: 'My knee hurts when I run downhill, what should I do?' });
    assert.equal(r.data.questions[0].a, SAFETY);
    await s.api('DELETE', '/api/runs/2026-12-22');
    await s.api('POST', '/api/runs', { date: '2026-12-22', km: 5, rpe: 5, pain: 'pain' });
    r = await s.api('POST', '/api/runs/2026-12-22/coach');
    assert.equal(r.data.runs[0].feedback, SAFETY);
    assert.equal(ai.calls.length, before);
  } finally { await s.close(); }
});

test('OpenAI works too, and bad keys and refusals come back as plain messages', async () => {
  const ai = fakeAi();
  const s = await start({ now: NOW, fetch: ai.fetch, env: { TOUCHLINE_AI_BASE: 'http://ai.test' } });
  try {
    await s.api('PUT', '/api/profile', GOAL);
    assert.match((await s.api('PUT', '/api/settings', { ai: { key: 'not a key' } })).data.error, /look like an API key/);
    await s.api('PUT', '/api/settings', { ai: { provider: 'openai', key: OPENAI } });
    let r = await s.api('POST', '/api/ask', { question: 'Should I stretch?' });
    assert.equal(r.data.questions[0].by, 'ai');
    assert.equal(ai.calls[0].body.model, 'gpt-4.1');
    await s.api('PUT', '/api/settings', { ai: { provider: 'anthropic', key: 'sk-ant-wrong-0123456789abcdef' } });
    r = await s.api('POST', '/api/ask', { question: 'Should I stretch?' });
    assert.match(r.data.error, /invalid x-api-key/);
    assert.equal(fs.statSync(path.join(s.dataDir, 'config.json')).mode & 0o777, 0o600);
    assert.ok(!fs.readFileSync(path.join(s.dataDir, 'touchline.json'), 'utf8').includes('sk-'));
  } finally { await s.close(); }
  const refusing = fakeAi({ stop: 'refusal' });
  const t = await start({ now: NOW, fetch: refusing.fetch, env: { TOUCHLINE_AI_KEY: KEY, TOUCHLINE_AI_BASE: 'http://ai.test' } });
  try {
    await t.api('PUT', '/api/profile', GOAL);
    assert.match((await t.api('POST', '/api/ask', { question: 'Hills?' })).data.error, /couldn't answer that one/);
  } finally { await t.close(); }
});

test('a short week eases the next one when the new week starts', async () => {
  let now = Date.parse('2026-12-22T09:00:00Z');
  const s = await start({ now: () => now });
  try {
    await s.api('PUT', '/api/profile', GOAL);
    await s.api('POST', '/api/runs', { date: '2026-12-22', km: 2, rpe: 5, pain: 'none' });
    let st = (await s.api('GET', '/api/state')).data;
    const planned = st.plan.weeks[1].km;
    now = Date.parse('2026-12-28T09:00:00Z');
    st = (await s.api('GET', '/api/state')).data;
    assert.ok(st.plan.weeks[1].km < planned, `${st.plan.weeks[1].km} < ${planned}`);
  } finally { await s.close(); }
});

test('backups download and restore, with the plan made again from the goal', async () => {
  const s = await start({ now: NOW });
  try {
    await s.api('PUT', '/api/profile', GOAL);
    await s.api('POST', '/api/runs', { date: '2026-12-22', km: 5, rpe: 5, pain: 'none' });
    const backup = (await s.api('GET', '/api/backup.json')).data;
    backup.plan.weeks[3].km = 500; // a tampered plan is ignored
    const t = await start({ now: NOW });
    try {
      assert.equal((await t.api('POST', '/api/restore', { app: 'other' })).status, 400);
      const st = (await t.api('POST', '/api/restore', backup)).data;
      assert.equal(st.runs.length, 1);
      assert.ok(st.plan.weeks[3].km < 100);
      assert.equal(st.plan.weeks[0].sessions[0].status, 'done');
    } finally { await t.close(); }
  } finally { await s.close(); }
});

test('sign-in: open on this computer only, password elsewhere', async () => {
  const s = await start({ now: NOW });
  try {
    assert.equal((await s.api('GET', '/api/state')).status, 200);
    assert.equal((await s.api('GET', '/api/state', undefined, { 'X-Forwarded-For': '203.0.113.5' })).status, 401);
    assert.equal((await s.api('PUT', '/api/profile', GOAL, { 'X-Touchline': '' })).status, 403);
  } finally { await s.close(); }
  const p = await start({ now: NOW, env: { TOUCHLINE_PASSWORD: 'correct horse' } });
  try {
    assert.equal((await p.api('GET', '/api/state')).status, 401);
    assert.equal((await p.api('POST', '/api/login', { password: 'nope' })).status, 401);
    assert.equal((await p.api('POST', '/api/login', { password: 'correct horse' })).status, 200);
    assert.equal((await p.api('GET', '/api/state')).status, 200);
  } finally { await p.close(); }
});

test('pages are served with a strict content policy, and nothing outside the site', async () => {
  const s = await start({ now: NOW });
  try {
    const r = await fetch(`${s.base}/app/`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal((await fetch(`${s.base}/data/config.json`)).status, 404);
    assert.equal(staticFile('/app/../../server.mjs'), null);
  } finally { await s.close(); }
});
