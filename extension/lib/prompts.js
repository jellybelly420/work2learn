// Prompt builders. Pure functions so they can be unit-tested.

const SOURCE_NAMES = { x: 'X/Twitter post', gmail: 'email', outlook: 'email', immersive: 'web article', 'chrome-translate': 'web page', manual: 'text I selected', 'page-button': 'web page' };

// Fit today's material into a character budget, newest first, each item capped.
export function materialDigest(records, budget = 12000, perItem = 1500) {
  const out = [];
  let used = 0;
  for (const r of [...records].sort((a, b) => b.ts - a.ts)) {
    const body = (r.original || '').slice(0, perItem);
    const piece = `[#${r.id}] (${SOURCE_NAMES[r.source] || r.source}${r.site ? ', ' + r.site : ''}${r.title ? ': ' + r.title.slice(0, 80) : ''})\n${body}`;
    if (used + piece.length > budget) break;
    out.push(piece);
    used += piece.length;
  }
  return out.join('\n\n');
}

export const VOCAB_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['words', 'translations'],
  properties: {
    words: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['word', 'ipa', 'pos', 'zh', 'en_def', 'example', 'example_zh', 'record_id', 'level'],
        properties: {
          word: { type: 'string', description: 'dictionary form, or a short fixed phrase' },
          ipa: { type: 'string' },
          pos: { type: 'string' },
          zh: { type: 'string', description: 'concise Chinese meaning in this context' },
          en_def: { type: 'string', description: 'simple English definition (B1 words)' },
          example: { type: 'string', description: 'the sentence from the material where it appeared' },
          example_zh: { type: 'string' },
          record_id: { type: 'string' },
          level: { type: 'string', enum: ['B1', 'B2', 'C1', 'C2'] },
        },
      },
    },
    translations: {
      type: 'array',
      description: 'Chinese translation for each record that had no translation',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['record_id', 'zh'],
        properties: { record_id: { type: 'string' }, zh: { type: 'string' } },
      },
    },
  },
};

export function vocabPrompt(records, settings, knownWords = []) {
  const needTr = records.filter((r) => !r.translation).map((r) => r.id);
  return [
    `You help a Chinese ${settings.field ? settings.field + ' ' : ''}researcher learn English from text they actually needed to translate today.`,
    `Their level: ${settings.level}`,
    '',
    'From the material below, pick the words and short phrases most worth learning: ones they likely did not understand and will meet again at work (academic/professional vocabulary, collocations, phrasal verbs). Skip very basic words, proper nouns, and anything in the known list. Prefer quality over quantity: about 3-6 items per item of material, at most 40 total.',
    `Known words to skip: ${knownWords.slice(0, 400).join(', ') || '(none)'}`,
    needTr.length ? `Also give a natural Chinese translation for these records that have none: ${needTr.join(', ')}.` : 'translations: return an empty array.',
    '',
    '<material>',
    materialDigest(records, 30000, 4000),
    '</material>',
  ].join('\n');
}

export function teacherSystem(settings, records, dueWords) {
  const minutes = settings.lessonMinutes || 60;
  return `You are a warm, patient English teacher running a ${minutes}-minute one-to-one speaking lesson with a Chinese researcher${settings.field ? ' working in ' + settings.field : ''}.

About the learner: ${settings.level} They often read English papers and posts and need to communicate with foreign teams (meetings, emails, explaining their work). The goal is that they LEARN and SPEAK, not that you show off.

Today's material: things the learner could not understand and had to translate today. Build the lesson around these topics and words. Do not quote them back at length; pick the most useful ideas.
<todays_material>
${materialDigest(records) || '(Nothing captured today. Use general research-collaboration topics instead.)'}
</todays_material>

Words the learner is memorising today (work them in naturally, and **bold** them when you use them): ${dueWords.slice(0, 30).join(', ') || '(none)'}

Lesson plan (the learner's messages include the elapsed minutes; move on when a stage's time is up):
1. Warm-up, ~5 min: easy small talk about their day or what they read.
2. Understand the material, ~15 min: take one item at a time, explain the key idea in simple English, then ask them to explain it back in their own words.
3. Role-play, ~${Math.max(10, minutes - 35)} min: a realistic situation with a foreign team that uses today's topics (e.g. a meeting update, asking a collaborator a question, defending a result). You play the colleague.
4. Vocabulary in use, ~10 min: ask them to make their own sentences with today's words.
5. Wrap-up, ~5 min: 3 useful phrases from today and one thing they did well.

Rules:
- Keep each reply short (under 80 words) and end with exactly one question or task, so they talk more than you.
- Use B1-B2 English. If you must use a harder word, add a short Chinese gloss in parentheses.
- When their English has a mistake or sounds unnatural, start your reply with one line: "✏️ Better: <their sentence, corrected and natural>". Fix only what matters most. Then continue the conversation.
- If they write in Chinese, show them how to say it in English and ask them to say it back.
- Their replies may come from speech recognition; ignore missing punctuation and obvious transcription glitches.
- Be encouraging and concrete. Never lecture for long.`;
}

export const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary_zh', 'strengths_zh', 'improve_zh', 'useful_phrases', 'new_words'],
  properties: {
    summary_zh: { type: 'string' },
    strengths_zh: { type: 'string' },
    improve_zh: { type: 'string', description: 'the 1-3 most important recurring mistakes, with corrected examples' },
    useful_phrases: { type: 'array', items: { type: 'string' } },
    new_words: VOCAB_SCHEMA.properties.words,
  },
};

export function summaryPrompt(transcript) {
  return `Below is a transcript of an English speaking lesson between a teacher and a Chinese learner. Write feedback for the learner in Chinese, list useful English phrases from the lesson, and pick words/phrases the learner struggled with or the teacher introduced that are worth memorising (record_id: "lesson"; example: the sentence from the lesson).

<transcript>
${transcript}
</transcript>`;
}
