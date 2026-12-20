#!/usr/bin/env node
// OpenKombai MCP server (stdio). Bridges MCP JSON-RPC over stdin/stdout to the
// running desktop app's local control server. No Electron imports here.
import * as readline from 'node:readline';
import { MCP_TOOLS } from './definitions';
import { dataRoot, readToken } from '../token';

const CONTROL_HOST = '127.0.0.1';
const CONTROL_PORT = Number(process.env.OPENKOMBAI_CONTROL_PORT || 18920);
const BASE = `http://${CONTROL_HOST}:${CONTROL_PORT}`;
const VERSION = '2.0.0';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
}

function writeMessage(msg: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function respond(id: number | string, result: unknown): void {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function respondError(id: number | string | null, code: number, message: string): void {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

class ControlError extends Error {}

async function control(
  method: 'GET' | 'POST',
  pathname: string,
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const token = readToken();
  if (!token) {
    throw new ControlError(
      `OpenKombai is not running (no control token found at ${dataRoot()}). Start the OpenKombai desktop app, then retry.`,
    );
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${pathname}`, {
      method,
      headers: {
        'x-okb-token': token,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    const cause = (err as { cause?: { code?: string } }).cause?.code;
    throw new ControlError(
      `OpenKombai control server is unreachable at ${BASE}${cause ? ` (${cause})` : ''}. Is the desktop app running?`,
    );
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || json.ok === false) {
    throw new ControlError(String(json.error || `Control server returned HTTP ${res.status}`));
  }
  return json;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatProject(project: Record<string, unknown>): string {
  const path = String(project.path || '');
  const name = String(project.name || path);
  return `- ${name}: ${path}`;
}

async function callTool(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  try {
    switch (name) {
      case 'openkombai_chat_start': {
        const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
        if (!prompt) return { text: 'Field "prompt" is required.', isError: true };
        const res = await control('POST', '/chat/start', {
          prompt,
          projectPath: args.projectPath,
          modelKey: args.modelKey,
          title: args.title,
        });
        return {
          text: `Chat started.\nthreadId: ${res.threadId}\nrunId: ${res.runId}\nprojectPath: ${res.projectPath}\nmodelKey: ${res.modelKey}\n\nPoll with openkombai_chat_status { "threadId": "${res.threadId}" }.`,
          isError: false,
        };
      }
      case 'openkombai_chat_status': {
        const threadId = typeof args.threadId === 'string' ? args.threadId : '';
        if (!threadId) return { text: 'Field "threadId" is required.', isError: true };
        const waitSeconds = Math.max(0, Math.min(120, Number(args.waitSeconds ?? 25) || 0));
        const deadline = Date.now() + waitSeconds * 1000;
        let status: Record<string, unknown>;
        for (;;) {
          status = await control('GET', `/chat/status?threadId=${encodeURIComponent(threadId)}`);
          if (!status.running || Date.now() >= deadline) break;
          await sleep(1000);
        }
        const header = `threadId: ${status.threadId}\ntitle: ${status.title}\nstatus: ${status.status}${status.running ? ' (still running — poll again)' : ''}`;
        const error = status.error ? `\nerror: ${status.error}` : '';
        const content = String(status.content || '');
        return { text: `${header}${error}\n\n${content.slice(0, 12_000) || '(no content yet)'}`, isError: false };
      }
      case 'openkombai_list_projects': {
        const res = await control('GET', '/projects');
        const projects = (res.projects as Record<string, unknown>[]) || [];
        return {
          text: projects.length ? projects.map(formatProject).join('\n') : 'No recent projects recorded yet.',
          isError: false,
        };
      }
      case 'openkombai_search_threads': {
        const query = typeof args.query === 'string' ? args.query : '';
        const res = await control('GET', `/threads?query=${encodeURIComponent(query)}`);
        const threads = (res.threads as Record<string, unknown>[]) || [];
        if (!threads.length) return { text: 'No matching threads.', isError: false };
        const lines = threads.slice(0, 30).map((t) => {
          const when = new Date(Number(t.updatedAt || 0)).toISOString();
          return `- ${t.id} | ${t.title} | ${t.messageCount} msgs | ${when} | ${t.projectPath}\n  ${String(t.preview || '').slice(0, 160)}`;
        });
        return { text: lines.join('\n'), isError: false };
      }
      case 'openkombai_export_thread': {
        const threadId = typeof args.threadId === 'string' ? args.threadId : '';
        if (!threadId) return { text: 'Field "threadId" is required.', isError: true };
        const format = args.format === 'json' ? 'json' : 'md';
        const res = await control('POST', '/thread/export', { threadId, format });
        return { text: `Exported ${res.format} transcript to:\n${res.path}`, isError: false };
      }
      default:
        return { text: `Unknown tool: ${name}`, isError: true };
    }
  } catch (err) {
    return { text: err instanceof Error ? err.message : String(err), isError: true };
  }
}

async function handleMessage(raw: string): Promise<void> {
  const line = raw.trim();
  if (!line) return;
  let msg: JsonRpcRequest;
  try {
    msg = JSON.parse(line) as JsonRpcRequest;
  } catch {
    respondError(null, -32700, 'Parse error: invalid JSON');
    return;
  }
  const isNotification = msg.id === undefined || msg.id === null;
  const method = msg.method || '';
  try {
    if (method === 'initialize') {
      if (isNotification) return;
      const params = msg.params || {};
      respond(msg.id as number | string, {
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'openkombai', version: VERSION },
        instructions:
          'Tools for driving the OpenKombai desktop app: start agent chats in a project folder, poll results, search/export threads.',
      });
      return;
    }
    if (method.startsWith('notifications/')) return;
    if (method === 'ping') {
      if (!isNotification) respond(msg.id as number | string, {});
      return;
    }
    if (method === 'tools/list') {
      if (isNotification) return;
      respond(msg.id as number | string, { tools: MCP_TOOLS });
      return;
    }
    if (method === 'tools/call') {
      if (isNotification) return;
      const params = msg.params || {};
      const name = typeof params.name === 'string' ? params.name : '';
      const args =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      const result = await callTool(name, args);
      respond(msg.id as number | string, {
        content: [{ type: 'text', text: result.text }],
        isError: result.isError,
      });
      return;
    }
    if (!isNotification) respondError(msg.id as number | string, -32601, `Method not found: ${method}`);
  } catch (err) {
    if (!isNotification) {
      respondError(msg.id as number | string, -32603, err instanceof Error ? err.message : String(err));
    }
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  void handleMessage(line);
});
rl.on('close', () => {
  process.exit(0);
});
process.on('uncaughtException', (err) => {
  process.stderr.write(`[openkombai-mcp] ${err.stack || err.message}\n`);
});
