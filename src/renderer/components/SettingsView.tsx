import { Cpu, SlidersHorizontal, Folder, GitBranch, Cable, Info } from 'lucide-react';

import { useCallback, useEffect, useState } from 'react';
import type {
  AppInfo,
  AppPrefs,
  ContextGraph,
  GitStatus,
  GitWorktree,
  McpInfo,
  McpServerStatus,
  ModelCatalog,
  ProjectContext,
  ProviderConfig,
  ProviderKind,
  ResourceStats,
} from '../../shared/types';
import { api, modelKeyLabel, type McpInfoResult } from '../api';
import { ModelPicker } from './ModelPicker';

interface SettingsProps {
  info: AppInfo | null;
  prefs: AppPrefs;
  catalog: ModelCatalog | null;
  catalogLoading: boolean;
  refreshCatalog: (force?: boolean) => Promise<void>;
  onPrefsChanged: (prefs: AppPrefs) => void;
  projectPath: string;
  projectName: string;
  onProjectSwitch: (path: string, prefs: AppPrefs) => void;
}

const tabIcons = { models: Cpu, general: SlidersHorizontal, project: Folder, git: GitBranch, mcp: Cable, about: Info };

type Tab = 'models' | 'general' | 'project' | 'git' | 'mcp' | 'about';

const TABS: { id: Tab; label: string }[] = [
  { id: 'models', label: 'Models' },
  { id: 'general', label: 'General' },
  { id: 'project', label: 'Project' },
  { id: 'git', label: 'Git & PRs' },
  { id: 'mcp', label: 'MCP' },
  { id: 'about', label: 'About' },
];

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-ghost btn-sm"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

// ---------------- Models ----------------

