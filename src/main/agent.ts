// Agent service: runs chat threads against local/cloud models or external CLI agents,
// streaming deltas + tool events to the renderer and persisting messages.
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AppPrefs,
  Attachment,
  ChatMessage,
  StreamEvent,
  Thread,
  ToolCallRecord,
} from '../shared/types';
import { newId, type Store } from './store';
import { classifyVision, detectExternalAgents } from './models';
import { resolveModel } from './modelResolve';
import { streamCompletion, type LlmMessage, type LlmToolCall } from './providers';
import { projectToolDefs, toLlmToolDef, type AgentTool, type ToolOutcome } from './tools';
import type { McpManager } from './mcp/client';
import type { LogRing } from './logs';

const MAX_STEPS = 24;
const HISTORY_LIMIT = 24;

export interface AgentDeps {
  store: Store;
  getPrefs: () => AppPrefs;
  emit: (ev: StreamEvent) => void;
  mcp: McpManager;
  logs: LogRing;
}

export interface RunStatusInfo {
  runId: string;
  status: 'running' | 'done' | 'error' | 'stopped';
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

interface ActiveRun {
  runId: string;
  controller: AbortController;
  promise: Promise<void>;
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function safeParseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function buildSystemPrompt(store: Store, projectPath: string, toolNames: string[]): string {
  const ctx = store.getProjectContext(projectPath);
  const graph = store.readContextGraph(projectPath);
  const lines: string[] = [];
  lines.push('You are OpenKombai, an AI coding agent running inside a local-first desktop workspace.');
  lines.push(`You are working inside the project folder: ${ctx.path}`);
  lines.push('');
  lines.push('## Project context');
  lines.push(`- Project name: ${ctx.name}`);
  if (ctx.techStack.length) lines.push(`- Tech stack: ${ctx.techStack.join(', ')}`);
  lines.push(`- Git repository: ${ctx.hasGit ? 'yes' : 'no'}`);
  if (ctx.rules.trim()) {
    lines.push('');
    lines.push('## Project rules (follow these)');
    lines.push(ctx.rules.trim().slice(0, 6000));
  }
  if (ctx.memory.trim()) {
    lines.push('');
    lines.push('## Project memory');
    lines.push(ctx.memory.trim().slice(0, 4000));
  }
  if (ctx.skills.length) {
    lines.push('');
    lines.push('## Skills');
    for (const skill of ctx.skills) {
      lines.push(`### ${skill.name}`);
      lines.push(skill.content.trim().slice(0, 2000));
    }
  }
  if (graph) {
    const sample = graph.components.slice(0, 60).map((c) => `${c.name} (${c.file}:${c.line})`);
    lines.push('');
    lines.push('## Codebase map');
    lines.push(`- Files scanned: ${graph.filesScanned}`);
    lines.push(`- Components (${graph.components.length}): ${sample.join(', ')}`);
    if (graph.edges.length) {
      lines.push(`- Import edges: ${graph.edges.length} (e.g. ${graph.edges.slice(0, 12).map((e) => `${e.from} -> ${e.to}`).join(', ')})`);
    }
  }
  lines.push('');
  lines.push('## Behaviour');
  lines.push('- Inspect files with tools before changing them. Prefer search_files / read_file over guessing.');
  lines.push('- Use write_file with the complete file contents when creating or editing files.');
  lines.push('- Use run_command for builds, tests and git inspection; commands run in the project root and time out after 60 seconds.');
  lines.push('- All paths are relative to the project root. Never claim work you did not actually perform.');
  lines.push('- When finished, summarise what changed, which files were touched, and any follow-up steps.');
  lines.push(`- Available tools: ${toolNames.join(', ')}`);
  return lines.join('\n');
}

function attachmentsToText(attachments: Attachment[] | undefined): string {
  if (!attachments || !attachments.length) return '';
  const parts: string[] = [];
  for (const att of attachments) {
    if (att.kind === 'image') parts.push(`\n[Image attached: ${att.label}]`);
    else parts.push(`\n[Attached ${att.kind}: ${att.label}]\n${(att.text || '').slice(0, 6000)}`);
  }
  return parts.join('\n');
}

export class AgentService {
  private active = new Map<string, ActiveRun>();
  private statuses = new Map<string, RunStatusInfo>();
  private lastAssistant = new Map<string, string>();

  constructor(private readonly deps: AgentDeps) {}

  isRunning(threadId: string): boolean {
    return this.active.has(threadId);
  }

  activeThreadIds(): string[] {
    return [...this.active.keys()];
  }

  activeCount(): number {
    return this.active.size;
  }

  status(threadId: string): RunStatusInfo | null {
    return this.statuses.get(threadId) || null;
  }

