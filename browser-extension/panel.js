// OpenKombai Page Bridge — side panel logic.
// Collects the active tab's page through the content script, POSTs the payload
// to the desktop app's local extension inbox.

const api = typeof browser !== 'undefined' ? browser : chrome;

const $ = (id) => document.getElementById(id);
const inboxInput = $('inboxUrl');
const snippetOn = $('snippetOn');
const promptAdd = $('promptAdd');
const sendBtn = $('sendBtn');
const statusEl = $('status');
const preview = $('preview');
const previewTitle = $('previewTitle');
const previewUrl = $('previewUrl');
const previewStats = $('previewStats');

const DEFAULT_INBOX = 'http://127.0.0.1:18925/inspect';

function setStatus(text, kind) {
  statusEl.textContent = text;
  statusEl.className = `status ${kind || 'muted'}`;
}

async function loadSettings() {
  const stored = await api.storage.local.get(['inboxUrl', 'snippetOn']);
  inboxInput.value = stored.inboxUrl || DEFAULT_INBOX;
  if (typeof stored.snippetOn === 'boolean') snippetOn.checked = stored.snippetOn;
}

async function saveSettings() {
  await api.storage.local.set({ inboxUrl: inboxInput.value.trim() || DEFAULT_INBOX, snippetOn: snippetOn.checked });
}

async function activeTab() {
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function collectFromTab(tab) {
  try {
    return await api.tabs.sendMessage(tab.id, { type: 'okb:collect' });
  } catch {
    // Content script not present (e.g. tab opened before install). Inject and retry.
    if (api.scripting && api.scripting.executeScript) {
      await api.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      return await api.tabs.sendMessage(tab.id, { type: 'okb:collect' });
    }
    throw new Error('Could not reach the page content script.');
  }
}

async function send() {
  sendBtn.disabled = true;
  setStatus('Reading page…', 'muted');
  try {
    const tab = await activeTab();
    if (!tab || tab.id === undefined) throw new Error('No active tab.');
    if (/^(chrome|about|edge|moz-extension|chrome-extension):/i.test(tab.url || '')) {
      throw new Error('Browser internal pages cannot be inspected. Open a regular http(s) page.');
    }
    const res = await collectFromTab(tab);
    if (!res || !res.ok) throw new Error((res && res.error) || 'Content script returned no data.');
    const payload = res.payload;
    if (!snippetOn.checked) {
      // Still send a minimal payload with url/title so the desktop can reference the tab.
      payload.html = `<html><body><p>${payload.title || payload.url}</p></body></html>`;
      payload.text = '';
    }
    const note = promptAdd.value.trim();
    if (note) payload.note = note;

    setStatus('Sending to OpenKombai…', 'muted');
    const endpoint = inboxInput.value.trim() || DEFAULT_INBOX;
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      throw new Error(`Desktop app unreachable at ${endpoint}. Is OpenKombai running with the extension inbox enabled?`);
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok || json.ok === false) throw new Error(json.error || `Inbox returned HTTP ${response.status}`);

    preview.hidden = false;
    previewTitle.textContent = payload.title || '(untitled)';
    previewUrl.textContent = payload.url || '';
    const kb = (n) => `${Math.round(n / 1024)} KB`;
    previewStats.textContent = `HTML ${kb(payload.html.length)} · text ${kb(payload.text.length)} · React ${
      payload.react && payload.react.detected ? `yes (${payload.react.fiberCount} fibers, ${(payload.react.components || []).length} components)` : 'not detected'
    }`;
    setStatus('Sent. Open the Browser view in OpenKombai to attach it to chat.', 'ok');
    await saveSettings();
  } catch (err) {
    setStatus(String(err && err.message ? err.message : err), 'err');
  } finally {
    sendBtn.disabled = false;
  }
}

sendBtn.addEventListener('click', () => void send());
inboxInput.addEventListener('change', () => void saveSettings());
snippetOn.addEventListener('change', () => void saveSettings());
void loadSettings();
