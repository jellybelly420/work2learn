// Thin wrapper around the official Anthropic SDK (bundled in vendor/).
// Runs in the extension page; your API key never leaves this computer except
// to call the Claude API.
import Anthropic from '../vendor/anthropic.js';
import { VOCAB_SCHEMA, SUMMARY_SCHEMA, vocabPrompt, summaryPrompt } from './prompts.js';

const FALLBACK_MODELS = /^claude-(opus|sonnet|fable)-/;

function client(settings) {
  if (!settings.apiKey) throw new Error('请先在“设置”里填写 Claude API Key');
  return new Anthropic({
    apiKey: settings.apiKey,
    baseURL: settings.baseURL || undefined,
    dangerouslyAllowBrowser: true, // key is the user's own, stored locally
    maxRetries: 2,
  });
}

// Server-side refusal fallback where the model supports it.
function extras(settings) {
  return FALLBACK_MODELS.test(settings.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
}

function checkStop(msg) {
  if (msg.stop_reason === 'refusal') throw new Error('Claude 拒绝了这次请求' + (msg.stop_details?.explanation ? '：' + msg.stop_details.explanation : ''));
}

function textOf(msg) {
  return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

async function structured(settings, prompt, schema, effort = 'medium') {
  const stream = client(settings).beta.messages.stream({
    model: settings.model,
    max_tokens: 32000,
    output_config: { effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
    ...extras(settings),
  });
  const msg = await stream.finalMessage();
  checkStop(msg);
  if (msg.stop_reason === 'max_tokens') throw new Error('输出被截断，请减少一次处理的内容');
  return JSON.parse(textOf(msg));
}

export function extractVocab(settings, records, knownWords) {
  return structured(settings, vocabPrompt(records, settings, knownWords), VOCAB_SCHEMA);
}

export function summarizeLesson(settings, transcript) {
  return structured(settings, summaryPrompt(transcript), SUMMARY_SCHEMA);
}

// Streams one teacher turn. onText receives text deltas. Returns full text.
export async function teacherTurn(settings, system, messages, onText) {
  const stream = client(settings).beta.messages.stream({
    model: settings.model,
    max_tokens: 4000,
    output_config: { effort: 'low' }, // conversational: fast replies
    cache_control: { type: 'ephemeral' }, // the long system prompt + history is re-used every turn
    system,
    messages,
    ...extras(settings),
  });
  stream.on('text', (t) => onText(t));
  const msg = await stream.finalMessage();
  checkStop(msg);
  return textOf(msg);
}
