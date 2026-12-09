import test from 'node:test';
import assert from 'node:assert/strict';
import { review, newSrs, buildQueue, startOfDay, GRADES } from '../../extension/lib/srs.js';

const DAY = 86400000;
const now = new Date(2026, 11, 9, 10, 0).getTime();

test('good answers grow the interval 1 → 3 → ~8 days', () => {
  let s = newSrs();
  s = review(s, GRADES.GOOD, now);
  assert.equal(s.interval, 1);
  assert.equal(s.due, startOfDay(now) + DAY);
  s = review(s, GRADES.GOOD, s.due);
  assert.equal(s.interval, 3);
  s = review(s, GRADES.GOOD, s.due);
  assert.equal(s.interval, 8); // round(3 * 2.5)
});

test('again resets, lowers ease, and is due in 10 minutes', () => {
  let s = review(review(newSrs(), GRADES.GOOD, now), GRADES.GOOD, now + DAY);
  s = review(s, GRADES.AGAIN, now + 4 * DAY);
  assert.equal(s.reps, 0);
  assert.equal(s.lapses, 1);
  assert.equal(s.ease, 2.3);
  assert.equal(s.due, now + 4 * DAY + 600000);
});

test('ease never drops below 1.3', () => {
  let s = newSrs();
  for (let i = 0; i < 20; i++) s = review(s, GRADES.AGAIN, now);
  assert.equal(s.ease, 1.3);
});

test('easy beats good beats hard', () => {
  const base = review(review(newSrs(), GRADES.GOOD, now), GRADES.GOOD, now);
  const [h, g, e] = [GRADES.HARD, GRADES.GOOD, GRADES.EASY].map((x) => review(base, x, now).interval);
  assert.ok(h < g && g < e, `${h} ${g} ${e}`);
});

test('queue: due reviews first, then capped new cards (newest first), known excluded', () => {
  const cards = {
    a: { word: 'a', addedAt: 1, srs: newSrs() },
    b: { word: 'b', addedAt: 3, srs: newSrs() },
    c: { word: 'c', addedAt: 2, srs: newSrs() },
    d: { word: 'd', srs: { ...newSrs(), last: now - DAY, due: now - 1000 } },
    e: { word: 'e', srs: { ...newSrs(), last: now - DAY, due: now + 5 * DAY } },
    k: { word: 'k', known: true, srs: newSrs() },
  };
  const q = buildQueue(cards, { now, newPerDay: 2 }).map((c) => c.word);
  assert.deepEqual(q, ['d', 'b', 'c']);
  assert.deepEqual(buildQueue(cards, { now, newPerDay: 2, newSeenToday: 2 }).map((c) => c.word), ['d']);
});
