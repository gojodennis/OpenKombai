// Electron main process entry for OpenKombai.
// Serves the renderer over the custom okb:// scheme, wires services and IPC.
import { app, BrowserWindow, protocol, shell } from 'electron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { IPC } from '../shared/channels';
import type { AppInfo, ChatMessage, ScheduleJob, StreamEvent } from '../shared/types';
import { Store, newId } from './store';
import { LogRing } from './logs';
import { McpManager } from './mcp/client';
import { AgentService } from './agent';
import { ExtensionInbox } from './extensionInbox';
import { ControlServer } from './controlServer';
import { SchedulerEngine } from './scheduler';
import { registerIpc, type MainContext } from './ipc';
import { ensureToken } from './token';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

function mimeFor(file: string): string {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function fileResponse(baseDir: string, relPath: string): Response {
  const base = path.resolve(baseDir);
  const cleaned = relPath.replace(/^\/+/, '');
  let abs = path.resolve(base, cleaned || 'index.html');
  if (abs !== base && !abs.startsWith(base + path.sep)) {
    return new Response('Forbidden', { status: 403 });
  }
  if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
    if (!path.extname(cleaned)) abs = path.join(base, 'index.html');
    else return new Response('Not found', { status: 404 });
  }
  try {
    const buf = fs.readFileSync(abs);
    const body = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    return new Response(body, {
      headers: { 'content-type': mimeFor(abs), 'cache-control': 'no-cache' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'okb',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let mainWindow: BrowserWindow | null = null;

  const emit = (ev: StreamEvent): void => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC.agentStream, ev);
    }
  };

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const logs = new LogRing();
    const store = new Store();
    const token = ensureToken(store.root);
    const getPrefs = () => store.getPrefs();
    const appRoot = app.getAppPath();
    const rendererDir = path.join(appRoot, 'build', 'renderer');
    const extensionDir = path.join(appRoot, 'browser-extension');
    const stdioEntry = path.join(appRoot, 'build', 'main', 'mcp', 'stdio.js');

    protocol.handle('okb', (request) => {
      try {
        const url = new URL(request.url);
        if (url.hostname === 'app') {
          const rel = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname);
          return fileResponse(rendererDir, rel);
        }
        if (url.hostname === 'asset') {
          const rel = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
          const abs = store.assetAbsPath(rel);
          if (!abs) return new Response('Not found', { status: 404 });
          return fileResponse(store.assetsDir, rel);
        }
        return new Response('Not found', { status: 404 });
      } catch (err) {
        logs.error('protocol', `okb:// request failed: ${err instanceof Error ? err.message : String(err)}`);
        return new Response('Internal error', { status: 500 });
      }
    });

    const mcp = new McpManager(() => store.getPrefs().mcpServers);
    const agent = new AgentService({ store, getPrefs, emit, mcp, logs });

    const initialPrefs = getPrefs();
    const inbox = new ExtensionInbox({
      port: initialPrefs.extensionInboxPort || 18925,
      enabled: initialPrefs.extensionInboxEnabled !== false,
      onChange: (entry) => emit({ type: 'inbox_updated', id: entry.id, url: entry.url, title: entry.title }),
      logs,
    });
    const control = new ControlServer(
      { store, getPrefs, agent, logs, token, emit },
      initialPrefs.controlPort || 18920,
    );

    const runScheduledJob = async (job: ScheduleJob): Promise<void> => {
      const prefs = store.getPrefs();
      const modelKey = job.model || prefs.defaultModel;
      if (!modelKey) throw new Error('Scheduled job has no model and no default model is set.');
      const projectPath =
        fs.existsSync(job.projectPath) && fs.statSync(job.projectPath).isDirectory()
          ? job.projectPath
          : store.ensureWorkspace();
      const thread = store.createThread({
        projectPath,
        title: `${job.name} — ${new Date().toLocaleString()}`,
        model: modelKey,
        scheduleId: job.id,
      });
      const userMsg: ChatMessage = { id: newId('msg'), role: 'user', content: job.prompt, createdAt: Date.now() };
      store.appendMessage(thread.id, userMsg);
      const cur = store.listSchedules().find((j) => j.id === job.id);
      if (cur) {
        cur.lastThreadId = thread.id;
        store.saveSchedule(cur);
      }
      emit({ type: 'thread_updated', threadId: thread.id });
      emit({ type: 'schedule_updated' });
      const fresh = store.getThread(thread.id) || thread;
      const handle = agent.start(fresh, userMsg, modelKey);
      await handle.promise;
      const status = agent.status(thread.id);
      if (status?.status === 'error') throw new Error(status.error || 'Scheduled run failed');
    };

    const scheduler = new SchedulerEngine({
      store,
      onRun: runScheduledJob,
      notify: () => emit({ type: 'schedule_updated' }),
    });

    const appInfo = (): AppInfo => ({
      name: 'OpenKombai',
      version: app.getVersion(),
      dataDir: store.root,
      exportsDir: store.exportsDir,
      workspaceDir: store.workspaceDir,
      platform: `${process.platform} ${process.arch}`,
      electron: process.versions.electron || '',
      node: process.versions.node || '',
      chrome: process.versions.chrome || '',
      extensionDir,
      rendererDir,
    });

    const ctx: MainContext = {
      store,
      logs,
      getPrefs,
      emit,
      getWindow: () => mainWindow,
      agent,
      scheduler,
      mcp,
      inbox,
      control,
      refreshInbox: async () => {
        const prefs = store.getPrefs();
        return inbox.restart(prefs.extensionInboxPort || 18925, prefs.extensionInboxEnabled !== false);
      },
      appInfo,
      paths: { stdioEntry, extensionDir, rendererDir },
    };
    registerIpc(ctx);

    mainWindow = new BrowserWindow({
      width: 1460,
      height: 940,
      minWidth: 1080,
      minHeight: 680,
      frame: false,
      show: false,
      backgroundColor: '#f7f8fc',
      title: 'OpenKombai',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: true,
        sandbox: false,
      },
    });
    mainWindow.once('ready-to-show', () => mainWindow?.show());
    mainWindow.on('closed', () => {
      mainWindow = null;
    });
    mainWindow.webContents.on('did-finish-load', () => logs.info('window', 'Renderer loaded'));
    mainWindow.webContents.on('did-fail-load', (_e, code, description, url) => {
      logs.error('window', `Failed to load ${url}: ${description} (${code})`);
    });
    mainWindow.webContents.on('render-process-gone', (_e, details) => {
      logs.error('window', `Renderer process gone: ${details.reason}`);
    });
    mainWindow.webContents.on('console-message', (event) => {
      const line = `${event.message} (${event.sourceId}:${event.lineNumber})`;
      if (event.level === 'error') logs.error('renderer', line);
      else if (event.level === 'warning') logs.warn('renderer', line);
      else if (process.env.OPENKOMBAI_DEVTOOLS === '1') logs.info('renderer', line);
    });
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    mainWindow.webContents.on('will-attach-webview', (_event, webPreferences) => {
      delete webPreferences.preload;
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
    });
    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('okb://app/')) {
        event.preventDefault();
        if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      }
    });

    await Promise.all([inbox.start(), control.start()]);
    scheduler.start();
    void mcp.refresh();
    logs.info('app', `OpenKombai ${app.getVersion()} ready — data dir ${store.root}`);

    await mainWindow.loadURL('okb://app/index.html');
    if (process.env.OPENKOMBAI_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });

    app.on('before-quit', () => {
      scheduler.stop();
      mcp.close();
      void inbox.stop();
      void control.stop();
      void agent.stopAll();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

void os;
