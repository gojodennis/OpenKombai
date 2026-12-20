import { useCallback, useEffect, useState } from 'react';
import type {
  AuditResult,
  CanvasState,
  DesignScreen,
  DesignSystem,
  FigmaFrame,
  FigmaImportResult,
  ModelCatalog,
} from '../../shared/types';
import { api } from '../api';
import { ModelPicker } from './ModelPicker';

interface Props {
  projectPath: string;
  projectName: string;
  catalog: ModelCatalog | null;
  catalogLoading: boolean;
  onRefreshCatalog: () => void;
}

const BLANK_SYSTEM: Partial<DesignSystem> & { name: string } = {
  name: 'New system',
  colors: ['#0f172a', '#6366f1', '#f8fafc', '#22c55e'],
  fonts: ['Inter', 'system-ui'],
  radius: 10,
  notes: '',
};

function AuditSummary({ audit }: { audit: AuditResult }) {
  return (
    <div className="audit-panel">
      <div className="audit-head">
        <span className={`score score-${audit.score >= 80 ? 'ok' : audit.score >= 55 ? 'warn' : 'err'}`}>{audit.score}</span>
        <div>
          <strong>Screen audit</strong>
          <div className="muted small">
            {audit.counts.error} errors · {audit.counts.warn} warnings · {audit.counts.info} info
          </div>
        </div>
      </div>
      <ul className="audit-list">
        {audit.issues.map((issue, idx) => (
          <li key={idx} className={`audit-issue audit-${issue.severity}`}>
            <span className={`badge badge-${issue.severity === 'error' ? 'err' : issue.severity === 'warn' ? 'warn' : 'info'}`}>
              {issue.severity}
            </span>
            <code>{issue.rule}</code>
            <span>{issue.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DesignView({ projectPath, projectName, catalog, catalogLoading, onRefreshCatalog }: Props) {
  const [canvas, setCanvas] = useState<CanvasState>({ screens: [] });
  const [systems, setSystems] = useState<DesignSystem[]>([]);
  const [modelKey, setModelKey] = useState('');
  const [mode, setMode] = useState<'ui' | 'wireframe' | 'figma'>('ui');
  const [prompt, setPrompt] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [figmaFrame, setFigmaFrame] = useState<FigmaFrame | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [exportedPath, setExportedPath] = useState<string | null>(null);

  // design system editor
  const [systemId, setSystemId] = useState<string | undefined>(undefined);
  const [sysName, setSysName] = useState(BLANK_SYSTEM.name);
  const [sysColors, setSysColors] = useState((BLANK_SYSTEM.colors || []).join(', '));
  const [sysFonts, setSysFonts] = useState((BLANK_SYSTEM.fonts || []).join(', '));
  const [sysRadius, setSysRadius] = useState(BLANK_SYSTEM.radius || 10);
  const [sysNotes, setSysNotes] = useState('');

  // figma
  const [figmaToken, setFigmaToken] = useState('');
  const [figmaTokenSet, setFigmaTokenSet] = useState(false);
  const [figmaInput, setFigmaInput] = useState('');
  const [figmaResult, setFigmaResult] = useState<FigmaImportResult | null>(null);
  const [figmaBusy, setFigmaBusy] = useState(false);

  const loadSystemDraft = (sys: DesignSystem) => {
    setSystemId(sys.id);
    setSysName(sys.name);
    setSysColors(sys.colors.join(', '));
    setSysFonts(sys.fonts.join(', '));
    setSysRadius(sys.radius);
    setSysNotes(sys.notes || '');
  };

  const load = useCallback(async () => {
    try {
      const data = await api.design.get(projectPath);
      setCanvas(data.canvas);
      setSystems(data.systems);
      setModelKey((prev) => prev || data.designModel || '');
      setFigmaTokenSet(data.figmaTokenSet);
      if (data.systems.length) loadSystemDraft(data.systems[0]);
      setEditingId(null);
      setAudit(null);
      setExportedPath(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [projectPath]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!modelKey && catalog && catalog.models.length) setModelKey(catalog.models[0].key);
  }, [catalog, modelKey]);

  const activeScreen: DesignScreen | undefined = canvas.screens.find((s) => s.id === canvas.activeScreenId) || canvas.screens[0];

  const changeModel = (key: string) => {
    setModelKey(key);
    void api.prefs.update({ designModel: key }).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };

  const selectScreen = async (screen: DesignScreen) => {
    setAudit(null);
    setExportedPath(null);
    try {
      const next = await api.design.selectScreen(projectPath, screen.id);
      setCanvas(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onScreenshotFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setScreenshotDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const generate = async () => {
    setError(null);
    setNotice(null);
    if (!modelKey) {
      setError('Select a design model first.');
      return;
    }
    setGenerating(true);
    try {
      const res = await api.design.generate({
        projectPath,
        prompt,
        mode,
        designSystemId: systemId,
        screenshotDataUrl: screenshotDataUrl || undefined,
        figmaFrame: mode === 'figma' && figmaFrame ? figmaFrame : undefined,
        screenId: editingId || undefined,
        modelKey,
      });
      setCanvas(res.canvas);
      setNotice(`Generated "${res.screen.name}".`);
      setEditingId(null);
      setAudit(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  };

  const deleteActive = async () => {
    if (!activeScreen) return;
    if (!window.confirm(`Delete screen "${activeScreen.name}"?`)) return;
    try {
      const next = await api.design.deleteScreen(projectPath, activeScreen.id);
      setCanvas(next);
      setAudit(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const exportActive = async () => {
    if (!activeScreen) return;
    try {
      const res = await api.design.exportHtml(projectPath, activeScreen.id);
      setExportedPath(res.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const auditActive = async () => {
    if (!activeScreen) return;
    try {
      setAudit(await api.design.audit(activeScreen.html));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveSystem = async () => {
    setError(null);
    try {
      const saved = await api.design.saveSystem({
        id: systemId,
        name: sysName.trim() || 'Untitled system',
        colors: sysColors.split(',').map((c) => c.trim()).filter(Boolean),
        fonts: sysFonts.split(',').map((f) => f.trim()).filter(Boolean),
        radius: Number(sysRadius) || 0,
        notes: sysNotes.trim() || undefined,
      });
      const data = await api.design.get(projectPath);
      setSystems(data.systems);
      loadSystemDraft(saved);
      setNotice(`Saved design system "${saved.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteSystem = async () => {
    if (!systemId) return;
    if (!window.confirm('Delete this design system?')) return;
    try {
      const next = await api.design.deleteSystem(systemId);
      setSystems(next);
      if (next.length) loadSystemDraft(next[0]);
      else {
        setSystemId(undefined);
        setSysName(BLANK_SYSTEM.name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const importFigma = async () => {
    setError(null);
    setFigmaBusy(true);
    try {
      const result = await api.design.figmaImport(figmaInput.trim(), figmaToken.trim() || undefined);
      setFigmaResult(result);
      if (figmaToken.trim()) setFigmaTokenSet(true);
      setMode('figma');
      setNotice(`Imported "${result.name}" — ${result.frames.length} frame(s), ${result.palette.length} colors.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFigmaBusy(false);
    }
  };

  return (
    <div className="design-view">
      <div className="view-header">
        <div className="view-title">
          <h2>Design</h2>
          <span className="muted small">Canvas for {projectName} — prompts, screenshots and Figma frames to HTML</span>
        </div>
        <div className="view-actions">
          <ModelPicker
            catalog={catalog}
            value={modelKey}
            onChange={changeModel}
            loading={catalogLoading}
            onRefresh={onRefreshCatalog}
            compact
          />
        </div>
      </div>

      {error && <div className="banner banner-err">{error}</div>}
      {notice && <div className="banner banner-ok">{notice}</div>}

      <div className="design-layout">
        <aside className="design-left">
          <section className="panel">
            <div className="panel-head">
              <h3>Screens ({canvas.screens.length})</h3>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setEditingId(null);
                  setAudit(null);
                  setScreenshotDataUrl(null);
                  setPrompt('');
                }}
              >
                New
              </button>
            </div>
            {canvas.screens.length === 0 && <div className="muted small">No screens yet. Describe one on the right.</div>}
            <div className="screen-list">
              {canvas.screens.map((screen) => (
                <button
                  key={screen.id}
                  className={`screen-item ${activeScreen?.id === screen.id ? 'active' : ''}`}
                  onClick={() => void selectScreen(screen)}
                >
                  <span className="screen-name">{screen.name}</span>
                  <span className="muted small">{screen.mode} · {new Date(screen.createdAt).toLocaleString()}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Generate</h3>
              {editingId && <span className="badge badge-warn">editing</span>}
            </div>
            <label className="field">
              <span>Mode</span>
              <select className="select" value={mode} onChange={(e) => setMode(e.target.value as 'ui' | 'wireframe' | 'figma')}>
                <option value="ui">High-fidelity UI</option>
                <option value="wireframe">Wireframe</option>
                <option value="figma">Figma frame</option>
              </select>
            </label>
            <label className="field">
              <span>Design system</span>
              <select
                className="select"
                value={systemId || ''}
                onChange={(e) => {
                  const sys = systems.find((s) => s.id === e.target.value);
                  if (sys) loadSystemDraft(sys);
                }}
              >
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Prompt</span>
              <textarea
                className="textarea"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="E.g. Pricing page with three tiers, annual/monthly toggle, FAQ below the fold."
              />
            </label>
            {editingId && activeScreen && (
              <div className="muted small">Editing "{activeScreen.name}" — the request will update this screen in place.</div>
            )}
            <div className="field">
              <span>Screenshot reference (optional)</span>
              <div className="row gap-6">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => onScreenshotFile(e.target.files?.[0])}
                />
                {screenshotDataUrl && (
                  <button className="btn btn-ghost btn-sm" onClick={() => setScreenshotDataUrl(null)}>Remove</button>
                )}
              </div>
              {screenshotDataUrl && <img className="ref-thumb" src={screenshotDataUrl} alt="Screenshot reference" />}
            </div>
            {mode === 'figma' && (
              <div className="figma-frame-chip">
                {figmaFrame ? (
                  <>
                    <span className="chip">{figmaFrame.name} · {figmaFrame.width}×{figmaFrame.height}</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => setFigmaFrame(null)}>Clear frame</button>
                  </>
                ) : (
                  <span className="muted small">Import a Figma file below and pick a frame.</span>
                )}
              </div>
            )}
            <button className="btn btn-primary" onClick={() => void generate()} disabled={generating || !modelKey}>
              {generating ? 'Generating…' : editingId ? 'Regenerate screen' : 'Generate screen'}
            </button>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Design system</h3>
              <div className="row gap-6">
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setSystemId(undefined);
                    setSysName(BLANK_SYSTEM.name);
                    setSysColors((BLANK_SYSTEM.colors || []).join(', '));
                    setSysFonts((BLANK_SYSTEM.fonts || []).join(', '));
                    setSysRadius(BLANK_SYSTEM.radius || 10);
                    setSysNotes('');
                  }}
                >
                  New
                </button>
                <button className="btn btn-sm" onClick={() => void saveSystem()}>Save</button>
                {systemId && (
                  <button className="btn btn-ghost btn-sm" onClick={() => void deleteSystem()}>Delete</button>
                )}
              </div>
            </div>
            <label className="field">
              <span>Name</span>
              <input className="input" value={sysName} onChange={(e) => setSysName(e.target.value)} />
            </label>
            <label className="field">
              <span>Colors (comma separated)</span>
              <input className="input" value={sysColors} onChange={(e) => setSysColors(e.target.value)} />
            </label>
            <div className="chip-row">
              {sysColors.split(',').map((c) => c.trim()).filter(Boolean).slice(0, 12).map((c, i) => (
                <span key={`${c}-${i}`} className="swatch" title={c} style={{ background: c }} />
              ))}
            </div>
            <label className="field">
              <span>Fonts (comma separated)</span>
              <input className="input" value={sysFonts} onChange={(e) => setSysFonts(e.target.value)} />
            </label>
            <label className="field">
              <span>Corner radius (px)</span>
              <input className="input" type="number" value={sysRadius} onChange={(e) => setSysRadius(Number(e.target.value))} />
            </label>
            <label className="field">
              <span>Notes</span>
              <textarea className="textarea" rows={2} value={sysNotes} onChange={(e) => setSysNotes(e.target.value)} />
            </label>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Figma import</h3>
            </div>
            <label className="field">
              <span>Personal access token {figmaTokenSet ? '(saved)' : ''}</span>
              <input
                className="input"
                type="password"
                value={figmaToken}
                onChange={(e) => setFigmaToken(e.target.value)}
                placeholder={figmaTokenSet ? 'Token stored locally — leave blank to reuse' : 'figd_…'}
              />
            </label>
            <label className="field">
              <span>Figma file URL or key</span>
              <input
                className="input"
                value={figmaInput}
                onChange={(e) => setFigmaInput(e.target.value)}
                placeholder="https://www.figma.com/design/<key>/…"
              />
            </label>
            <button className="btn btn-sm" onClick={() => void importFigma()} disabled={figmaBusy || !figmaInput.trim()}>
              {figmaBusy ? 'Importing…' : 'Import Figma file'}
            </button>
            {figmaResult && (
              <div className="figma-result">
                <div className="muted small">
                  {figmaResult.name} · {figmaResult.palette.length} colors · fonts: {figmaResult.fonts.join(', ') || '—'}
                </div>
                <div className="chip-row">
                  {figmaResult.palette.slice(0, 16).map((c, i) => (
                    <span key={`${c}-${i}`} className="swatch" title={c} style={{ background: c }} />
                  ))}
                </div>
                <div className="screen-list">
                  {figmaResult.frames.map((frame) => (
                    <button
                      key={frame.id}
                      className={`screen-item ${figmaFrame?.id === frame.id ? 'active' : ''}`}
                      onClick={() => {
                        setFigmaFrame(frame);
                        setMode('figma');
                        if (!prompt.trim()) setPrompt(`Recreate the Figma frame "${frame.name}" faithfully.`);
                      }}
                    >
                      <span className="screen-name">{frame.name}</span>
                      <span className="muted small">{frame.width}×{frame.height}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </aside>

        <main className="design-stage">
          {activeScreen ? (
            <>
              <div className="design-toolbar">
                <div className="view-title">
                  <h3>{activeScreen.name}</h3>
                  <span className="muted small">{activeScreen.mode} · {new Date(activeScreen.createdAt).toLocaleString()}</span>
                </div>
                <div className="row gap-6">
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      setEditingId(activeScreen.id);
                      setPrompt('');
                      setMode(activeScreen.mode);
                    }}
                  >
                    Edit with prompt
                  </button>
                  <button className="btn btn-sm" onClick={() => void auditActive()}>Audit</button>
                  <button className="btn btn-sm" onClick={() => void exportActive()}>Export HTML</button>
                  <button className="btn btn-danger btn-sm" onClick={() => void deleteActive()}>Delete</button>
                </div>
              </div>
              {exportedPath && (
                <div className="banner banner-ok row-between">
                  <span>Exported to {exportedPath}</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => void api.app.openPath(exportedPath)}>Open</button>
                </div>
              )}
              <div className="preview-wrap">
                <iframe
                  className="design-frame"
                  title={activeScreen.name}
                  sandbox="allow-scripts"
                  srcDoc={activeScreen.html}
                />
              </div>
              {audit && (
                <div className="design-audit">
                  <AuditSummary audit={audit} />
                </div>
              )}
            </>
          ) : (
            <div className="empty-stage">
              <h3>Start a screen</h3>
              <p className="muted">
                Write a prompt, attach a screenshot, or import a Figma frame. Generated screens render here and are saved
                per project in <code>~/.openkombai/data/design/</code>. Export them as standalone HTML.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