  stop(threadId: string): boolean {
    const run = this.active.get(threadId);
    if (!run) return false;
    run.controller.abort();
    return true;
  }

  getLastAssistantText(threadId: string): string {
    return this.lastAssistant.get(threadId) || '';
  }

  start(thread: Thread, userMessage: ChatMessage, modelKey: string): { runId: string; promise: Promise<void> } {
    if (this.active.has(thread.id)) {
      throw new Error('This thread is already running. Stop it before sending another message.');
    }
    const runId = newId('run');
    const controller = new AbortController();
    const startedAt = Date.now();
    this.statuses.set(thread.id, { runId, status: 'running', startedAt });
    this.deps.emit({ type: 'run_started', threadId: thread.id, runId });

    const promise = this.execute(thread, userMessage, modelKey, runId, controller)
      .catch((err) => {
        // execute() handles its own errors; this is a last-resort guard.
        this.deps.logs.error('agent', `Unhandled runner error: ${errMessage(err)}`);
      })
      .finally(() => {
        this.active.delete(thread.id);
        const status = this.statuses.get(thread.id);
        if (status && status.runId === runId && status.status === 'running') {
          this.statuses.set(thread.id, { ...status, status: 'done', finishedAt: Date.now() });
        }
      });

    this.active.set(thread.id, { runId, controller, promise });
    return { runId, promise };
  }

