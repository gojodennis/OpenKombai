// IPC router: every okb:* channel dispatches by method name through one
// uniform { ok, data | error } envelope that the preload/renderer unwraps.
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { IPC } from '../shared/channels';
import type {
  AppPrefs,
  AppInfo,
  DesignSystem,
  McpServerConfig,
  McpServerStatus,
  ProviderConfig,
  ResourceStats,
  StreamEvent,
} from '../shared/types';
import { newId, type Store } from './store';
import type { LogRing } from './logs';
import type { AgentService } from './agent';
import { makeScheduleJob, nextRunAt, type SchedulerEngine } from './scheduler';
import type { McpManager } from './mcp/client';
import type { ExtensionInbox, InboxStatus } from './extensionInbox';
import type { ControlServer } from './controlServer';
import { buildCatalog, suggestedOllamaModels, testProvider } from './models';
import { auditHtml } from './audit';
import { exportThread } from './exporter';
import { buildContextGraph } from './indexer';
import { addWorktree, gitStatus, listBranches, listWorktrees, pushAndCreatePr, removeWorktree } from './git';
import { importFigmaFile } from './figma';
import { generateDesignScreen } from './design';
import { MCP_TOOLS } from './mcp/definitions';

export interface MainContext {
  store: Store;
  logs: LogRing;
  getPrefs: () => AppPrefs;
  emit: (ev: StreamEvent) => void;
  getWindow: () => BrowserWindow | null;
  agent: AgentService;
  scheduler: SchedulerEngine;
  mcp: McpManager;
  inbox: ExtensionInbox;
  control: ControlServer;
  refreshInbox: () => Promise<InboxStatus>;
  appInfo: () => AppInfo;
  paths: { stdioEntry: string; extensionDir: string; rendererDir: string };
}

type Params = Record<string, any>;

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function bool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function parseShellArgs(input: unknown): string[] {
  if (Array.isArray(input)) return input.map((v) => String(v));
  if (typeof input !== 'string') return [];
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  return out;
}

function parseEnv(input: unknown): Record<string, string> | undefined {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) out[k] = String(v);
    return Object.keys(out).length ? out : undefined;
  }
  if (typeof input !== 'string') return undefined;
  const out: Record<string, string> = {};
  for (const line of input.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return Object.keys(out).length ? out : undefined;
}

