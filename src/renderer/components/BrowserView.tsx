import { ArrowLeft, ArrowRight, RotateCw, Globe2, ScanSearch, Camera, ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuditResult, InboxEntry, InboxStatus, InspectionPayload } from '../../shared/types';
import { api, formatWhen, type DraftAttachment } from '../api';

interface Props {
  attachToChat: (att: DraftAttachment) => void;
  inboxTick: number;
}

interface WebviewEl extends HTMLElement {
  loadURL(url: string): Promise<void>;
  getURL(): string;
  reload(): void;
  goBack(): void;
  goForward(): void;
  canGoBack(): boolean;
  canGoForward(): boolean;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  capturePage(): Promise<{ toDataURL(): string }>;
}

const INSPECT_SCRIPT = `(() => {
  const MAX_HTML = 400000;
  const html = '<!DOCTYPE html>\\n' + document.documentElement.outerHTML.slice(0, MAX_HTML);
  const text = (document.body ? document.body.innerText : '').slice(0, 50000);
  let detected = false;
  const components = [];
  let fiberCount = 0;
  const seen = new Set();
  const roots = Array.from(document.querySelectorAll('*')).slice(0, 3000).map((el) => {
    const key = Object.keys(el).find((k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    return key ? el[key] : null;
  }).filter(Boolean);
  if (roots.length) {
    detected = true;
    const stack = roots.map((f) => ({ f, d: 0 }));
    let visited = 0;
    while (stack.length && visited < 6000 && fiberCount < 4000) {
      const { f, d } = stack.pop();
      if (!f || typeof f !== 'object' || visited++ > 8000) continue;
      fiberCount++;
      const t = f.type;
      if (t) {
        const name = typeof t === 'function' ? (t.displayName || t.name) : (typeof t === 'object' && t.displayName) ? t.displayName : '';
        if (name && /^[A-Z]/.test(name) && !seen.has(name) && components.length < 60) { seen.add(name); components.push(name); }
      }
      if (d < 40) { if (f.child) stack.push({ f: f.child, d: d + 1 }); if (f.sibling) stack.push({ f: f.sibling, d }); }
    }
  }
  return { url: location.href, title: document.title || '', html, text, react: { detected, components, fiberCount } };
})()`;