  private async execute(
    thread: Thread,
    userMessage: ChatMessage,
    modelKey: string,
    runId: string,
    controller: AbortController,
  ): Promise<void> {
    const { store, getPrefs, emit, logs } = this.deps;
    const prefs = getPrefs();
    const runtime = resolveModel(prefs, modelKey);
    let fullText = '';
    const toolRecords: ToolCallRecord[] = [];
    let persisted = false;

    const persist = (status: 'done' | 'error' | 'stopped', extra: { error?: string } = {}) => {
      if (persisted) return;
      persisted = true;
      const fresh = store.getThread(thread.id) || thread;
      const assistant: ChatMessage = {
        id: newId('msg'),
        role: 'assistant',
        content: fullText.trim() || (status === 'stopped' ? '(stopped)' : status === 'error' ? '' : '(no response)'),
        createdAt: Date.now(),
        model: modelKey,
        tools: toolRecords.length ? toolRecords : undefined,
        error: extra.error,
        stopped: status === 'stopped' ? true : undefined,
      };
      fresh.messages.push(assistant);
      if (!fresh.title || fresh.title === 'New Chat') {
        const firstUser = fresh.messages.find((m) => m.role === 'user');
        if (firstUser) fresh.title = firstUser.content.replace(/\s+/g, ' ').trim().slice(0, 64) || 'New Chat';
      }
      fresh.model = modelKey;
      store.saveThread(fresh);
      this.lastAssistant.set(thread.id, assistant.content);
      const now = Date.now();
      const prev = this.statuses.get(thread.id);
      this.statuses.set(thread.id, {
        runId,
        status,
        error: extra.error,
        startedAt: prev?.runId === runId ? prev.startedAt : now,
        finishedAt: now,
      });
      if (status === 'done') emit({ type: 'done', threadId: thread.id, runId });
      else if (status === 'stopped') emit({ type: 'stopped', threadId: thread.id, runId });
      else emit({ type: 'error', threadId: thread.id, runId, message: extra.error || 'Run failed' });
      emit({ type: 'thread_updated', threadId: thread.id });
    };

    try {
      if (!runtime) throw new Error('No model selected. Pick a model from the picker (or add a provider in Settings → Models).');

      if (runtime.kind === 'cli') {
        const res = await this.runCliAgent({
          runtime,
          thread,
          userMessage,
          runId,
          controller,
          onDelta: (text) => {
            fullText += text;
            emit({ type: 'delta', threadId: thread.id, runId, text });
          },
        });
        if (res.aborted) {
          persist('stopped');
          return;
        }
        if (!res.ok) throw new Error(res.error || 'CLI agent failed');
        if (!fullText.trim() && res.output) {
          fullText = res.output;
          emit({ type: 'delta', threadId: thread.id, runId, text: res.output });
        }
        persist('done');
        return;
      }

      // ---------- HTTP model path ----------
      const provider = (prefs.providers || []).find((p) => p.id === runtime.providerId);
      const vision = classifyVision(runtime.model) || Boolean(provider?.visionModels?.includes(runtime.model));
      const projectTools = projectToolDefs(thread.projectPath || store.ensureWorkspace());
      let mcpTools: AgentTool[] = [];
      try {
        mcpTools = await this.deps.mcp.getTools();
      } catch (err) {
        logs.warn('mcp', `MCP tools unavailable: ${errMessage(err)}`);
      }
      const tools: AgentTool[] = [...projectTools, ...mcpTools];
      const toolMap = new Map(tools.map((t) => [t.name, t]));
      const toolDefs = tools.map(toLlmToolDef);
      const system = buildSystemPrompt(store, thread.projectPath || store.ensureWorkspace(), tools.map((t) => t.name));

      const fresh = store.getThread(thread.id) || thread;
      const llmMessages: LlmMessage[] = [];
      const recent = fresh.messages.slice(-HISTORY_LIMIT);
      for (const msg of recent) {
        if (msg.role === 'user') {
          let content = msg.content;
          const images: { mime: string; data: string }[] = [];
          if (msg.attachments && msg.attachments.length) {
            for (const att of msg.attachments) {
              if (att.kind === 'image' && att.path) {
                if (vision) {
                  const loaded = store.readAssetBase64(att.path);
                  if (loaded) images.push({ mime: loaded.mime, data: loaded.data });
                } else {
                  content += `\n[Image attached: ${att.label}]`;
                }
              } else {
                content += `\n\n[Attached ${att.kind}: ${att.label}]\n${(att.text || '').slice(0, 6000)}`;
              }
            }
          }
          llmMessages.push({ role: 'user', content, images: images.length ? images : undefined });
        } else if (msg.role === 'assistant') {
          if (!msg.content && !(msg.tools && msg.tools.length)) continue;
          const calls: LlmToolCall[] = (msg.tools || []).map((t) => ({
            id: t.id,
            name: t.name,
            arguments: JSON.stringify(t.args || {}),
          }));
          llmMessages.push({ role: 'assistant', content: msg.content || '', toolCalls: calls.length ? calls : undefined });
          for (const t of msg.tools || []) {
            llmMessages.push({ role: 'tool', toolCallId: t.id, name: t.name, content: t.result || '' });
          }
        }
      }
      const lastIncluded = recent[recent.length - 1];
      if (!lastIncluded || lastIncluded.id !== userMessage.id) {
        // History slice did not include the just-appended user message (e.g. trimmed by limit).
        llmMessages.push({ role: 'user', content: userMessage.content + attachmentsToText(userMessage.attachments) });
      }

      let reachedLimit = true;
      for (let step = 0; step < MAX_STEPS; step++) {
        if (controller.signal.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        let stepText = '';
        const res = await streamCompletion(runtime, {
          system,
          messages: llmMessages,
          tools: toolDefs,
          signal: controller.signal,
          onDelta: (text) => {
            stepText += text;
            emit({ type: 'delta', threadId: thread.id, runId, text });
          },
        });
        if (stepText) {
          fullText += (fullText ? '\n\n' : '') + stepText;
        }
        if (!res.toolCalls.length) {
          reachedLimit = false;
          break;
        }
        llmMessages.push({ role: 'assistant', content: res.content || stepText, toolCalls: res.toolCalls });
        for (const tc of res.toolCalls) {
          const args = safeParseArgs(tc.arguments);
          const started = Date.now();
          emit({ type: 'tool_call', threadId: thread.id, runId, id: tc.id, name: tc.name, args });
          const tool = toolMap.get(tc.name);
          let outcome: ToolOutcome;
          if (!tool) {
            outcome = { ok: false, text: `Unknown tool "${tc.name}".` };
          } else if (tool.mutating && !prefs.autoApproveTools) {
            outcome = {
              ok: false,
              text: 'Blocked: tool auto-approval is disabled in Settings → General. Ask the operator to enable it or perform the change manually.',
            };
          } else {
            try {
              outcome = await tool.execute(args, controller.signal);
            } catch (err) {
              outcome = { ok: false, text: errMessage(err) };
            }
          }
          const durationMs = Date.now() - started;
          const resultPreview = outcome.text.slice(0, 4000);
          toolRecords.push({ id: tc.id, name: tc.name, args, result: resultPreview, ok: outcome.ok, durationMs });
          emit({
            type: 'tool_result',
            threadId: thread.id,
            runId,
            id: tc.id,
            name: tc.name,
            ok: outcome.ok,
            output: resultPreview,
            durationMs,
          });
          llmMessages.push({ role: 'tool', toolCallId: tc.id, name: tc.name, content: outcome.text });
          if (controller.signal.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        }
      }
      if (reachedLimit) {
        const note = `[Stopped after ${MAX_STEPS} agent steps — ask me to continue if the task is incomplete.]`;
        fullText += (fullText ? '\n\n' : '') + note;
        emit({ type: 'delta', threadId: thread.id, runId, text: `\n\n${note}` });
      }
      persist('done');
    } catch (err) {
      const aborted = controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (aborted) {
        persist('stopped');
        return;
      }
      const message = errMessage(err);
      logs.error('agent', `Run ${runId} failed: ${message}`);
      emit({ type: 'delta', threadId: thread.id, runId, text: '' });
      persist('error', { error: message });
    }
  }

  private runCliAgent(params: {
    runtime: { providerId: string; model: string; baseUrl: string };
    thread: Thread;
    userMessage: ChatMessage;
    runId: string;
    controller: AbortController;
    onDelta: (text: string) => void;
  }): Promise<{ ok: boolean; aborted: boolean; output: string; error?: string }> {
    const { runtime, thread, userMessage, controller, onDelta } = params;
    return new Promise(async (resolve) => {
      const { store, getPrefs } = this.deps;
      const agentId = runtime.model === 'codex' ? 'codex' : 'claude';
      const agents = await detectExternalAgents(true);
      const info = agents.find((a) => a.id === agentId);
      if (!info || !info.found || !info.path) {
        resolve({ ok: false, aborted: false, output: '', error: `${agentId} CLI not found on PATH.` });
        return;
      }
      const cwd = thread.projectPath || store.ensureWorkspace();
      const system = buildSystemPrompt(store, cwd, []);
      const fresh = store.getThread(thread.id) || thread;
      const historyLines = fresh.messages.slice(-10).map((m) => {
        const who = m.role === 'user' ? 'User' : 'Assistant';
        return `${who}: ${m.content}${attachmentsToText(m.attachments)}`;
      });
      const initialUser = historyLines.length ? historyLines.join('\n\n') : `${userMessage.content}${attachmentsToText(userMessage.attachments)}`;
      const task = `${system}\n\n## Conversation so far\n${initialUser}\n\n## Current request\nComplete the conversation's latest request inside this project folder. Use your own tools.`;
      const taskFile = path.join(store.workspaceDir, `cli-task-${params.runId}.md`);
      fs.mkdirSync(path.dirname(taskFile), { recursive: true });
      fs.writeFileSync(taskFile, task, 'utf8');

      const instruction = `Read the task file at "${taskFile}" and carry it out completely in this project folder.`;
      const rawArgs =
        agentId === 'claude'
          ? ['-p', instruction, '--permission-mode', 'acceptEdits']
          : ['exec', '--skip-git-repo-check', '--full-auto', instruction];
      const useShell = process.platform === 'win32';
      const args = useShell && agentId === 'claude' ? ['-p', `"${instruction}"`, '--permission-mode', 'acceptEdits'] : rawArgs;

      let child: ChildProcess | null = null;
      let output = '';
      let stderr = '';
      let aborted = false;
      let done = false;
      const finish = (result: { ok: boolean; aborted: boolean; output: string; error?: string }) => {
        if (done) return;
        done = true;
        controller.signal.removeEventListener('abort', onAbort);
        try {
          fs.rmSync(taskFile, { force: true });
        } catch {
          // temp cleanup is best-effort
        }
        resolve(result);
      };
      const onAbort = () => {
        aborted = true;
        if (child && child.pid) {
          if (process.platform === 'win32') {
            try {
              spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
            } catch {
              child.kill();
            }
          } else {
            child.kill('SIGTERM');
          }
        }
        setTimeout(() => finish({ ok: false, aborted: true, output }), 500);
      };
      controller.signal.addEventListener('abort', onAbort, { once: true });

      try {
        const cmd = useShell ? `"${info.path}"` : info.path;
        const cmdLine = useShell
          ? `${cmd} ${args.map((a) => (a.startsWith('"') ? a : /[\s&|<>^]/.test(a) ? `"${a}"` : a)).join(' ')}`
          : cmd;
        child = spawn(cmdLine, useShell ? [] : args, {
          cwd,
          env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
          windowsHide: true,
          shell: useShell,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (err) {
        finish({ ok: false, aborted: false, output: '', error: `Failed to launch ${agentId}: ${errMessage(err)}` });
        return;
      }
      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        output += text;
        onDelta(text);
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-4000);
      });
      child.on('error', (err) => finish({ ok: false, aborted, output, error: `CLI error: ${err.message}` }));
      child.on('close', (code) => {
        if (aborted) {
          finish({ ok: false, aborted: true, output });
          return;
        }
        if (code === 0) finish({ ok: true, aborted: false, output });
        else finish({ ok: false, aborted: false, output, error: `${agentId} exited with code ${code ?? 'null'}: ${stderr.trim().slice(-1200)}` });
      });
    });
  }

  async stopAll(): Promise<void> {
    const pending: Promise<void>[] = [];
    for (const [threadId, run] of this.active) {
      run.controller.abort();
      pending.push(run.promise.catch(() => undefined));
      void threadId;
    }
    await Promise.allSettled(pending);
  }
}
