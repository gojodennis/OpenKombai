import { MessageSquare, PanelsTopLeft, Globe2, CalendarClock, Settings2, Plus, FolderOpen, PanelLeft, Search, type LucideIcon } from 'lucide-react';
import { Mark } from './Mark';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppInfo,
  AppPrefs,
  ModelCatalog,
  ProjectInfo,
  StreamEvent,
  Thread,
  ThreadSummary,
  ToolCallRecord,
} from '../shared/types';
import { api, formatWhen, onStream, type DraftAttachment } from './api';
import { ChatView, type StreamState } from './components/ChatView';
import { DesignView } from './components/DesignView';
import { BrowserView } from './components/BrowserView';
import { ScheduleView } from './components/ScheduleView';
import { SettingsView } from './components/SettingsView';

type View = 'chat' | 'design' | 'browser' | 'schedule' | 'settings';

const DEFAULT_PREFS: AppPrefs = {
  defaultModel: '',
  designModel: '',
  autoApproveTools: true,
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  providers: [],
  recentProjects: [],
  lastProjectPath: '',
  extensionInboxEnabled: true,
  extensionInboxPort: 18925,
  mcpServers: [],
  controlPort: 18920,
};

function baseName(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

const NAV: { id: View; label: string; icon: LucideIcon }[] = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'design', label: 'Design', icon: PanelsTopLeft },
  { id: 'browser', label: 'Browser', icon: Globe2 },
  { id: 'schedule', label: 'Schedule', icon: CalendarClock },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

