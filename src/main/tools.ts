// Project file tools available to the chat agent. Every path is sandboxed
// to the project root; command execution runs in the project folder with a timeout.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import type { LlmToolDef } from './providers';

export interface ToolOutcome {
  ok: boolean;
  text: string;
}

export interface AgentTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  mutating: boolean;
  execute: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<ToolOutcome>;
}

const IGNORE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.venv', 'venv',
  '__pycache__', 'coverage', '.turbo', '.cache', '.openkombai', '.idea', '.vscode',
]);

const TEXT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx', '.css', '.scss',
  '.less', '.html', '.htm', '.vue', '.svelte', '.py', '.rb', '.go', '.rs', '.java', '.kt',
  '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.sh', '.ps1', '.yml', '.yaml',
  '.toml', '.xml', '.svg', '.txt', '.env.example', '.gitignore', '.sql', '.graphql', '.prisma',
]);

const MAX_READ_BYTES = 64 * 1024;
const MAX_OUTPUT_CHARS = 16 * 1024;
const COMMAND_TIMEOUT_MS = 60_000;

export function resolveInside(root: string, rel: string): string | null {
  const base = path.resolve(root);
  const target = path.resolve(base, rel || '.');
  if (target !== base && !target.startsWith(base + path.sep)) return null;
  return target;
}

function toRel(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join('/') || '.';
}

function clampOutput(text: string, max = MAX_OUTPUT_CHARS): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…[truncated ${text.length - max} chars]`;
}

interface WalkEntry { abs: string; rel: string; size: number }

export function walkProject(root: string, limit = 4000): WalkEntry[] {
  const entries: WalkEntry[] = [];
  const stack: string[] = [path.resolve(root)];
  while (stack.length && entries.length < limit) {
    const dir = stack.pop() as string;
    let items: fs.Dirent[] = [];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (entries.length >= limit) break;
      const abs = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (IGNORE_DIRS.has(item.name)) continue;
        stack.push(abs);
      } else if (item.isFile()) {
        let size = 0;
        try {
          size = fs.statSync(abs).size;
        } catch {
          continue;
        }
        entries.push({ abs, rel: toRel(root, abs), size });
      }
    }
  }
  return entries;
}

function isProbablyText(file: string, size: number): boolean {
  if (size > 400 * 1024) return false;
  const ext = path.extname(file).toLowerCase();
  if (TEXT_EXTS.has(ext)) return true;
  return !ext && size < 64 * 1024;
}

// ---------- tool implementations ----------

async function listFiles(root: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  const sub = typeof args.path === 'string' ? args.path : '.';
  const target = resolveInside(root, sub);
  if (!target) return { ok: false, text: 'Path is outside the project root.' };
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    return { ok: false, text: `Path not found: ${sub}` };
  }
  if (!stat.isDirectory()) return { ok: false, text: `Not a directory: ${sub}` };
  const lines: string[] = [];
  const stack: { dir: string; depth: number }[] = [{ dir: target, depth: 0 }];
  while (stack.length && lines.length < 400) {
    const { dir, depth } = stack.pop() as { dir: string; depth: number };
    let items: fs.Dirent[] = [];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (lines.length >= 400) break;
      if (item.isDirectory()) {
        if (IGNORE_DIRS.has(item.name)) continue;
        lines.push(`${'  '.repeat(depth)}${item.name}/`);
        if (depth < 3) stack.push({ dir: path.join(dir, item.name), depth: depth + 1 });
      } else if (item.isFile()) {
        lines.push(`${'  '.repeat(depth)}${item.name}`);
      }
    }
  }
  return { ok: true, text: lines.join('\n') || '(empty directory)' };
}

async function readFile(root: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  const rel = String(args.path || '');
  const target = resolveInside(root, rel);
  if (!target) return { ok: false, text: 'Path is outside the project root.' };
  try {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) return { ok: false, text: `${rel} is a directory; use list_files.` };
    const buf = fs.readFileSync(target);
    const text = buf.subarray(0, MAX_READ_BYTES).toString('utf8');
    const suffix = stat.size > MAX_READ_BYTES ? `\n…[truncated; file is ${stat.size} bytes]` : '';
    return { ok: true, text: text + suffix };
  } catch (err) {
    return { ok: false, text: `Could not read ${rel}: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function writeFile(root: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  const rel = String(args.path || '');
  const content = String(args.content ?? '');
  const target = resolveInside(root, rel);
  if (!target) return { ok: false, text: 'Path is outside the project root.' };
  if (!rel) return { ok: false, text: 'A relative file path is required.' };
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
    return { ok: true, text: `Wrote ${Buffer.byteLength(content, 'utf8')} bytes to ${rel}` };
  } catch (err) {
    return { ok: false, text: `Could not write ${rel}: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function searchFiles(root: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  const query = String(args.query || '');
  if (!query) return { ok: false, text: 'query is required.' };
  const include = typeof args.include === 'string' && args.include ? args.include : '';
  let regex: RegExp;
  try {
    regex = new RegExp(query, args.regex === false ? 'i' : 'i');
    if (args.regex !== true) regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  } catch (err) {
    return { ok: false, text: `Invalid pattern: ${err instanceof Error ? err.message : String(err)}` };
  }
  const matches: string[] = [];
  for (const entry of walkProject(root, 2500)) {
    if (matches.length >= 80) break;
    if (!isProbablyText(entry.abs, entry.size)) continue;
    if (include && !entry.rel.includes(include)) continue;
    let text = '';
    try {
      text = fs.readFileSync(entry.abs, 'utf8');
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length && matches.length < 80; i++) {
      if (regex.test(lines[i])) {
        matches.push(`${entry.rel}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
      }
    }
  }
  return { ok: true, text: matches.length ? matches.join('\n') : 'No matches found.' };
}

