// Local HTTP control server (127.0.0.1:18920 by default). The MCP stdio bridge
// uses it to start chats, poll status, search threads and export transcripts.
import * as http from 'node:http';
import * as crypto from 'node:crypto';
import * as path from 'node:path';
import type { AppPrefs, ChatMessage, StreamEvent } from '../shared/types';
import { newId, type Store } from './store';
import type { AgentService } from './agent';
import type { LogRing } from './logs';
import { exportThread } from './exporter';

export interface ControlStatus {
  listening: boolean;
  port: number;
  error?: string;
}

export interface ControlDeps {
  store: Store;
  getPrefs: () => AppPrefs;
  agent: AgentService;
  logs: LogRing;
  token: string;
  emit: (ev: StreamEvent) => void;
}

export class ControlServer {
  private server: http.Server | null = null;
  private listening = false;
  private lastError: string | undefined;
  constructor(private readonly deps: ControlDeps, private readonly port: number) {}

  status(): ControlStatus {
    return { listening: this.listening, port: this.port, error: this.lastError };
  }

  private authorized(req: http.IncomingMessage): boolean {
    const header = req.headers['x-okb-token'];
    const auth = req.headers.authorization;
    const provided = typeof header === 'string' ? header : typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!provided) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(this.deps.token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private readJson(req: http.IncomingMessage, maxBytes = 1024 * 1024): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          reject(new Error('Request body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) return resolve({});
        try {
          resolve(JSON.parse(raw) as Record<string, unknown>);
        } catch {
          reject(new Error('Invalid JSON body'));
        }
      });
      req.on('error', reject);
    });
  }

  private resolveProjectPath(input: unknown): string {
    const prefs = this.deps.getPrefs();
    const candidate =
      typeof input === 'string' && input.trim()
        ? input.trim()
        : prefs.lastProjectPath || this.deps.store.ensureWorkspace();
    return path.resolve(candidate);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/health') {
      send(200, { ok: true, service: 'openkombai-control', version: '2.0.0' });
      return;
    }
    if (!this.authorized(req)) {
      send(401, { ok: false, error: 'Unauthorized: missing or invalid OpenKombai token.' });
      return;
    }

    try {
      if (req.method === 'GET' && url.pathname === '/projects') {
        send(200, { projects: this.deps.getPrefs().recentProjects });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/threads') {
        const query = url.searchParams.get('query') || '';
        send(200, { threads: query ? this.deps.store.searchThreads(query) : this.deps.store.listThreads() });
        return;
      }
      const threadMatch = /^\/thread\/([a-zA-Z0-9_]+)$/.exec(url.pathname);
      if (req.method === 'GET' && threadMatch) {
        const thread = this.deps.store.getThread(threadMatch[1]);
        if (!thread) {
          send(404, { ok: false, error: 'Thread not found' });
          return;
        }
        send(200, { thread });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/chat/status') {
        const threadId = url.searchParams.get('threadId') || '';
        const thread = this.deps.store.getThread(threadId);
        if (!thread) {
          send(404, { ok: false, error: 'Thread not found' });
          return;
        }
        const running = this.deps.agent.isRunning(threadId);
        const runInfo = this.deps.agent.status(threadId);
        const lastAssistant = [...thread.messages].reverse().find((m) => m.role === 'assistant');
        const content = this.deps.agent.getLastAssistantText(threadId) || lastAssistant?.content || '';
        const error = lastAssistant?.error || (runInfo?.status === 'error' ? runInfo.error : undefined);
        send(200, {
          threadId,
          title: thread.title,
          running,
          status: running ? 'running' : runInfo?.status || 'idle',
          content,
          error,
          messageCount: thread.messages.length,
          updatedAt: thread.updatedAt,
        });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/chat/start') {
        const body = await this.readJson(req);
        const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        if (!prompt) {
          send(400, { ok: false, error: 'Field "prompt" is required.' });
          return;
        }
        const prefs = this.deps.getPrefs();
        const projectPath = this.resolveProjectPath(body.projectPath);
        const modelKey = (typeof body.modelKey === 'string' && body.modelKey) || prefs.defaultModel;
        if (!modelKey) {
          send(400, { ok: false, error: 'No model configured. Set a default model in OpenKombai Settings or pass modelKey.' });
          return;
        }
        const title = (typeof body.title === 'string' && body.title.trim()) || prompt.replace(/\s+/g, ' ').slice(0, 64);
        const thread = this.deps.store.createThread({ projectPath, title, model: modelKey });
        const userMsg: ChatMessage = { id: newId('msg'), role: 'user', content: prompt, createdAt: Date.now() };
        this.deps.store.appendMessage(thread.id, userMsg);
        const fresh = this.deps.store.getThread(thread.id) || thread;
        const { runId } = this.deps.agent.start(fresh, userMsg, modelKey);
        this.deps.emit({ type: 'thread_updated', threadId: thread.id });
        send(200, { ok: true, threadId: thread.id, runId, projectPath, modelKey });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/thread/export') {
        const body = await this.readJson(req);
        const threadId = typeof body.threadId === 'string' ? body.threadId : '';
        const format = body.format === 'json' ? 'json' : 'md';
        const result = exportThread(this.deps.store, threadId, format);
        send(200, { ok: true, path: result.path, filename: result.filename, format: result.format });
        return;
      }
      send(404, { ok: false, error: 'Not found' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.deps.logs.warn('control', `Request ${req.method} ${url.pathname} failed: ${message}`);
      send(500, { ok: false, error: message });
    }
  }

  start(): Promise<ControlStatus> {
    if (this.server) return Promise.resolve(this.status());
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        void this.handle(req, res).catch((err) => {
          try {
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          } catch {
            // response closed
          }
        });
      });
      server.on('error', (err: NodeJS.ErrnoException) => {
        this.listening = false;
        this.server = null;
        this.lastError = err.code === 'EADDRINUSE' ? `Port ${this.port} is already in use` : err.message;
        this.deps.logs.warn('control', `Control server failed: ${this.lastError}`);
        resolve(this.status());
      });
      server.listen(this.port, '127.0.0.1', () => {
        this.listening = true;
        this.lastError = undefined;
        this.deps.logs.info('control', `Control server listening on 127.0.0.1:${this.port}`);
        resolve(this.status());
      });
      this.server = server;
    });
  }

  stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.listening = false;
    if (!server) return Promise.resolve();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }
}
