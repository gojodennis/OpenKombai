// Local HTTP inbox for the Chrome / Firefox browser extensions.
// The extension POSTs the inspected page DOM + React info to 127.0.0.1:<port>/inspect.
import * as http from 'node:http';
import type { InspectionPayload } from '../shared/types';
import { newId } from './store';
import type { LogRing } from './logs';

export interface InboxEntry extends InspectionPayload {
  id: string;
  receivedAt: number;
}

export interface InboxStatus {
  enabled: boolean;
  listening: boolean;
  port: number;
  error?: string;
  count: number;
}

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 30;

function baseHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    ...extra,
  };
}

export class ExtensionInbox {
  private server: http.Server | null = null;
  private entries: InboxEntry[] = [];
  private listening = false;
  private lastError: string | undefined;
  private port: number;
  private enabled: boolean;

  constructor(
    private readonly opts: {
      port: number;
      enabled: boolean;
      onChange: (entry: InboxEntry) => void;
      logs: LogRing;
    },
  ) {
    this.port = opts.port;
    this.enabled = opts.enabled;
  }

  status(): InboxStatus {
    return {
      enabled: this.enabled,
      listening: this.listening,
      port: this.port,
      error: this.lastError,
      count: this.entries.length,
    };
  }

  list(): InboxEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries = [];
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(new Error('Payload too large (max 4 MB)'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
    const send = (status: number, body: unknown) => {
      const json = JSON.stringify(body);
      res.writeHead(status, baseHeaders({ 'content-type': 'application/json' }));
      res.end(json);
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, baseHeaders());
      res.end();
      return;
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      send(200, { ok: true, service: 'openkombai-extension-inbox', port: this.port, count: this.entries.length });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/payloads') {
      send(200, { payloads: this.entries.map((e) => ({ ...e, html: undefined, text: (e.text || '').slice(0, 2000) })) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/inspect') {
      let parsed: Partial<InspectionPayload>;
      try {
        const raw = await this.readBody(req);
        parsed = JSON.parse(raw) as Partial<InspectionPayload>;
      } catch (err) {
        send(400, { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON body' });
        return;
      }
      if (!parsed || typeof parsed.html !== 'string' || !parsed.html.trim()) {
        send(400, { ok: false, error: 'Field "html" (page markup) is required.' });
        return;
      }
      const entry: InboxEntry = {
        id: newId('pay'),
        receivedAt: Date.now(),
        capturedAt: Date.now(),
        url: typeof parsed.url === 'string' ? parsed.url.slice(0, 2048) : '',
        title: typeof parsed.title === 'string' ? parsed.title.slice(0, 400) : '',
        html: parsed.html.slice(0, 2_000_000),
        text: typeof parsed.text === 'string' ? parsed.text.slice(0, 100_000) : '',
        react: parsed.react,
        source: typeof parsed.source === 'string' ? parsed.source.slice(0, 40) : 'extension',
      };
      this.entries.unshift(entry);
      if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES;
      this.opts.onChange(entry);
      send(200, { ok: true, id: entry.id });
      return;
    }
    send(404, { ok: false, error: 'Not found' });
  }

  start(): Promise<InboxStatus> {
    if (!this.enabled) {
      this.lastError = undefined;
      this.listening = false;
      return Promise.resolve(this.status());
    }
    if (this.server) return Promise.resolve(this.status());
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        void this.handle(req, res).catch((err) => {
          try {
            res.writeHead(500, baseHeaders({ 'content-type': 'application/json' }));
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          } catch {
            // response already closed
          }
        });
      });
      server.on('error', (err: NodeJS.ErrnoException) => {
        this.listening = false;
        this.lastError = err.code === 'EADDRINUSE' ? `Port ${this.port} is already in use` : err.message;
        this.server = null;
        this.opts.logs.warn('inbox', `Extension inbox failed: ${this.lastError}`);
        resolve(this.status());
      });
      server.listen(this.port, '127.0.0.1', () => {
        this.listening = true;
        this.lastError = undefined;
        this.opts.logs.info('inbox', `Extension inbox listening on 127.0.0.1:${this.port}`);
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

  async restart(port: number, enabled: boolean): Promise<InboxStatus> {
    await this.stop();
    this.port = port;
    this.enabled = enabled;
    return this.start();
  }
}
