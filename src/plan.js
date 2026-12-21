// Builds a running plan from your goal and the days you have, and changes it as you go: after each
// run, when you miss one, and when your week changes. Everything here is plain rules, so the plan
// works without any AI. The rules keep it safe: weekly distance grows by at most a tenth, every
// fourth week is lighter, the long run grows slowly, and pain always means rest.

export const GOALS = {
  '5k': { name: '5K', km: 5, peak: 32, longCap: 12, taper: [0.6] },
  '10k': { name: '10K', km: 10, peak: 42, longCap: 16, taper: [0.6] },
  half: { name: 'Half marathon', km: 21.1, peak: 52, longCap: 21, taper: [0.7, 0.5] },
  marathon: { name: 'Marathon', km: 42.2, peak: 70, longCap: 32, taper: [0.75, 0.6, 0.45] },
  fitness: { name: 'Run regularly', km: 0, peak: 25, longCap: 12, taper: [] },
};
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const KINDS = {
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
export const LADDER = [[1, 2, 8], [2, 2, 6], [3, 2, 5], [5, 2, 4], [8, 2, 3], [10, 1, 3], [15, 1, 2], [25, 0, 1]];

/* ------------------------------------------------------------------ dates (all as YYYY-MM-DD) */
const ms = (d) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d, n) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10);
export const weekday = (d) => (new Date(ms(d)).getUTCDay() + 6) % 7; // 0 = Monday
export const mondayOf = (d) => addDays(d, -weekday(d));
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
const r5 = (x) => Math.max(0, Math.round(x * 2) / 2);

export function paceText(secPerKm, units = 'km') {
  const s = Math.round(units === 'mi' ? secPerKm * 1.609344 : secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /${units}`;
}
export const distText = (km, units = 'km') => `${units === 'mi' ? (Math.round(km / 1.609344 * 10) / 10) : (Math.round(km * 10) / 10)} ${units}`;

/** Checks a profile and fills in the rest. Throws an Error with a plain message if something's missing. */
export function cleanProfile(p, today) {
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
export function shape(profile, today) {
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
export function sessionsFor(week, profile, { days = profile.days, from = week.start, longKm = null } = {}) {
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
export function makePlan(profile, today) {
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

export const allSessions = (plan) => plan.weeks.flatMap((w) => w.sessions);
export const weekOf = (plan, date) => plan.weeks.find((w) => date >= w.start && date < addDays(w.start, 7)) ?? null;
const upcoming = (plan, after, n = 3) => allSessions(plan).filter((s) => s.date > after && s.status === 'planned').slice(0, n);
const dayName = (d) => DAYS[weekday(d)];

/**
 * Logs a run, and adjusts the next runs from how it went. log: { km, minutes, rpe (1-10), pain:
 * none, niggle or pain, note }. Returns a short message saying what changed.
 */
export function logRun(plan, date, log) {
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
export function skipRun(plan, date) {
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
export function changeWeek(plan, profile, weekStart, days, today) {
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
export function rebalance(plan, profile, today) {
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
export function weekTotals(w) {
  const runs = w.sessions.filter((s) => s.status !== 'rest');
  return {
    planned: r5(runs.filter((s) => s.kind !== 'extra').reduce((a, s) => a + s.km, 0)),
    done: Math.round(runs.filter((s) => s.status === 'done').reduce((a, s) => a + (Number(s.log?.km) || 0), 0) * 10) / 10,
    runs: runs.filter((s) => s.kind !== 'extra').length,
    ran: runs.filter((s) => s.status === 'done').length,
  };
}
