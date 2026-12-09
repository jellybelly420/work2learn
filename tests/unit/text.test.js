import test from 'node:test';
import assert from 'node:assert/strict';
import '../../extension/lib/text.js';
const T = globalThis.W2LText;

test('X-style: translation appended under the original post', () => {
  const before = 'Andrej\n@karpathy\nThe bottleneck in most labs is not compute but the iteration speed of experiments.\nTranslate post\n12K\nReply';
  const after = before.replace('Translate post', 'Translated from English by Google\n大多数实验室的瓶颈不是算力，而是实验的迭代速度。\nShow original');
  const cap = T.diffCapture(before, after);
  assert.equal(cap.original, 'The bottleneck in most labs is not compute but the iteration speed of experiments.');
  assert.equal(cap.translation, '大多数实验室的瓶颈不是算力，而是实验的迭代速度。');
});

test('Gmail-style: body replaced in place', () => {
  const before = 'Hi Li,\nCould you share the preliminary results before Friday so we can align on the ablation plan?\nBest, Anna';
  const after = '李你好，\n你能在周五之前分享初步结果吗？这样我们可以就消融实验计划达成一致。\n祝好，Anna';
  const cap = T.diffCapture(before, after);
  assert.match(cap.original, /preliminary results/);
  assert.match(cap.translation, /消融实验/);
  assert.doesNotMatch(cap.original, /Best, Anna/); // too short to be prose
});

test('no Chinese appeared → no capture (e.g. a "Translate" menu just opened)', () => {
  assert.equal(T.diffCapture('Some long English sentence about protein folding here.', 'Some long English sentence about protein folding here.\nTranslate to: English, French'), null);
});

test('UI labels in Chinese are not mistaken for translations', () => {
  assert.equal(T.isChineseProse('翻译帖子'), false);
  assert.equal(T.isChineseProse('由 Google 从英语翻译'), true); // borderline label: >= 6 CJK chars
});

test('translate-label detection', () => {
  for (const s of ['Translate post', 'Translate message', 'See translation', '翻译帖子', '翻译推文', 'Show translation']) assert.ok(T.isTranslateLabel(s), s);
  for (const s of ['Show original', '显示原文', 'Reply', '', 'A very long sentence that happens to contain the word translation somewhere in it']) assert.ok(!T.isTranslateLabel(s), s);
});

test('long text is clipped', () => {
  const long = 'word '.repeat(3000);
  const cap = T.diffCapture(long + '\nThis is an English sentence with enough words.', long + '\nThis is an English sentence with enough words.\n这是一个足够长的中文翻译句子');
  assert.ok(cap.original.length <= 6001);
});