function AuditPanel({ audit }: { audit: AuditResult }) {
  return (
    <div className="audit-panel">
      <div className="audit-head">
        <span className={`score score-${audit.score >= 80 ? 'ok' : audit.score >= 55 ? 'warn' : 'err'}`}>{audit.score}</span>
        <div>
          <strong>Web audit score</strong>
          <div className="muted small">
            {audit.counts.error} errors · {audit.counts.warn} warnings · {audit.counts.info} info — a11y {audit.categories.accessibility}, seo {audit.categories.seo}, perf {audit.categories.performance}
          </div>
        </div>
      </div>
      {audit.issues.length === 0 && <div className="muted">No issues found by the static checks.</div>}
      <ul className="audit-list">
        {audit.issues.map((issue, idx) => (
          <li key={idx} className={`audit-issue audit-${issue.severity}`}>
            <span className={`badge badge-${issue.severity === 'error' ? 'err' : issue.severity === 'warn' ? 'warn' : 'info'}`}>
              {issue.severity}
            </span>
            <span className="badge badge-muted">{issue.category}</span>
            <code>{issue.rule}</code>
            <span>{issue.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BrowserView({ attachToChat, inboxTick }: Props) {
  const webviewRef = useRef<WebviewEl | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [currentUrl, setCurrentUrl] = useState('');
  const [inspection, setInspection] = useState<InspectionPayload | null>(null);
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payloads, setPayloads] = useState<InboxEntry[]>([]);
  const [inboxStatus, setInboxStatus] = useState<InboxStatus | null>(null);
  const [selectedPayload, setSelectedPayload] = useState<InboxEntry | null>(null);

  const webview = useCallback((): WebviewEl | null => webviewRef.current, []);

  useEffect(() => {
    const el = webviewRef.current;
    if (!el) return;
    const onNavigate = (e: Event) => {
      const detail = e as Event & { url?: string };
      const url = detail.url || el.getURL();
      setCurrentUrl(url);
      setUrlInput(url === 'about:blank' ? '' : url);
    };
    const onFail = (e: Event) => {
      const detail = e as Event & { errorCode?: number; errorDescription?: string; validatedURL?: string };
      if (detail.errorCode === -3) return; // aborted navigation
      setError(`Navigation failed (${detail.errorCode ?? '?'}): ${detail.errorDescription || 'load error'}`);
    };
    el.addEventListener('did-navigate', onNavigate);
    el.addEventListener('did-navigate-in-page', onNavigate);
    el.addEventListener('did-fail-load', onFail);
    return () => {
      el.removeEventListener('did-navigate', onNavigate);
      el.removeEventListener('did-navigate-in-page', onNavigate);
      el.removeEventListener('did-fail-load', onFail);
    };
  }, []);

  const refreshInbox = useCallback(async () => {
    try {
      const res = await api.browser.inbox();
      setPayloads(res.payloads);
      setInboxStatus(res.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refreshInbox();
  }, [refreshInbox, inboxTick]);

  const normalizeUrl = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return 'about:blank';
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) return trimmed;
    if (/^localhost(:\d+)?/.test(trimmed) || /^127\.0\.0\.1/.test(trimmed)) return `http://${trimmed}`;
    return `https://${trimmed}`;
  };

  const go = () => {
    const el = webview();
    if (!el) return;
    setError(null);
    const target = normalizeUrl(urlInput);
    void el.loadURL(target).catch(() => undefined);
  };

  const inspect = async () => {
    const el = webview();
    if (!el) return;
    setBusy(true);
    setError(null);
    setAudit(null);
    try {
      const result = (await el.executeJavaScript(INSPECT_SCRIPT, true)) as Omit<InspectionPayload, 'capturedAt'>;
      setInspection({ ...result, capturedAt: Date.now(), source: 'webview' });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const captureScreenshot = async () => {
    const el = webview();
    if (!el) return;
    try {
      const image = await el.capturePage();
      const dataUrl = image.toDataURL();
      if (dataUrl) {
        attachToChat({ kind: 'image', label: `webview-${new Date().toISOString().slice(11, 19)}.png`, dataUrl });
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const attachPage = (payload: InspectionPayload) => {
    const text = [
      `URL: ${payload.url}`,
      `Title: ${payload.title}`,
      payload.react?.detected
        ? `React detected: yes — ~${payload.react.fiberCount ?? 0} fibers; components: ${(payload.react.components || []).join(', ') || '(names minified)'}`
        : 'React detected: no',
      '',
      '--- Visible text ---',
      payload.text.slice(0, 12000),
      '',
      '--- HTML ---',
      payload.html.slice(0, 120000),
    ].join('\n');
    attachToChat({ kind: 'page', label: payload.title || payload.url || 'page', text });
  };

  const runAudit = async (payload: InspectionPayload) => {
    try {
      const result = await api.browser.audit(payload.html);
      setAudit(result);
      setInspection(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const activePayload = selectedPayload || inspection;

  return (
    <div className="browser-view">
      <div className="view-header">
        <div className="view-title">
          <h2>Browser</h2>
          <span className="muted small">Inspect pages in the embedded browser or send pages from the extension</span>
        </div>
        <div className="view-actions">
          <span className={`badge ${inboxStatus?.listening ? 'badge-ok' : 'badge-warn'}`}>
            Extension inbox {inboxStatus?.listening ? `:${inboxStatus.port}` : 'off'}
          </span>
        </div>
      </div>

      {error && <div className="banner banner-err">{error}</div>}

      <div className="browser-toolbar">
        <button className="btn btn-ghost btn-sm" onClick={() => webview()?.goBack()} title="Back"><ArrowLeft size={16} /></button>
        <button className="btn btn-ghost btn-sm" onClick={() => webview()?.goForward()} title="Forward"><ArrowRight size={16} /></button>
        <button className="btn btn-ghost btn-sm" onClick={() => webview()?.reload()} title="Reload"><RotateCw size={16} /></button>
        <input
          className="input url-input"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') go();
          }}
          aria-label="Page address"
          placeholder="Enter a URL or localhost address"
          spellCheck={false}
        />
        <button className="btn btn-primary btn-sm" onClick={go} disabled={!urlInput.trim()}>Go</button>
        <button className="btn btn-sm" onClick={() => void inspect()} disabled={busy}><ScanSearch size={15} />{busy ? 'Inspecting…' : 'Inspect DOM'}</button>
        <button className="btn btn-sm" onClick={() => void captureScreenshot()} title="Capture the page and attach to chat"><Camera size={15} /> Screenshot to chat</button>
        <button className="btn btn-ghost btn-sm" onClick={() => void api.browser.openExternal(normalizeUrl(urlInput))} disabled={!urlInput.trim()} title="Open in system browser"><ExternalLink size={15} /> Open external</button>
      </div>

      <div className="browser-layout">
        <div className="browser-stage">
          {(!currentUrl || currentUrl === 'about:blank') && (
            <div className="empty-stage">
              <Globe2 />
              <h3>Open a page</h3>
              <p className="muted">Enter a URL above, then choose Go to preview the page and inspect its structure.</p>
            </div>
          )}
          <webview ref={webviewRef as never} src="about:blank" className="webview" partition="persist:openkombai-browser" />
          <div className="muted small browser-status">{currentUrl === 'about:blank' ? '' : currentUrl}</div>
        </div>

        <aside className="browser-side">
          <section className="panel">
            <div className="panel-head">
              <h3>Inspected page</h3>
              {activePayload && (
                <div className="row gap-6">
                  <button className="btn btn-sm" onClick={() => attachPage(activePayload)}>Attach to chat</button>
                  <button className="btn btn-sm" onClick={() => void runAudit(activePayload)}>Audit</button>
                </div>
              )}
            </div>
            {activePayload ? (
              <div className="inspect-summary">
                <div className="kv"><span>URL</span><code>{activePayload.url || '(none)'}</code></div>
                <div className="kv"><span>Title</span><span>{activePayload.title || '(none)'}</span></div>
                <div className="kv">
                  <span>React</span>
                  <span>
                    {activePayload.react?.detected
                      ? `yes — ${activePayload.react.fiberCount ?? 0} fibers, ${(activePayload.react.components || []).length} named components`
                      : 'not detected'}
                  </span>
                </div>
                {activePayload.react?.components && activePayload.react.components.length > 0 && (
                  <div className="chip-row">
                    {activePayload.react.components.slice(0, 24).map((c) => (
                      <span key={c} className="chip">{c}</span>
                    ))}
                  </div>
                )}
                <div className="muted small">
                  HTML {Math.round(activePayload.html.length / 1024)} KB · text {Math.round(activePayload.text.length / 1024)} KB · source: {activePayload.source || 'webview'}
                </div>
              </div>
            ) : (
              <div className="muted small">Load a page and press Inspect DOM, or send a page from the extension.</div>
            )}
            {audit && <AuditPanel audit={audit} />}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Extension inbox ({payloads.length})</h3>
              <div className="row gap-6">
                <button className="btn btn-ghost btn-sm" onClick={() => void refreshInbox()}>Refresh</button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    void api.browser.clearInbox().then((res) => {
                      setPayloads(res.payloads);
                      setInboxStatus(res.status);
                      setSelectedPayload(null);
                    });
                  }}
                >
                  Clear
                </button>
              </div>
            </div>
            {inboxStatus?.error && <div className="banner banner-warn">{inboxStatus.error}</div>}
            {payloads.length === 0 && (
              <div className="muted small">
                No pages received yet. Load the unpacked extension from <code>browser-extension/</code> (Chrome) or{' '}
                <code>browser-extension/manifest.firefox.json</code> (Firefox), then use its panel to send the current page here.
              </div>
            )}
            <div className="inbox-list">
              {payloads.map((p) => (
                <button
                  key={p.id}
                  className={`inbox-item ${selectedPayload?.id === p.id ? 'active' : ''}`}
                  onClick={() => setSelectedPayload(p)}
                >
                  <span className="inbox-title">{p.title || p.url || 'Untitled page'}</span>
                  <span className="muted small">{formatWhen(p.receivedAt)} · {p.source || 'extension'} · {p.react?.detected ? 'React' : 'no React'}</span>
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
