/* Touchline's app: your week's runs, logging a run, the whole plan, your runs and the coach. On
   GitHub Pages (or with #demo) it runs a demo with a made-up runner a few weeks into a plan: the same
   code as the server, on a pretend disk in this browser tab. Nothing is sent anywhere. */
(function () {
  'use strict';
  var E = window.TouchlineEngine;
  var P = E.plan;
  if (location.hash.indexOf('#demo') === 0) { try { sessionStorage.setItem('touchline-demo', '1'); } catch (e) { /* private mode */ } history.replaceState(null, '', location.pathname + '#/'); }
  var DEMO = location.hostname.endsWith('github.io') || location.protocol === 'file:' || (function () { try { return sessionStorage.getItem('touchline-demo') === '1'; } catch (e) { return false; } })();
  var S = null;
  var route = { view: 'week', arg: null };
  var ui = { week: null, busy: '', form: null, log: null, result: null, changing: null, q: '' };
  var $ = function (id) { return document.getElementById(id); };

  /* ------------------------------------------------------------ small helpers */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected') n[k] = Boolean(v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); });
    return n;
  }
  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 5200);
  }
  var pad = function (n) { return String(n).padStart(2, '0'); };
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dateText(d, opts) { return new Date(d + 'T12:00:00').toLocaleDateString(undefined, opts || { weekday: 'short', day: 'numeric', month: 'short' }); }
  function head(title, acts) { return el('div', { class: 'head' }, [el('h1', { text: title }), el('div', { class: 'acts' }, acts || [])]); }
  function field(label, input, hint) { return el('label', {}, [label, hint ? el('span', { class: 'hint', text: hint }) : null, input]); }
  var units = function () { return S.profile ? S.profile.units : 'km'; };
  var dist = function (km) { return P.distText(km, units()); };
  var toKm = function (v) { var n = Number(String(v).replace(',', '.')); return units() === 'mi' ? n * 1.609344 : n; };
  var fromKm = function (km) { return km ? String(Math.round((units() === 'mi' ? km / 1.609344 : km) * 10) / 10) : ''; };
  var sessions = function () { return S.plan ? S.plan.weeks.reduce(function (a, w) { return a.concat(w.sessions); }, []) : []; };
  var sessionOn = function (d) { return sessions().filter(function (s) { return s.date === d && s.status !== 'rest'; })[0] || null; };
  var runOn = function (d) { return S.runs.filter(function (r) { return r.date === d; })[0] || null; };
  var STATUS = { done: ['Done', 'go'], skipped: ['Missed', ''], rest: ['Rest', 'ease'], planned: null };
  function download(name, text, type) {
    var a = el('a', { href: URL.createObjectURL(new Blob([text], { type: type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function weeksToGo() { var p = S.profile; return p.raceDate ? Math.max(0, Math.ceil(P.daysBetween(today(), p.raceDate) / 7)) : null; }

  /* ------------------------------------------------------------ talking to the server, or the demo */
  async function api(method, path, body) {
    if (body && typeof body === 'object' && !Array.isArray(body)) body = Object.assign({ today: today() }, body);
    if (DEMO) return demo(method, path, body);
    var url = path + (method === 'GET' ? (path.indexOf('?') >= 0 ? '&' : '?') + 'today=' + today() : '');
    var res = await fetch(url, { method: method, credentials: 'same-origin', headers: Object.assign({ 'X-Touchline': '1' }, body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
    var data = {};
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (res.status === 401) { showLogin(data.passwordSet); throw new Error(data.error || 'Please sign in.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    if ('runs' in data) S = data;
    return data;
  }
  async function act(method, path, body, done) {
    try { var r = await api(method, path, body); if (done) toast(done); render(); return r; } catch (e) { toast(e.message); render(); return null; }
  }

  /* ------------------------------------------------------------ the demo */
  var D = null;
  var NOAI = 'In the demo, nothing is sent to an AI, so the coach can\'t write anything new. With your own key it answers in a few seconds.';
  function demoState() { return JSON.parse(JSON.stringify(E.appState(D, { passwordSet: true, demo: true, today: today() }))); }
  async function demo(method, path, body) {
    var parts = path.split('?');
    var route = parts[0];
    var data = {};
    if (/\/coach$/.test(route) || route === '/api/ask') throw new Error(NOAI);
    if (route !== '/api/state') { var r = E.handle(D, method, route, body, new URLSearchParams(parts[1] || '')); if (!r) throw new Error('Not found.'); data = r.data; }
    S = Object.assign(demoState(), data);
    return S;
  }
  function demoSeed() {
    D = new E.Store('demo');
    var t = today(), start = P.addDays(P.mondayOf(t), -21);
    D.setProfile({ goal: 'half', raceName: 'Riverside Half', raceDate: P.addDays(P.mondayOf(t), 7 * 9 + 6), days: [1, 3, 5], longDay: 5, weeklyKm: 18, longestKm: 9, easyPace: 375, units: 'km' }, start);
    var feel = [4, 5, 4, 6, 5, 9, 4, 5, 4];
    var i = 0;
    P.allSessions(D.plan).filter(function (s) { return s.date < t; }).forEach(function (s) {
      var f = feel[i++ % feel.length];
      if (i === 5) { D.skip(s.date, t); return; }
      var km = Math.round(s.km * (f > 7 ? 0.95 : 1.02) * 10) / 10;
      D.logRun({ date: s.date, km: km, minutes: Math.round(km * (s.kind === 'tempo' ? 5.6 : 6.2) * 10) / 10, rpe: f, pain: 'none', note: f > 7 ? 'Legs heavy, windy along the river.' : '' }, t);
    });
    D.refresh(t);
    var last = D.runs[0];
    if (last) D.setFeedback(last.date, 'Nicely judged. You kept it easy and finished feeling fresh, which is exactly what this run is for. Next time, try the last ten minutes a touch quicker if you still feel good.');
    D.addQuestion('How fast should my easy runs be?', 'Slow enough that you could talk in full sentences the whole way. For you that\'s roughly 6:15 to 6:45 per km right now. If in doubt, go slower: easy runs build your engine without tiring you for the long run.', 'ai');
  }

  /* ------------------------------------------------------------ this week */
  function currentWeek() {
    var t = today(), w = S.plan.weeks.filter(function (x) { return t >= x.start && t < P.addDays(x.start, 7); })[0];
    return w || (t < S.plan.weeks[0].start ? S.plan.weeks[0] : S.plan.weeks[S.plan.weeks.length - 1]);
  }
  function viewWeek() {
    if (!S.profile) return viewSetup();
    var p = S.profile, g = P.GOALS[p.goal];
    var w = ui.week ? S.plan.weeks.filter(function (x) { return x.start === ui.week; })[0] || currentWeek() : currentWeek();
    var idx = S.plan.weeks.indexOf(w);
    var tot = P.weekTotals(w);
    var t = today();
    var todays = w.sessions.filter(function (s) { return s.date >= t && s.status === 'planned'; })[0];
    var togo = weeksToGo();
    var phase = { start: 'Getting started', base: 'Base', build: 'Building', peak: 'Peak', lighter: 'Lighter week', taper: 'Taper', race: 'Race week' }[w.phase];
    var days = [];
    for (var d = 0; d < 7; d++) {
      var date = P.addDays(w.start, d);
      var s = w.sessions.filter(function (x) { return x.date === date; })[0];
      var st = s ? STATUS[s.status] : null;
      days.push(el('div', { class: 'day' + (date === t ? ' today' : '') + (s ? ' ' + s.status : ' rest') }, [
        el('div', { class: 'dn' }, [el('span', { text: dateText(date, { weekday: 'short' }) }), el('span', { text: String(new Date(date + 'T12:00:00').getDate()) })]),
        s && s.status !== 'rest' ? el('div', { class: 'what', text: P.KINDS[s.kind].name }) : el('div', { class: 'what mute', text: s && s.status === 'rest' ? 'Rest' : 'Rest day' }),
        s && s.status !== 'rest' ? el('div', { class: 'km', text: s.status === 'done' && s.log ? dist(s.log.km) : s.kind === 'runwalk' ? s.minutes + ' min' : dist(s.km) }) : null,
        st ? el('span', { class: 'badge ' + st[1], text: st[0] }) : s && s.eased ? el('span', { class: 'badge ease', text: 'Eased' }) : null,
        s && s.status !== 'rest' ? el('a', { class: 'open', href: '#/run/' + date, text: s.status === 'planned' && date <= t ? 'Log it' : 'Details' }) : null,
      ]));
    }
    return [
      head(g.name + (p.raceName ? ': ' + p.raceName : ''), [el('a', { class: 'btn small', href: '#/plan', text: 'Whole plan' })]),
      el('div', { class: 'goalline' }, [togo !== null ? el('span', { class: 'badge acc', text: togo === 0 ? 'Race week' : togo + ' week' + (togo === 1 ? '' : 's') + ' to go' }) : null, el('span', { class: 'mute', text: 'Week ' + w.n + ' of ' + S.plan.weeks.length + ' · ' + phase })]),
      S.plan.warnings.length ? el('section', { class: 'card warn' }, S.plan.warnings.map(function (x) { return el('p', { text: x }); })) : null,
      el('div', { class: 'head' }, [
        el('h2', { text: w === currentWeek() ? 'This week' : 'Week of ' + dateText(w.start, { day: 'numeric', month: 'short' }) }),
        el('div', { class: 'acts' }, [
          el('button', { class: 'btn small', type: 'button', text: '← Week before', disabled: idx <= 0, onclick: function () { ui.week = S.plan.weeks[idx - 1].start; ui.changing = null; render(); } }),
          w !== currentWeek() ? el('button', { class: 'btn small', type: 'button', text: 'Back to this week', onclick: function () { ui.week = null; ui.changing = null; render(); } }) : null,
          el('button', { class: 'btn small', type: 'button', text: 'Week after →', disabled: idx >= S.plan.weeks.length - 1, onclick: function () { ui.week = S.plan.weeks[idx + 1].start; ui.changing = null; render(); } }),
        ]),
      ]),
      el('div', { class: 'stats' }, [
        el('div', {}, [el('span', { class: 'eyebrow', text: 'Distance' }), el('b', { text: (units() === 'mi' ? fromKm(tot.done) : tot.done) + ' / ' + dist(tot.planned) }), el('div', { class: 'bar' }, [barSpan(tot.planned ? tot.done / tot.planned : 0)])]),
        el('div', {}, [el('span', { class: 'eyebrow', text: 'Runs' }), el('b', { text: tot.ran + ' of ' + tot.runs })]),
        el('div', {}, [el('span', { class: 'eyebrow', text: 'Long run' }), el('b', { text: (function () { var l = w.sessions.filter(function (s) { return s.kind === 'long' || s.kind === 'mp' || s.kind === 'race'; })[0]; return l ? dist(l.km) : 'None'; })() })]),
      ]),
      el('div', { class: 'days' }, days),
      todays ? el('section', { class: 'card' }, [
        el('div', { class: 'session' }, [
          el('div', {}, [el('p', { class: 'eyebrow', text: todays.date === t ? 'Today' : 'Next: ' + dateText(todays.date) }), el('div', { class: 'big', text: P.KINDS[todays.kind].name + (todays.kind === 'runwalk' ? '' : ' · ' + dist(todays.km)) }), el('p', { text: todays.detail }), el('p', { class: 'hint', text: 'Aim for an effort of ' + P.KINDS[todays.kind].rpe.join(' to ') + ' out of 10' + (todays.kind !== 'runwalk' ? ', about ' + todays.minutes + ' minutes.' : '.') }), todays.eased ? el('p', { class: 'hint', text: todays.eased }) : null]),
          el('div', { class: 'acts' }, [todays.date <= t ? el('a', { class: 'btn primary', href: '#/run/' + todays.date, text: 'Log this run' }) : null]),
        ]),
      ]) : null,
      lastCoach(w),
      ui.changing === w.start ? changeForm(w) : (P.addDays(w.start, 6) >= t ? el('p', {}, [el('button', { class: 'link', type: 'button', text: 'My week changed', onclick: function () { ui.changing = w.start; render(); } }), el('span', { class: 'hint', text: '  Choose the days you can still run and the week is rebuilt.' })]) : null),
    ];
  }
  function barSpan(f) { var s = el('span'); s.style.width = Math.round(Math.min(1, f) * 100) + '%'; return s; }
  function lastCoach(w) {
    var r = S.runs.filter(function (x) { return x.date >= w.start && x.date < P.addDays(w.start, 7); })[0];
    if (!r) return null;
    return el('section', { class: 'card' }, [el('p', { class: 'eyebrow', text: 'After ' + dateText(r.date) }), el('p', { text: r.change }), el('div', { class: 'coach' }, [el('span', { class: 'who', text: r.by === 'ai' ? 'Coach' : 'Touchline' }), r.feedback])]);
  }
  function changeForm(w) {
    var t = today();
    var free = P.DAYS.map(function (n, d) { var date = P.addDays(w.start, d); return { d: d, n: n, date: date, past: date < t, on: w.sessions.some(function (s) { return s.date === date && s.status === 'planned'; }) }; });
    var boxes = free.map(function (f) { return el('label', { title: f.n }, [el('input', { type: 'checkbox', value: String(f.d), checked: f.on, disabled: f.past }), f.n.slice(0, 3)]); });
    return el('section', { class: 'card form' }, [
      el('h2', { text: 'Which days can you run this week?' }),
      el('div', { class: 'weekdays' }, boxes),
      el('p', { class: 'hint', text: 'The runs left this week are fitted into these days. Nothing is added, and the long run is kept if there\'s room.' }),
      el('div', { class: 'acts' }, [
        el('button', { class: 'btn primary', type: 'button', text: 'Rebuild the week', onclick: async function () {
          var days = boxes.map(function (b) { return b.querySelector('input'); }).filter(function (i) { return i.checked && !i.disabled; }).map(function (i) { return Number(i.value); });
          var r = await act('POST', '/api/weeks/' + w.start + '/days', { days: days });
          if (r) { ui.changing = null; toast(r.change); render(); }
        } }),
        el('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: function () { ui.changing = null; render(); } }),
      ]),
    ]);
  }

  /* ------------------------------------------------------------ one run */
  function viewRun(date) {
    if (!S.profile) return viewSetup();
    var s = sessionOn(date), r = runOn(date), t = today();
    if (ui.result && ui.result.date === date && r) return resultView(date, r, s);
    var title = s ? P.KINDS[s.kind].name : 'Extra run';
    var top = [head(title + ' · ' + dateText(date, { weekday: 'long', day: 'numeric', month: 'long' }), [el('a', { class: 'btn small', href: '#/', text: 'Back to the week' })])];
    if (s && s.status !== 'done') top.push(el('section', { class: 'card' }, [el('p', { class: 'eyebrow', text: 'Planned' }), el('div', { class: 'big num', text: s.kind === 'runwalk' ? s.minutes + ' min' : dist(s.km) }), el('p', { text: s.detail }), el('p', { class: 'hint', text: 'Effort ' + P.KINDS[s.kind].rpe.join(' to ') + ' out of 10.' }), s.eased ? el('p', { class: 'hint', text: s.eased }) : null]));
    if (r) return top.concat([resultCard(r, s), el('div', { class: 'acts' }, [el('button', { class: 'btn danger small', type: 'button', text: 'Remove this run', onclick: function () { if (confirm('Remove this run? The plan\'s changes after it stay as they are.')) act('DELETE', '/api/runs/' + date, undefined, 'Removed.'); } })])]);
    if (date > t) return top.concat([el('p', { class: 'mute', text: 'You can log this run once you\'ve done it.' })]);
    if (s && s.status === 'skipped') return top.concat([el('p', { class: 'mute', text: 'You marked this run as missed.' })]);
    return top.concat([logForm(date, s)]);
  }
  function logForm(date, s) {
    var f = ui.log && ui.log.date === date ? ui.log : (ui.log = { date: date, km: s ? fromKm(s.km) : '', minutes: '', rpe: s ? P.KINDS[s.kind].rpe[1] : 5, pain: 'none', note: '' });
    var rpeOut = el('output', { text: String(f.rpe) });
    var words = ['', 'Very easy', 'Easy', 'Easy', 'Comfortable', 'Steady', 'Steady', 'Comfortably hard', 'Hard', 'Very hard', 'All out'];
    var rpeWord = el('span', { class: 'mute', text: words[f.rpe] });
    var gpxIn = el('input', { type: 'file', accept: '.gpx,application/gpx+xml', class: 'visually-hidden', id: 'gpx', onchange: async function (ev) {
      var file = ev.target.files[0];
      if (!file) return;
      try { var r = await api('POST', '/api/gpx', { text: await file.text() }); f.km = fromKm(r.run.km); if (r.run.minutes) f.minutes = String(r.run.minutes); toast('Read ' + dist(r.run.km) + (r.run.minutes ? ' in ' + r.run.minutes + ' min' : '') + ' from the file. The route itself isn\'t kept.'); render(); } catch (e) { toast(e.message); }
    } });
    return el('section', { class: 'card form' }, [
      el('h2', { text: 'How did it go?' }),
      el('div', { class: 'acts' }, [gpxIn, el('label', { class: 'btn small', for: 'gpx', text: 'Fill in from a GPX file' }), el('span', { class: 'hint', text: 'From your watch or running app. Only the distance and time are kept.' })]),
      el('div', { class: 'two' }, [
        field('Distance (' + units() + ')', el('input', { inputmode: 'decimal', value: f.km, oninput: function (ev) { f.km = ev.target.value; } })),
        field('Time (minutes)', el('input', { inputmode: 'decimal', value: f.minutes, placeholder: 'Optional', oninput: function (ev) { f.minutes = ev.target.value; } })),
      ]),
      el('div', { class: 'rpe' }, [
        el('label', { for: 'rpe' }, ['How hard did it feel?']),
        el('div', { class: 'acts' }, [rpeOut, rpeWord]),
        el('input', { type: 'range', id: 'rpe', min: '1', max: '10', step: '1', value: String(f.rpe), oninput: function (ev) { f.rpe = Number(ev.target.value); rpeOut.textContent = ev.target.value; rpeWord.textContent = words[f.rpe]; } }),
        el('div', { class: 'scale' }, [el('span', { text: '1 · very easy' }), el('span', { text: '10 · all out' })]),
      ]),
      el('fieldset', {}, [el('legend', { text: 'Did anything hurt?' }), el('div', { class: 'pills' }, [['none', 'No'], ['niggle', 'A niggle'], ['pain', 'Yes, it hurt']].map(function (o) { return el('label', {}, [el('input', { type: 'radio', name: 'pain', value: o[0], checked: f.pain === o[0], onchange: function () { f.pain = o[0]; render(); } }), o[1]]); }))]),
      f.pain === 'pain' ? el('p', { class: 'coach', text: 'Thanks for saying. Touchline will give you rest days. If it hurts to walk, or it gets worse, see a doctor or physio before you run again.' }) : null,
      field('Notes', el('textarea', { rows: '2', value: f.note, placeholder: 'Optional: weather, how your legs felt', oninput: function (ev) { f.note = ev.target.value; } })),
      el('div', { class: 'acts' }, [
        el('button', { class: 'btn primary', type: 'button', text: 'Save run', onclick: async function () {
          var r = await act('POST', '/api/runs', { date: date, km: toKm(f.km), minutes: f.minutes === '' ? null : Number(f.minutes), rpe: f.rpe, pain: f.pain, note: f.note });
          if (!r) return;
          ui.log = null;
          ui.result = { date: date };
          render();
          if (S.settings.ai.hasKey && !DEMO) coachFor(date);
        } }),
        s && s.status === 'planned' ? el('button', { class: 'btn', type: 'button', text: 'I missed this run', onclick: async function () { var r = await act('POST', '/api/skip/' + date, {}); if (r) { toast(r.change); location.hash = '#/'; } } }) : null,
      ]),
    ]);
  }
  async function coachFor(date) {
    ui.busy = 'coach:' + date; render();
    try { await api('POST', '/api/runs/' + date + '/coach', {}); } catch (e) { toast(e.message); }
    ui.busy = ''; render();
  }
  function resultCard(r, s) {
    return el('section', { class: 'card' }, [
      el('p', { class: 'eyebrow', text: 'Logged' }),
      el('div', { class: 'big num', text: dist(r.km) + (r.minutes ? ' · ' + r.minutes + ' min' : '') }),
      el('p', { class: 'hint', text: 'Effort ' + r.rpe + ' out of 10' + (r.pain !== 'none' ? ' · ' + (r.pain === 'pain' ? 'it hurt' : 'a niggle') : '') + (r.note ? ' · ' + r.note : '') }),
      el('p', { text: r.change }),
      el('div', { class: 'coach' }, [el('span', { class: 'who', text: r.by === 'ai' ? 'Coach' : 'Touchline' }), ui.busy === 'coach:' + r.date ? el('span', {}, [el('span', { class: 'spin light' }), ' The coach is writing…']) : r.feedback]),
      S.settings.ai.hasKey || DEMO ? el('div', { class: 'acts' }, [el('button', { class: 'link', type: 'button', disabled: Boolean(ui.busy), text: r.by === 'ai' ? 'Ask the coach again' : 'Ask the coach about this run', onclick: function () { if (DEMO) toast(NOAI); else coachFor(r.date); } })]) : null,
    ]);
  }
  function resultView(date, r, s) {
    return [head('Run saved', [el('a', { class: 'btn primary small', href: '#/', text: 'Back to the week', onclick: function () { ui.result = null; } })]), resultCard(r, s)];
  }

  /* ------------------------------------------------------------ the whole plan */
  function viewPlan() {
    if (!S.profile) return viewSetup();
    var cur = currentWeek(), max = Math.max.apply(null, S.plan.weeks.map(function (w) { return Math.max(w.km, P.weekTotals(w).done); }).concat([1]));
    return [
      head('The plan', [el('a', { class: 'btn small', href: '#/settings', text: 'Change goal' })]),
      el('p', { class: 'mute', text: 'Built backwards from race day: a base, then building, a peak, and a taper so you start fresh. Every fourth week is lighter so your body can catch up.' }),
      el('section', { class: 'card' }, [el('table', { class: 'weeks' }, [
        el('thead', {}, [el('tr', {}, ['Week', 'Starts', 'Phase', 'Distance', ''].map(function (h) { return el('th', { text: h }); }))]),
        el('tbody', {}, S.plan.weeks.map(function (w) {
          var t = P.weekTotals(w), past = w.start < cur.start;
          var b1 = el('span', { class: past || w === cur ? 'done' : '' }); b1.style.width = Math.round((past || w === cur ? t.done : w.km) / max * 100) + '%';
          return el('tr', { class: w === cur ? 'now' : '' }, [
            el('td', { class: 'num', text: String(w.n) }),
            el('td', {}, [el('a', { href: '#/', text: dateText(w.start, { day: 'numeric', month: 'short' }), onclick: function () { ui.week = w.start; } })]),
            el('td', { text: { start: 'Getting started', base: 'Base', build: 'Building', peak: 'Peak', lighter: 'Lighter', taper: 'Taper', race: 'Race week' }[w.phase] }),
            el('td', { class: 'num', text: past || w === cur ? (units() === 'mi' ? fromKm(t.done) : t.done) + ' / ' + dist(t.planned) : w.phase === 'start' ? 'Run and walk' : dist(w.km) }),
            el('td', {}, [el('div', { class: 'volbar' }, [b1])]),
          ]);
        })),
      ])]),
    ];
  }

  /* ------------------------------------------------------------ runs and the coach */
  function viewRuns() {
    if (!S.profile) return viewSetup();
    return [
      head('Runs', [el('a', { class: 'btn small primary', href: '#/run/' + today(), text: 'Log a run' })]),
      !S.runs.length ? el('section', { class: 'card' }, [el('p', { class: 'mute', text: 'No runs yet. After your first run, log it on This week, and the plan starts to fit you.' })]) : null,
      el('div', { class: 'rlist' }, S.runs.map(function (r) {
        return el('section', { class: 'card' }, [
          el('div', { class: 'head' }, [el('h3', {}, [el('a', { href: '#/run/' + r.date, text: dateText(r.date) + ' · ' + (P.KINDS[r.kind] || P.KINDS.extra).name })]), el('span', { class: 'num', text: dist(r.km) + (r.minutes ? ' · ' + P.paceText(r.minutes * 60 / r.km, units()) : '') })]),
          el('p', { class: 'hint', text: 'Effort ' + r.rpe + '/10' + (r.pain !== 'none' ? ' · ' + (r.pain === 'pain' ? 'it hurt' : 'a niggle') : '') + (r.note ? ' · ' + r.note : '') }),
          el('div', { class: 'coach' }, [el('span', { class: 'who', text: r.by === 'ai' ? 'Coach' : 'Touchline' }), r.feedback]),
        ]);
      })),
    ];
  }
  function viewCoach() {
    if (!S.profile) return viewSetup();
    var q = el('textarea', { rows: '3', value: ui.q, placeholder: 'e.g. How should I pace my long run? What should I eat the night before the race?', 'aria-label': 'Your question', oninput: function (ev) { ui.q = ev.target.value; } });
    return [
      head('Coach'),
      el('section', { class: 'card form' }, [
        el('p', { class: 'mute', text: S.settings.ai.hasKey || DEMO ? 'Ask about pacing, your long run, race day, or anything in your plan. The coach knows your goal and your last few runs.' : 'Add your own Claude or OpenAI key in Settings to ask the coach questions. The plan and its changes work without it.' }),
        q,
        el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'button', disabled: Boolean(ui.busy), onclick: async function () {
          if (!ui.q.trim()) { toast('Type a question.'); return; }
          ui.busy = 'ask'; render();
          try { await api('POST', '/api/ask', { question: ui.q }); ui.q = ''; } catch (e) { toast(e.message); }
          ui.busy = ''; render();
        } }, [ui.busy === 'ask' ? el('span', { class: 'spin' }) : null, 'Ask'])]),
        el('p', { class: 'hint', text: 'The coach doesn\'t give medical advice. Questions about pain or feeling unwell get a plain answer to stop and see a professional.' }),
      ]),
      el('div', { class: 'rlist' }, S.questions.map(function (x) { return el('section', { class: 'card qa' }, [el('p', { class: 'q', text: x.q }), el('p', { class: 'a', text: x.a })]); })),
    ];
  }

  /* ------------------------------------------------------------ goal and settings */
  function setupForm() {
    var p = S.profile;
    var f = ui.form || (ui.form = { goal: p ? p.goal : 'half', raceName: p ? p.raceName : '', raceDate: p ? p.raceDate : '', days: p ? p.days.slice() : [1, 3, 5], longDay: p ? p.longDay : 5, weeklyKm: p ? fromKmU(p.weeklyKm, p.units) : '', longestKm: p ? fromKmU(p.longestKm, p.units) : '', pace: p ? paceIn(p.easyPace, p.units) : '', units: p ? p.units : 'km' });
    var goals = Object.keys(P.GOALS).map(function (k) { var g = P.GOALS[k]; return el('label', {}, [el('input', { type: 'radio', name: 'goal', value: k, checked: f.goal === k, onchange: function () { f.goal = k; render(); } }), g.name, el('span', { text: k === 'fitness' ? 'No race, 12 weeks' : g.km + ' km' })]); });
    var days = P.DAYS.map(function (n, d) { return el('label', { title: n }, [el('input', { type: 'checkbox', checked: f.days.indexOf(d) >= 0, onchange: function (ev) { if (ev.target.checked) f.days.push(d); else f.days = f.days.filter(function (x) { return x !== d; }); f.days.sort(); render(); } }), n.slice(0, 3)]); });
    var u = f.units;
    return el('section', { class: 'card form' }, [
      el('fieldset', {}, [el('legend', { text: 'What are you training for?' }), el('div', { class: 'goals' }, goals)]),
      f.goal !== 'fitness' ? el('div', { class: 'two' }, [field('Race name', el('input', { value: f.raceName, maxlength: '80', placeholder: 'Optional', oninput: function (ev) { f.raceName = ev.target.value; } })), field('Race date', el('input', { type: 'date', value: f.raceDate, min: today(), onchange: function (ev) { f.raceDate = ev.target.value; } }))]) : null,
      el('fieldset', {}, [el('legend', { text: 'Which days could you run in a usual week?' }), el('div', { class: 'weekdays' }, days), el('span', { class: 'hint', text: 'Two to six days. You can change any week later.' })]),
      el('div', { class: 'three' }, [
        field('Long run day', el('select', { onchange: function (ev) { f.longDay = Number(ev.target.value); } }, f.days.map(function (d) { return el('option', { value: String(d), selected: d === f.longDay, text: P.DAYS[d] }); }))),
        field('Running now, a week (' + u + ')', el('input', { inputmode: 'decimal', value: f.weeklyKm, placeholder: '0 if you\'re new', oninput: function (ev) { f.weeklyKm = ev.target.value; } })),
        field('Longest recent run (' + u + ')', el('input', { inputmode: 'decimal', value: f.longestKm, placeholder: 'In the last month', oninput: function (ev) { f.longestKm = ev.target.value; } })),
      ]),
      el('div', { class: 'two' }, [
        field('Easy pace (min per ' + u + ')', el('input', { value: f.pace, placeholder: 'e.g. ' + (u === 'mi' ? '10:30' : '6:30') + ', optional', oninput: function (ev) { f.pace = ev.target.value; } }), 'Used to guess how long each run takes.'),
        field('Units', el('select', { onchange: function (ev) { f.units = ev.target.value; render(); } }, [el('option', { value: 'km', selected: u === 'km', text: 'Kilometres' }), el('option', { value: 'mi', selected: u === 'mi', text: 'Miles' })])),
      ]),
      p ? el('p', { class: 'hint', text: 'Saving makes a new plan from today. Runs you\'ve logged are kept.' }) : null,
      el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'button', text: p ? 'Make a new plan' : 'Build my plan', onclick: async function () {
        var conv = function (v) { var n = Number(String(v || '0').replace(',', '.')); return f.units === 'mi' ? n * 1.609344 : n; };
        var m = /^(\d{1,2}):([0-5]\d)$/.exec(String(f.pace).trim());
        var pace = m ? (Number(m[1]) * 60 + Number(m[2])) / (f.units === 'mi' ? 1.609344 : 1) : null;
        if (f.pace && !m) { toast('Write the pace like 6:30.'); return; }
        var r = await act('PUT', '/api/profile', { goal: f.goal, raceName: f.raceName, raceDate: f.raceDate, days: f.days, longDay: f.longDay, weeklyKm: conv(f.weeklyKm), longestKm: conv(f.longestKm), easyPace: pace, units: f.units });
        if (r) { ui.form = null; ui.week = null; location.hash = '#/'; render(); }
      } })]),
    ]);
  }
  function fromKmU(km, u) { return km ? String(Math.round((u === 'mi' ? km / 1.609344 : km) * 10) / 10) : ''; }
  function paceIn(sec, u) { var s = Math.round(u === 'mi' ? sec * 1.609344 : sec); return Math.floor(s / 60) + ':' + pad(s % 60); }
  function viewSetup() {
    return [head('Set up your plan'), el('p', { class: 'mute', text: 'Tell Touchline what you\'re training for and the days you have. It builds a plan backwards from race day, and adjusts it after every run.' }), setupForm(), el('p', { class: 'hint', text: S.setup.care })];
  }
  function viewSettings() {
    var s = S.settings;
    var provider = el('select', { disabled: s.ai.keyFromServer }, [el('option', { value: 'anthropic', selected: s.ai.provider === 'anthropic', text: 'Claude (Anthropic)' }), el('option', { value: 'openai', selected: s.ai.provider === 'openai', text: 'OpenAI' })]);
    var key = el('input', { type: 'password', autocomplete: 'off', placeholder: s.ai.hasKey ? 'A key is saved. Type a new one to replace it.' : 'Paste your API key', disabled: s.ai.keyFromServer });
    var model = el('input', { value: s.ai.model, maxlength: '80', placeholder: 'Leave it empty for the default' });
    var file = el('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', id: 'restore', onchange: async function (ev) {
      var f = ev.target.files[0];
      if (!f || !confirm('Replace everything here with this backup?')) return;
      try { await act('POST', '/api/restore', JSON.parse(await f.text()), 'Restored.'); } catch (e) { toast('That file isn\'t a Touchline backup.'); }
    } });
    return [
      head('Settings'),
      S.profile ? el('h2', { text: 'Your goal' }) : null,
      S.profile ? setupForm() : null,
      el('section', { class: 'card form' }, [el('h2', { text: 'The coach' }),
        el('p', { class: 'mute', text: 'The plan and its changes work on their own. With your own Claude or OpenAI key, the coach also writes a note after each run and answers your questions.' }),
        s.ai.keyFromServer ? el('p', { class: 'mute', text: 'This key is set on the server, so it can\'t be changed here.' }) : null,
        field('Service', provider), field('Key', key, 'Kept on your server. It never comes back to this page.'), field('Model', model, 'Optional.'),
        el('p', { class: 'hint', text: 'When you ask the coach, your goal, your last few runs and your notes on them go to this service.' }),
        el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'button', text: 'Save', onclick: function () { var b = { ai: { model: model.value } }; if (!s.ai.keyFromServer) { b.ai.provider = provider.value; if (key.value) b.ai.key = key.value; } act('PUT', '/api/settings', b, 'Saved.'); } })])]),
      el('section', { class: 'card form' }, [el('h2', { text: 'Backup' }),
        el('p', { class: 'mute', text: 'Download your goal, runs and questions as one file, or restore them on another Touchline.' }),
        el('div', { class: 'acts' }, [
          el('button', { class: 'btn', type: 'button', text: 'Download a backup', onclick: async function () { if (DEMO) { var r = await api('GET', '/api/backup'); download('touchline-' + today() + '.json', JSON.stringify(r.backup, null, 1), 'application/json'); } else location.href = '/api/backup.json?today=' + today(); } }),
          file, el('label', { class: 'btn', for: 'restore', text: 'Restore a backup' }),
        ])]),
      DEMO ? null : el('section', { class: 'card' }, [el('h2', { text: 'Sign out' }), el('button', { class: 'btn', type: 'button', text: 'Sign out', onclick: async function () { await fetch('/api/logout', { method: 'POST', headers: { 'X-Touchline': '1' } }); location.reload(); } })]),
    ];
  }

  /* ------------------------------------------------------------ sign-in and routing */
  function showLogin(passwordSet) {
    $('shell').hidden = true;
    $('login').hidden = false;
    $('login-error').textContent = passwordSet === false ? 'Touchline only opens on the computer it runs on until you set TOUCHLINE_PASSWORD.' : '';
    $('login-password').focus();
  }
  $('login-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Touchline': '1' }, body: JSON.stringify({ password: $('login-password').value }) });
    var data = {};
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) { $('login-error').textContent = data.error || 'That didn\'t work.'; return; }
    boot();
  });
  function readRoute() {
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    if (parts[0] === 'run' && /^\d{4}-\d{2}-\d{2}$/.test(parts[1] || '')) route = { view: 'run', arg: parts[1] };
    else route = { view: ['plan', 'runs', 'coach', 'settings'].indexOf(parts[0]) >= 0 ? parts[0] : 'week', arg: null };
  }
  function render() {
    if (!S) return;
    var main = $('main');
    var views = route.view === 'run' ? viewRun(route.arg) : route.view === 'plan' ? viewPlan() : route.view === 'runs' ? viewRuns() : route.view === 'coach' ? viewCoach() : route.view === 'settings' ? viewSettings() : viewWeek();
    main.replaceChildren.apply(main, views.filter(Boolean));
    var nav = route.view === 'run' ? 'week' : route.view;
    document.querySelectorAll('[data-nav]').forEach(function (a) { if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('care').textContent = S.setup.care;
  }
  window.addEventListener('hashchange', function () { var was = route.view; readRoute(); if (route.view !== 'run') ui.result = null; if (route.view !== was) ui.form = null; render(); window.scrollTo(0, 0); $('main').focus({ preventScroll: true }); });

  document.querySelector('[data-nav=week]').addEventListener('click', function () { ui.week = null; ui.changing = null; if (route.view === 'week') render(); });

  async function boot() {
    if (DEMO) { $('demo-bar').hidden = false; demoSeed(); S = demoState(); }
    else await api('GET', '/api/state');
    $('login').hidden = true;
    $('shell').hidden = false;
    readRoute();
    render();
  }
  boot().catch(function (e) { if (!$('login').hidden) return; document.body.appendChild(el('p', { class: 'error pad', text: e.message })); });
})();
