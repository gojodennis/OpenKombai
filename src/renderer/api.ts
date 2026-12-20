// Typed renderer-side client for the preload bridge.
import { IPC } from '../shared/channels';
import type {
  AppInfo,
  AppPrefs,
  AuditResult,
  CanvasState,
  ChatMessage,
  ContextGraph,
  DesignScreen,
  DesignSystem,
  ExternalAgentInfo,
  FigmaImportResult,
  GitStatus,
  GitWorktree,
  InboxEntry,
  InboxStatus,
  McpInfo,
  McpServerStatus,
  ModelCatalog,
  ProjectContext,
  ProjectInfo,
  ProviderConfig,
  ResourceStats,
  ScheduleJob,
  StreamEvent,
  Thread,
  ThreadSummary,
  ToolCallRecord,
} from '../shared/types';

export interface Envelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function call<T>(channel: string, method: string, params?: Record<string, unknown>): Promise<T> {
  const res = (await window.okb.invoke(channel, method, params ?? {})) as Envelope<T>;
  if (!res || !res.ok) throw new Error(res?.error || `IPC call failed (${channel}.${method})`);
  return res.data as T;
}

export interface ProjectOpenResult {
  path: string;
  prefs: AppPrefs;
  context: ProjectContext;
}

export interface ChatSendAttachment {
  kind: 'image' | 'page' | 'file';
  label: string;
  dataUrl?: string;
  text?: string;
}

export interface InboxListResult {
  payloads: InboxEntry[];
  status: InboxStatus;
}

export interface DesignGetResult {
  canvas: CanvasState;
  systems: DesignSystem[];
  designModel: string;
  figmaTokenSet: boolean;
}

export interface McpInfoResult extends McpInfo {
  inbox: InboxStatus;
  control: { listening: boolean; port: number; error?: string };
}

