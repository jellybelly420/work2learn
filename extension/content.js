// Watches for moments when YOU ask for a translation, and records
// (original, translation). Runs on every page; does nothing until a
// translation actually appears.
(() => {
  if (window.__w2l) return;
  window.__w2l = true;
  const T = globalThis.W2LText;
  const pageId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function send(record) {
    try {
      chrome.runtime.sendMessage({ type: 'w2l-capture', record: { url: location.href, title: document.title, ...record } });
    } catch (_) { /* extension reloaded; ignore */ }
  }

  function textOf(el) {
    return (el && (el.innerText || el.textContent)) || '';
  }

  // ---------- 1. Click-to-translate buttons (X "Translate post", Gmail "Translate message",
  // LinkedIn "See translation", Reddit, Outlook web, …). Site-agnostic: diff the
  // surrounding container's text before vs after the click.
  const CONTAINERS = 'article, [role="article"], [data-testid="tweet"], [role="listitem"], .adn, [data-message-id], [role="main"], main';

  function labelOf(el) {
    return (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || textOf(el);
  }

  function findTranslateTarget(start) {
    let el = start;
    for (let i = 0; el && el !== document.body && i < 6; i++, el = el.parentElement) {
      if (el.closest && el.closest('[class*="immersive-translate"]')) return null; // handled below
      if (T.isTranslateLabel(labelOf(el))) return el;
    }
    return null;
  }

  document.addEventListener('click', (ev) => {
    const btn = findTranslateTarget(ev.target);
    if (!btn) return;
    const container = btn.closest(CONTAINERS) || document.body;
    const before = textOf(container);
    let timer = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      obs.disconnect();
      const target = container.isConnected ? container : document.body;
      const cap = T.diffCapture(before, textOf(target));
      if (cap) send({ id: 'c-' + T.hash(cap.original), hash: T.hash(cap.original), source: detectSite(), ...cap });
    };
    const obs = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(finish, 1200); // wait until the page stops changing
    });
    obs.observe(container.isConnected ? container : document.body, { childList: true, subtree: true, characterData: true });
    setTimeout(finish, 12000);
  }, true);

  function detectSite() {
    const h = location.hostname;
    if (/(^|\.)x\.com$|twitter\.com$/.test(h)) return 'x';
    if (/mail\.google\.com$/.test(h)) return 'gmail';
    if (/outlook\./.test(h)) return 'outlook';
    return 'page-button';
  }

  // ---------- 2. Immersive Translate (沉浸式翻译): it inserts translation
  // wrappers next to each original paragraph. One record per page, grown as you scroll.
  const IMM_SEL = '[class*="immersive-translate-target-wrapper"], [data-immersive-translate-translation-element-mark]';
  const seen = new WeakSet();
  const pairs = [];
  let immTimer = null;

  function harvestImmersive(root) {
    const nodes = root.matches && root.matches(IMM_SEL) ? [root] : root.querySelectorAll ? root.querySelectorAll(IMM_SEL) : [];
    for (const w of nodes) {
      if (seen.has(w)) continue;
      // nested marks: only take the outermost wrapper
      if (w.parentElement && w.parentElement.closest(IMM_SEL)) continue;
      const tr = textOf(w).trim();
      const parent = w.parentElement;
      if (!parent || !T.isChineseProse(tr)) continue;
      const clone = parent.cloneNode(true);
      clone.querySelectorAll(IMM_SEL).forEach((n) => n.remove());
      const orig = (clone.textContent || '').replace(/\s+/g, ' ').trim();
      if (!orig || T.hasCJK(orig)) continue;
      seen.add(w);
      pairs.push([orig, tr.replace(/\s+/g, ' ')]);
    }
    if (pairs.length) {
      clearTimeout(immTimer);
      immTimer = setTimeout(flushImmersive, 2500);
    }
  }

  function flushImmersive() {
    const kept = pairs.slice(0, 80);
    send({
      id: 'i-' + pageId,
      source: 'immersive',
      pairs: kept,
      original: T.clip(kept.map((p) => p[0]).join('\n')),
      translation: T.clip(kept.map((p) => p[1]).join('\n')),
    });
  }

  // ---------- 3. Chrome's built-in page translation (右键 → 翻成中文): Chrome
  // adds class "translated-ltr" to <html> and rewrites text in place, so we keep
  // a snapshot of the untranslated page.
  let snapshot = '';
  const takeSnapshot = () => {
    if (!/translated-/.test(document.documentElement.className)) snapshot = textOf(document.body).slice(0, 40000);
  };
  setTimeout(takeSnapshot, 1500);
  let chromeTranslated = false;

  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes' && m.target === document.documentElement) {
        const on = /translated-/.test(document.documentElement.className);
        if (on && !chromeTranslated) {
          chromeTranslated = true;
          const before = snapshot;
          setTimeout(() => {
            const cap = T.diffCapture(before, textOf(document.body));
            if (cap) send({ id: 'g-' + pageId, hash: T.hash(cap.original), source: 'chrome-translate', ...cap });
          }, 2500);
        } else if (!on) {
          chromeTranslated = false;
        }
      }
      if (m.type === 'childList') m.addedNodes.forEach((n) => n.nodeType === 1 && harvestImmersive(n));
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });

  // SPA navigation (X, Gmail): refresh the snapshot when the URL changes.
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(takeSnapshot, 1500);
    }
  }, 1000);
})();
