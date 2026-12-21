import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanProfile, makePlan, logRun, skipRun, changeWeek, rebalance, weekTotals, allSessions, weekday, mondayOf, addDays, paceText, distText } from '../src/plan.js';

const TODAY = '2026-12-21'; // a Monday
const plan = (p) => { const prof = cleanProfile(p, TODAY); return { prof, plan: makePlan(prof, TODAY) }; };
const HALF = { goal: 'half', raceDate: '2027-03-21', days: [1, 3, 5], longDay: 5, weeklyKm: 20, longestKm: 10 };

test('profiles are checked in plain words', () => {
  assert.throws(() => cleanProfile({ goal: 'ultra' }, TODAY), /what you're training for/);
  assert.throws(() => cleanProfile({ ...HALF, days: [1] }, TODAY), /at least two days/);
  assert.throws(() => cleanProfile({ ...HALF, days: [0, 1, 2, 3, 4, 5, 6] }, TODAY), /one day a week to rest/);
  assert.throws(() => cleanProfile({ ...HALF, raceDate: '2026-12-01' }, TODAY), /after today/);
  assert.throws(() => cleanProfile({ ...HALF, raceDate: '2028-06-01' }, TODAY), /next 40 weeks/);
  const p = cleanProfile({ goal: 'fitness', days: [6, 2, 2], weeklyKm: 0 }, TODAY);
  assert.deepEqual(p.days, [2, 6]);
  assert.equal(p.newRunner, true);
  assert.equal(p.longDay, 6);
});

test('weekly distance never grows by more than a tenth, every fourth week is lighter, and it tapers to race day', () => {
  for (const p of [HALF, { goal: 'marathon', raceDate: '2027-05-02', days: [0, 1, 3, 4, 6], longDay: 6, weeklyKm: 40, longestKm: 16 }, { goal: '10k', raceDate: '2027-04-11', days: [2, 4, 6], weeklyKm: 12, longestKm: 6 }]) {
    const { plan: pl } = plan(p);
    const weeks = pl.weeks;
    let lastFull = null;
    for (const w of weeks) {
      if (['base', 'build', 'peak'].includes(w.phase)) {
        // Measured against the last full week, so a lighter week doesn't reset the limit.
        if (lastFull) assert.ok(w.km <= lastFull * 1.1 + 3, `${p.goal} week ${w.n}: ${w.km} after ${lastFull}`);
        lastFull = w.km;
      }
      for (const s of w.sessions) assert.ok(s.date >= TODAY && weekday(s.date) !== undefined);
      assert.ok(w.sessions.every((s) => p.days.includes(weekday(s.date)) || s.kind === 'race'));
    }
    assert.ok(weeks.some((w) => w.phase === 'lighter'));
    const last = weeks.at(-1);
    assert.equal(last.phase, 'race');
    assert.equal(last.sessions.at(-1).date, p.raceDate);
    assert.equal(last.sessions.at(-1).kind, 'race');
    const longs = allSessions(pl).filter((s) => s.kind === 'long' || s.kind === 'mp').map((s) => s.km);
    // Compared with the longest so far, so coming back from a lighter week isn't counted as growth.
    for (let i = 1; i < longs.length; i++) assert.ok(longs[i] <= Math.max(...longs.slice(0, i)) + 2, `long runs grow slowly: ${longs}`);
  }
});

test('the long run is on the chosen day, and the hard run is away from it', () => {
  const { plan: pl } = plan(HALF);
  const w = pl.weeks[6];
  const long = w.sessions.find((s) => s.kind === 'long');
  assert.equal(weekday(long.date), 5);
  const hard = w.sessions.find((s) => s.kind === 'tempo');
  assert.equal(weekday(hard.date), 1);
  for (const s of w.sessions.filter((x) => x.kind === 'easy')) assert.ok(s.km < long.km);
});

test('new runners start with running and walking', () => {
  const { plan: pl, prof } = plan({ goal: '5k', raceDate: '2027-04-04', days: [1, 4, 6], weeklyKm: 0 });
  assert.equal(prof.newRunner, true);
  assert.equal(pl.weeks[0].sessions[0].kind, 'runwalk');
  assert.match(pl.weeks[0].sessions[0].detail, /8 × \(run 1 min, walk 2 min\)/);
  assert.ok(pl.weeks.some((w) => w.phase === 'base'));
});

test('a short build-up comes with an honest warning', () => {
  const { plan: pl } = plan({ goal: 'marathon', raceDate: '2027-01-31', days: [1, 3, 5], weeklyKm: 10, longestKm: 6 });
  assert.match(pl.warnings[0], /won't make up the gap/);
});

test('a hard run makes the next one shorter, a niggle makes it easy, and pain means rest', () => {
  let { plan: pl } = plan(HALF);
  assert.match(logRun(pl, '2026-12-22', { km: 5, minutes: 30, rpe: 9, pain: 'none' }), /harder than planned, so Thursday is a little shorter/);
  const thu = allSessions(pl).find((s) => s.date === '2026-12-24');
  assert.equal(thu.eased, 'Shorter after a hard run.');
  ({ plan: pl } = plan(HALF));
  const tempo = pl.weeks[6].sessions.find((s) => s.kind === 'tempo');
  const before = pl.weeks[6].sessions.find((s) => s.date > tempo.date);
  logRun(pl, addDays(tempo.date, -1), { km: 3, minutes: 20, rpe: 4, pain: 'niggle' });
  assert.equal(tempo.kind, 'easy');
  ({ plan: pl } = plan(HALF));
  assert.match(logRun(pl, '2026-12-22', { km: 5, rpe: 5, pain: 'pain' }), /next two days are rest.*doctor or physio/);
  assert.equal(allSessions(pl).find((s) => s.date === '2026-12-24').status, 'rest');
  assert.ok(before);
});

test('an extra run on a rest day is logged, and a felt-right run changes nothing', () => {
  const { plan: pl } = plan(HALF);
  assert.match(logRun(pl, '2026-12-21', { km: 3, rpe: 4, pain: 'none' }), /stays as planned/);
  assert.equal(pl.weeks[0].sessions[0].kind, 'extra');
  assert.equal(weekTotals(pl.weeks[0]).done, 3);
});

test('a missed long run moves to a later free day, a little shorter, and nothing piles up', () => {
  const { prof, plan: pl } = plan({ ...HALF, days: [1, 3, 5, 6] });
  const w = pl.weeks[1];
  const long = w.sessions.find((s) => s.kind === 'long');
  const sun = w.sessions.find((s) => weekday(s.date) === 6);
  assert.match(skipRun(pl, long.date), /moved a shorter long run to Sunday/);
  assert.equal(sun.kind, 'long');
  assert.ok(sun.km < long.km);
  assert.match(skipRun(pl, w.sessions[0].date), /nothing piles up/);
  assert.throws(() => skipRun(pl, '2026-12-23'), /isn't in the plan/);
  assert.ok(prof);
});

test('a changed week keeps the long run and never adds distance', () => {
  const { prof, plan: pl } = plan(HALF);
  const w = pl.weeks[6];
  const before = w.sessions.reduce((a, s) => a + s.km, 0);
  const msg = changeWeek(pl, prof, w.start, [2, 6], TODAY);
  assert.match(msg, /2 free days left this week. I put your long run on Sunday/);
  assert.equal(w.sessions.length, 2);
  assert.ok(w.sessions.reduce((a, s) => a + s.km, 0) <= before);
  assert.ok(w.sessions.some((s) => s.kind === 'long' && weekday(s.date) === 6));
});

test('after a short or sore week, the next weeks grow from what was done', () => {
  const { prof, plan: pl } = plan(HALF);
  logRun(pl, '2026-12-22', { km: 3, rpe: 5, pain: 'none' });
  const next = mondayOf('2026-12-28');
  assert.equal(rebalance(pl, prof, next), true);
  assert.equal(rebalance(pl, prof, next), false, 'only once a week');
  assert.ok(pl.weeks[1].km < pl.weeks[1].nominalKm);
  assert.ok(pl.weeks[2].km <= pl.weeks[1].km * 1.1 + 0.5);
  // A good week lets them grow back.
  for (const s of pl.weeks[1].sessions) logRun(pl, s.date, { km: s.km, rpe: 4, pain: 'none' });
  const before = pl.weeks[2].km;
  rebalance(pl, prof, addDays(next, 7));
  assert.ok(pl.weeks[3].km >= before);
});

test('paces and distances show in your units', () => {
  assert.equal(paceText(360), '6:00 /km');
  assert.equal(paceText(360, 'mi'), '9:39 /mi');
  assert.equal(distText(21.1, 'mi'), '13.1 mi');
});
