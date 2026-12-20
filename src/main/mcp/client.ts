// MCP client: connects to external MCP servers over stdio, lists their tools
// and exposes them to the OpenKombai agent as prefixed tool bindings.
import { spawn, type ChildProcess } from 'node:child_process';
import type { McpServerConfig, McpServerStatus } from '../../shared/types';
import type { AgentTool } from '../tools';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface RemoteTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

function quoteWin(arg: string): string {
  if (!/[\s"&|<>^]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

function slugName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'server';
}

export class McpConnection {
  private child: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private buffer = '';
  private stderrTail = '';
  tools: RemoteTool[] = [];
  closed = false;

  constructor(private readonly config: McpServerConfig) {}

  private send(message: Record<string, unknown>): void {
    if (!this.child || !this.child.stdin || this.child.stdin.destroyed) {
      throw new Error('MCP server process is not running');
    }
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  request(method: string, params: Record<string, unknown>, timeoutMs = 15_000): Promise<unknown> {
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.send({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    this.send({ jsonrpc: '2.0', method, params: params || {} });
  }

  private handleMessage(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: { id?: number; result?: unknown; error?: { message?: string; code?: number }; method?: string };
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id) as Pending;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || `MCP error ${msg.error.code ?? ''}`));
      else p.resolve(msg.result);
    }
    // Server-initiated requests/notifications (sampling, logging) are ignored.
  }

  async connect(): Promise<void> {
    const { config } = this;
    const env = { ...process.env, ...(config.env || {}) };
    const useShell = process.platform === 'win32';
    const commandLine = [config.command, ...(config.args || [])]
      .map((part) => (useShell ? quoteWin(part) : part))
      .join(' ');
    this.child = useShell
      ? spawn(commandLine, { cwd: process.cwd(), env, shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      : spawn(config.command, config.args || [], { cwd: process.cwd(), env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });

    this.child.stdout?.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      let idx = this.buffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.buffer.slice(0, idx);
        this.buffer = this.buffer.slice(idx + 1);
        this.handleMessage(line);
        idx = this.buffer.indexOf('\n');
      }
    });
    this.child.stderr?.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-2000);
    });
    this.child.on('error', (err) => this.failAll(`Failed to spawn MCP server: ${err.message}`));
    this.child.on('exit', (code) => {
      this.closed = true;
      const detail = this.stderrTail.trim().split(/\r?\n/).slice(-2).join(' ');
      this.failAll(`MCP server exited (code ${code ?? 'null'})${detail ? `: ${detail}` : ''}`);
    });

    try {
      await this.request(
        'initialize',
        {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'openkombai', version: '2.0.0' },
        },
        10_000,
      );
      this.notify('notifications/initialized');
      this.tools = await this.listAllTools();
    } catch (err) {
      this.close();
      throw err;
    }
  }

  private failAll(reason: string): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  private async listAllTools(): Promise<RemoteTool[]> {
    const all: RemoteTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const params: Record<string, unknown> = {};
      if (cursor) params.cursor = cursor;
      const result = (await this.request('tools/list', params, 10_000)) as {
        tools?: RemoteTool[];
        nextCursor?: string;
      };
      for (const t of result.tools || []) all.push(t);
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    return all;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
    const result = (await this.request('tools/call', { name, arguments: args }, 60_000)) as {
      content?: { type?: string; text?: string; mimeType?: string; data?: string }[];
      isError?: boolean;
    };
    const parts: string[] = [];
    for (const block of result.content || []) {
      if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
      else if (block.type === 'image') parts.push(`[image ${block.mimeType || 'binary'}]`);
      else if (block.type === 'resource') parts.push(block.text || '[resource]');
      else parts.push(JSON.stringify(block));
    }
    return { text: parts.join('\n') || '(empty tool result)', isError: Boolean(result.isError) };
  }

  close(): void {
    this.closed = true;
    this.failAll('MCP connection closed');
    if (this.child) {
      try {
        this.child.kill();
      } catch {
        // already gone
      }
      this.child = null;
    }
  }
}

interface ConnectionEntry {
  config: McpServerConfig;
  conn?: McpConnection;
  status: McpServerStatus;
}

export class McpManager {
  private entries = new Map<string, ConnectionEntry>();
  private loaded = false;
  private loading: Promise<McpServerStatus[]> | null = null;

  constructor(private readonly getConfigs: () => McpServerConfig[]) {}

  async refresh(): Promise<McpServerStatus[]> {
    if (this.loading) return this.loading;
    const task = this.doRefresh();
    this.loading = task;
    try {
      return await task;
    } finally {
      this.loading = null;
    }
  }

  private async doRefresh(): Promise<McpServerStatus[]> {
    for (const entry of this.entries.values()) entry.conn?.close();
    this.entries.clear();
    const configs = this.getConfigs();
    for (const cfg of configs) {
      const status: McpServerStatus = {
        id: cfg.id,
        name: cfg.name,
        command: cfg.command,
        connected: false,
        tools: [],
      };
      if (!cfg.enabled) {
        status.error = 'Disabled';
        this.entries.set(cfg.id, { config: cfg, status });
        continue;
      }
      const conn = new McpConnection(cfg);
      try {
        await conn.connect();
        status.connected = true;
        status.tools = conn.tools.map((t) => t.name);
        this.entries.set(cfg.id, { config: cfg, conn, status });
      } catch (err) {
        status.error = err instanceof Error ? err.message : String(err);
        conn.close();
        this.entries.set(cfg.id, { config: cfg, status });
      }
    }
    this.loaded = true;
    return this.statuses();
  }

  async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.refresh();
  }

  statuses(): McpServerStatus[] {
    return [...this.entries.values()].map((e) => e.status);
  }

  async getTools(): Promise<AgentTool[]> {
    await this.ensureLoaded();
    const tools: AgentTool[] = [];
    const usedNames = new Set<string>();
    for (const entry of this.entries.values()) {
      if (!entry.status.connected || !entry.conn) continue;
      const serverSlug = slugName(entry.config.name);
      for (const remote of entry.conn.tools) {
        let name = `mcp__${serverSlug}__${remote.name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        if (name.length > 60) name = name.slice(0, 60);
        let suffix = 1;
        const base = name;
        while (usedNames.has(name)) name = `${base.slice(0, 56)}_${suffix++}`;
        usedNames.add(name);
        const conn = entry.conn;
        const original = remote.name;
        tools.push({
          name,
          description: `[MCP ${entry.config.name}] ${remote.description || original}`,
          parameters:
            remote.inputSchema && typeof remote.inputSchema === 'object'
              ? remote.inputSchema
              : { type: 'object', properties: {} },
          mutating: false,
          execute: async (args) => {
            const res = await conn.callTool(original, args);
            return { ok: !res.isError, text: res.text };
          },
        });
      }
    }
    return tools;
  }

  close(): void {
    for (const entry of this.entries.values()) entry.conn?.close();
    this.entries.clear();
    this.loaded = false;
  }
}