function ModelsTab({
  prefs,
  catalog,
  catalogLoading,
  refreshCatalog,
  onPrefsChanged,
}: Pick<SettingsProps, 'prefs' | 'catalog' | 'catalogLoading' | 'refreshCatalog' | 'onPrefsChanged'>) {
  const [ollamaUrl, setOllamaUrl] = useState(prefs.ollamaBaseUrl);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    kind: 'openai' as ProviderKind,
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    models: '',
    visionModels: '',
  });

  useEffect(() => {
    setOllamaUrl(prefs.ollamaBaseUrl);
  }, [prefs.ollamaBaseUrl]);

  useEffect(() => {
    void api.models.suggested().then(setSuggested).catch(() => undefined);
  }, []);

  const saveOllama = async () => {
    setError(null);
    setNotice(null);
    try {
      const next = await api.prefs.update({ ollamaBaseUrl: ollamaUrl.trim() || 'http://127.0.0.1:11434' });
      onPrefsChanged(next);
      await refreshCatalog(true);
      setNotice('Ollama URL saved and catalog refreshed.');
    } catch (err) {
      setError(errText(err));
    }
  };

  const draftConfig = (): ProviderConfig => ({
    id: 'draft',
    kind: form.kind,
    name: form.name.trim() || form.kind,
    baseUrl: form.baseUrl.trim(),
    apiKey: form.apiKey.trim() || undefined,
    models: form.models.split(',').map((m) => m.trim()).filter(Boolean),
    visionModels: form.visionModels.split(',').map((m) => m.trim()).filter(Boolean),
  });

  const testProvider = async () => {
    setTestResult('Testing…');
    try {
      const res = await api.models.testProvider(draftConfig());
      setTestResult(`${res.ok ? '✓' : '✗'} ${res.message}`);
    } catch (err) {
      setTestResult(`✗ ${errText(err)}`);
    }
  };

  const addProvider = async () => {
    setError(null);
    const cfg = draftConfig();
    if (!cfg.name) return setError('Provider name is required.');
    if (!cfg.models.length) return setError('Add at least one model name (comma separated).');
    const withId: ProviderConfig = { ...cfg, id: `prov_${Date.now().toString(36)}` };
    try {
      const next = await api.prefs.update({ providers: [...prefs.providers, withId] });
      onPrefsChanged(next);
      await refreshCatalog(true);
      setNotice(`Added provider "${withId.name}".`);
      setForm({ name: '', kind: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: '', models: '', visionModels: '' });
      setTestResult(null);
    } catch (err) {
      setError(errText(err));
    }
  };

  const removeProvider = async (id: string) => {
    if (!window.confirm('Remove this provider and its models?')) return;
    const next = await api.prefs.update({ providers: prefs.providers.filter((p) => p.id !== id) });
    onPrefsChanged(next);
    await refreshCatalog(true);
  };

  const defaultBase = (kind: ProviderKind): string =>
    kind === 'anthropic' ? 'https://api.anthropic.com' : kind === 'openai' ? 'https://api.openai.com/v1' : 'http://127.0.0.1:11434';

  return (
    <div className="settings-tab">
      {error && <div className="banner banner-err">{error}</div>}
      {notice && <div className="banner banner-ok">{notice}</div>}

      <section className="panel">
        <div className="panel-head">
          <h3>Local models — Ollama</h3>
          <button className="btn btn-sm" onClick={() => void refreshCatalog(true)} disabled={catalogLoading}>
            {catalogLoading ? 'Refreshing…' : 'Refresh catalog'}
          </button>
        </div>
        <div className="row gap-8 wrap">
          <input className="input grow" value={ollamaUrl} onChange={(e) => setOllamaUrl(e.target.value)} placeholder="http://127.0.0.1:11434" />
          <button className="btn btn-primary btn-sm" onClick={() => void saveOllama()}>Save &amp; discover</button>
        </div>
        <div className="muted small">
          Status: {catalog?.ollama.reachable ? `connected (${catalog.models.filter((m) => m.local && m.source === 'ollama').length} models found)` : `offline${catalog?.ollama.error ? ` — ${catalog.ollama.error}` : ''}`}
        </div>
        {suggested.length > 0 && (
          <div className="suggest-block">
            <div className="tool-label">Suggested pulls for this machine</div>
            {suggested.map((m) => (
              <div key={m} className="code-line">
                <code>ollama pull {m}</code>
                <CopyButton text={`ollama pull ${m}`} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Full model catalog</h3>
          <span className="muted small">{catalog?.models.length || 0} models · {catalog?.externalAgents.filter((a) => a.found).length || 0} CLI agents detected</span>
        </div>
        <div className="catalog-grid">
          {(catalog?.models || []).map((m) => (
            <div key={m.key} className="catalog-card">
              <div className="row-between">
                <strong>{modelKeyLabel(m.key)}</strong>
                <span className={`badge ${m.source === 'cli' ? 'badge-info' : m.local ? 'badge-ok' : 'badge-warn'}`}>
                  {m.source === 'cli' ? 'CLI' : m.local ? 'local' : 'API'}
                </span>
              </div>
              <div className="muted small">{m.providerName} · {m.key}{m.vision ? ' · vision' : ''}</div>
            </div>
          ))}
          {catalog && catalog.models.length === 0 && (
            <div className="muted small">No models available. Start Ollama, pull a model, or add a BYOK provider below.</div>
          )}
        </div>
        {catalog && catalog.externalAgents.length > 0 && (
          <div className="muted small">
            External agents: {catalog.externalAgents.map((a) => `${a.name} ${a.found ? `✓ ${a.version || ''}` : '✗ not found'}`).join(' · ')}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>BYOK providers</h3></div>
        <p className="muted small">
          Bring any OpenAI-compatible endpoint (OpenAI, OpenRouter, LM Studio, vLLM, Groq, Together…) or Anthropic. Keys stay in{' '}
          <code>~/.openkombai/prefs.json</code> on this machine and are sent only to the endpoint you configure.
        </p>
        {prefs.providers.length === 0 && <div className="muted small">No custom providers yet.</div>}
        <div className="provider-list">
          {prefs.providers.map((p) => (
            <div key={p.id} className="provider-card">
              <div className="row-between">
                <div>
                  <strong>{p.name}</strong> <span className="badge badge-muted">{p.kind}</span>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => void removeProvider(p.id)}>Remove</button>
              </div>
              <div className="muted small">{p.baseUrl} · key {p.apiKey ? 'set' : 'none'} · models: {p.models.join(', ') || '—'}</div>
            </div>
          ))}
        </div>
        <div className="form-grid two">
          <label className="field">
            <span>Name</span>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="OpenRouter" />
          </label>
          <label className="field">
            <span>Kind</span>
            <select
              className="select"
              value={form.kind}
              onChange={(e) => {
                const kind = e.target.value as ProviderKind;
                setForm({ ...form, kind, baseUrl: defaultBase(kind) });
              }}
            >
              <option value="openai">OpenAI-compatible (BYOK)</option>
              <option value="anthropic">Anthropic</option>
              <option value="ollama">Ollama (remote / LAN)</option>
            </select>
          </label>
          <label className="field">
            <span>Base URL</span>
            <input className="input" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} />
          </label>
          <label className="field">
            <span>API key</span>
            <input className="input" type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder={form.kind === 'ollama' ? 'not needed' : 'sk-…'} />
          </label>
          <label className="field">
            <span>Models (comma separated)</span>
            <input className="input" value={form.models} onChange={(e) => setForm({ ...form, models: e.target.value })} placeholder="meta-llama/llama-3.1-70b-instruct, …" />
          </label>
          <label className="field">
            <span>Vision models (optional)</span>
            <input className="input" value={form.visionModels} onChange={(e) => setForm({ ...form, visionModels: e.target.value })} placeholder="qwen2.5-vl-72b-instruct" />
          </label>
        </div>
        <div className="row gap-8">
          <button className="btn btn-sm" onClick={() => void testProvider()}>Test connection</button>
          <button className="btn btn-primary btn-sm" onClick={() => void addProvider()}>Add provider</button>
          {testResult && <span className="muted small">{testResult}</span>}
        </div>
      </section>
    </div>
  );
}

// ---------------- General ----------------

function GeneralTab({
  prefs,
  catalog,
  catalogLoading,
  refreshCatalog,
  onPrefsChanged,
  info,
}: Pick<SettingsProps, 'prefs' | 'catalog' | 'catalogLoading' | 'refreshCatalog' | 'onPrefsChanged' | 'info'>) {
  const [defaultModel, setDefaultModel] = useState(prefs.defaultModel);
  const [designModel, setDesignModel] = useState(prefs.designModel);
  const [autoApproveTools, setAutoApproveTools] = useState(prefs.autoApproveTools);
  const [inboxEnabled, setInboxEnabled] = useState(prefs.extensionInboxEnabled !== false);
  const [inboxPort, setInboxPort] = useState(prefs.extensionInboxPort);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDefaultModel(prefs.defaultModel);
    setDesignModel(prefs.designModel);
    setAutoApproveTools(prefs.autoApproveTools);
    setInboxEnabled(prefs.extensionInboxEnabled !== false);
    setInboxPort(prefs.extensionInboxPort);
  }, [prefs]);

  const save = async () => {
    setError(null);
    setNotice(null);
    try {
      const next = await api.prefs.update({
        defaultModel,
        designModel,
        autoApproveTools,
        extensionInboxEnabled: inboxEnabled,
        extensionInboxPort: Math.max(1024, Math.min(65535, Math.floor(Number(inboxPort) || 18925))),
      });
      onPrefsChanged(next);
      setNotice('Preferences saved.');
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <div className="settings-tab">
      {error && <div className="banner banner-err">{error}</div>}
      {notice && <div className="banner banner-ok">{notice}</div>}
      <section className="panel">
        <div className="panel-head"><h3>Models</h3></div>
        <div className="form-grid two">
          <label className="field">
            <span>Default chat model</span>
            <ModelPicker catalog={catalog} value={defaultModel} onChange={setDefaultModel} loading={catalogLoading} onRefresh={() => void refreshCatalog(true)} compact />
          </label>
          <label className="field">
            <span>Design canvas model (vision-capable for screenshots)</span>
            <ModelPicker catalog={catalog} value={designModel} onChange={setDesignModel} loading={catalogLoading} onRefresh={() => void refreshCatalog(true)} compact />
          </label>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><h3>Agent &amp; local servers</h3></div>
        <label className="check-row">
          <input type="checkbox" checked={autoApproveTools} onChange={(e) => setAutoApproveTools(e.target.checked)} />
          <span>
            <strong>Auto-approve mutating tools</strong>
            <div className="muted small">When off, write_file and run_command are blocked and the agent must ask you to enable them.</div>
          </span>
        </label>
        <label className="check-row">
          <input type="checkbox" checked={inboxEnabled} onChange={(e) => setInboxEnabled(e.target.checked)} />
          <span>
            <strong>Browser extension inbox</strong>
            <div className="muted small">Local HTTP listener on 127.0.0.1 for the Chrome / Firefox extensions.</div>
          </span>
        </label>
        <div className="form-grid two">
          <label className="field">
            <span>Extension inbox port</span>
            <input className="input" type="number" min={1024} max={65535} value={inboxPort} onChange={(e) => setInboxPort(Number(e.target.value))} />
          </label>
          <label className="field">
            <span>MCP control port (restart app to change)</span>
            <input className="input" value={prefs.controlPort || 18920} disabled />
          </label>
        </div>
        <button className="btn btn-primary" onClick={() => void save()}>Save preferences</button>
      </section>
      <section className="panel">
        <div className="panel-head"><h3>Folders</h3></div>
        <div className="kv"><span>Data directory</span><code>{info?.dataDir || ''}</code></div>
        <div className="kv"><span>Exports</span><code>{info?.exportsDir || ''}</code></div>
        <div className="row gap-8">
          <button className="btn btn-sm" onClick={() => info && void api.app.openPath(info.exportsDir)}>Open exports folder</button>
          <button className="btn btn-sm" onClick={() => info && void api.app.openPath(info.dataDir)}>Open data directory</button>
        </div>
      </section>
    </div>
  );
}

// ---------------- Project ----------------

function ProjectTab({ projectPath, projectName }: Pick<SettingsProps, 'projectPath' | 'projectName'>) {
  const [context, setContext] = useState<ProjectContext | null>(null);
  const [graph, setGraph] = useState<ContextGraph | null>(null);
  const [rules, setRules] = useState('');
  const [memory, setMemory] = useState('');
  const [skillName, setSkillName] = useState('');
  const [skillContent, setSkillContent] = useState('');
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applyContext = (ctx: ProjectContext) => {
    setContext(ctx);
    setRules(ctx.rules);
    setMemory(ctx.memory);
  };

  const load = useCallback(async () => {
    setError(null);
    try {
      const ctx = await api.projects.context(projectPath);
      applyContext(ctx);
      setIndexing(true);
      const g = await api.projects.contextGraph(projectPath, false);
      setGraph(g);
    } catch (err) {
      setError(errText(err));
    } finally {
      setIndexing(false);
    }
  }, [projectPath]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveDoc = async (kind: 'rules' | 'memory') => {
    setError(null);
    setNotice(null);
    try {
      const ctx = await api.projects.setDoc(projectPath, kind, kind === 'rules' ? rules : memory);
      applyContext(ctx);
      setNotice(`${kind === 'rules' ? 'Rules' : 'Memory'} saved to .openkombai/${kind}.md`);
    } catch (err) {
      setError(errText(err));
    }
  };

  const saveSkill = async () => {
    setError(null);
    setNotice(null);
    if (!skillName.trim() || !skillContent.trim()) {
      setError('Skill name and content are required.');
      return;
    }
    try {
      const ctx = await api.projects.saveSkill(projectPath, skillName.trim(), skillContent);
      applyContext(ctx);
      setSkillName('');
      setSkillContent('');
      setNotice('Skill saved.');
    } catch (err) {
      setError(errText(err));
    }
  };

  const deleteSkill = async (name: string) => {
    try {
      applyContext(await api.projects.deleteSkill(projectPath, name));
    } catch (err) {
      setError(errText(err));
    }
  };

  const refreshIndex = async () => {
    setIndexing(true);
    setError(null);
    try {
      setGraph(await api.index.refresh(projectPath));
      setNotice('Codebase index rebuilt.');
    } catch (err) {
      setError(errText(err));
    } finally {
      setIndexing(false);
    }
  };

  return (
    <div className="settings-tab">
      {error && <div className="banner banner-err">{error}</div>}
      {notice && <div className="banner banner-ok">{notice}</div>}
      <section className="panel">
        <div className="panel-head">
          <h3>{projectName}</h3>
          {context && <span className="badge badge-muted">{context.hasGit ? 'git repo' : 'no git'}</span>}
        </div>
        <div className="kv"><span>Path</span><code>{projectPath}</code></div>
        <div className="chip-row">
          {(context?.techStack || []).map((t) => (
            <span key={t} className="chip">{t}</span>
          ))}
          {context && context.techStack.length === 0 && <span className="muted small">No package.json stack detected</span>}
        </div>
        <div className="muted small">Project docs live in <code>{projectPath}/.openkombai/</code> and are injected into every agent run.</div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Rules (rules.md)</h3>
          <button className="btn btn-sm" onClick={() => void saveDoc('rules')}>Save rules</button>
        </div>
        <textarea
          className="textarea mono"
          rows={5}
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          placeholder="Always use functional React components. Never add new dependencies without asking. …"
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Memory (memory.md)</h3>
          <button className="btn btn-sm" onClick={() => void saveDoc('memory')}>Save memory</button>
        </div>
        <textarea
          className="textarea mono"
          rows={4}
          value={memory}
          onChange={(e) => setMemory(e.target.value)}
          placeholder="Decisions, architecture notes, preferences the agent should remember."
        />
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Skills ({context?.skills.length || 0})</h3></div>
        <div className="skill-list">
          {(context?.skills || []).map((skill) => (
            <div key={skill.name} className="skill-card">
              <div className="row-between">
                <strong>{skill.name}</strong>
                <button className="btn btn-ghost btn-sm" onClick={() => void deleteSkill(skill.name)}>Delete</button>
              </div>
              <pre className="tool-pre">{skill.content.slice(0, 600)}</pre>
            </div>
          ))}
        </div>
        <div className="form-grid two">
          <label className="field">
            <span>Skill name</span>
            <input className="input" value={skillName} onChange={(e) => setSkillName(e.target.value)} placeholder="commit-style" />
          </label>
          <label className="field span-2">
            <span>Skill content</span>
            <textarea className="textarea mono" rows={3} value={skillContent} onChange={(e) => setSkillContent(e.target.value)} placeholder="Instructions the agent should follow when this skill applies." />
          </label>
        </div>
        <button className="btn btn-sm" onClick={() => void saveSkill()}>Add skill</button>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Context graph</h3>
          <button className="btn btn-sm" onClick={() => void refreshIndex()} disabled={indexing}>
            {indexing ? 'Indexing…' : 'Rebuild index'}
          </button>
        </div>
        {graph ? (
          <>
            <div className="stat-row">
              <div className="stat"><strong>{graph.filesScanned}</strong><span>files scanned</span></div>
              <div className="stat"><strong>{graph.components.length}</strong><span>components</span></div>
              <div className="stat"><strong>{graph.edges.length}</strong><span>import edges</span></div>
              <div className="stat"><strong>{new Date(graph.generatedAt).toLocaleString()}</strong><span>generated</span></div>
            </div>
            <div className="graph-cols">
              <div>
                <div className="tool-label">Components</div>
                <div className="scroll-list">
                  {graph.components.slice(0, 200).map((c, i) => (
                    <div key={`${c.file}-${c.name}-${i}`} className="list-row">
                      <code>{c.name}</code>
                      <span className="muted small">{c.file}:{c.line}</span>
                    </div>
                  ))}
                  {graph.components.length === 0 && <span className="muted small">No exported components found.</span>}
                </div>
              </div>
              <div>
                <div className="tool-label">Import edges ({graph.edges.length})</div>
                <div className="scroll-list">
                  {graph.edges.slice(0, 120).map((e, i) => (
                    <div key={i} className="list-row small">
                      <code>{e.from}</code>
                      <span className="muted">→ {e.to}</span>
                    </div>
                  ))}
                  {graph.edges.length === 0 && <span className="muted small">No resolved relative imports.</span>}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="muted small">{indexing ? 'Building index…' : 'No graph yet.'}</div>
        )}
      </section>
    </div>
  );
}

// ---------------- Git ----------------

function GitTab({ projectPath, onProjectSwitch }: Pick<SettingsProps, 'projectPath' | 'onProjectSwitch'>) {
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [worktrees, setWorktrees] = useState<GitWorktree[]>([]);
  const [branchName, setBranchName] = useState('');
  const [createBranch, setCreateBranch] = useState(true);
  const [prTitle, setPrTitle] = useState('');
  const [prBody, setPrBody] = useState('');
  const [prBase, setPrBase] = useState('main');
  const [prResult, setPrResult] = useState<{ url: string; output: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    try {
      const st = await api.git.status(projectPath);
      setStatus(st);
      if (st.isRepo) {
        const [br, wt] = await Promise.all([api.git.branches(projectPath), api.git.worktrees(projectPath)]);
        setBranches(br);
        setWorktrees(wt);
      } else {
        setBranches([]);
        setWorktrees([]);
      }
    } catch (err) {
      setError(errText(err));
    }
  }, [projectPath]);

  useEffect(() => {
    setPrResult(null);
    setNotice(null);
    void reload();
  }, [reload]);

  const addWt = async () => {
    setError(null);
    setNotice(null);
    if (!branchName.trim()) return setError('Enter a branch name.');
    setBusy(true);
    try {
      const res = await api.git.addWorktree(projectPath, branchName.trim(), createBranch);
      setNotice(`Worktree created at ${res.path} on branch ${res.branch}. Use "Open this worktree" below to switch the workspace there.`);
      setBranchName('');
      await reload();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const openWorktree = async (path: string) => {
    try {
      const opened = await api.projects.open(path);
      onProjectSwitch(opened.path, opened.prefs);
      setNotice(`Opened ${opened.path}`);
    } catch (err) {
      setError(errText(err));
    }
  };

  const removeWt = async (path: string) => {
    if (!window.confirm(`Remove worktree at ${path}?`)) return;
    setError(null);
    try {
      await api.git.removeWorktree(projectPath, path);
      setNotice('Worktree removed.');
      await reload();
    } catch (err) {
      setError(errText(err));
    }
  };

  const submitPr = async () => {
    setError(null);
    setNotice(null);
    setPrResult(null);
    if (!prTitle.trim()) return setError('PR title is required.');
    setBusy(true);
    try {
      const res = await api.git.pushAndPr(projectPath, prTitle.trim(), prBody, prBase.trim() || 'main');
      setPrResult(res);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-tab">
      {error && <div className="banner banner-err">{error}</div>}
      {notice && <div className="banner banner-ok">{notice}</div>}
      <section className="panel">
        <div className="panel-head">
          <h3>Repository status</h3>
          <button className="btn btn-sm" onClick={() => void reload()}>Refresh</button>
        </div>
        {status && !status.isRepo && <div className="muted small">Open a project folder with a Git repository to manage branches and pull requests{status.error ? ` — ${status.error}` : ''}.</div>}
        {status?.isRepo && (
          <>
            <div className="kv"><span>Branch</span><code>{status.branch || '(detached)'}</code></div>
            <div className="kv"><span>Changes</span><span>{status.dirty.length} file(s)</span></div>
            {status.dirty.length > 0 && (
              <pre className="tool-pre">{status.dirty.slice(0, 80).join('\n')}</pre>
            )}
            <div className="chip-row">
              {branches.map((b) => (
                <span key={b} className={`chip ${b === status.branch ? 'chip-active' : ''}`}>{b}</span>
              ))}
            </div>
          </>
        )}
      </section>

      {status?.isRepo && (
        <>
          <section className="panel">
            <div className="panel-head"><h3>Worktrees</h3></div>
            <p className="muted small">
              Create a branch in an isolated worktree folder (a sibling directory), open it as the active project, then open a PR from it.
            </p>
            <div className="row gap-8 wrap">
              <input className="input grow" value={branchName} onChange={(e) => setBranchName(e.target.value)} placeholder="feature/new-nav" />
              <label className="check-inline">
                <input type="checkbox" checked={createBranch} onChange={(e) => setCreateBranch(e.target.checked)} />
                create new branch
              </label>
              <button className="btn btn-primary btn-sm" onClick={() => void addWt()} disabled={busy}>Add worktree</button>
            </div>
            <div className="job-list">
              {worktrees.map((wt, idx) => (
                <div key={wt.path} className="job-card">
                  <div className="row-between">
                    <div>
                      <strong>{wt.branch || (wt.bare ? '(bare)' : '(detached)')}</strong>
                      {idx === 0 && <span className="badge badge-muted" style={{ marginLeft: 8 }}>main worktree</span>}
                      <div className="muted small"><code>{wt.path}</code>{wt.head ? ` · ${wt.head.slice(0, 8)}` : ''}</div>
                    </div>
                    <div className="row gap-6">
                      {idx !== 0 && (
                        <>
                          <button className="btn btn-sm" onClick={() => void openWorktree(wt.path)}>Open this worktree</button>
                          <button className="btn btn-danger btn-sm" onClick={() => void removeWt(wt.path)}>Remove</button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Create pull request</h3></div>
            <p className="muted small">
              Pushes the current branch with git and runs <code>gh pr create</code>. Requires the GitHub CLI installed and authenticated, and the current branch to not be main/master.
            </p>
            <label className="field">
              <span>Title</span>
              <input className="input" value={prTitle} onChange={(e) => setPrTitle(e.target.value)} placeholder="Add onboarding flow" />
            </label>
            <label className="field">
              <span>Body</span>
              <textarea className="textarea" rows={4} value={prBody} onChange={(e) => setPrBody(e.target.value)} placeholder="Summary of changes…" />
            </label>
            <div className="row gap-8 wrap">
              <label className="field grow">
                <span>Base branch</span>
                <input className="input" value={prBase} onChange={(e) => setPrBase(e.target.value)} />
              </label>
              <button className="btn btn-primary" style={{ alignSelf: 'flex-end' }} onClick={() => void submitPr()} disabled={busy}>
                {busy ? 'Working…' : 'Push & create PR'}
              </button>
            </div>
            {prResult && (
              <div className="banner banner-ok row-between">
                <span>PR created: {prResult.url || prResult.output}</span>
                {prResult.url && (
                  <button className="btn btn-sm" onClick={() => void api.app.openExternal(prResult.url)}>Open PR</button>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// ---------------- MCP ----------------

function McpTab({ prefs, onPrefsChanged }: Pick<SettingsProps, 'prefs' | 'onPrefsChanged'>) {
  const [info, setInfo] = useState<McpInfoResult | McpInfo | null>(null);
  const [servers, setServers] = useState<McpServerStatus[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState({ name: '', command: '', args: '', env: '' });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [inf, srv] = await Promise.all([api.mcp.info(), api.mcp.servers()]);
      setInfo(inf);
      setServers(srv);
    } catch (err) {
      setError(errText(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshServers = async () => {
    setRefreshing(true);
    setError(null);
    try {
      setServers(await api.mcp.refresh());
    } catch (err) {
      setError(errText(err));
    } finally {
      setRefreshing(false);
    }
  };

  const addServer = async () => {
    setError(null);
    if (!form.name.trim() || !form.command.trim()) return setError('Name and command are required.');
    try {
      setServers(await api.mcp.addServer(form));
      setForm({ name: '', command: '', args: '', env: '' });
      onPrefsChanged(await api.prefs.get());
    } catch (err) {
      setError(errText(err));
    }
  };

  const toggleServer = async (id: string, enabled: boolean) => {
    try {
      setServers(await api.mcp.toggleServer(id, enabled));
      onPrefsChanged(await api.prefs.get());
    } catch (err) {
      setError(errText(err));
    }
  };

  const removeServer = async (id: string) => {
    if (!window.confirm('Remove this MCP server?')) return;
    try {
      setServers(await api.mcp.removeServer(id));
      onPrefsChanged(await api.prefs.get());
    } catch (err) {
      setError(errText(err));
    }
  };

  const infoTyped = info as McpInfoResult | null;

  return (
    <div className="settings-tab">
      {error && <div className="banner banner-err">{error}</div>}
      <section className="panel">
        <div className="panel-head">
          <h3>OpenKombai as an MCP server</h3>
          {info && <span className={`badge ${infoTyped?.control?.listening ? 'badge-ok' : 'badge-warn'}`}>control {infoTyped?.control?.listening ? `:${infoTyped.control.port}` : 'offline'}</span>}
        </div>
        <p className="muted small">
          Point Claude Code, Claude Desktop, Cursor or any MCP client at the stdio bridge. Tools work while the desktop app is running.
        </p>
        {info && (
          <>
            <div className="code-line">
              <code>{info.command}</code>
              <CopyButton text={info.command} />
            </div>
            <div className="tool-label">Exposed tools ({info.tools.length})</div>
            <div className="scroll-list mcp-tools">
              {info.tools.map((t) => (
                <div key={t.name} className="list-row">
                  <code>{t.name}</code>
                  <span className="muted small">{t.description}</span>
                </div>
              ))}
            </div>
            <div className="tool-label">Client setup</div>
            {info.clients.map((c) => (
              <div key={c.name} className="client-block">
                <div className="row-between">
                  <strong>{c.name}</strong>
                  <CopyButton text={c.config} />
                </div>
                <pre className="tool-pre">{c.config}</pre>
              </div>
            ))}
          </>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>External MCP servers ({prefs.mcpServers.length})</h3>
          <button className="btn btn-sm" onClick={() => void refreshServers()} disabled={refreshing}>
            {refreshing ? 'Connecting…' : 'Reconnect all'}
          </button>
        </div>
        <p className="muted small">Tools from connected servers are offered to the agent as <code>mcp__&lt;server&gt;__&lt;tool&gt;</code>.</p>
        <div className="job-list">
          {servers.map((s) => {
            const cfg = prefs.mcpServers.find((c) => c.id === s.id);
            return (
              <div key={s.id} className="job-card">
                <div className="row-between">
                  <div>
                    <strong>{s.name}</strong>{' '}
                    <span className={`badge ${s.connected ? 'badge-ok' : s.error === 'Disabled' ? 'badge-muted' : 'badge-err'}`}>
                      {s.connected ? `connected · ${s.tools.length} tools` : s.error === 'Disabled' ? 'disabled' : 'error'}
                    </span>
                    <div className="muted small"><code>{s.command}</code></div>
                    {s.error && s.error !== 'Disabled' && <div className="small" style={{ color: 'var(--err)' }}>{s.error}</div>}
                  </div>
                  <div className="row gap-6">
                    {cfg && (
                      <button className="btn btn-sm" onClick={() => void toggleServer(s.id, !cfg.enabled)}>
                        {cfg.enabled ? 'Disable' : 'Enable'}
                      </button>
                    )}
                    <button className="btn btn-danger btn-sm" onClick={() => void removeServer(s.id)}>Remove</button>
                  </div>
                </div>
                {s.tools.length > 0 && <div className="chip-row">{s.tools.map((t) => <span key={t} className="chip">{t}</span>)}</div>}
              </div>
            );
          })}
          {servers.length === 0 && <div className="muted small">No external MCP servers configured.</div>}
        </div>
        <div className="form-grid two">
          <label className="field">
            <span>Name</span>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="filesystem" />
          </label>
          <label className="field">
            <span>Command</span>
            <input className="input" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} placeholder="npx" />
          </label>
          <label className="field">
            <span>Arguments (space separated, quotes supported)</span>
            <input className="input" value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} placeholder="-y @modelcontextprotocol/server-filesystem C:\work" />
          </label>
          <label className="field">
            <span>Env (KEY=VALUE per line)</span>
            <textarea className="textarea" rows={2} value={form.env} onChange={(e) => setForm({ ...form, env: e.target.value })} />
          </label>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => void addServer()}>Add MCP server</button>
      </section>
    </div>
  );
}

// ---------------- About ----------------

function AboutTab({ info, projectName }: Pick<SettingsProps, 'info' | 'projectName'>) {
  const [stats, setStats] = useState<ResourceStats | null>(null);
  const [reportPath, setReportPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      setStats(await api.resources.stats());
    } catch {
      // stats are best-effort
    }
  }, []);

  useEffect(() => {
    void loadStats();
    const timer = setInterval(() => void loadStats(), 5000);
    return () => clearInterval(timer);
  }, [loadStats]);

  const generateReport = async () => {
    setError(null);
    try {
      const res = await api.report.generate();
      setReportPath(res.path);
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <div className="settings-tab">
      {error && <div className="banner banner-err">{error}</div>}
      <section className="panel">
        <div className="panel-head"><h3>OpenKombai {info?.version || ''}</h3></div>
        <div className="kv"><span>Platform</span><span>{info?.platform || ''}</span></div>
        <div className="kv"><span>Electron</span><span>{info?.electron || ''}</span></div>
        <div className="kv"><span>Node</span><span>{info?.node || ''}</span></div>
        <div className="kv"><span>Chromium</span><span>{info?.chrome || ''}</span></div>
        <div className="kv"><span>Active project</span><code>{projectName}</code></div>
        <div className="kv"><span>Data directory</span><code>{info?.dataDir || ''}</code></div>
        <div className="kv"><span>Exports</span><code>{info?.exportsDir || ''}</code></div>
        <div className="kv"><span>Browser extension</span><code>{info?.extensionDir || ''}</code></div>
        <div className="row gap-8 wrap">
          <button className="btn btn-sm" onClick={() => info && void api.app.openPath(info.dataDir)}>Open data dir</button>
          <button className="btn btn-sm" onClick={() => info && void api.app.openPath(info.exportsDir)}>Open exports</button>
          <button className="btn btn-sm" onClick={() => info && void api.app.openPath(info.extensionDir)}>Open extension folder</button>
          <button className="btn btn-sm" onClick={() => void api.app.openExternal('https://github.com/gojodennis/OpenKombai')}>GitHub repository</button>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Resources</h3></div>
        {stats ? (
          <div className="stat-row">
            <div className="stat"><strong>{stats.processRssMb} MB</strong><span>app memory</span></div>
            <div className="stat"><strong>{stats.activeRuns}</strong><span>active agent runs</span></div>
            <div className="stat"><strong>{Math.floor(stats.systemFreeMb / 1024)} / {Math.floor(stats.systemTotalMb / 1024)} GB</strong><span>system memory free</span></div>
            <div className="stat"><strong>{Math.floor(stats.uptimeSec / 60)}m</strong><span>process uptime</span></div>
          </div>
        ) : (
          <div className="muted small">Collecting…</div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Diagnostics &amp; bug reports</h3></div>
        <p className="muted small">
          Generates a JSON bundle with versions, ports, redacted preferences, MCP status and recent logs. API keys and tokens are redacted.
        </p>
        <button className="btn btn-sm" onClick={() => void generateReport()}>Generate diagnostics bundle</button>
        {reportPath && (
          <div className="banner banner-ok row-between">
            <span>Saved to {reportPath}</span>
            <div className="row gap-6">
              <button className="btn btn-sm" onClick={() => void api.app.showInFolder(reportPath)}>Show in folder</button>
              <button className="btn btn-sm" onClick={() => void api.app.openPath(reportPath)}>Open</button>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Browser extension</h3></div>
        <div className="muted small">
          Chrome / Edge: <code>chrome://extensions</code> → Developer mode → Load unpacked → choose <code>{info?.extensionDir || 'browser-extension'}</code>.
        </div>
        <div className="muted small">
          Firefox: <code>about:debugging#/runtime/this-firefox</code> → Load Temporary Add-on → choose <code>{info?.extensionDir || 'browser-extension'}/manifest.firefox.json</code>.
        </div>
      </section>
    </div>
  );
}

// ---------------- Shell ----------------

export function SettingsView(props: SettingsProps) {
  const [tab, setTab] = useState<Tab>('models');
  return (
    <div className="settings-view">
      <div className="view-header">
        <div className="view-title">
          <h2>Settings</h2>
          <span className="muted small">{props.projectName}</span>
        </div>
      </div>
      <div className="tabs">
        {TABS.map((t) => {
          const Icon = tabIcons[t.id];
          return (
            <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
              <Icon size={16} /> {t.label}
            </button>
          );
        })}
      </div>
      <div className="settings-body" key={tab}>
        {tab === 'models' && <ModelsTab {...props} />}
        {tab === 'general' && <GeneralTab {...props} />}
        {tab === 'project' && <ProjectTab projectPath={props.projectPath} projectName={props.projectName} />}
        {tab === 'git' && <GitTab projectPath={props.projectPath} onProjectSwitch={props.onProjectSwitch} />}
        {tab === 'mcp' && <McpTab prefs={props.prefs} onPrefsChanged={props.onPrefsChanged} />}
        {tab === 'about' && <AboutTab info={props.info} projectName={props.projectName} />}
      </div>
    </div>
  );
}
