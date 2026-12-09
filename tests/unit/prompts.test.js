import test from 'node:test';
import assert from 'node:assert/strict';
import { materialDigest, teacherSystem, vocabPrompt, VOCAB_SCHEMA, SUMMARY_SCHEMA } from '../../extension/lib/prompts.js';
import { DEFAULT_SETTINGS } from '../../extension/lib/store.js';

const recs = [
  { id: 'r1', ts: 1, source: 'x', site: 'x.com', original: 'Old post about ablation studies.' },
  { id: 'r2', ts: 2, source: 'gmail', site: 'mail.google.com', original: 'Please send the rebuttal draft by Monday.' },
];

test('digest is newest first and respects the budget', () => {
  const d = materialDigest(recs);
  assert.ok(d.indexOf('rebuttal') < d.indexOf('ablation'));
  assert.equal(materialDigest(recs, 80).includes('ablation'), false);
});

test('teacher prompt contains material, due words, duration, and the speaking rules', () => {
  const s = teacherSystem({ ...DEFAULT_SETTINGS, field: 'genomics', lessonMinutes: 45 }, recs, ['rebuttal', 'ablation']);
  for (const needle of ['45-minute', 'genomics', 'rebuttal draft', 'rebuttal, ablation', '✏️ Better:', 'under 80 words']) assert.ok(s.includes(needle), needle);
});

test('teacher prompt still works with no captures', () => {
  assert.match(teacherSystem(DEFAULT_SETTINGS, [], []), /Nothing captured today/);
});

test('vocab prompt asks for translations only of untranslated records', () => {
  const p = vocabPrompt([{ ...recs[0], translation: '已有' }, recs[1]], DEFAULT_SETTINGS, ['compute']);
  assert.match(p, /have none: r2\./);
  assert.match(p, /Known words to skip: compute/);
});

// Structured outputs require every object to be closed and fully required.
function checkStrict(schema, path = '$') {
  if (schema.type === 'object') {
    assert.equal(schema.additionalProperties, false, path);
    assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort(), path);
    for (const [k, v] of Object.entries(schema.properties)) checkStrict(v, `${path}.${k}`);
  }
  if (schema.type === 'array') checkStrict(schema.items, path + '[]');
}
test('schemas are strict', () => {
  checkStrict(VOCAB_SCHEMA);
  checkStrict(SUMMARY_SCHEMA);
});
