// Starts: a fixture web server + a fake Claude API (same port), and Chrome with the extension loaded.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
export const EXT = path.resolve(here, '../../extension');
const FIX = path.resolve(here, '../fixtures');

function sse(res, text) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' });
  const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  ev('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'mock', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
  ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
  for (const chunk of text.match(/.{1,12}/gs)) ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: chunk } });
  ev('content_block_stop', { index: 0 });
  ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } });
  ev('message_stop', {});
  res.end();
}

const word = (w, zh, record_id = 'x') => ({ word: w, ipa: '/x/', pos: 'n.', zh, en_def: 'def of ' + w, example: `Example with ${w}.`, example_zh: '例句', record_id, level: 'B2' });

export function fakeClaude(body) {
  const props = body.output_config?.format?.schema?.properties || {};
  if (props.translations) {
    const ids = [...JSON.stringify(body.messages).matchAll(/\[#([^\]]+)\]/g)].map((m) => m[1]);
    const manual = ids.find((id) => id.startsWith('m-'));
    return JSON.stringify({
      words: [word('bottleneck', '瓶颈', ids[0]), word('iterate', '迭代'), word('ablation', '消融实验'), word('deduplicate', '去重'), word('bottleneck', '瓶颈（重复）')],
      translations: manual ? [{ record_id: manual, zh: '手动记录的中文翻译' }] : [],
    });
  }
  if (props.summary_zh) {
    return JSON.stringify({ summary_zh: '今天聊了实验迭代。', strengths_zh: '敢开口。', improve_zh: '注意时态。', useful_phrases: ['iterate quickly'], new_words: [word('discard', '舍弃', 'lesson')] });
  }
  const turns = body.messages.filter((m) => m.role === 'user').length;
  return turns === 1 ? 'Hi! Today we will talk about a **bottleneck** in labs. What did you read today?' : "✏️ Better: I read about how fast labs iterate.\nGreat! Why does **iteration** speed matter?";
}

export async function start() {
  const log = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' });
      return res.end();
    }
    if (req.url.startsWith('/v1/messages')) {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw);
        log.push({ headers: req.headers, body });
        const text = fakeClaude(body);
        if (body.stream) return sse(res, text);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model: 'mock', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }));
      });
      return;
    }
    const f = path.join(FIX, path.basename(req.url.split('?')[0]));
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2l-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    // Branded Google Chrome ignores --load-extension (since v137); use Chromium or Chrome for Testing.
    executablePath: process.env.CHROME_PATH || chromium.executablePath(),
    headless: false,
    args: ['--headless=new', '--no-proxy-server', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 }).catch(() => {
    throw new Error('Extension did not load. Use Chromium or Chrome for Testing (set CHROME_PATH); branded Chrome ignores --load-extension.');
  });
  const extId = new URL(sw.url()).host;
  const records = () => sw.evaluate(async () => (await chrome.storage.local.get('records')).records || []);
  const cards = () => sw.evaluate(async () => (await chrome.storage.local.get('cards')).cards || {});
  return {
    base, ctx, sw, extId, log, records, cards,
    appUrl: `chrome-extension://${extId}/app/index.html`,
    async stop() { await ctx.close(); server.close(); fs.rmSync(userDir, { recursive: true, force: true }); },
  };
}

export async function waitFor(fn, { timeout = 15000, every = 200 } = {}) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, every));
  }
  throw new Error('waitFor timed out; last value: ' + JSON.stringify(last));
}
