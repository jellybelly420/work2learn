// Pure text heuristics shared by the content script (classic script) and Node tests.
// Goal: given page text before and after a "translate" action, recover
// (original English, Chinese translation) without knowing each site's DOM.
(function (root) {
  const MAX = 6000;
  const CJK = /[㐀-鿿豈-﫿]/;

  function lines(text) {
    return String(text || '')
      .split(/\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }

  function hasCJK(s) {
    return CJK.test(s);
  }

  // Looks like a real English sentence/paragraph rather than UI chrome
  // ("Reply", "@handle", "12K", "Translate post").
  function isEnglishProse(s) {
    if (hasCJK(s)) return false;
    const letters = (s.match(/[A-Za-z]/g) || []).length;
    const nonSpace = s.replace(/\s/g, '').length || 1;
    const words = s.split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w)).length;
    return letters / nonSpace >= 0.6 && words >= 4 && s.length >= 20;
  }

  // Chinese text that is a translation, not a UI label like "翻译帖子".
  function isChineseProse(s) {
    const cjk = (s.match(new RegExp(CJK.source, 'g')) || []).length;
    return cjk >= 6;
  }

  function clip(s) {
    return s.length > MAX ? s.slice(0, MAX) + '…' : s;
  }

  // before/after: innerText of the same container around a translate action.
  // Returns null when nothing that looks like a translation appeared.
  function diffCapture(before, after) {
    const b = lines(before);
    const a = lines(after);
    const bSet = new Set(b);
    const translation = a.filter((l) => !bSet.has(l) && isChineseProse(l));
    if (!translation.length) return null;
    const original = b.filter(isEnglishProse);
    if (!original.length) return null;
    return { original: clip(original.join('\n')), translation: clip(translation.join('\n')) };
  }

  // Short label that means "translate this" (but not "show original").
  const TRANSLATE_LABEL = /(translat|翻译|翻譯|翻訳|번역)/i;
  const REVERT_LABEL = /(original|原文|show less|hide translation|隐藏翻译|撤销)/i;
  function isTranslateLabel(label) {
    const s = String(label || '').trim();
    if (!s || s.length > 40) return false;
    return TRANSLATE_LABEL.test(s) && !REVERT_LABEL.test(s);
  }

  // Cheap stable hash for de-duplication.
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  const api = { lines, hasCJK, isEnglishProse, isChineseProse, diffCapture, isTranslateLabel, hash, clip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.W2LText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