export const api = {
  projects: {
    recent: () => call<ProjectInfo[]>(IPC.projects, 'recent'),
    openDialog: () => call<ProjectOpenResult | null>(IPC.projects, 'openDialog'),
    open: (path: string) => call<ProjectOpenResult>(IPC.projects, 'open', { path }),
    workspace: () => call<ProjectOpenResult>(IPC.projects, 'workspace'),
    context: (path: string) => call<ProjectContext>(IPC.projects, 'context', { path }),
    setDoc: (path: string, kind: 'rules' | 'memory', content: string) =>
      call<ProjectContext>(IPC.projects, 'setDoc', { path, kind, content }),
    saveSkill: (path: string, name: string, content: string) =>
      call<ProjectContext>(IPC.projects, 'saveSkill', { path, name, content }),
    deleteSkill: (path: string, name: string) => call<ProjectContext>(IPC.projects, 'deleteSkill', { path, name }),
    contextGraph: (path: string, refresh = false) =>
      call<ContextGraph>(IPC.projects, 'contextGraph', { path, refresh }),
  },
  threads: {
    list: (query = '') => call<ThreadSummary[]>(IPC.threads, 'list', { query }),
    create: (projectPath: string, title?: string, model?: string) =>
      call<Thread>(IPC.threads, 'create', { projectPath, title, model }),
    get: (id: string) => call<Thread>(IPC.threads, 'get', { id }),
    rename: (id: string, title: string) => call<Thread>(IPC.threads, 'rename', { id, title }),
    delete: (id: string) => call<boolean>(IPC.threads, 'delete', { id }),
    exportThread: (id: string, format: 'md' | 'json') =>
      call<{ path: string; filename: string; format: string }>(IPC.threads, 'export', { id, format }),
    active: () => call<string[]>(IPC.threads, 'active'),
  },
  chat: {
    send: (params: {
      threadId: string;
      text: string;
      modelKey?: string;
      attachments?: ChatSendAttachment[];
    }) =>
      call<{ runId: string; threadId: string; message: ChatMessage; title: string }>(IPC.chat, 'send', {
        ...params,
      }),
    stop: (threadId: string) => call<boolean>(IPC.chat, 'stop', { threadId }),
    status: (threadId: string) =>
      call<{ running: boolean; status: { runId: string; status: string; error?: string } | null }>(IPC.chat, 'status', {
        threadId,
      }),
  },
  models: {
    catalog: (refresh = false) => call<ModelCatalog>(IPC.models, 'catalog', { refresh }),
    testProvider: (config: ProviderConfig) =>
      call<{ ok: boolean; message: string }>(IPC.models, 'testProvider', { config }),
    suggested: () => call<string[]>(IPC.models, 'suggested'),
  },
  design: {
    get: (projectPath: string) => call<DesignGetResult>(IPC.design, 'get', { projectPath }),
    generate: (params: Record<string, unknown>) =>
      call<{ screen: DesignScreen; canvas: CanvasState }>(IPC.design, 'generate', params),
    deleteScreen: (projectPath: string, screenId: string) =>
      call<CanvasState>(IPC.design, 'deleteScreen', { projectPath, screenId }),
    selectScreen: (projectPath: string, screenId: string) =>
      call<CanvasState>(IPC.design, 'selectScreen', { projectPath, screenId }),
    saveSystem: (system: Partial<DesignSystem> & { name: string }) =>
      call<DesignSystem>(IPC.design, 'saveSystem', { system }),
    deleteSystem: (id: string) => call<DesignSystem[]>(IPC.design, 'deleteSystem', { id }),
    exportHtml: (projectPath: string, screenId: string) =>
      call<{ path: string; filename: string }>(IPC.design, 'exportHtml', { projectPath, screenId }),
    audit: (html: string) => call<AuditResult>(IPC.design, 'audit', { html }),
    setFigmaToken: (token: string) => call<{ figmaTokenSet: boolean }>(IPC.design, 'setFigmaToken', { token }),
    figmaImport: (urlOrKey: string, token?: string) =>
      call<FigmaImportResult>(IPC.design, 'figmaImport', { urlOrKey, token }),
  },
  browser: {
    audit: (html: string) => call<AuditResult>(IPC.browser, 'audit', { html }),
    inbox: () => call<InboxListResult>(IPC.browser, 'inbox'),
    clearInbox: () => call<InboxListResult>(IPC.browser, 'clearInbox'),
    openExternal: (url: string) => call<boolean>(IPC.browser, 'openExternal', { url }),
  },
  schedule: {
    list: () => call<ScheduleJob[]>(IPC.schedule, 'list'),
    create: (params: Record<string, unknown>) => call<ScheduleJob>(IPC.schedule, 'create', params),
    update: (id: string, patch: Partial<ScheduleJob>) => call<ScheduleJob>(IPC.schedule, 'update', { id, patch }),
    delete: (id: string) => call<boolean>(IPC.schedule, 'delete', { id }),
    runNow: (id: string) => call<ScheduleJob>(IPC.schedule, 'runNow', { id }),
  },
  index: {
    refresh: (projectPath: string) => call<ContextGraph>(IPC.index, 'refresh', { projectPath }),
  },
  git: {
    status: (path: string) => call<GitStatus>(IPC.git, 'status', { path }),
    branches: (path: string) => call<string[]>(IPC.git, 'branches', { path }),
    worktrees: (path: string) => call<GitWorktree[]>(IPC.git, 'worktrees', { path }),
    addWorktree: (path: string, branch: string, createBranch: boolean) =>
      call<{ path: string; branch: string }>(IPC.git, 'addWorktree', { path, branch, createBranch }),
    removeWorktree: (path: string, worktreePath: string) =>
      call<boolean>(IPC.git, 'removeWorktree', { path, worktreePath }),
    pushAndPr: (path: string, title: string, body: string, base: string) =>
      call<{ url: string; output: string }>(IPC.git, 'pushAndPr', { path, title, body, base }),
  },
  mcp: {
    info: () => call<McpInfoResult>(IPC.mcp, 'info'),
    servers: () => call<McpServerStatus[]>(IPC.mcp, 'servers'),
    refresh: () => call<McpServerStatus[]>(IPC.mcp, 'refresh'),
    addServer: (params: { name: string; command: string; args: string; env: string; enabled?: boolean }) =>
      call<McpServerStatus[]>(IPC.mcp, 'addServer', params),
    removeServer: (id: string) => call<McpServerStatus[]>(IPC.mcp, 'removeServer', { id }),
    toggleServer: (id: string, enabled: boolean) => call<McpServerStatus[]>(IPC.mcp, 'toggleServer', { id, enabled }),
  },
  prefs: {
    get: () => call<AppPrefs>(IPC.prefs, 'get'),
    update: (patch: Partial<AppPrefs>) => call<AppPrefs>(IPC.prefs, 'update', { patch }),
  },
  app: {
    info: () => call<AppInfo>(IPC.app, 'info'),
    openPath: (path: string) => call<boolean>(IPC.app, 'openPath', { path }),
    showInFolder: (path: string) => call<boolean>(IPC.app, 'showInFolder', { path }),
    openExternal: (url: string) => call<boolean>(IPC.app, 'openExternal', { url }),
    pickFile: () => call<{ label: string; text: string } | null>(IPC.app, 'pickFile'),
  },
  window: {
    minimize: () => call<boolean>(IPC.window, 'minimize'),
    maximize: () => call<boolean>(IPC.window, 'maximize'),
    close: () => call<boolean>(IPC.window, 'close'),
  },
  report: {
    generate: () => call<{ path: string }>(IPC.report, 'generate'),
  },
  resources: {
    stats: () => call<ResourceStats>(IPC.resources, 'stats'),
  },
};

export function onStream(listener: (ev: StreamEvent) => void): () => void {
  return window.okb.on(IPC.agentStream, (data) => listener(data as StreamEvent));
}

export function assetUrl(relPath: string): string {
  return `okb://asset/${relPath.split('/').map(encodeURIComponent).join('/')}`;
}

export function modelKeyLabel(key: string): string {
  if (!key) return 'No model';
  if (key === 'cli::claude') return 'Claude Code CLI';
  if (key === 'cli::codex') return 'Codex CLI';
  const idx = key.indexOf('::');
  return idx === -1 ? key : key.slice(idx + 2);
}

export function formatWhen(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export type DraftAttachment = {
  kind: 'image' | 'page' | 'file';
  label: string;
  dataUrl?: string;
  text?: string;
};

export type { ExternalAgentInfo, ToolCallRecord, InboxEntry, StreamEvent };