function ensureDirExists(dirPath: string): string {
  const resolved = path.resolve(dirPath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Project folder does not exist: ${resolved}`);
  }
  return resolved;
}

export function registerIpc(ctx: MainContext): void {
  const handle = (channel: string, fn: (method: string, params: Params) => unknown | Promise<unknown>) => {
    ipcMain.handle(channel, async (_event, method: unknown, params: unknown) => {
      try {
        const data = await fn(String(method), (params && typeof params === 'object' ? params : {}) as Params);
        return { ok: true, data };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        ctx.logs.error(channel, `${String(method)}: ${message}`);
        return { ok: false, error: message };
      }
    });
  };

  // ---------------- projects ----------------
  handle(IPC.projects, async (method, p) => {
    const { store } = ctx;
    switch (method) {
      case 'recent':
        return ctx.getPrefs().recentProjects;
      case 'openDialog': {
        const win = ctx.getWindow();
        const options: Electron.OpenDialogOptions = {
          title: 'Open project folder',
          properties: ['openDirectory', 'createDirectory'],
        };
        const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
        if (res.canceled || !res.filePaths[0]) return null;
        const projectPath = path.resolve(res.filePaths[0]);
        store.touchRecentProject(projectPath);
        return { path: projectPath, prefs: ctx.getPrefs(), context: store.getProjectContext(projectPath) };
      }
      case 'open': {
        const projectPath = ensureDirExists(str(p.path));
        store.touchRecentProject(projectPath);
        return { path: projectPath, prefs: ctx.getPrefs(), context: store.getProjectContext(projectPath) };
      }
      case 'workspace': {
        const projectPath = store.ensureWorkspace();
        store.touchRecentProject(projectPath);
        return { path: projectPath, prefs: ctx.getPrefs(), context: store.getProjectContext(projectPath) };
      }
      case 'context':
        return store.getProjectContext(ensureDirExists(str(p.path)));
      case 'setDoc': {
        const kind = p.kind === 'memory' ? 'memory' : 'rules';
        return store.writeProjectDoc(str(p.path), kind, str(p.content));
      }
      case 'saveSkill':
        return store.saveSkill(str(p.path), str(p.name), str(p.content));
      case 'deleteSkill':
        return store.deleteSkill(str(p.path), str(p.name));
      case 'contextGraph': {
        const projectPath = ensureDirExists(str(p.path));
        let graph = p.refresh ? null : store.readContextGraph(projectPath);
        if (!graph) {
          graph = buildContextGraph(projectPath);
          store.writeContextGraph(projectPath, graph);
        }
        return graph;
      }
      default:
        throw new Error(`Unknown projects method: ${method}`);
    }
  });

  // ---------------- threads ----------------
  handle(IPC.threads, async (method, p) => {
    const { store } = ctx;
    switch (method) {
      case 'list': {
        const query = str(p.query).trim();
        return query ? store.searchThreads(query) : store.listThreads();
      }
      case 'create': {
        const projectPath = ensureDirExists(str(p.projectPath) || store.ensureWorkspace());
        const prefs = ctx.getPrefs();
        const thread = store.createThread({
          projectPath,
          title: str(p.title) || 'New Chat',
          model: str(p.model) || prefs.defaultModel,
        });
        ctx.emit({ type: 'thread_updated', threadId: thread.id });
        return thread;
      }
      case 'get': {
        const thread = store.getThread(str(p.id));
        if (!thread) throw new Error('Thread not found');
        return thread;
      }
      case 'rename': {
        const thread = store.getThread(str(p.id));
        if (!thread) throw new Error('Thread not found');
        thread.title = str(p.title).trim() || 'New Chat';
        store.saveThread(thread);
        ctx.emit({ type: 'thread_updated', threadId: thread.id });
        return thread;
      }
      case 'delete': {
        const id = str(p.id);
        ctx.agent.stop(id);
        const ok = store.deleteThread(id);
        ctx.emit({ type: 'thread_updated', threadId: id });
        return ok;
      }
      case 'export': {
        const format = p.format === 'json' ? 'json' : 'md';
        const result = exportThread(store, str(p.id), format);
        return { path: result.path, filename: result.filename, format: result.format };
      }
      case 'active':
        return ctx.agent.activeThreadIds();
      default:
        throw new Error(`Unknown threads method: ${method}`);
    }
  });

  // ---------------- chat ----------------
  handle(IPC.chat, async (method, p) => {
    const { store } = ctx;
    switch (method) {
      case 'send': {
        const threadId = str(p.threadId);
        const thread = store.getThread(threadId);
        if (!thread) throw new Error('Thread not found');
        if (ctx.agent.isRunning(threadId)) throw new Error('This thread is already running. Stop it first.');
        const text = str(p.text).trim();
        const rawAttachments = Array.isArray(p.attachments) ? (p.attachments as Params[]) : [];
        const attachments: import('../shared/types').Attachment[] = [];
        for (const att of rawAttachments) {
          const kind: import('../shared/types').Attachment['kind'] =
            att.kind === 'image' ? 'image' : att.kind === 'page' ? 'page' : 'file';
          const label = str(att.label) || (kind === 'image' ? 'image' : 'attachment');
          if (kind === 'image' && typeof att.dataUrl === 'string' && att.dataUrl.startsWith('data:')) {
            const saved = store.saveDataUrlAsset(threadId, att.dataUrl);
            attachments.push({ kind: 'image' as const, label, path: saved.relPath });
          } else if (typeof att.text === 'string') {
            attachments.push({ kind, label, text: att.text.slice(0, 200_000) });
          }
        }
        if (!text && !attachments.length) throw new Error('Message is empty.');
        const prefs = ctx.getPrefs();
        const modelKey = str(p.modelKey) || thread.model || prefs.defaultModel;
        if (!modelKey) throw new Error('No model selected. Pick a model from the picker.');
        thread.model = modelKey;
        const message: import('../shared/types').ChatMessage = {
          id: newId('msg'),
          role: 'user',
          content: text || '(attachment only)',
          createdAt: Date.now(),
          attachments: attachments.length ? attachments : undefined,
        };
        store.appendMessage(threadId, message);
        if (!thread.title || thread.title === 'New Chat') {
          thread.title = (text || labelOf(attachments[0])).replace(/\s+/g, ' ').trim().slice(0, 64) || 'New Chat';
        }
        store.saveThread(thread);
        const fresh = store.getThread(threadId) || thread;
        const { runId } = ctx.agent.start(fresh, message, modelKey);
        ctx.emit({ type: 'thread_updated', threadId });
        return { runId, threadId, message, title: fresh.title };
      }
      case 'stop':
        return ctx.agent.stop(str(p.threadId));
      case 'status': {
        const threadId = str(p.threadId);
        return { running: ctx.agent.isRunning(threadId), status: ctx.agent.status(threadId) };
      }
      default:
        throw new Error(`Unknown chat method: ${method}`);
    }
  });

  function labelOf(att: { label?: string } | undefined): string {
    return att?.label || 'New Chat';
  }

  // ---------------- models ----------------
  handle(IPC.models, async (method, p) => {
    switch (method) {
      case 'catalog':
        return buildCatalog(ctx.getPrefs(), { forceAgents: bool(p.refresh) });
      case 'testProvider':
        return testProvider(p.config as ProviderConfig);
      case 'suggested':
        return suggestedOllamaModels();
      default:
        throw new Error(`Unknown models method: ${method}`);
    }
  });

  // ---------------- design ----------------
  handle(IPC.design, async (method, p) => {
    const { store } = ctx;
    switch (method) {
      case 'get': {
        const projectPath = str(p.projectPath) || store.ensureWorkspace();
        return {
          canvas: store.getCanvas(projectPath),
          systems: store.getDesignSystems(),
          designModel: ctx.getPrefs().designModel,
          figmaTokenSet: Boolean(ctx.getPrefs().figmaToken),
        };
      }
      case 'generate':
        return generateDesignScreen(
          { store, getPrefs: () => ctx.getPrefs() },
          {
            projectPath: str(p.projectPath) || store.ensureWorkspace(),
            prompt: str(p.prompt),
            mode: p.mode === 'wireframe' || p.mode === 'figma' ? p.mode : 'ui',
            designSystemId: p.designSystemId ? str(p.designSystemId) : undefined,
            screenshotDataUrl: p.screenshotDataUrl ? str(p.screenshotDataUrl) : undefined,
            figmaFrame: p.figmaFrame || undefined,
            screenId: p.screenId ? str(p.screenId) : undefined,
            modelKey: p.modelKey ? str(p.modelKey) : undefined,
          },
        );
      case 'deleteScreen': {
        const projectPath = str(p.projectPath) || store.ensureWorkspace();
        const canvas = store.getCanvas(projectPath);
        const screens = canvas.screens.filter((s) => s.id !== str(p.screenId));
        const activeScreenId = canvas.activeScreenId === str(p.screenId) ? screens[0]?.id : canvas.activeScreenId;
        return store.saveCanvas(projectPath, { ...canvas, screens, activeScreenId });
      }
      case 'selectScreen': {
        const projectPath = str(p.projectPath) || store.ensureWorkspace();
        const canvas = store.getCanvas(projectPath);
        return store.saveCanvas(projectPath, { ...canvas, activeScreenId: str(p.screenId) });
      }
      case 'saveSystem': {
        const system = p.system as Partial<DesignSystem> & { name?: string };
        if (!system || !system.name) throw new Error('Design system name is required.');
        return store.saveDesignSystem(system as Partial<DesignSystem> & { name: string });
      }
      case 'deleteSystem':
        store.deleteDesignSystem(str(p.id));
        return store.getDesignSystems();
      case 'exportHtml': {
        const projectPath = str(p.projectPath) || store.ensureWorkspace();
        const canvas = store.getCanvas(projectPath);
        const screen = canvas.screens.find((s) => s.id === str(p.screenId));
        if (!screen) throw new Error('Screen not found');
        const file = store.exportPath(screen.name || 'screen', 'html');
        fs.writeFileSync(file, screen.html, 'utf8');
        return { path: file, filename: path.basename(file) };
      }
      case 'audit':
        return auditHtml(str(p.html));
      case 'setFigmaToken': {
        const prefs = store.updatePrefs({ figmaToken: str(p.token).trim() || undefined });
        return { figmaTokenSet: Boolean(prefs.figmaToken) };
      }
      case 'figmaImport': {
        const token = str(p.token).trim() || ctx.getPrefs().figmaToken || '';
        if (str(p.token).trim()) store.updatePrefs({ figmaToken: str(p.token).trim() });
        return importFigmaFile(str(p.urlOrKey), token);
      }
      default:
        throw new Error(`Unknown design method: ${method}`);
    }
  });

  // ---------------- browser ----------------
  handle(IPC.browser, async (method, p) => {
    switch (method) {
      case 'audit':
        return auditHtml(str(p.html));
      case 'inbox':
        return { payloads: ctx.inbox.list(), status: ctx.inbox.status() };
      case 'clearInbox':
        ctx.inbox.clear();
        return { payloads: ctx.inbox.list(), status: ctx.inbox.status() };
      case 'openExternal': {
        const url = str(p.url);
        if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs can be opened externally.');
        await shell.openExternal(url);
        return true;
      }
      default:
        throw new Error(`Unknown browser method: ${method}`);
    }
  });

  // ---------------- schedule ----------------
  handle(IPC.schedule, async (method, p) => {
    const { store } = ctx;
    switch (method) {
      case 'list':
        return store.listSchedules();
      case 'create': {
        const prefs = ctx.getPrefs();
        const prompt = str(p.prompt).trim();
        if (!prompt) throw new Error('Prompt is required.');
        const job = makeScheduleJob({
          name: str(p.name),
          prompt,
          projectPath: str(p.projectPath) || prefs.lastProjectPath || store.ensureWorkspace(),
          model: str(p.modelKey) || prefs.defaultModel,
          intervalMinutes: Number(p.intervalMinutes) || 60,
          enabled: p.enabled !== false,
        });
        store.saveSchedule(job);
        ctx.emit({ type: 'schedule_updated' });
        return job;
      }
      case 'update': {
        const job = store.listSchedules().find((j) => j.id === str(p.id));
        if (!job) throw new Error('Scheduled job not found');
        const patch = (p.patch || {}) as Params;
        if (typeof patch.name === 'string') job.name = patch.name.trim() || job.name;
        if (typeof patch.prompt === 'string' && patch.prompt.trim()) job.prompt = patch.prompt.trim();
        if (typeof patch.projectPath === 'string' && patch.projectPath) job.projectPath = patch.projectPath;
        if (typeof patch.model === 'string') job.model = patch.model;
        if (typeof patch.enabled === 'boolean') job.enabled = patch.enabled;
        if (patch.intervalMinutes !== undefined) {
          job.intervalMinutes = Math.max(1, Math.floor(Number(patch.intervalMinutes) || job.intervalMinutes));
          job.nextRunAt = nextRunAt(job, Date.now());
        }
        if (job.enabled && !job.nextRunAt) job.nextRunAt = nextRunAt(job, Date.now());
        store.saveSchedule(job);
        ctx.emit({ type: 'schedule_updated' });
        return job;
      }
      case 'delete':
        store.deleteSchedule(str(p.id));
        ctx.emit({ type: 'schedule_updated' });
        return true;
      case 'runNow': {
        const job = await ctx.scheduler.runNow(str(p.id));
        if (!job) throw new Error('Scheduled job not found');
        return job;
      }
      default:
        throw new Error(`Unknown schedule method: ${method}`);
    }
  });

  // ---------------- index ----------------
  handle(IPC.index, async (method, p) => {
    switch (method) {
      case 'refresh': {
        const projectPath = ensureDirExists(str(p.projectPath));
        const graph = buildContextGraph(projectPath);
        ctx.store.writeContextGraph(projectPath, graph);
        return graph;
      }
      default:
        throw new Error(`Unknown index method: ${method}`);
    }
  });

  // ---------------- git ----------------
  handle(IPC.git, async (method, p) => {
    const projectPath = ensureDirExists(str(p.path));
    switch (method) {
      case 'status':
        return gitStatus(projectPath);
      case 'branches':
        return listBranches(projectPath);
      case 'worktrees':
        return listWorktrees(projectPath);
      case 'addWorktree':
        return addWorktree(projectPath, str(p.branch), p.createBranch !== false);
      case 'removeWorktree':
        await removeWorktree(projectPath, str(p.worktreePath));
        return true;
      case 'pushAndPr':
        return pushAndCreatePr(projectPath, { title: str(p.title), body: str(p.body), base: str(p.base) || undefined });
      default:
        throw new Error(`Unknown git method: ${method}`);
    }
  });

  // ---------------- mcp ----------------
  handle(IPC.mcp, async (method, p) => {
    switch (method) {
      case 'info': {
        const prefs = ctx.getPrefs();
        const quoted = JSON.stringify(ctx.paths.stdioEntry);
        const envLine =
          process.env.OPENKOMBAI_HOME
            ? `\n    "env": { "OPENKOMBAI_HOME": ${JSON.stringify(process.env.OPENKOMBAI_HOME)} }`
            : '';
        const config = `{
  "mcpServers": {
    "openkombai": {
      "command": "node",
      "args": [${quoted}]${envLine}
    }
  }
}`;
        return {
          stdioEntry: ctx.paths.stdioEntry,
          command: `node ${quoted}`,
          tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
          clients: [
            { name: 'Claude Code (CLI)', config: `claude mcp add openkombai -- node ${quoted}` },
            { name: 'Claude Desktop / Cursor (mcpServers JSON)', config },
          ],
          inboxPort: prefs.extensionInboxPort,
          inbox: ctx.inbox.status(),
          control: ctx.control.status(),
        };
      }
      case 'servers': {
        const statuses = ctx.mcp.statuses();
        if (!statuses.length) return ctx.mcp.refresh();
        return statuses;
      }
      case 'refresh':
        return ctx.mcp.refresh();
      case 'addServer': {
        const name = str(p.name).trim();
        const command = str(p.command).trim();
        if (!name) throw new Error('Server name is required.');
        if (!command) throw new Error('Server command is required.');
        const prefs = ctx.getPrefs();
        const cfg: McpServerConfig = {
          id: newId('mcp'),
          name,
          command,
          args: parseShellArgs(p.args),
          env: parseEnv(p.env),
          enabled: p.enabled !== false,
        };
        ctx.store.updatePrefs({ mcpServers: [...prefs.mcpServers, cfg] });
        return ctx.mcp.refresh();
      }
      case 'removeServer': {
        const prefs = ctx.getPrefs();
        ctx.store.updatePrefs({ mcpServers: prefs.mcpServers.filter((s) => s.id !== str(p.id)) });
        return ctx.mcp.refresh();
      }
      case 'toggleServer': {
        const prefs = ctx.getPrefs();
        const next = prefs.mcpServers.map((s) => (s.id === str(p.id) ? { ...s, enabled: bool(p.enabled, true) } : s));
        ctx.store.updatePrefs({ mcpServers: next });
        return ctx.mcp.refresh();
      }
      default:
        throw new Error(`Unknown mcp method: ${method}`);
    }
  });

  // ---------------- prefs ----------------
  handle(IPC.prefs, async (method, p) => {
    switch (method) {
      case 'get':
        return ctx.getPrefs();
      case 'update': {
        const patch = (p.patch || {}) as Partial<AppPrefs>;
        const before = ctx.getPrefs();
        const next = ctx.store.updatePrefs(patch);
        if (
          before.extensionInboxPort !== next.extensionInboxPort ||
          before.extensionInboxEnabled !== next.extensionInboxEnabled
        ) {
          await ctx.refreshInbox();
        }
        if (patch.mcpServers) await ctx.mcp.refresh();
        return next;
      }
      default:
        throw new Error(`Unknown prefs method: ${method}`);
    }
  });

  // ---------------- app ----------------
  handle(IPC.app, async (method, p) => {
    switch (method) {
      case 'info':
        return ctx.appInfo();
      case 'openPath': {
        const target = str(p.path);
        const err = await shell.openPath(target);
        if (err) throw new Error(err);
        return true;
      }
      case 'showInFolder': {
        const target = str(p.path);
        if (!fs.existsSync(target)) throw new Error('Path does not exist');
        shell.showItemInFolder(target);
        return true;
      }
      case 'openExternal': {
        const url = str(p.url);
        if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs can be opened externally.');
        await shell.openExternal(url);
        return true;
      }
      case 'pickFile': {
        const win = ctx.getWindow();
        const options: Electron.OpenDialogOptions = {
          title: 'Attach a file to chat',
          properties: ['openFile'],
        };
        const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
        if (res.canceled || !res.filePaths[0]) return null;
        const file = res.filePaths[0];
        const stat = fs.statSync(file);
        if (stat.size > 512 * 1024) throw new Error('File is larger than 512 KB; attach a smaller text file.');
        const buf = fs.readFileSync(file);
        if (buf.includes(0)) throw new Error('Binary files cannot be attached as text.');
        return { label: path.basename(file), text: buf.toString('utf8') };
      }
      default:
        throw new Error(`Unknown app method: ${method}`);
    }
  });

  // ---------------- window ----------------
  handle(IPC.window, async (method) => {
    const win = ctx.getWindow();
    if (!win) return null;
    switch (method) {
      case 'minimize':
        win.minimize();
        return true;
      case 'maximize':
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
        return win.isMaximized();
      case 'close':
        win.close();
        return true;
      case 'isMaximized':
        return win.isMaximized();
      default:
        throw new Error(`Unknown window method: ${method}`);
    }
  });

  // ---------------- report ----------------
  handle(IPC.report, async (method) => {
    switch (method) {
      case 'generate': {
        const prefs = ctx.getPrefs();
        const redacted: Record<string, unknown> = {
          ...prefs,
          figmaToken: prefs.figmaToken ? '[set]' : undefined,
          providers: prefs.providers.map((pr) => ({ ...pr, apiKey: pr.apiKey ? '[set]' : undefined })),
          mcpServers: prefs.mcpServers.map((s) => ({
            ...s,
            env: s.env ? Object.fromEntries(Object.keys(s.env).map((k) => [k, '[set]'])) : undefined,
          })),
        };
        const mem = process.memoryUsage();
        const stats: ResourceStats = {
          processRssMb: Math.round(mem.rss / 1048576),
          systemFreeMb: Math.round(os.freemem() / 1048576),
          systemTotalMb: Math.round(os.totalmem() / 1048576),
          activeRuns: ctx.agent.activeCount(),
          uptimeSec: Math.round(process.uptime()),
        };
        const bundle = {
          generatedAt: new Date().toISOString(),
          app: ctx.appInfo(),
          resources: stats,
          ports: { control: ctx.control.status(), extensionInbox: ctx.inbox.status() },
          threads: ctx.store.listThreads().length,
          schedules: ctx.store.listSchedules().length,
          mcpServers: ctx.mcp.statuses(),
          prefs: redacted,
          logs: ctx.logs.list(),
        };
        const file = ctx.store.exportPath('openkombai-diagnostics', 'json');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(bundle, null, 2), 'utf8');
        return { path: file };
      }
      default:
        throw new Error(`Unknown report method: ${method}`);
    }
  });

  // ---------------- resources ----------------
  handle(IPC.resources, async (method) => {
    switch (method) {
      case 'stats': {
        const mem = process.memoryUsage();
        const stats: ResourceStats = {
          processRssMb: Math.round(mem.rss / 1048576),
          systemFreeMb: Math.round(os.freemem() / 1048576),
          systemTotalMb: Math.round(os.totalmem() / 1048576),
          activeRuns: ctx.agent.activeCount(),
          uptimeSec: Math.round(process.uptime()),
        };
        return stats;
      }
      default:
        throw new Error(`Unknown resources method: ${method}`);
    }
  });
}

export type { McpServerStatus };
