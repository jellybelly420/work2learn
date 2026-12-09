import test from 'node:test';
import assert from 'node:assert/strict';
import { start, waitFor } from './harness.js';

let h;
test.before(async () => { h = await start(); });
test.after(async () => { await h?.stop(); });

const bySource = async (src) => (await h.records()).filter((r) => r.source === src || (src === 'button' && r.source === 'page-button'));

test('X-style "Translate post" click is recorded with original + translation', async () => {
  const page = await h.ctx.newPage();
  await page.goto(h.base + '/x.html');
  await page.waitForTimeout(500);
  await page.click('text=Translate post');
  const [r] = await waitFor(async () => { const rs = (await h.records()).filter((x) => /bottlenecked/.test(x.original)); return rs.length && rs; });
  assert.equal(r.original, 'Most labs are bottlenecked not by compute but by how quickly they can iterate on experiments and discard bad ideas.');
  assert.equal(r.translation, '大多数实验室的瓶颈不在于算力，而在于它们迭代实验和淘汰坏想法的速度。');
  assert.match(r.url, /x\.html$/);
  assert.equal(r.title, 'Post on X');
  await page.close();
});

test('Gmail-style "Translate message" (in-place replacement) is recorded', async () => {
  const page = await h.ctx.newPage();
  await page.goto(h.base + '/gmail.html');
  await page.waitForTimeout(500);
  await page.click('#tm');
  const [r] = await waitFor(async () => { const rs = (await h.records()).filter((x) => /preliminary results/.test(x.original)); return rs.length && rs; });
  assert.match(r.translation, /消融实验计划/);
  assert.doesNotMatch(r.original, /Thanks, Anna|Translate message/);
  await page.close();
});

test('Immersive Translate pairs are recorded as one record that grows while scrolling', async () => {
  const page = await h.ctx.newPage();
  await page.goto(h.base + '/immersive.html');
  const r = await waitFor(async () => { const x = (await bySource('immersive')).find((y) => y.pairs?.length === 3); return x; }, { timeout: 12000 });
  assert.deepEqual(r.pairs[0], ['Reproducibility requires that the full training configuration be released alongside the paper.', '可复现性要求将完整的训练配置与论文一同发布。']);
  assert.ok(r.pairs.some(([o]) => /hyperparameter budget/.test(o)), 'late paragraph captured');
  assert.ok(!r.pairs.some(([o]) => o === 'Short.'), '"短。" is too short to be a translation');
  assert.equal((await bySource('immersive')).length, 1, 'one record per page');
  await page.close();
});

test("Chrome's built-in page translation is recorded", async () => {
  const page = await h.ctx.newPage();
  await page.goto(h.base + '/chrome-translate.html');
  await page.waitForTimeout(2000); // the extension snapshots the untranslated page after load
  await page.evaluate(() => window.simulateChromeTranslate());
  const [r] = await waitFor(async () => { const rs = await bySource('chrome-translate'); return rs.length && rs; });
  assert.match(r.original, /power law in model size/);
  assert.match(r.translation, /幂律/);
  await page.close();
});

test('clicks that are not translations record nothing', async () => {
  const before = (await h.records()).length;
  const page = await h.ctx.newPage();
  await page.goto(h.base + '/negative.html');
  await page.waitForTimeout(500);
  await page.click('#reply');
  await page.click('#settings');
  await page.waitForTimeout(3000);
  assert.equal((await h.records()).length, before);
  await page.close();
});

test('manual selection save (context menu / shortcut path) and duplicate guard', async () => {
  const txt = 'The reviewers found the rebuttal unconvincing because the effect size was marginal.';
  const r1 = await h.sw.evaluate((t) => globalThis.saveSelection(t, { url: 'https://example.org/paper', title: 'Paper' }), txt);
  const r2 = await h.sw.evaluate((t) => globalThis.saveSelection(t, { url: 'https://example.org/paper', title: 'Paper' }), txt);
  assert.equal(r1.saved, true);
  assert.deepEqual([r2.saved, r2.reason], [false, 'duplicate']);
  const m = (await h.records()).filter((r) => r.source === 'manual');
  assert.equal(m.length, 1);
  assert.equal(m[0].site, 'example.org');
});

