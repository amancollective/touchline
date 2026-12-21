// Made from src/ by scripts/build-engine.mjs. Don't edit this copy; run "npm run build".
(function () {
'use strict';
var disk = new Map();
var nodeFs = {
  mkdirSync: function () {},
  writeFileSync: function (f, data) { disk.set(f, data); },
  renameSync: function (a, b) { disk.set(b, disk.get(a)); disk.delete(a); },
  readFileSync: function (f) { if (!disk.has(f)) { var e = new Error('missing'); e.code = 'ENOENT'; throw e; } return disk.get(f); },
  rmSync: function (f) { disk.delete(f); },
};
var nodePath = {
  join: function () { return Array.prototype.slice.call(arguments).join('/'); },
  basename: function (p) { return String(p).split(/[\\/]/).pop(); },
  extname: function (p) { var b = nodePath.basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; },
};
var nodeCrypto = {
  randomBytes: function (n) {
    var a = crypto.getRandomValues(new Uint8Array(n));
    return { toString: function (enc) {
      if (enc === 'hex') return Array.from(a, function (x) { return x.toString(16).padStart(2, '0'); }).join('');
      return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } };
  },
};
var process = { pid: 1 };
var mods = {};
mods.plan = (function () {
// Builds a running plan from your goal and the days you have, and changes it as you go: after each
// run, when you miss one, and when your week changes. Everything here is plain rules, so the plan
// works without any AI. The rules keep it safe: weekly distance grows by at most a tenth, every
// fourth week is lighter, the long run grows slowly, and pain always means rest.

const GOALS = {
  '5k': { name: '5K', km: 5, peak: 32, longCap: 12, taper: [0.6] },
  '10k': { name: '10K', km: 10, peak: 42, longCap: 16, taper: [0.6] },
  half: { name: 'Half marathon', km: 21.1, peak: 52, longCap: 21, taper: [0.7, 0.5] },
  marathon: { name: 'Marathon', km: 42.2, peak: 70, longCap: 32, taper: [0.75, 0.6, 0.45] },
  fitness: { name: 'Run regularly', km: 0, peak: 25, longCap: 12, taper: [] },
};
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KINDS = {
  easy: { name: 'Easy run', rpe: [3, 4], how: 'Easy pace: you could talk in full sentences.' },
  long: { name: 'Long run', rpe: [3, 5], how: 'Steady and relaxed. Slower than you think, all the way.' },
  strides: { name: 'Easy run with strides', rpe: [3, 5], how: 'Easy pace, then 6 × 20 seconds quick but relaxed, walking back between them.' },
  tempo: { name: 'Tempo run', rpe: [6, 7], how: 'Warm up easy, run the middle part comfortably hard (a few words at a time), cool down easy.' },
  intervals: { name: 'Intervals', rpe: [7, 8], how: 'Warm up easy, then fast repeats with easy jogging between, then cool down.' },
  mp: { name: 'Long run with race pace', rpe: [4, 6], how: 'Mostly easy, with the last part at the pace you plan to race.' },
  runwalk: { name: 'Run and walk', rpe: [3, 5], how: 'Run gently, walk briskly, repeat. Walking is part of the plan.' },
  race: { name: 'Race day', rpe: [8, 9], how: 'Start a little slower than you want to. Enjoy it.' },
  extra: { name: 'Extra run', rpe: [3, 5], how: '' },
};
// Run and walk steps for new runners: minutes running, minutes walking, repeats.
const LADDER = [[1, 2, 8], [2, 2, 6], [3, 2, 5], [5, 2, 4], [8, 2, 3], [10, 1, 3], [15, 1, 2], [25, 0, 1]];

/* ------------------------------------------------------------------ dates (all as YYYY-MM-DD) */
const ms = (d) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d, n) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10);
const weekday = (d) => (new Date(ms(d)).getUTCDay() + 6) % 7; // 0 = Monday
const mondayOf = (d) => addDays(d, -weekday(d));
const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
const r5 = (x) => Math.max(0, Math.round(x * 2) / 2);

function paceText(secPerKm, units = 'km') {
  const s = Math.round(units === 'mi' ? secPerKm * 1.609344 : secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /${units}`;
}
const distText = (km, units = 'km') => `${units === 'mi' ? (Math.round(km / 1.609344 * 10) / 10) : (Math.round(km * 10) / 10)} ${units}`;

/** Checks a profile and fills in the rest. Throws an Error with a plain message if something's missing. */
function cleanProfile(p, today) {
  const goal = GOALS[p.goal] ? p.goal : null;
  if (!goal) throw new Error('Choose what you\'re training for.');
  const days = [...new Set((Array.isArray(p.days) ? p.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (days.length < 2) throw new Error('Choose at least two days a week you could run.');
  if (days.length > 6) throw new Error('Leave at least one day a week to rest.');
  let raceDate = goal === 'fitness' ? '' : String(p.raceDate ?? '');
  if (goal !== 'fitness') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raceDate) || Number.isNaN(ms(raceDate))) throw new Error('Choose the date of your race.');
    if (raceDate <= today) throw new Error('Choose a race date after today.');
    if (daysBetween(today, raceDate) > 40 * 7) throw new Error('Choose a race in the next 40 weeks. Until then, "Run regularly" builds a good base.');
  }
  const weeklyKm = Math.min(200, Math.max(0, Number(p.weeklyKm) || 0));
  const longestKm = Math.min(60, Math.max(0, Number(p.longestKm) || 0));
  const longDay = days.includes(Number(p.longDay)) ? Number(p.longDay) : days.includes(5) ? 5 : days.includes(6) ? 6 : days[days.length - 1];
  const easyPace = Math.min(900, Math.max(180, Number(p.easyPace) || (weeklyKm < 8 ? 480 : 390)));
  return { goal, raceDate, raceName: String(p.raceName ?? '').replace(/\s+/g, ' ').trim().slice(0, 80), days, longDay, weeklyKm, longestKm, easyPace, units: p.units === 'mi' ? 'mi' : 'km', newRunner: weeklyKm < 8 };
}

/** The weekly distances and phases from now to the race. */
function shape(profile, today) {
  const g = GOALS[profile.goal];
  const start = mondayOf(today);
  const n = profile.goal === 'fitness' ? 12 : Math.max(1, Math.floor(daysBetween(start, mondayOf(profile.raceDate)) / 7) + 1);
  const taper = profile.goal === 'fitness' ? 0 : Math.min(g.taper.length, Math.max(0, n - 2));
  const ladder = profile.newRunner ? Math.min(LADDER.length, n - taper) : 0;
  const peak = Math.max(Math.min(g.peak, profile.days.length * 13), profile.weeklyKm);
  const weeks = [];
  let v = profile.newRunner ? 0 : Math.max(profile.weeklyKm, profile.days.length * 3);
  let lastFull = v;
  const build = n - taper;
  for (let i = 0; i < n; i++) {
    let km, phase;
    if (i < ladder) { phase = 'start'; km = 0; }
    else if (i >= build) { phase = i === n - 1 && profile.goal !== 'fitness' ? 'race' : 'taper'; km = lastFull * g.taper[i - build]; }
    else {
      if (profile.newRunner && i === ladder) v = Math.max(8, profile.days.length * 3);
      const lighter = (i - ladder) % 4 === 3 && i < build - 1;
      if (!(profile.newRunner && i === ladder) && i > 0 && !lighter) v = Math.min(peak, v * 1.1);
      km = lighter ? v * 0.8 : v;
      if (!lighter) lastFull = v;
      const f = (i - ladder) / Math.max(1, build - ladder);
      phase = lighter ? 'lighter' : f < 0.4 ? 'base' : f < 0.75 ? 'build' : 'peak';
    }
    weeks.push({ n: i + 1, start: addDays(start, i * 7), phase, km: r5(km), nominalKm: r5(km), step: i < ladder ? i : null });
  }
  return weeks;
}

/** The runs for one week, on the days given, adding up to about km. */
function sessionsFor(week, profile, { days = profile.days, from = week.start, longKm = null } = {}) {
  const g = GOALS[profile.goal];
  const dates = days.map((d) => addDays(week.start, d)).filter((d) => d >= from).sort();
  const out = [];
  const add = (date, kind, km, extra = {}) => out.push({ id: date, date, kind, km: r5(km), minutes: Math.round(km * profile.easyPace * (kind === 'tempo' || kind === 'intervals' ? 0.9 : 1) / 60), detail: KINDS[kind].how, status: 'planned', ...extra });
  if (!dates.length) return out;
  if (week.phase === 'start') {
    const [run, walk, reps] = LADDER[week.step];
    for (const [i, d] of dates.slice(0, 3).entries()) {
      // The last run of the week is a little longer.
      const r = walk && i === 2 ? reps + 1 : reps;
      const runMins = walk ? run * r : run + (i === 2 ? 5 : 0);
      out.push({ id: d, date: d, kind: 'runwalk', km: r5(runMins * 60 / profile.easyPace), minutes: runMins + walk * r + 10, detail: `5 min brisk walk, then ${walk ? `${r} × (run ${run} min, walk ${walk} min)` : `run ${runMins} min without stopping`}, then 5 min walk.`, status: 'planned' });
    }
    return out;
  }
  const isRaceWeek = week.phase === 'race';
  const raceDay = isRaceWeek ? profile.raceDate : null;
  let longDate = dates.includes(addDays(week.start, profile.longDay)) ? addDays(week.start, profile.longDay) : dates[dates.length - 1];
  if (isRaceWeek) longDate = null;
  // The hard day sits as far from the long run as it can.
  const others = dates.filter((d) => d !== longDate && d !== raceDay);
  let qualityDate = null;
  if (!isRaceWeek && others.length && (dates.length >= 3 || ['build', 'peak'].includes(week.phase))) {
    qualityDate = longDate ? others.slice().sort((a, b) => Math.abs(daysBetween(b, longDate)) - Math.abs(daysBetween(a, longDate)) || a.localeCompare(b))[0] : others[0];
    if (longDate && Math.abs(daysBetween(qualityDate, longDate)) < 2 && others.length > 1) qualityDate = others.find((d) => Math.abs(daysBetween(d, longDate)) >= 2) ?? qualityDate;
  }
  let left = week.km;
  if (isRaceWeek) {
    if (raceDay >= from) add(raceDay, 'race', g.km, { detail: KINDS.race.how });
    const before = dates.filter((d) => d < raceDay);
    for (const [i, d] of before.entries()) add(d, i === before.length - 1 ? 'strides' : 'easy', Math.min(6, Math.max(3, left / Math.max(1, before.length))));
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  if (longDate) {
    const share = dates.length <= 2 ? 0.5 : dates.length === 3 ? 0.42 : 0.33;
    const long = Math.max(4, Math.min(longKm ?? Infinity, week.km * share, g.longCap));
    const kind = week.phase === 'peak' && profile.goal === 'marathon' ? 'mp' : 'long';
    add(longDate, kind, long);
    left -= long;
  }
  if (qualityDate) {
    const kind = profile.newRunner || week.phase === 'base' || week.phase === 'lighter' || week.phase === 'taper' ? 'strides' : ['5k', '10k'].includes(profile.goal) && week.n % 2 === 0 ? 'intervals' : 'tempo';
    const longest = out.find((x) => x.kind === 'long' || x.kind === 'mp');
    const km = Math.max(3, Math.min(Math.max(4, week.km * 0.2), longest ? longest.km * 0.85 : 99));
    add(qualityDate, kind, km, kind === 'tempo' ? { detail: `${KINDS.tempo.how} Middle part: ${Math.round(Math.min(40, Math.max(15, km * 3)))} min.` } : kind === 'intervals' ? { detail: `${KINDS.intervals.how} ${Math.round(Math.min(8, Math.max(4, km / 1.6)))} × 400 m.` } : {});
    left -= km;
  }
  const easy = dates.filter((d) => d !== longDate && d !== qualityDate);
  const longest = out.find((x) => x.kind === 'long' || x.kind === 'mp');
  // An easy run stays clearly shorter than the long run, even if that leaves the week a little short.
  const easyCap = longest ? Math.max(3, longest.km * 0.7) : 10;
  for (const d of easy) add(d, 'easy', Math.min(easyCap, Math.max(3, left / easy.length)));
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** A new plan from today. */
function makePlan(profile, today) {
  const weeks = shape(profile, today);
  let long = profile.longestKm || 4;
  for (const w of weeks) {
    if (!['start', 'race', 'taper'].includes(w.phase)) long = w.phase === 'lighter' ? long * 0.85 : Math.min(long + 1.5, GOALS[profile.goal].longCap);
    w.sessions = sessionsFor(w, profile, { from: today, longKm: w.phase === 'taper' ? long * 0.6 : long });
    if (w.phase !== 'race' && w.phase !== 'start' && w.start >= mondayOf(today) && w.sessions.length) w.km = w.nominalKm = r5(w.sessions.reduce((a, x) => a + x.km, 0));
  }
  return { madeOn: today, weeks, warnings: warnings(profile, weeks, today) };
}

function warnings(profile, weeks, today) {
  const out = [];
  if (profile.goal === 'fitness') return out;
  const peakKm = Math.max(0, ...weeks.map((w) => w.km));
  const need = { '5k': 12, '10k': 20, half: 30, marathon: 45 }[profile.goal];
  if (peakKm < need) out.push(`There isn't much time before your race to build up from where you are. The plan stays safe, so it won't make up the gap. You could choose a later race, a shorter distance, or run and walk on the day.`);
  if (profile.newRunner && profile.goal === 'marathon') out.push('A marathon is a big first goal. The plan starts gently with running and walking, and you could also aim for a shorter race on the way.');
  return out;
}

const allSessions = (plan) => plan.weeks.flatMap((w) => w.sessions);
const weekOf = (plan, date) => plan.weeks.find((w) => date >= w.start && date < addDays(w.start, 7)) ?? null;
const upcoming = (plan, after, n = 3) => allSessions(plan).filter((s) => s.date > after && s.status === 'planned').slice(0, n);
const dayName = (d) => DAYS[weekday(d)];

/**
 * Logs a run, and adjusts the next runs from how it went. log: { km, minutes, rpe (1-10), pain:
 * none, niggle or pain, note }. Returns a short message saying what changed.
 */
function logRun(plan, date, log) {
  const wk = weekOf(plan, date);
  let s = allSessions(plan).find((x) => x.date === date && x.status !== 'rest');
  if (!s) {
    s = { id: date, date, kind: 'extra', km: 0, minutes: 0, detail: '', status: 'planned' };
    if (wk) { wk.sessions.push(s); wk.sessions.sort((a, b) => a.date.localeCompare(b.date)); }
  }
  s.status = 'done';
  s.log = log;
  const msgs = [];
  const next = upcoming(plan, date, 3);
  const [lo, hi] = KINDS[s.kind].rpe;
  if (log.pain === 'pain') {
    for (const x of allSessions(plan)) if (x.status === 'planned' && x.date > date && daysBetween(date, x.date) <= 2) { x.status = 'rest'; x.eased = 'Rest after pain.'; }
    const after = upcoming(plan, addDays(date, 2), 1)[0];
    if (after) ease(after, 0.6, 'Short and easy after pain, if the pain has gone.');
    plan.holdFrom = date;
    msgs.push('Something hurt, so the next two days are rest. If it still hurts when you walk, or it gets worse, see a doctor or physio before running again.');
  } else if (log.pain === 'niggle') {
    if (next[0]) { ease(next[0], 0.8, 'Shorter and easy after a niggle.'); msgs.push(`You felt a niggle, so ${dayName(next[0].date)}'s run is shorter and easy. If it turns into pain, stop and rest.`); }
  } else if (log.rpe >= hi + 2) {
    if (next[0]) { ease(next[0], 0.85, 'Shorter after a hard run.'); msgs.push(`That felt harder than planned, so ${dayName(next[0].date)} is a little shorter${KINDS[next[0].kind].rpe[1] > 5 ? ' and easy' : ''}.`); }
  } else if (log.rpe <= lo - 1 && ['tempo', 'intervals', 'long', 'mp'].includes(s.kind)) {
    msgs.push('That felt easy. Good. Stay at this level for now: the plan grows on its own, a little each week.');
  } else msgs.push(next[0] ? `That felt about right, so ${dayName(next[0].date)}'s ${KINDS[next[0].kind].name.toLowerCase()} stays as planned.` : 'That felt about right.');
  return msgs.join(' ');
}

function ease(s, factor, why) {
  s.km = r5(Math.max(2, s.km * factor));
  s.minutes = Math.round(s.minutes * factor);
  if (KINDS[s.kind].rpe[1] > 5 && s.kind !== 'race') { s.kind = 'easy'; s.detail = KINDS.easy.how; }
  s.eased = why;
}

/** Marks a planned run as missed. A missed long run moves to a later free day this week, a little shorter. */
function skipRun(plan, date) {
  const s = allSessions(plan).find((x) => x.date === date && x.status === 'planned');
  if (!s) throw new Error('That run isn\'t in the plan.');
  s.status = 'skipped';
  if (['long', 'mp'].includes(s.kind)) {
    const later = weekOf(plan, date).sessions.find((x) => x.date > date && x.status === 'planned' && x.kind === 'easy');
    if (later) {
      Object.assign(later, { kind: 'long', km: r5(s.km * 0.85), minutes: Math.round(s.minutes * 0.85), detail: KINDS.long.how, eased: 'Moved from the day you missed, a little shorter.' });
      return `No problem. I moved a shorter long run to ${dayName(later.date)}.`;
    }
  }
  return 'No problem. The rest of the week stays as it is, and nothing piles up.';
}

/** Rebuilds what's left of a week around the days you have now. */
function changeWeek(plan, profile, weekStart, days, today) {
  const w = plan.weeks.find((x) => x.start === weekStart);
  if (!w) throw new Error('That week isn\'t in the plan.');
  const free = [...new Set(days.map(Number))].filter((d) => d >= 0 && d <= 6).sort();
  const from = today > w.start ? today : w.start;
  const keep = w.sessions.filter((s) => s.date < from || s.status !== 'planned');
  const removed = w.sessions.filter((s) => s.date >= from && s.status === 'planned');
  const left = removed.reduce((a, s) => a + s.km, 0);
  const wasLong = removed.find((s) => ['long', 'mp'].includes(s.kind));
  const taken = new Set(keep.map((s) => s.date));
  const usable = free.filter((d) => !taken.has(addDays(w.start, d)) && addDays(w.start, d) >= from);
  const fresh = usable.length ? sessionsFor({ ...w, km: left }, { ...profile, longDay: usable.includes(profile.longDay) ? profile.longDay : usable[usable.length - 1] }, { days: usable, from, longKm: wasLong ? wasLong.km : 0 }) : [];
  // Never more than was left, and never a long run that wasn't planned.
  let total = 0;
  const out = [];
  for (const s of fresh.sort((a, b) => (b.kind === 'long' || b.kind === 'mp') - (a.kind === 'long' || a.kind === 'mp'))) {
    if (!wasLong && (s.kind === 'long' || s.kind === 'mp')) Object.assign(s, { kind: 'easy', km: Math.min(s.km, 8), detail: KINDS.easy.how });
    if (total + s.km > left + 0.5) s.km = r5(left - total);
    if (s.km < 2) continue;
    total += s.km;
    s.status = 'planned';
    out.push(s);
  }
  w.sessions = keep.concat(out).sort((a, b) => a.date.localeCompare(b.date));
  w.changed = true;
  const n = out.length;
  const long = out.find((s) => s.kind === 'long' || s.kind === 'mp');
  const hard = out.find((s) => s.kind === 'tempo' || s.kind === 'intervals');
  const dropped = removed.length - n;
  const parts = [`You have ${n} free day${n === 1 ? '' : 's'} left this week.`];
  if (long) parts.push(`I put your long run on ${dayName(long.date)}${hard ? `, kept the ${KINDS[hard.kind].name.toLowerCase()}` : ''}${dropped > 0 ? ` and dropped ${dropped === 1 ? 'one run' : `${dropped} runs`}` : ''}.`);
  else if (dropped > 0) parts.push(`I dropped ${dropped === 1 ? 'one run' : `${dropped} runs`}, and nothing piles up.`);
  return parts.join(' ');
}

/**
 * Keeps future weeks in step with what you actually ran. If the last full week came out well short of
 * the plan, or something hurt recently, the next weeks grow from what you did, not from the plan.
 */
function rebalance(plan, profile, today) {
  const cur = plan.weeks.findIndex((w) => today >= w.start && today < addDays(w.start, 7));
  if (cur < 1 || plan.balancedFor === plan.weeks[cur].start) return false;
  plan.balancedFor = plan.weeks[cur].start;
  const last = plan.weeks[cur - 1];
  const planned = last.sessions.filter((s) => s.kind !== 'race' && s.kind !== 'extra').reduce((a, s) => a + s.km, 0);
  const done = last.sessions.filter((s) => s.status === 'done').reduce((a, s) => a + (Number(s.log?.km) || 0), 0);
  const hurt = Boolean(plan.holdFrom) && daysBetween(plan.holdFrom, today) <= 7;
  // After a short or sore week the next weeks come down to grow from what you did. After a good
  // week, weeks that were cut earlier grow back toward the plan, a tenth at a time.
  const short = hurt || done < planned * 0.75;
  let base = short ? Math.max(done, profile.days.length * 2.5) : Math.max(done, planned);
  let changed = false;
  for (let i = cur; i < plan.weeks.length; i++) {
    const w = plan.weeks[i];
    if (['start', 'race'].includes(w.phase)) continue;
    if (!(hurt && i === cur)) base *= 1.1;
    const target = r5(Math.min(w.nominalKm, base));
    if (short ? target >= w.km - 0.4 : target <= w.km + 0.4) continue;
    const keep = w.sessions.filter((s) => s.date < today || s.status !== 'planned');
    const kept = keep.reduce((a, s) => a + (s.status === 'done' ? Number(s.log?.km) || 0 : 0), 0);
    const long = w.sessions.find((s) => s.kind === 'long' || s.kind === 'mp');
    const fresh = sessionsFor({ ...w, km: Math.max(0, target - kept) }, profile, { from: today > w.start ? today : w.start, longKm: long ? Math.min(long.km, Math.max(4, target * 0.4)) : null });
    w.sessions = keep.concat(fresh.filter((s) => !keep.some((k) => k.date === s.date))).sort((a, b) => a.date.localeCompare(b.date));
    w.km = target;
    changed = true;
  }
  return changed;
}

/** Totals for a week: planned and done distance, and runs done of runs planned. */
function weekTotals(w) {
  const runs = w.sessions.filter((s) => s.status !== 'rest');
  return {
    planned: r5(runs.filter((s) => s.kind !== 'extra').reduce((a, s) => a + s.km, 0)),
    done: Math.round(runs.filter((s) => s.status === 'done').reduce((a, s) => a + (Number(s.log?.km) || 0), 0) * 10) / 10,
    runs: runs.filter((s) => s.kind !== 'extra').length,
    ran: runs.filter((s) => s.status === 'done').length,
  };
}

return { GOALS, DAYS, KINDS, LADDER, addDays, weekday, mondayOf, daysBetween, paceText, distText, cleanProfile, shape, sessionsFor, makePlan, allSessions, weekOf, logRun, skipRun, changeWeek, rebalance, weekTotals };
})();
mods.gpx = (function () {
// Reads the distance and time of a run from a GPX file, the kind most watches and running apps can
// export. Only the totals are kept: the route itself (which can show where you live) is never saved.

const R = 6371.0088; // km
const rad = (x) => (x * Math.PI) / 180;
function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** { km, minutes, start (ISO time or null), points } from the text of a GPX file. */
function readGpx(text) {
  const src = String(text ?? '');
  if (!/<gpx[\s>]/i.test(src)) throw new Error('That isn\'t a GPX file.');
  const pts = [];
  const re = /<(?:\w+:)?trkpt\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?trkpt>|<(?:\w+:)?trkpt\b([^>]*)\/>/gi;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[1] ?? m[3] ?? '';
    const lat = Number(/\blat\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs)?.[1]);
    const lon = Number(/\blon\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs)?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const t = /<(?:\w+:)?time>\s*([^<\s]+)\s*</i.exec(m[2] ?? '')?.[1];
    const time = t && !Number.isNaN(Date.parse(t)) ? Date.parse(t) : null;
    pts.push({ lat, lon, time });
  }
  if (pts.length < 2) throw new Error('That GPX file has no track in it.');
  let km = 0;
  let moving = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversine(pts[i - 1], pts[i]);
    // Ignore jumps of more than 1 km between two points: a lost signal, not running.
    if (d > 1) continue;
    km += d;
    if (pts[i].time !== null && pts[i - 1].time !== null) {
      const dt = (pts[i].time - pts[i - 1].time) / 1000;
      if (dt > 0 && dt < 120) moving += dt; // a long gap is a pause, not part of the run
    }
  }
  const times = pts.filter((p) => p.time !== null);
  return {
    km: Math.round(km * 100) / 100,
    minutes: times.length >= 2 ? Math.round(moving / 6) / 10 : null,
    start: times.length ? new Date(times[0].time).toISOString() : null,
    points: pts.length,
  };
}

