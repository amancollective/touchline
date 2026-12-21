import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';

export const KEY = 'sk-ant-test-0123456789abcdef';
export const OPENAI = 'sk-openai-test-0123456789abcdef';
export const GOAL = { goal: 'half', raceDate: '2027-03-21', days: [1, 3, 5], longDay: 5, weeklyKm: 20, longestKm: 10 };
const ANSWERS = { feedback: { feedback: 'Good, steady run. Keep the first kilometre easy next time.' }, answer: { answer: 'Easy runs should feel like you could chat the whole way.' } };

/** A GPX file of a run straight north, about km long, one point every 30 seconds. */
export function gpx(km = 10, minutes = 50) {
  const n = 100, t0 = Date.parse('2026-12-22T07:30:00Z');
  let pts = '';
  for (let i = 0; i <= n; i++) pts += `<trkpt lat="${(51.5 + (i * km) / n / 111.195).toFixed(7)}" lon="-0.1200000"><ele>12</ele><time>${new Date(t0 + i * (minutes * 60000) / n).toISOString()}</time></trkpt>`;
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="test"><trk><name>Run</name><trkseg>${pts}</trkseg></trk></gpx>`;
}

/** Pretend Claude and OpenAI services. */
export function fakeAi({ stop = 'end_turn' } = {}) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const reply = (st, b) => ({ ok: st < 400, status: st, json: async () => b });
    const body = JSON.parse(opts.body);
    const schema = u.pathname === '/v1/messages' ? body.output_config.format.schema : body.response_format.json_schema.schema;
    const answer = ANSWERS[Object.keys(ANSWERS).find((k) => schema.properties[k])];
    calls.push({ path: u.pathname, headers: opts.headers, body });
    if (u.pathname === '/v1/messages') {
      if (opts.headers['x-api-key'] !== KEY) return reply(401, { error: { message: 'invalid x-api-key' } });
      return reply(200, { stop_reason: stop, content: stop === 'refusal' ? [] : [{ type: 'text', text: JSON.stringify(answer) }] });
    }
    if (opts.headers.Authorization !== `Bearer ${OPENAI}`) return reply(401, { error: { message: 'Incorrect API key provided' } });
    return reply(200, { choices: [{ message: { content: JSON.stringify(answer) } }] });
  };
  return { fetch, calls };
}

export async function start({ env = {}, fetch, now, dataDir } = {}) {
  dataDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'touchline-'));
  const server = createServer({ env, dataDir, log: () => {}, fetch, now });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function api(method, url, body, headers = {}) {
    const res = await globalThis.fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'X-Touchline': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
  const close = (keep) => new Promise((r) => { server.close(r); server.closeAllConnections(); if (!keep) fs.rmSync(dataDir, { recursive: true, force: true }); });
  return { server, base, api, dataDir, close };
}