test('daily page: records → vocab extraction → review → lesson → summary', async () => {
  const page = await h.ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(h.appUrl + '#settings');
  await page.fill('input[name=apiKey]', 'sk-ant-test');
  await page.fill('input[name=field]', 'machine learning');
  await page.click('details summary');
  await page.fill('input[name=baseURL]', h.base);
  await page.click('#settings-form button.primary');
  await page.waitForSelector('#settings-status:has-text("已保存")');

  // Today
  await page.click('nav [data-tab=today]');
  const n = (await h.records()).length;
  await waitFor(async () => (await page.locator('#records > li').count()) === n);
  assert.equal(n, 5);

  // Extract vocab
  await page.click('#extract');
  await page.waitForSelector('#extract-status:has-text("新增 4 个生词")');
  const vocabReq = h.log.at(-1);
  assert.equal(vocabReq.headers.authorization, 'Bearer sk-ant-test'); // SDK 1.x sends API keys as Bearer
  assert.equal(vocabReq.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.match(vocabReq.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.equal(vocabReq.body.model, 'claude-opus-5-5');
  assert.equal(vocabReq.body.fallbacks, 'default');
  assert.equal(vocabReq.body.output_config.format.type, 'json_schema');
  assert.match(JSON.stringify(vocabReq.body.messages), /bottlenecked not by compute/);
  const recs = await h.records();
  assert.ok(recs.every((r) => r.vocabDone));
  assert.equal(recs.find((r) => r.source === 'manual').translation, '手动记录的中文翻译');
  assert.equal(await page.isDisabled('#extract'), true);

  // Review: 4 new cards
  await page.click('nav [data-tab=review]');
  await page.waitForSelector('#c-word:not(:empty)');
  if (process.env.SHOT_DIR) {
    await page.keyboard.press('Space');
    await page.screenshot({ path: process.env.SHOT_DIR + '/review.png' });
    await page.reload();
    await page.waitForSelector('#c-word:not(:empty)');
  }
  assert.equal(await page.textContent('#review-progress'), '剩余 4');
  // grade the visible card and wait until the next one is shown
  const gradeKey = async (key) => {
    // before reveal: only the "show answer" button; after: only the grade buttons
    assert.deepEqual([await page.isVisible('#show'), await page.isVisible('#grade-row')], [true, false]);
    await page.keyboard.press('Space');
    assert.equal(await page.isVisible('.card .back'), true);
    assert.deepEqual([await page.isVisible('#show'), await page.isVisible('#grade-row')], [false, true]);
    await page.keyboard.press(key);
    await waitFor(async () => !(await page.isVisible('.card .back')) || !(await page.isHidden('#review-done')));
  };
  const first = await page.textContent('#c-word');
  assert.equal(await page.isVisible('.card .back'), false);
  await gradeKey('3'); // good
  assert.equal((await h.cards())[first].srs.interval, 1);
  const second = await page.textContent('#c-word');
  await gradeKey('1'); // again → comes back this session
  assert.equal((await h.cards())[second].srs.lapses, 1);
  await gradeKey('4');
  await gradeKey('4');
  assert.equal(await page.textContent('#c-word'), second, 'failed card is shown again');
  await page.click('#known');
  await page.waitForSelector('#review-done:not([hidden])');
  assert.equal((await h.cards())[second].known, true);

  // Lesson
  await page.click('nav [data-tab=lesson]');
  await page.click('#lesson-start');
  await page.waitForSelector('.msg.assistant:has-text("What did you read today?")');
  const firstTurn = h.log.at(-1).body;
  assert.equal(firstTurn.stream, true);
  assert.deepEqual(firstTurn.cache_control, { type: 'ephemeral' });
  assert.equal(firstTurn.output_config.effort, 'low');
  assert.match(firstTurn.system, /bottlenecked not by compute/);
  assert.match(firstTurn.system, /machine learning/);
  assert.match(firstTurn.system, /60-minute/);
  assert.equal(await page.locator('.msg.assistant strong').first().textContent(), 'bottleneck');

  await page.fill('#input', 'i read about how fast lab iterate');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.msg.assistant .fix:has-text("Better")');
  const secondTurn = h.log.at(-1).body;
  assert.equal(secondTurn.messages.length, 3);
  assert.equal(secondTurn.messages[2].content[0].text, 'i read about how fast lab iterate');
  assert.match(secondTurn.messages[2].content[1].text, /^\(minute \d+\)$/);
  assert.ok(!JSON.stringify(secondTurn.messages).includes('w2lMeta'), 'internal fields are not sent');

  const shots = process.env.SHOT_DIR;
  if (shots) await page.screenshot({ path: shots + '/lesson.png', fullPage: true });
  await page.click('#lesson-end');
  await page.waitForSelector('#lesson-summary:has-text("今天聊了实验迭代")');
  assert.ok((await h.cards()).discard, 'lesson words added to the deck');
  assert.match(h.log.at(-1).body.messages[0].content, /Learner: i read about how fast lab iterate/);

  // History
  await page.click('nav [data-tab=history]');
  await page.waitForSelector('#lessons:has-text("今天聊了实验迭代")');
  assert.deepEqual(errors, []);
  if (shots) {
    await page.click('nav [data-tab=today]');
    await page.screenshot({ path: shots + '/today.png', fullPage: true });
  }
  await page.close();
});

test('missing API key gives a clear message instead of a crash', async () => {
  await h.sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, apiKey: '' }, records: [{ id: 'z', ts: Date.now(), day: new Date().toLocaleDateString('sv'), source: 'manual', original: 'Some text to learn from here.' }] });
  });
  const page = await h.ctx.newPage();
  await page.goto(h.appUrl);
  await page.click('#extract');
  await page.waitForSelector('#extract-status.error:has-text("API Key")');
  await page.close();
});
