// Spaced repetition (SM-2 variant). Pure functions; times are ms epoch.
export const GRADES = { AGAIN: 0, HARD: 1, GOOD: 2, EASY: 3 };
const DAY = 86400000;

export function newSrs() {
  return { reps: 0, interval: 0, ease: 2.5, lapses: 0, due: 0, last: 0 };
}

export function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayKey(t = Date.now()) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function review(srs, grade, now = Date.now()) {
  const s = { ...newSrs(), ...srs, last: now };
  if (grade === GRADES.AGAIN) {
    s.reps = 0;
    s.lapses += 1;
    s.interval = 0;
    s.ease = Math.max(1.3, s.ease - 0.2);
    s.due = now + 10 * 60000; // see it again in this session
    return s;
  }
  s.reps += 1;
  if (s.reps === 1) s.interval = grade === GRADES.EASY ? 4 : 1;
  else if (s.reps === 2) s.interval = grade === GRADES.EASY ? 6 : grade === GRADES.HARD ? 2 : 3;
  else {
    const mult = grade === GRADES.HARD ? 1.2 : grade === GRADES.EASY ? s.ease * 1.3 : s.ease;
    s.interval = Math.max(s.interval + 1, Math.round(s.interval * mult));
  }
  if (grade === GRADES.HARD) s.ease = Math.max(1.3, s.ease - 0.15);
  if (grade === GRADES.EASY) s.ease += 0.15;
  s.due = startOfDay(now) + s.interval * DAY;
  return s;
}

// Today's queue: due reviews first (oldest due first), then up to `newPerDay`
// never-seen cards, newest captures first (today's reading matters most).
export function buildQueue(cards, { now = Date.now(), newPerDay = 20, newSeenToday = 0 } = {}) {
  const endOfToday = startOfDay(now) + DAY;
  const list = Object.values(cards).filter((c) => !c.known);
  const due = list
    .filter((c) => c.srs && c.srs.last > 0 && c.srs.due < endOfToday)
    .sort((a, b) => a.srs.due - b.srs.due);
  const fresh = list
    .filter((c) => !c.srs || c.srs.last === 0)
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    .slice(0, Math.max(0, newPerDay - newSeenToday));
  return [...due, ...fresh];
}