return { haversine, readGpx };
})();
mods.coach = (function () {
// What the coach says after a run, and what it asks the AI for when you add your own key. The plan
// itself is always changed by the rules in plan.js, never by the AI.
const { KINDS, GOALS, DAYS, weekday, paceText, distText, allSessions, daysBetween } = mods.plan;

const CARE = 'Touchline isn\'t medical advice. If something hurts, stop, rest, and see a doctor or physio if it doesn\'t settle.';

/** A short note after a run, without any AI. */
function builtInFeedback(session, log, profile) {
  const parts = [];
  if (log.km && log.minutes) parts.push(`${distText(log.km, profile.units)} at ${paceText(log.minutes * 60 / log.km, profile.units)}.`);
  const [lo, hi] = KINDS[session.kind]?.rpe ?? [3, 5];
  if (log.pain === 'pain') parts.push('Rest comes first now. The plan waits for you.');
  else if (session.kind === 'long' && log.rpe <= hi) parts.push('Long runs are where most of the progress comes from. Nicely done.');
  else if ((session.kind === 'tempo' || session.kind === 'intervals') && log.rpe > hi) parts.push('Next time, start the fast part a little slower and finish strong.');
  else if (session.kind === 'easy' && log.rpe > hi) parts.push('Easy runs can be slower than feels right. Slowing down is how they help.');
  else if (log.rpe > hi + 1) parts.push('That was harder than this run is meant to feel. Going a little slower next time is fine.');
  else if (log.rpe < lo) parts.push('Feeling fresh is a good sign.');
  else parts.push('Right where it should be.');
  return parts.join(' ');
}

const RULES = `You are the coach in Touchline, a running app for everyday runners. You speak like a friendly coach at the side of the track: short, specific and encouraging.
Rules:
- The plan is changed by the app's own rules. Don't change the plan, add runs or set new distances; you can explain the change the app already made.
- Never give medical advice or diagnose anything. If the runner mentions pain, an injury, dizziness, chest pain or feeling unwell, tell them to stop running and see a doctor or physio, and say nothing else about training through it.
- Never encourage running through pain, extreme distances, or losing weight. Don't give diet or weight advice.
- Use the runner's units. Keep to two or three short sentences unless asked a question that needs more.`;

const FEEDBACK_SCHEMA = { type: 'object', additionalProperties: false, required: ['feedback'], properties: { feedback: { type: 'string', description: 'Two or three short sentences about this run: what went well and one practical tip.' } } };
const ANSWER_SCHEMA = { type: 'object', additionalProperties: false, required: ['answer'], properties: { answer: { type: 'string', description: 'The answer, in a few short paragraphs at most.' } } };

function context(plan, profile, today) {
  const g = GOALS[profile.goal];
  const done = allSessions(plan).filter((s) => s.status === 'done').slice(-6);
  const next = allSessions(plan).filter((s) => s.status === 'planned' && s.date >= today).slice(0, 4);
  const line = (s) => `${DAYS[weekday(s.date)]} ${s.date}: ${KINDS[s.kind].name}, ${distText(s.km, profile.units)}`;
  return [
    `Goal: ${g.name}${profile.raceDate ? ` on ${profile.raceDate} (${Math.max(0, Math.ceil(daysBetween(today, profile.raceDate) / 7))} weeks away)` : ''}. Runs ${profile.days.length} days a week. Usual easy pace ${paceText(profile.easyPace, profile.units)}.`,
    done.length ? `Recent runs:\n${done.map((s) => `- ${line(s)}; done ${distText(Number(s.log.km) || 0, profile.units)} in ${s.log.minutes || '?'} min, effort ${s.log.rpe}/10${s.log.pain !== 'none' ? `, ${s.log.pain}` : ''}`).join('\n')}` : 'No runs logged yet.',
    next.length ? `Next runs in the plan:\n${next.map((s) => `- ${line(s)}${s.eased ? ` (${s.eased})` : ''}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

function feedbackAsk(plan, profile, session, change, today) {
  const l = session.log;
  return {
    system: RULES,
    text: `${context(plan, profile, today)}\n\nThe run to comment on: ${KINDS[session.kind].name} on ${session.date}, planned ${distText(session.km, profile.units)} (target effort ${KINDS[session.kind].rpe.join(' to ')} out of 10). Done: ${distText(Number(l.km) || 0, profile.units)} in ${l.minutes || '?'} minutes, effort ${l.rpe}/10, pain: ${l.pain}.${l.note ? ` The runner's note: "${l.note}"` : ''}\nWhat the app changed: ${change}`,
    schema: FEEDBACK_SCHEMA,
  };
}
function questionAsk(plan, profile, question, today) {
  return { system: `${RULES}\nAnswer the runner's question about their running.`, text: `${context(plan, profile, today)}\n\nThe runner asks: ${question}`, schema: ANSWER_SCHEMA };
}

/** True if a question or note talks about pain or feeling unwell, so the answer starts with safety. */
const soundsHurt = (t) => /\b(pain|hurts?|hurting|injur\w*|sprain\w*|swollen|swelling|chest|dizz\w*|faint\w*|numb\w*|shin splints?|stress fracture|can't breathe|breathless)\b/i.test(String(t ?? ''));

return { CARE, builtInFeedback, FEEDBACK_SCHEMA, ANSWER_SCHEMA, feedbackAsk, questionAsk, soundsHurt };
})();
mods.store = (function () {
// Your goal, plan, runs, questions and settings, kept in the data folder: touchline.json for the
// plan and runs, config.json for settings and your key.
const fs = nodeFs;
const path = nodePath;
const crypto = nodeCrypto;
const { cleanProfile, makePlan, logRun, skipRun, changeWeek, rebalance, allSessions, weekOf, addDays, mondayOf, daysBetween } = mods.plan;
const { builtInFeedback } = mods.coach;

class InputError extends Error {}
const newId = () => crypto.randomBytes(6).toString('hex');
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const para = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
const PAIN = ['none', 'niggle', 'pain'];

function writeJson(file, data, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
const wrap = (fn) => { try { return fn(); } catch (e) { if (e instanceof InputError) throw e; throw new InputError(e.message); } };

const DEFAULT_SETTINGS = { ai: { provider: 'anthropic', key: '', model: '' } };

class Store {
  constructor(dir, { now = () => Date.now() } = {}) {
    this.dir = dir;
    this.now = now;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'touchline.json');
    this.configFile = path.join(dir, 'config.json');
    const d = readJson(this.file, {});
    this.profile = d.profile ?? null;
    this.plan = d.plan ?? null;
    this.runs = d.runs ?? [];
    this.questions = d.questions ?? [];
    const c = readJson(this.configFile, {});
    this.settings = { ...DEFAULT_SETTINGS, ...c, ai: { ...DEFAULT_SETTINGS.ai, ...c.ai } };
  }
  save() { writeJson(this.file, { profile: this.profile, plan: this.plan, runs: this.runs, questions: this.questions }); }
  saveConfig() { writeJson(this.configFile, this.settings, 0o600); }
  /** Today, as the app in the browser sees it (it may be a day either side of the server's date). */
  today(asked) {
    const server = new Date(this.now()).toISOString().slice(0, 10);
    return isDate(asked) && Math.abs(daysBetween(server, asked)) <= 1 ? asked : server;
  }
  need() { if (!this.plan) throw new InputError('Set your goal first.'); }

  /** A new goal, or new days: a fresh plan from today. Runs you've logged are kept. */
  setProfile(b = {}, today = this.today()) {
    const profile = wrap(() => cleanProfile(b, today));
    const plan = makePlan(profile, today);
    // Runs already logged this week stay on this week's page.
    const thisWeek = plan.weeks[0];
    for (const r of this.runs) {
      if (r.date < thisWeek.start || r.date > today) continue;
      const s = thisWeek.sessions.find((x) => x.date === r.date);
      if (s) Object.assign(s, { status: 'done', log: this.logOf(r) });
      else thisWeek.sessions.push({ id: r.date, date: r.date, kind: r.kind || 'extra', km: r.plannedKm ?? r.km, minutes: r.minutes, detail: '', status: 'done', log: this.logOf(r) });
    }
    thisWeek.sessions.sort((a, c) => a.date.localeCompare(c.date));
    this.profile = profile;
    this.plan = plan;
    this.save();
    return plan;
  }
  logOf(r) { return { km: r.km, minutes: r.minutes, rpe: r.rpe, pain: r.pain, note: r.note }; }

  /** Brings the plan up to date: after a short or sore week, the next weeks are eased. */
  refresh(asked) {
    const today = this.today(asked);
    if (this.plan && this.profile && rebalance(this.plan, this.profile, today)) this.save();
  }

  logRun(b = {}, today = this.today()) {
    this.need();
    const date = String(b.date ?? '');
    if (!isDate(date)) throw new InputError('Choose the day of the run.');
    if (date > today) throw new InputError('You can log a run once you\'ve done it.');
    if (date < this.plan.weeks[0].start) throw new InputError('That day is before this plan started.');
    const km = Number(b.km), minutes = b.minutes === '' || b.minutes == null ? null : Number(b.minutes), rpe = Number(b.rpe);
    if (!Number.isFinite(km) || km <= 0 || km > 200) throw new InputError('Add the distance you ran.');
    if (minutes !== null && (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440)) throw new InputError('Add the time in minutes, or leave it empty.');
    if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) throw new InputError('Choose how hard it felt, from 1 to 10.');
    const pain = PAIN.includes(b.pain) ? b.pain : 'none';
    const log = { km: Math.round(km * 100) / 100, minutes: minutes === null ? null : Math.round(minutes * 10) / 10, rpe, pain, note: para(b.note, 1000) };
    const already = allSessions(this.plan).find((s) => s.date === date && s.status === 'done');
    if (already) throw new InputError('A run is already logged for that day. Remove it first to log it again.');
    const change = logRun(this.plan, date, log);
    const s = allSessions(this.plan).find((x) => x.date === date && x.status === 'done');
    const feedback = builtInFeedback(s, log, this.profile);
    this.runs = [{ date, kind: s.kind, plannedKm: s.km, ...log, change, feedback, by: 'touchline', at: new Date(this.now()).toISOString() }, ...this.runs.filter((r) => r.date !== date)].sort((a, c) => c.date.localeCompare(a.date));
    this.save();
    return { change, feedback };
  }
  removeRun(date) {
    this.need();
    const s = allSessions(this.plan).find((x) => x.date === date && x.status === 'done');
    if (!s) throw new InputError('There\'s no run logged for that day.');
    if (s.kind === 'extra') { const w = weekOf(this.plan, date); w.sessions = w.sessions.filter((x) => x !== s); } else { s.status = 'planned'; delete s.log; }
    this.runs = this.runs.filter((r) => r.date !== date);
    this.save();
  }
  setFeedback(date, text) {
    const r = this.runs.find((x) => x.date === date);
    if (!r) throw new InputError('There\'s no run logged for that day.');
    const t = para(text, 1500);
    if (!t) throw new InputError('The coach\'s note was empty. Try again.');
    r.feedback = t;
    r.by = 'ai';
    this.save();
    return r;
  }
  skip(date, today = this.today()) {
    this.need();
    if (!isDate(date)) throw new InputError('Choose a day.');
    const msg = wrap(() => skipRun(this.plan, date));
    this.save();
    return msg;
  }
  changeWeek(start, days, today = this.today()) {
    this.need();
    if (!isDate(start) || start !== mondayOf(start)) throw new InputError('Choose a week.');
    if (addDays(start, 6) < today) throw new InputError('That week is over.');
    if (!Array.isArray(days)) throw new InputError('Choose the days you can run.');
    const msg = wrap(() => changeWeek(this.plan, this.profile, start, days, today));
    this.save();
    return msg;
  }

  addQuestion(q, a, by) {
    const item = { id: newId(), q: para(q, 1000), a: para(a, 4000), by, at: new Date(this.now()).toISOString() };
    this.questions = [item, ...this.questions].slice(0, 50);
    this.save();
    return item;
  }

  setSettings(b = {}) {
    const s = this.settings;
    const key = (k) => { const v = String(k).trim(); if (v && !/^[A-Za-z0-9_\-.]{20,300}$/.test(v)) throw new InputError('That doesn\'t look like an API key.'); return v; };
    if (b.ai) {
      if (b.ai.provider !== undefined) { if (!['anthropic', 'openai'].includes(b.ai.provider)) throw new InputError('Choose Claude or OpenAI.'); s.ai.provider = b.ai.provider; }
      if (b.ai.model !== undefined) s.ai.model = line(b.ai.model, 80);
      if (b.ai.key !== undefined) s.ai.key = key(b.ai.key);
    }
    this.saveConfig();
  }
  backup() { return { app: 'touchline', version: 1, exportedAt: new Date(this.now()).toISOString(), profile: this.profile, plan: this.plan, runs: this.runs, questions: this.questions }; }
  restore(d) {
    if (d?.app !== 'touchline' || !Array.isArray(d.runs)) throw new InputError('That isn\'t a Touchline backup.');
    const today = this.today();
    const profile = d.profile ? wrap(() => cleanProfile(d.profile, d.plan?.madeOn && isDate(d.plan.madeOn) ? d.plan.madeOn : today)) : null;
    const runs = d.runs.slice(0, 5000).filter((r) => isDate(r?.date) && Number(r.km) > 0).map((r) => ({ date: r.date, kind: line(r.kind, 20) || 'extra', plannedKm: Number(r.plannedKm) || null, km: Number(r.km), minutes: Number(r.minutes) || null, rpe: Math.min(10, Math.max(1, Math.round(Number(r.rpe)) || 5)), pain: PAIN.includes(r.pain) ? r.pain : 'none', note: para(r.note, 1000), change: para(r.change, 600), feedback: para(r.feedback, 1500), by: r.by === 'ai' ? 'ai' : 'touchline', at: line(r.at, 40) }));
    const questions = (Array.isArray(d.questions) ? d.questions : []).slice(0, 50).map((x) => ({ id: newId(), q: para(x?.q, 1000), a: para(x?.a, 4000), by: x?.by === 'ai' ? 'ai' : 'touchline', at: line(x?.at, 40) })).filter((x) => x.q);
    this.profile = profile;
    this.runs = runs;
    this.questions = questions;
    // The plan is made again from the goal, so nothing in the file can make it unsafe.
    this.plan = null;
    if (profile) {
      const p = { ...profile };
      if (profile.goal !== 'fitness' && profile.raceDate <= today) { this.profile = null; } else this.setProfile(p, today);
    }
    this.save();
  }
}

return { InputError, isDate, DEFAULT_SETTINGS, Store };
})();
mods.api = (function () {
/* The app's JSON API, apart from sign-in and the AI. The server uses it, and so does the demo on
   GitHub Pages, which runs this same code in the browser with a pretend disk. */
const { InputError } = mods.store;
const { readGpx } = mods.gpx;
const { CARE } = mods.coach;

const R = (s) => new RegExp(`^${s.replace(/:date/g, '(\\d{4}-\\d{2}-\\d{2})')}$`);

function appState(store, extra = {}) {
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
function handle(store, method, route, body, query) {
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



return { appState, handle };
})();
window.TouchlineEngine = { Store: mods.store.Store, InputError: mods.store.InputError, handle: mods.api.handle, appState: mods.api.appState, plan: mods.plan, coach: mods.coach, gpx: mods.gpx, disk: disk };
})();
