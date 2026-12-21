/* The app's JSON API, apart from sign-in and the AI. The server uses it, and so does the demo on
   GitHub Pages, which runs this same code in the browser with a pretend disk. */
import { InputError } from './store.js';
import { readGpx } from './gpx.js';
import { CARE } from './coach.js';

const R = (s) => new RegExp(`^${s.replace(/:date/g, '(\\d{4}-\\d{2}-\\d{2})')}$`);

export function appState(store, extra = {}) {
  store.refresh(extra.today);
  const s = store.settings;
  const key = extra.aiKey ?? s.ai.key;
  return {
    profile: store.profile,
    plan: store.plan,
    runs: store.runs,
    questions: store.questions,
    settings: { ai: { provider: extra.aiProvider ?? s.ai.provider, model: s.ai.model, hasKey: Boolean(key), keyFromServer: Boolean(extra.aiKeyFromServer) } },
    setup: { passwordSet: Boolean(extra.passwordSet), demo: Boolean(extra.demo), care: CARE },
  };
}

/** Runs one API call. Returns { status, data }, or null if no route matches. */
export function handle(store, method, route, body, query) {
  let m;
  const is = (verb, pattern) => method === verb && (m = route.match(R(pattern)));
  const ok = (status = 200, data = {}) => ({ status, data });
  const b = body ?? {};
  const today = store.today(b.today ?? query?.get?.('today'));
  if (is('PUT', '/api/settings')) { store.setSettings(b); return ok(); }
  if (is('PUT', '/api/profile')) { store.setProfile(b, today); return ok(); }
  if (is('POST', '/api/runs')) return ok(201, store.logRun(b, today));
  if (is('DELETE', '/api/runs/:date')) { store.removeRun(m[1]); return ok(); }
  if (is('POST', '/api/skip/:date')) return ok(200, { change: store.skip(m[1], today) });
  if (is('POST', '/api/weeks/:date/days')) return ok(200, { change: store.changeWeek(m[1], b.days, today) });
  if (is('POST', '/api/gpx')) { try { return ok(200, { run: readGpx(b.text) }); } catch (e) { throw new InputError(e.message); } }
  if (is('GET', '/api/backup')) return ok(200, { backup: store.backup() });
  if (is('POST', '/api/restore')) { store.restore(b); return ok(); }
  return null;
}

export { InputError };
