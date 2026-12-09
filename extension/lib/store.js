// All data lives in chrome.storage.local on this computer. Nothing is uploaded
// except what is sent to the Claude API when you ask for vocab or a lesson.
import { dayKey, newSrs } from './srs.js';

export const DEFAULT_SETTINGS = {
  apiKey: '',
  model: 'claude-opus-5-5',
  baseURL: '', // optional proxy / testing endpoint; empty = api.anthropic.com
  field: '',
  level: 'Listening and reading are OK; speaking is weak.',
  lessonMinutes: 60,
  newPerDay: 20,
  speakReplies: true,
  captureEnabled: true,
};

const area = () => chrome.storage.local;
let chain = Promise.resolve();
// Serialise read-modify-write so concurrent captures don't overwrite each other.
function locked(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

export async function getSettings() {
  const { settings } = await area().get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}
export function saveSettings(patch) {
  return locked(async () => {
    const s = { ...(await getSettings()), ...patch };
    await area().set({ settings: s });
    return s;
  });
}

export async function getRecords() {
  const { records } = await area().get('records');
  return records || [];
}

// Insert, or update when `rec.id` already exists (immersive pages grow as you scroll).
// Skips exact duplicates of the same original text within 24h.
export function upsertRecord(rec, now = Date.now()) {
  return locked(async () => {
    const records = await getRecords();
    const i = records.findIndex((r) => r.id === rec.id);
    if (i >= 0) {
      records[i] = { ...records[i], ...rec, updatedAt: now };
    } else {
      const dup = records.find((r) => r.hash && r.hash === rec.hash && now - r.ts < 86400000);
      if (dup) return { saved: false, reason: 'duplicate', id: dup.id };
      records.push({ ts: now, day: dayKey(now), ...rec });
    }
    await area().set({ records });
    return { saved: true, id: rec.id };
  });
}

export function updateRecords(fn) {
  return locked(async () => {
    const records = fn(await getRecords());
    await area().set({ records });
    return records;
  });
}

export async function getCards() {
  const { cards } = await area().get('cards');
  return cards || {};
}

// words: [{word, ipa, pos, zh, en_def, example, example_zh, record_id, level}]
export function addCards(words, now = Date.now()) {
  return locked(async () => {
    const cards = await getCards();
    let added = 0;
    for (const w of words) {
      const key = String(w.word || '').trim().toLowerCase();
      if (!key) continue;
      if (cards[key]) {
        // Seen again in new reading: keep progress, remember extra example.
        const c = cards[key];
        c.seen = (c.seen || 1) + 1;
        if (w.example && !(c.examples || []).includes(w.example)) c.examples = [...(c.examples || []), w.example].slice(-5);
        continue;
      }
      cards[key] = { ...w, word: key, addedAt: now, addedDay: dayKey(now), seen: 1, examples: w.example ? [w.example] : [], srs: newSrs() };
      added++;
    }
    await area().set({ cards });
    return added;
  });
}

export function updateCard(word, fn) {
  return locked(async () => {
    const cards = await getCards();
    if (!cards[word]) return null;
    cards[word] = fn(cards[word]);
    await area().set({ cards });
    return cards[word];
  });
}

export async function getLessons() {
  const { lessons } = await area().get('lessons');
  return lessons || [];
}
export function saveLesson(lesson) {
  return locked(async () => {
    const lessons = await getLessons();
    const i = lessons.findIndex((l) => l.id === lesson.id);
    if (i >= 0) lessons[i] = lesson;
    else lessons.push(lesson);
    await area().set({ lessons });
  });
}

export async function getStats() {
  const { stats } = await area().get('stats');
  return stats || {};
}
export function bumpStat(key, n = 1, now = Date.now()) {
  return locked(async () => {
    const stats = await getStats();
    const d = dayKey(now);
    stats[d] = stats[d] || {};
    stats[d][key] = (stats[d][key] || 0) + n;
    await area().set({ stats });
    return stats[d][key];
  });
}

export async function exportAll() {
  return area().get(null);
}
export async function importAll(data) {
  await area().set(data);
}