async function runCommand(root: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolOutcome> {
  const command = String(args.command || '').trim();
  if (!command) return { ok: false, text: 'command is required.' };
  const timeoutMs = Math.min(COMMAND_TIMEOUT_MS, Math.max(1000, Number(args.timeoutMs) || COMMAND_TIMEOUT_MS));
  return new Promise<ToolOutcome>((resolve) => {
    const shell = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : '/bin/sh';
    const shellArgs = process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-c', command];
    const child = spawn(shell, shellArgs, { cwd: root, windowsHide: true, env: process.env });
    let out = '';
    let settled = false;
    const finish = (ok: boolean, text: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ ok, text: clampOutput(text) });
    };
    const append = (chunk: Buffer) => {
      out += chunk.toString('utf8');
      if (out.length > MAX_OUTPUT_CHARS * 2) out = out.slice(0, MAX_OUTPUT_CHARS * 2);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const onAbort = () => {
      try {
        child.kill();
      } catch {
        // already exited
      }
      finish(false, `${out}\n[aborted]`);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // already exited
      }
      finish(false, `${out}\n[timed out after ${timeoutMs}ms]`);
    }, timeoutMs);
    child.on('error', (err) => finish(false, `Failed to start command: ${err.message}`));
    child.on('close', (code) => {
      const header = `exit code ${code ?? 'null'}`;
      finish(code === 0, `${header}\n${out || '(no output)'}`);
    });
  });
}

export function projectToolDefs(root: string): AgentTool[] {
  return [
    {
      name: 'list_files',
      description: 'List files and folders in the project (folders end with /). Optional relative sub-path.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Optional relative directory path.' } },
        additionalProperties: false,
      },
      mutating: false,
      execute: (args) => listFiles(root, args),
    },
    {
      name: 'read_file',
      description: 'Read a UTF-8 text file from the project. Returns up to 64 KB.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative path to the file.' } },
        required: ['path'],
        additionalProperties: false,
      },
      mutating: false,
      execute: (args) => readFile(root, args),
    },
    {
      name: 'write_file',
      description: 'Create or overwrite a project file with new UTF-8 content. Always pass the complete file contents.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path to the file.' },
          content: { type: 'string', description: 'Full file contents to write.' },
        },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      mutating: true,
      execute: (args) => writeFile(root, args),
    },
    {
      name: 'search_files',
      description: 'Search text files in the project. Returns matching lines as path:line: text.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Text or regex to search for.' },
          regex: { type: 'boolean', description: 'Treat query as a regular expression.' },
          include: { type: 'string', description: 'Only search paths containing this substring.' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      mutating: false,
      execute: (args) => searchFiles(root, args),
    },
    {
      name: 'run_command',
      description: 'Run a shell command in the project root. Use for builds, tests and git inspection. Times out after 60s.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command to run.' },
          timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (max 60000).' },
        },
        required: ['command'],
        additionalProperties: false,
      },
      mutating: true,
      execute: (args, signal) => runCommand(root, args, signal),
    },
  ];
}

export function toLlmToolDef(tool: AgentTool): LlmToolDef {
  return { name: tool.name, description: tool.description, parameters: tool.parameters };
}
