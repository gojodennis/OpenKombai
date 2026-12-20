// OpenKombai Page Bridge — content script.
// Responds to {type: 'okb:collect'} messages from the side panel with the page snapshot:
// url, title, outerHTML (capped), visible text (capped), and React fiber/component info.

(() => {
  if (window.__okbBridgeInstalled) return;
  window.__okbBridgeInstalled = true;

  const MAX_HTML = 500000;
  const MAX_TEXT = 50000;

  function collectReact() {
    const seen = new Set();
    const components = [];
    let fiberCount = 0;
    let detected = false;

    const elements = Array.from(document.querySelectorAll('*')).slice(0, 3000);
    const roots = [];
    for (const el of elements) {
      const key = Object.keys(el).find(
        (k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance'),
      );
      if (key) {
        const fiber = el[key];
        if (fiber && typeof fiber === 'object') {
          roots.push(fiber);
          detected = true;
        }
        if (roots.length >= 24) break;
      }
    }
    if (!detected) {
      // React 15-style root marker or legacy global hook
      if (document.querySelector('[data-reactroot]')) detected = true;
    }

    const stack = roots.map((f) => ({ f, d: 0 }));
    let visited = 0;
    while (stack.length && visited < 9000 && fiberCount < 5000) {
      const { f, d } = stack.pop();
      if (!f || typeof f !== 'object') continue;
      visited++;
      fiberCount++;
      const t = f.type;
      let name = '';
      if (typeof t === 'function') name = t.displayName || t.name || '';
      else if (t && typeof t === 'object') name = t.displayName || (t.type && (t.type.displayName || t.type.name)) || '';
      if (name && /^[A-Z]/.test(name) && !seen.has(name) && components.length < 80) {
        seen.add(name);
        components.push(name);
      }
      if (d < 40) {
        if (f.child) stack.push({ f: f.child, d: d + 1 });
        if (f.sibling) stack.push({ f: f.sibling, d });
      }
    }
    return { detected, components, fiberCount };
  }

  function collect() {
    const html = '<!DOCTYPE html>\n' + document.documentElement.outerHTML.slice(0, MAX_HTML);
    const text = (document.body ? document.body.innerText || '' : '').slice(0, MAX_TEXT);
    return {
      url: location.href,
      title: document.title || '',
      html,
      text,
      react: collectReact(),
      capturedAt: Date.now(),
      source: 'extension',
    };
  }

  const listener = (msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'okb:collect') return undefined;
    try {
      sendResponse({ ok: true, payload: collect() });
    } catch (err) {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    }
    return true;
  };

  const runtime = typeof browser !== 'undefined' ? browser : chrome;
  runtime.runtime.onMessage.addListener(listener);
})();
