// What the coach says after a run, and what it asks the AI for when you add your own key. The plan
// itself is always changed by the rules in plan.js, never by the AI.
import { KINDS, GOALS, DAYS, weekday, paceText, distText, allSessions, daysBetween } from './plan.js';

export const CARE = 'Touchline isn\'t medical advice. If something hurts, stop, rest, and see a doctor or physio if it doesn\'t settle.';

/** A short note after a run, without any AI. */
export function builtInFeedback(session, log, profile) {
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

export const FEEDBACK_SCHEMA = { type: 'object', additionalProperties: false, required: ['feedback'], properties: { feedback: { type: 'string', description: 'Two or three short sentences about this run: what went well and one practical tip.' } } };
export const ANSWER_SCHEMA = { type: 'object', additionalProperties: false, required: ['answer'], properties: { answer: { type: 'string', description: 'The answer, in a few short paragraphs at most.' } } };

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

export function feedbackAsk(plan, profile, session, change, today) {
  const l = session.log;
  return {
    system: RULES,
    text: `${context(plan, profile, today)}\n\nThe run to comment on: ${KINDS[session.kind].name} on ${session.date}, planned ${distText(session.km, profile.units)} (target effort ${KINDS[session.kind].rpe.join(' to ')} out of 10). Done: ${distText(Number(l.km) || 0, profile.units)} in ${l.minutes || '?'} minutes, effort ${l.rpe}/10, pain: ${l.pain}.${l.note ? ` The runner's note: "${l.note}"` : ''}\nWhat the app changed: ${change}`,
    schema: FEEDBACK_SCHEMA,
  };
}
export function questionAsk(plan, profile, question, today) {
  return { system: `${RULES}\nAnswer the runner's question about their running.`, text: `${context(plan, profile, today)}\n\nThe runner asks: ${question}`, schema: ANSWER_SCHEMA };
}

/** True if a question or note talks about pain or feeling unwell, so the answer starts with safety. */
export const soundsHurt = (t) => /\b(pain|hurts?|hurting|injur\w*|sprain\w*|swollen|swelling|chest|dizz\w*|faint\w*|numb\w*|shin splints?|stress fracture|can't breathe|breathless)\b/i.test(String(t ?? ''));