export function App() {
  const [view, setView] = useState<View>('chat');
  const [prefs, setPrefs] = useState<AppPrefs>(DEFAULT_PREFS);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [projectPath, setProjectPath] = useState('');
  const [recentProjects, setRecentProjects] = useState<ProjectInfo[]>([]);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [search, setSearch] = useState('');
  const [activeThread, setActiveThread] = useState<Thread | null>(null);
  const [streams, setStreams] = useState<Record<string, StreamState>>({});
  const [streamingThreads, setStreamingThreads] = useState<Record<string, boolean>>({});
  const [modelKey, setModelKey] = useState('');
  const [draftAttachments, setDraftAttachments] = useState<DraftAttachment[]>([]);
  const [sendError, setSendError] = useState<string | null>(null);
  const [inboxTick, setInboxTick] = useState(0);
  const [scheduleTick, setScheduleTick] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const activeThreadIdRef = useRef<string | null>(null);
  activeThreadIdRef.current = activeThread?.id ?? null;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshCatalog = useCallback(async (force = false) => {
    setCatalogLoading(true);
    try {
      const cat = await api.models.catalog(force);
      setCatalog(cat);
      setModelKey((prev) => {
        if (prev && cat.models.some((m) => m.key === prev)) return prev;
        const prefDefault = prefs.defaultModel;
        if (prefDefault && cat.models.some((m) => m.key === prefDefault)) return prefDefault;
        return cat.models[0]?.key ?? '';
      });
    } catch (err) {
      showToast(`Model catalog failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCatalogLoading(false);
    }
  }, [prefs.defaultModel, showToast]);

  const refreshThreads = useCallback(async (query: string) => {
    try {
      setThreads(await api.threads.list(query));
    } catch (err) {
      showToast(`Threads failed to load: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [showToast]);

  const applyProject = useCallback((path: string, nextPrefs: AppPrefs) => {
    setProjectPath(path);
    setPrefs(nextPrefs);
    setRecentProjects(nextPrefs.recentProjects);
    setActiveThread(null);
    setStreams({});
    setDraftAttachments([]);
    setSendError(null);
  }, []);

  // ---------------- boot ----------------
  useEffect(() => {
    (async () => {
      try {
        const [pref, appInfo] = await Promise.all([api.prefs.get(), api.app.info()]);
        setPrefs({ ...DEFAULT_PREFS, ...pref });
        setInfo(appInfo);
        const opened = await api.projects.workspace().catch(() => null);
        if (opened) applyProject(opened.path, { ...DEFAULT_PREFS, ...opened.prefs });
        const cat = await api.models.catalog(false).catch(() => null);
        if (cat) {
          setCatalog(cat);
          const initialModel =
            (pref.defaultModel && cat.models.some((m) => m.key === pref.defaultModel) && pref.defaultModel) ||
            cat.models[0]?.key ||
            '';
          setModelKey(initialModel);
        }
        const active = await api.threads.active().catch(() => [] as string[]);
        if (active.length) {
          const map: Record<string, boolean> = {};
          for (const id of active) map[id] = true;
          setStreamingThreads(map);
        }
      } catch (err) {
        setBootError(err instanceof Error ? err.message : String(err));
      } finally {
        setBooting(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------- stream subscription ----------------
  useEffect(() => {
    return onStream((ev: StreamEvent) => {
      const threadId = ev.threadId || '';
      switch (ev.type) {
        case 'thread_updated': {
          void refreshThreads(search);
          if (threadId && threadId === activeThreadIdRef.current) {
            void api.threads.get(threadId).then(setActiveThread).catch(() => undefined);
          }
          break;
        }
        case 'run_started': {
          if (!threadId) break;
          setStreamingThreads((prev) => ({ ...prev, [threadId]: true }));
          setStreams((prev) => ({ ...prev, [threadId]: { runId: ev.runId || '', text: '', tools: [] } }));
          break;
        }
        case 'delta': {
          if (!threadId) break;
          const chunk = ev.text || '';
          setStreams((prev) => {
            const cur = prev[threadId] || { runId: '', text: '', tools: [] };
            return { ...prev, [threadId]: { ...cur, text: cur.text + chunk } };
          });
          break;
        }
        case 'tool_call': {
          if (!threadId) break;
          setStreams((prev) => {
            const cur = prev[threadId] || { runId: '', text: '', tools: [] };
            const next: ToolCallRecord = {
              id: ev.id || `tool-${cur.tools.length}`,
              name: ev.name || 'tool',
              args: ev.args || {},
            };
            return { ...prev, [threadId]: { ...cur, tools: [...cur.tools, next] } };
          });
          break;
        }
        case 'tool_result': {
          if (!threadId) break;
          const resultId = ev.id;
          setStreams((prev) => {
            const cur = prev[threadId];
            if (!cur) return prev;
            return {
              ...prev,
              [threadId]: {
                ...cur,
                tools: cur.tools.map((t) =>
                  t.id === resultId ? { ...t, ok: ev.ok, result: ev.output, durationMs: ev.durationMs } : t,
                ),
              },
            };
          });
          break;
        }
        case 'done':
        case 'error':
        case 'stopped': {
          if (!threadId) break;
          setStreamingThreads((prev) => {
            const next = { ...prev };
            delete next[threadId];
            return next;
          });
          setStreams((prev) => {
            const next = { ...prev };
            delete next[threadId];
            return next;
          });
          if (threadId === activeThreadIdRef.current) {
            void api.threads.get(threadId).then(setActiveThread).catch(() => undefined);
          }
          if (ev.type === 'error') showToast(`Agent error: ${ev.message || 'run failed'}`);
          void refreshThreads(search);
          break;
        }
        case 'schedule_updated':
          setScheduleTick((t) => t + 1);
          break;
        case 'inbox_updated':
          setInboxTick((t) => t + 1);
          break;
      }
    });
  }, [refreshThreads, search, showToast]);

  useEffect(() => {
    if (booting || !projectPath) return;
    const timer = window.setTimeout(() => void refreshThreads(search), 150);
    return () => window.clearTimeout(timer);
  }, [booting, projectPath, search, refreshThreads, scheduleTick]);

  // ---------------- actions ----------------
  const openProject = async () => {
    try {
      const opened = await api.projects.openDialog();
      if (!opened) return;
      applyProject(opened.path, opened.prefs);
      setActiveThread(null);
      void refreshThreads('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const switchProject = (path: string, nextPrefs: AppPrefs) => {
    applyProject(path, nextPrefs);
    setActiveThread(null);
    void refreshThreads(search);
  };

  const openThread = async (id: string) => {
    try {
      const thread = await api.threads.get(id);
      setActiveThread(thread);
      setSendError(null);
      if (thread.model) setModelKey(thread.model);
      setView('chat');
      if (thread.projectPath && thread.projectPath !== projectPath) {
        const opened = await api.projects.open(thread.projectPath).catch(() => null);
        if (opened) {
          setProjectPath(opened.path);
          setPrefs(opened.prefs);
          setRecentProjects(opened.prefs.recentProjects);
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const newChat = async () => {
    setActiveThread(null);
    setView('chat');
    setSendError(null);
    setDraftAttachments([]);
  };

  const sendMessage = async (text: string, attachments: DraftAttachment[], chosenModel: string) => {
    setSendError(null);
    try {
      let thread = activeThread;
      if (!thread) {
        thread = await api.threads.create(projectPath, 'New Chat', chosenModel);
        setActiveThread(thread);
      }
      const payloadAttachments = attachments.map((att) => ({
        kind: att.kind,
        label: att.label,
        dataUrl: att.dataUrl,
        text: att.text,
      }));
      await api.chat.send({
        threadId: thread.id,
        text,
        modelKey: chosenModel,
        attachments: payloadAttachments.length ? payloadAttachments : undefined,
      });
      if (chosenModel && chosenModel !== prefs.defaultModel) {
        void api.prefs.update({ defaultModel: chosenModel }).then((next) => setPrefs(next)).catch(() => undefined);
      }
      // optimistic refresh of message list
      const fresh = await api.threads.get(thread.id);
      setActiveThread(fresh);
      void refreshThreads(search);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const stopRun = () => {
    if (activeThread) void api.chat.stop(activeThread.id).catch(() => undefined);
  };

  const exportActiveThread = async (format: 'md' | 'json') => {
    if (!activeThread) return;
    try {
      const res = await api.threads.exportThread(activeThread.id, format);
      showToast(`Exported ${res.format.toUpperCase()}: ${res.path}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const attachFromBrowser = (att: DraftAttachment) => {
    setDraftAttachments((prev) => [...prev, att]);
    setView('chat');
    showToast(`Attached "${att.label}" to chat`);
  };

  const renameThread = async (thread: ThreadSummary) => {
    const title = window.prompt('Rename chat', thread.title);
    if (!title || !title.trim()) return;
    try {
      await api.threads.rename(thread.id, title.trim());
      await refreshThreads(search);
      if (activeThread?.id === thread.id) setActiveThread((prev) => (prev ? { ...prev, title: title.trim() } : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteThread = async (thread: ThreadSummary) => {
    if (!window.confirm(`Delete chat "${thread.title}"?`)) return;
    try {
      await api.threads.delete(thread.id);
      if (activeThread?.id === thread.id) setActiveThread(null);
      await refreshThreads(search);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const threadGroups = useMemo(() => {
    const groups = new Map<string, ThreadSummary[]>();
    for (const t of threads) {
      const key = baseName(t.projectPath || projectPath || 'workspace');
      const list = groups.get(key) || [];
      list.push(t);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [threads, projectPath]);

  const projectName = baseName(projectPath || 'workspace');
  const activeStream = activeThread ? streams[activeThread.id] : undefined;
  const activeRunning = activeThread ? Boolean(streamingThreads[activeThread.id] || activeStream) : false;

  if (booting) {
    return (
      <div className="app-shell booting">
        <div className="boot-card">
          <Mark size={56} />
          <h1>OpenKombai</h1>
          <p className="muted">Local-first AI coding agent and design canvas</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* title bar */}
      <header className="titlebar">
        <div className="titlebar-drag">
          <Mark />
          <span className="brand-name">OpenKombai</span>
          {info?.version && <span className="muted small">v{info.version}</span>}

        </div>
        <div className="titlebar-controls">
          <button className="win-btn" onClick={() => void api.window.minimize()} title="Minimize">─</button>
          <button className="win-btn" onClick={() => void api.window.maximize()} title="Maximize">□</button>
          <button className="win-btn win-close" onClick={() => void api.window.close()} title="Close">✕</button>
        </div>
      </header>

      {bootError && <div className="banner banner-err" style={{ margin: 12 }}>{bootError}</div>}

      <div className="app-body">
        {sidebarOpen && (
          <aside className="sidebar">
            <div className="sidebar-section">
              <button className="btn btn-primary btn-block" onClick={() => void newChat()}>
                <Plus size={17} /> New chat
              </button>
            </div>

            <nav className="sidebar-nav">
              {NAV.map((item) => (
                <button
                  key={item.id}
                  className={`nav-item ${view === item.id ? 'active' : ''}`}
                  aria-current={view === item.id ? "page" : undefined}
                  onClick={() => setView(item.id)}
                >
                  <item.icon size={18} />
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="sidebar-section project-row">
              <FolderOpen size={18} />
              <div className="project-current" title={projectPath}>
                <span className="project-label">Project</span>
                <span className="project-name">{projectName}</span>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => void openProject()} title="Open project folder">
                Open
              </button>
            </div>

            <div className="sidebar-section search-box">
              <Search size={15} />
              <input
                className="input search-input"
                placeholder="Search chats…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="thread-list">
              {threads.length === 0 && (
                <div className="muted small sidebar-empty">
                  {search ? 'No matching chats.' : 'Your chats will appear here.'}
                </div>
              )}
              {threadGroups.map(([groupName, list]) => (
                <div key={groupName} className="thread-group">
                  <div className="thread-group-label">{groupName}</div>
                  {list.map((t) => (
                    <div
                      key={t.id}
                      className={`thread-item ${activeThread?.id === t.id && view === 'chat' ? 'active' : ''}`}
                      onClick={() => void openThread(t.id)}
                    >
                      <div className="thread-row">
                        <span className="thread-title">{t.title}</span>
                        {streamingThreads[t.id] && <span className="pulse-dot" title="Running" />}
                      </div>
                      <div className="thread-meta">
                        <span className="muted small">{formatWhen(t.updatedAt)}</span>
                        {t.scheduleId && <span className="badge badge-info">scheduled</span>}
                        <span className="thread-actions">
                          <button
                            className="icon-btn"
                            title="Rename"
                            onClick={(e) => {
                              e.stopPropagation();
                              void renameThread(t);
                            }}
                          >
                            ✎
                          </button>
                          <button
                            className="icon-btn"
                            title="Delete"
                            onClick={(e) => {
                              e.stopPropagation();
                              void deleteThread(t);
                            }}
                          >
                            ✕
                          </button>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {recentProjects.length > 1 && (
              <div className="sidebar-section recent-projects">
                <div className="thread-group-label">Recent projects</div>
                {recentProjects.slice(0, 6).map((p) => (
                  <button
                    key={p.path}
                    className={`recent-item ${p.path === projectPath ? 'active' : ''}`}
                    title={p.path}
                    onClick={() => {
                      void api.projects
                        .open(p.path)
                        .then((opened) => switchProject(opened.path, opened.prefs))
                        .catch((err) => showToast(err instanceof Error ? err.message : String(err)));
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}

        <main className="main-pane">
          <button
            className="btn btn-ghost btn-sm sidebar-toggle"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          >
            <PanelLeft size={17} />
          </button>

          {view === 'chat' && (
            <ChatView
              thread={activeThread}
              streaming={activeStream}
              running={activeRunning}
              catalog={catalog}
              catalogLoading={catalogLoading}
              modelKey={modelKey}
              onModelChange={setModelKey}
              onRefreshCatalog={() => void refreshCatalog(true)}
              attachments={draftAttachments}
              setAttachments={setDraftAttachments}
              onSend={sendMessage}
              onStop={stopRun}
              onExport={exportActiveThread}
              sendError={sendError}
              projectName={projectName}
            />
          )}
          {view === 'design' && (
            <DesignView
              projectPath={projectPath}
              projectName={projectName}
              catalog={catalog}
              catalogLoading={catalogLoading}
              onRefreshCatalog={() => void refreshCatalog(true)}
            />
          )}
          {view === 'browser' && <BrowserView attachToChat={attachFromBrowser} inboxTick={inboxTick} />}
          {view === 'schedule' && (
            <ScheduleView
              projectPath={projectPath}
              projectName={projectName}
              catalog={catalog}
              catalogLoading={catalogLoading}
              onRefreshCatalog={() => void refreshCatalog(true)}
              defaultModel={prefs.defaultModel || modelKey}
              openThread={(id) => void openThread(id)}
              refreshTick={scheduleTick}
            />
          )}
          {view === 'settings' && (
            <SettingsView
              info={info}
              prefs={prefs}
              catalog={catalog}
              catalogLoading={catalogLoading}
              refreshCatalog={refreshCatalog}
              onPrefsChanged={(next) => {
                setPrefs(next);
                setRecentProjects(next.recentProjects);
              }}
              projectPath={projectPath}
              projectName={projectName}
              onProjectSwitch={switchProject}
            />
          )}
        </main>
      </div>

      {toast && (
        <div className="toast" onClick={() => setToast(null)} title="Dismiss">
          {toast}
        </div>
      )}
    </div>
  );
}
