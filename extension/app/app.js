import * as store from '../lib/store.js';
import { review, buildQueue, dayKey, GRADES } from '../lib/srs.js';
import { teacherSystem } from '../lib/prompts.js';
import { extractVocab, summarizeLesson, teacherTurn } from '../lib/ai.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SOURCE_LABEL = { x: 'X 翻译', gmail: 'Gmail 翻译', outlook: 'Outlook 翻译', immersive: '沉浸式翻译', 'chrome-translate': 'Chrome 网页翻译', manual: '手动记录', 'page-button': '网页翻译按钮' };

function status(el, msg, isError = false) {
  el.textContent = msg;
  el.classList.toggle('error', isError);
}

// ---------- tabs
function showTab(name) {
  $$('nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === name));
  location.hash = name;
  if (name === 'review') startReview();
  if (name === 'history') renderHistory();
}
$$('nav button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ---------- today
$('#day').value = dayKey();
$('#day').addEventListener('change', renderToday);

async function recordsForDay(day) {
  return (await store.getRecords()).filter((r) => r.day === day);
}

async function renderToday() {
  const day = $('#day').value;
  const recs = (await recordsForDay(day)).sort((a, b) => b.ts - a.ts);
  $('#records-empty').hidden = recs.length > 0;
  const pending = recs.filter((r) => !r.vocabDone).length;
  $('#today-summary').textContent = recs.length ? `${recs.length} 条记录，${pending} 条未抽取生词` : '';
  $('#extract').disabled = pending === 0;
  $('#records').innerHTML = recs
    .map(
      (r) => `<li data-id="${esc(r.id)}">
      <div class="meta"><span class="tag">${esc(SOURCE_LABEL[r.source] || r.source)}</span>
        <span>${new Date(r.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        ${r.url ? `<a href="${esc(r.url)}" target="_blank">${esc(r.title || r.url)}</a>` : ''}
        ${r.vocabDone ? '<span>✓ 已抽词</span>' : ''}
        <span class="grow"></span><button class="link" data-act="toggle">展开</button><button class="link" data-act="del">删除</button></div>
      <div class="clamp"><div class="orig">${esc(r.original)}</div>${r.translation ? `<div class="tr">${esc(r.translation)}</div>` : ''}</div></li>`,
    )
    .join('');
}

$('#records').addEventListener('click', async (e) => {
  const act = e.target.dataset.act;
  const li = e.target.closest('li');
  if (!act || !li) return;
  if (act === 'toggle') li.classList.toggle('open');
  if (act === 'del') {
    await store.updateRecords((rs) => rs.filter((r) => r.id !== li.dataset.id));
    renderToday();
  }
});

$('#extract').addEventListener('click', async () => {
  const btn = $('#extract');
  const st = $('#extract-status');
  const settings = await store.getSettings();
  const recs = (await recordsForDay($('#day').value)).filter((r) => !r.vocabDone);
  if (!recs.length) return;
  btn.disabled = true;
  status(st, `正在让 Claude 阅读 ${recs.length} 条记录并挑选生词…`);
  try {
    const cards = await store.getCards();
    const known = Object.values(cards).filter((c) => c.known).map((c) => c.word);
    const out = await extractVocab(settings, recs, known);
    const added = await store.addCards(out.words);
    const trById = Object.fromEntries((out.translations || []).map((t) => [t.record_id, t.zh]));
    const ids = new Set(recs.map((r) => r.id));
    await store.updateRecords((rs) => rs.map((r) => (ids.has(r.id) ? { ...r, vocabDone: true, translation: r.translation || trById[r.id] || '' } : r)));
    status(st, `新增 ${added} 个生词（共挑出 ${out.words.length} 个，重复的已合并）。去“生词背诵”开始吧。`);
    renderToday();
    refreshDue();
  } catch (err) {
    status(st, '抽取失败：' + err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// ---------- review
let queue = [];
let current = null;

async function refreshDue() {
  const s = await store.getSettings();
  const stats = (await store.getStats())[dayKey()] || {};
  const q = buildQueue(await store.getCards(), { newPerDay: s.newPerDay, newSeenToday: stats.newSeen || 0 });
  $('#due-count').textContent = q.length || '';
  return q;
}

async function startReview() {
  queue = await refreshDue();
  nextCard();
}

function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.rate = 0.95;
  speechSynthesis.speak(u);
}

function nextCard() {
  current = queue.shift() || null;
  $('#card-area').hidden = !current;
  $('#review-done').hidden = !!current;
  $('#review-progress').textContent = current ? `剩余 ${queue.length + 1}` : '';
  if (!current) return;
  $('#c-word').textContent = current.word;
  $('#c-ipa').textContent = current.ipa || '';
  const ex = (current.examples && current.examples[current.examples.length - 1]) || current.example || '';
  $('#c-example').textContent = ex;
  $('#c-pos').textContent = current.pos || '';
  $('#c-zh').textContent = current.zh || '';
  $('#c-def').textContent = current.en_def || '';
  $('#c-example-zh').textContent = current.example_zh || '';
  $('#c-source').textContent = current.addedDay ? `来自 ${current.addedDay} 的阅读` : '';
  $('.card .back').hidden = true;
  $('#grade-row').hidden = true;
  $('#show-row').hidden = false;
}

function reveal() {
  if (!current) return;
  $('.card .back').hidden = false;
  $('#grade-row').hidden = false;
  $('#show-row').hidden = true;
  speak(current.word);
}

let grading = false;
async function grade(g) {
  if (!current || $('#grade-row').hidden || grading) return;
  grading = true;
  const wasNew = !current.srs || current.srs.last === 0;
  const updated = await store.updateCard(current.word, (c) => ({ ...c, srs: review(c.srs, g) }));
  if (wasNew) await store.bumpStat('newSeen');
  await store.bumpStat('reviews');
  if (g === GRADES.AGAIN) queue.push(updated); // again later in this session
  grading = false;
  nextCard();
  refreshDue();
}

$('#show').addEventListener('click', reveal);
$('#c-say').addEventListener('click', () => current && speak(current.word));
$$('#grade-row [data-grade]').forEach((b) => b.addEventListener('click', () => grade(Number(b.dataset.grade))));
$('#known').addEventListener('click', async () => {
  if (!current) return;
  await store.updateCard(current.word, (c) => ({ ...c, known: true }));
  nextCard();
  refreshDue();
});
document.addEventListener('keydown', (e) => {
  if (!$('#review').classList.contains('active') || e.target.matches('input, textarea')) return;
  if (e.code === 'Space') { e.preventDefault(); reveal(); }
  if (['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key) - 1);
});

// ---------- lesson
let lesson = null; // {id, day, startedAt, system, messages: [{role, content}], summary}
const chat = $('#chat');

function minutesIn() {
  return lesson ? Math.floor((Date.now() - lesson.startedAt) / 60000) : 0;
}
setInterval(async () => {
  if (!lesson || lesson.summary) return;
  const s = await store.getSettings();
  $('#lesson-clock').textContent = `${minutesIn()} / ${s.lessonMinutes} 分钟`;
}, 5000);

function renderMsg(role, text) {
  const div = document.createElement('div');
  div.className = 'msg ' + role;
  setMsgText(div, text);
  chat.appendChild(div);
  div.scrollIntoView({ block: 'end' });
  return div;
}
function setMsgText(div, text) {
  const lines = String(text).split('\n');
  div.innerHTML = lines
    .map((l) => (l.startsWith('✏️') ? `<span class="fix">${esc(l)}</span>` : esc(l).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>') + '\n'))
    .join('')
    .trimEnd();
}
// The learner's text without the timer note we add for the teacher.
const visible = (m) => (typeof m.content === 'string' ? m.content : m.content.filter((b) => !b.w2lMeta).map((b) => b.text).join(''));

async function teacherSpeaks() {
  const settings = await store.getSettings();
  const div = renderMsg('assistant', '…');
  let acc = '';
  $('#send').disabled = true;
  try {
    const apiMessages = lesson.messages.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : m.content.map(({ type, text }) => ({ type, text })) }));
    const full = await teacherTurn(settings, lesson.system, apiMessages, (t) => {
      acc += t;
      setMsgText(div, acc);
      div.scrollIntoView({ block: 'end' });
    });
    setMsgText(div, full);
    lesson.messages.push({ role: 'assistant', content: full });
    await store.saveLesson(lesson);
    if ($('#speak-toggle').checked) speak(full.split('\n').filter((l) => !l.startsWith('✏️')).join(' ').replace(/\*\*/g, ''));
    status($('#lesson-status'), '');
  } catch (err) {
    div.remove();
    status($('#lesson-status'), '出错了：' + err.message, true);
  } finally {
    $('#send').disabled = false;
  }
}

$('#lesson-start').addEventListener('click', async () => {
  const settings = await store.getSettings();
  const day = dayKey();
  const lessons = await store.getLessons();
  const existing = lessons.find((l) => l.day === day && !l.summary);
  if (existing) {
    lesson = existing; // resume today's unfinished lesson
    chat.innerHTML = '';
    lesson.messages.forEach((m, i) => i > 0 && renderMsg(m.role, visible(m)));
    status($('#lesson-status'), '已恢复今天未结束的课程。');
    return;
  }
  const records = await recordsForDay(day);
  const q = buildQueue(await store.getCards(), { newPerDay: settings.newPerDay });
  lesson = {
    id: 'l-' + Date.now().toString(36),
    day,
    startedAt: Date.now(),
    recordIds: records.map((r) => r.id),
    system: teacherSystem(settings, records, q.map((c) => c.word)),
    messages: [{ role: 'user', content: [{ type: 'text', text: "Hi! I'm ready for today's lesson." }, { type: 'text', text: '(minute 0)', w2lMeta: true }] }],
  };
  chat.innerHTML = '';
  $('#lesson-summary').innerHTML = '';
  await teacherSpeaks();
});

async function sendLearner() {
  const text = $('#input').value.trim();
  if (!text || !lesson || lesson.summary || $('#send').disabled) return;
  $('#input').value = '';
  renderMsg('user', text);
  lesson.messages.push({ role: 'user', content: [{ type: 'text', text }, { type: 'text', text: `(minute ${minutesIn()})`, w2lMeta: true }] });
  await teacherSpeaks();
}
$('#composer').addEventListener('submit', (e) => { e.preventDefault(); sendLearner(); });
$('#input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendLearner(); }
});

$('#lesson-end').addEventListener('click', async () => {
  if (!lesson || lesson.messages.length < 3) return status($('#lesson-status'), '先多聊几句再总结吧。', true);
  const settings = await store.getSettings();
  status($('#lesson-status'), '正在总结这节课…');
  $('#lesson-end').disabled = true;
  try {
    const transcript = lesson.messages.slice(1).map((m) => `${m.role === 'user' ? 'Learner' : 'Teacher'}: ${visible(m)}`).join('\n');
    const sum = await summarizeLesson(settings, transcript);
    lesson.summary = sum;
    lesson.endedAt = Date.now();
    await store.saveLesson(lesson);
    const added = await store.addCards(sum.new_words);
    $('#lesson-summary').innerHTML = summaryHtml(sum) + `<p class="muted">已把 ${added} 个新词加入生词本。</p>`;
    status($('#lesson-status'), '');
    refreshDue();
  } catch (err) {
    status($('#lesson-status'), '总结失败：' + err.message, true);
  } finally {
    $('#lesson-end').disabled = false;
  }
});

function summaryHtml(s) {
  return `<div class="summary"><h3>这节课</h3><p>${esc(s.summary_zh)}</p>
  <h4>做得好的</h4><p>${esc(s.strengths_zh)}</p><h4>要改进的</h4><p>${esc(s.improve_zh)}</p>
  <h4>有用的表达</h4><ul>${s.useful_phrases.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>`;
}

// Speech input (Chrome's Web Speech API). macOS dictation (press Fn twice) also works in the box.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
$('#mic').addEventListener('click', () => {
  if (!SR) return status($('#lesson-status'), '这个浏览器不支持语音识别，可以用 macOS 听写（连按两下 Fn）。', true);
  if (rec) { rec.stop(); return; }
  rec = new SR();
  rec.lang = 'en-US';
  rec.interimResults = true;
  rec.continuous = true;
  const base = $('#input').value ? $('#input').value + ' ' : '';
  rec.onresult = (e) => {
    $('#input').value = base + [...e.results].map((r) => r[0].transcript).join(' ');
  };
  rec.onerror = (e) => status($('#lesson-status'), '语音识别出错：' + e.error + '（首次使用需允许麦克风）', true);
  rec.onend = () => { rec = null; $('#mic').classList.remove('listening'); };
  $('#mic').classList.add('listening');
  rec.start();
});

// ---------- history
async function renderHistory() {
  const lessons = (await store.getLessons()).slice().reverse();
  $('#lessons').innerHTML = lessons.length
    ? lessons
        .map((l) => `<li><div class="meta"><span class="tag">${esc(l.day)}</span><span>${l.messages.length - 1} 轮对话</span>${l.summary ? '' : '<span>（未结束）</span>'}</div>${l.summary ? summaryHtml(l.summary) : ''}</li>`)
        .join('')
    : '<p class="empty">还没有上过课。</p>';
}

// ---------- settings
const form = $('#settings-form');
async function loadSettings() {
  const s = await store.getSettings();
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') el.checked = !!s[el.name];
    else el.value = s[el.name] ?? '';
  }
  $('#speak-toggle').checked = !!s.speakReplies;
  if (!s.apiKey) status($('#settings-status'), '还没有填写 API Key：抽词和陪练需要它。', true);
}
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const patch = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    patch[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
  }
  await store.saveSettings(patch);
  status($('#settings-status'), '已保存');
});
$('#speak-toggle').addEventListener('change', (e) => store.saveSettings({ speakReplies: e.target.checked }));
$('#export').addEventListener('click', async () => {
  const data = await store.exportAll();
  if (data.settings) data.settings = { ...data.settings, apiKey: '' }; // never export the key
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `work2learn-${dayKey()}.json`;
  a.click();
});
$('#import').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const data = JSON.parse(await f.text());
  delete data.settings;
  await store.importAll(data);
  renderToday();
  refreshDue();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.records) renderToday();
});

// ---------- boot
loadSettings();
renderToday();
refreshDue();
showTab(location.hash.slice(1) || 'today');
