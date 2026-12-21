// Your goal, plan, runs, questions and settings, kept in the data folder: touchline.json for the
// plan and runs, config.json for settings and your key.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cleanProfile, makePlan, logRun, skipRun, changeWeek, rebalance, allSessions, weekOf, addDays, mondayOf, daysBetween } from './plan.js';
import { builtInFeedback } from './coach.js';

export class InputError extends Error {}
const newId = () => crypto.randomBytes(6).toString('hex');
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const para = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
export const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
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

export const DEFAULT_SETTINGS = { ai: { provider: 'anthropic', key: '', model: '' } };

export class Store {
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
