// Provider clients: Ollama native API, OpenAI-compatible streaming, Anthropic Messages.
// Pure Node module (global fetch) so it can be unit-tested with a fake fetch.

import type { ModelRuntime } from '../shared/types';

export interface LlmImage {
  mime: string;
  data: string; // base64
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string; // JSON string
}

export interface LlmMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  images?: LlmImage[];
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  name?: string;
}

export interface LlmToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatResult {
  content: string;
  toolCalls: LlmToolCall[];
  finishReason?: string;
}

export interface StreamOptions {
  system: string;
  messages: LlmMessage[];
  tools?: LlmToolDef[];
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function randomCallId(i: number): string {
  return `call_${i}_${Math.random().toString(36).slice(2, 10)}`;
}

async function readErrorBody(res: Response): Promise<string> {
  let text = '';
  try {
    text = await res.text();
  } catch {
    // body already consumed or unreadable
  }
  const trimmed = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  return trimmed ? `HTTP ${res.status}: ${trimmed}` : `HTTP ${res.status}`;
}

function friendlyFetchError(err: unknown, runtime: ModelRuntime): Error {
  if (err instanceof Error) {
    if (err.name === 'AbortError') return err;
    const msg = err.message || String(err);
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    const code = cause?.code ? ` (${cause.code})` : '';
    if (runtime.kind === 'ollama' && /fetch failed|ECONNREFUSED/i.test(`${msg}${code}`)) {
      return new Error(`Cannot reach Ollama at ${runtime.baseUrl}. Is \`ollama serve\` running?${code}`);
    }
    return new Error(`${msg}${code}`);
  }
  return new Error(String(err));
}

// ---------- Ollama native /api/chat ----------

function toOllamaMessages(system: string, messages: LlmMessage[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') {
      const entry: Record<string, unknown> = { role: 'user', content: m.content };
      if (m.images && m.images.length) entry.images = m.images.map((i) => i.data);
      out.push(entry);
    } else if (m.role === 'assistant') {
      const entry: Record<string, unknown> = { role: 'assistant', content: m.content || '' };
      if (m.toolCalls && m.toolCalls.length) {
        entry.tool_calls = m.toolCalls.map((tc) => {
          let parsedArgs: unknown = {};
          try {
            parsedArgs = tc.arguments ? JSON.parse(tc.arguments) : {};
          } catch {
            parsedArgs = {};
          }
          return { function: { name: tc.name, arguments: parsedArgs } };
        });
      }
      out.push(entry);
    } else {
      out.push({ role: 'tool', content: m.content, tool_name: m.name || '' });
    }
  }
  return out;
}

function parseArgsObject(raw: unknown): string {
  if (typeof raw === 'string') return raw || '{}';
  if (raw && typeof raw === 'object') return JSON.stringify(raw);
  return '{}';
}

export async function streamOllama(
  runtime: ModelRuntime,
  opts: StreamOptions,
  fetchImpl: FetchLike = fetch,
): Promise<ChatResult> {
  const base = runtime.baseUrl.replace(/\/+$/, '');
  const toolDefs = (opts.tools || []).map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
  const body: Record<string, unknown> = {
    model: runtime.model,
    messages: toOllamaMessages(opts.system, opts.messages),
    stream: true,
    options: { temperature: 0.2 },
  };
  if (toolDefs.length) body.tools = toolDefs;

  let res: Response;
  try {
    res = await fetchImpl(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (err) {
    throw friendlyFetchError(err, runtime);
  }
  if (!res.ok) throw new Error(`Ollama error: ${await readErrorBody(res)}`);

  let content = '';
  const toolCalls: LlmToolCall[] = [];
  const decoder = new TextDecoder();
  let buffer = '';
  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let chunk: {
      error?: string;
      message?: { content?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] };
      done?: boolean;
      done_reason?: string;
    };
    try {
      chunk = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (chunk.error) throw new Error(`Ollama error: ${chunk.error}`);
    const msg = chunk.message;
    if (msg?.content) {
      content += msg.content;
      opts.onDelta?.(msg.content);
    }
    if (msg?.tool_calls && msg.tool_calls.length) {
      for (const tc of msg.tool_calls) {
        const name = tc.function?.name;
        if (!name) continue;
        toolCalls.push({
          id: randomCallId(toolCalls.length),
          name,
          arguments: parseArgsObject(tc.function?.arguments),
        });
      }
    }
  };

  const reader = res.body?.getReader();
  if (reader) {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
  } else {
    const whole = await res.text();
    for (const line of whole.split('\n')) handleLine(line);
  }

  return { content, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop' };
}

// ---------- OpenAI-compatible /chat/completions ----------

function toOpenAiMessages(system: string, messages: LlmMessage[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') {
      if (m.images && m.images.length) {
        const parts: Record<string, unknown>[] = [];
        if (m.content) parts.push({ type: 'text', text: m.content });
        for (const img of m.images) {
          parts.push({ type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.data}` } });
        }
        out.push({ role: 'user', content: parts });
      } else {
        out.push({ role: 'user', content: m.content });
      }
    } else if (m.role === 'assistant') {
      const entry: Record<string, unknown> = { role: 'assistant', content: m.content || null };
      if (m.toolCalls && m.toolCalls.length) {
        entry.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.arguments || '{}' },
        }));
      }
      out.push(entry);
    } else {
      out.push({ role: 'tool', tool_call_id: m.toolCallId || '', content: m.content });
    }
  }
  return out;
}

/** Parse an SSE stream, invoking onEvent for each dispatched event. */
export async function consumeSse(
  res: Response,
  onEvent: (event: string | null, data: string) => void,
): Promise<void> {
  const reader = res.body?.getReader();
  if (!reader) {
    const whole = await res.text();
    for (const block of whole.split(/\r?\n\r?\n/)) dispatchSseBlock(block, onEvent);
    return;
  }
  const decoder = new TextDecoder();
  let buffer = '';
  const flushBlocks = () => {
    // Normalize CRLF once per chunk boundary while keeping partial lines intact.
    buffer = buffer.replace(/\r\n/g, '\n');
    let idx = buffer.indexOf('\n\n');
    while (idx !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      dispatchSseBlock(block, onEvent);
      idx = buffer.indexOf('\n\n');
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    flushBlocks();
  }
  buffer += decoder.decode();
  if (buffer.trim()) dispatchSseBlock(buffer, onEvent);
}

function dispatchSseBlock(block: string, onEvent: (event: string | null, data: string) => void): void {
  let event: string | null = null;
  const dataLines: string[] = [];
  for (const rawLine of block.replace(/\r\n/g, '\n').split('\n')) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    if (rawLine.startsWith('event:')) event = rawLine.slice(6).trim();
    else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trimStart());
  }
  if (dataLines.length) onEvent(event, dataLines.join('\n'));
}

export async function streamOpenAiCompatible(
  runtime: ModelRuntime,
  opts: StreamOptions,
  fetchImpl: FetchLike = fetch,
): Promise<ChatResult> {
  const base = runtime.baseUrl.replace(/\/+$/, '');
  const body: Record<string, unknown> = {
    model: runtime.model,
    messages: toOpenAiMessages(opts.system, opts.messages),
    stream: true,
    temperature: 0.2,
  };
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;
  if (opts.tools && opts.tools.length) {
    body.tools = opts.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    body.tool_choice = 'auto';
  }

  let res: Response;
  try {
    res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(runtime.apiKey ? { authorization: `Bearer ${runtime.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (err) {
    throw friendlyFetchError(err, runtime);
  }
  if (!res.ok) throw new Error(`Model endpoint error: ${await readErrorBody(res)}`);

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    // Some gateways ignore stream:true and return a single completion.
    const json = (await res.json()) as {
      choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string }[];
    };
    const choice = json.choices?.[0];
    const content = choice?.message?.content || '';
    if (content) opts.onDelta?.(content);
    const toolCalls: LlmToolCall[] = (choice?.message?.tool_calls || []).map((tc, i) => ({
      id: tc.id || randomCallId(i),
      name: tc.function?.name || '',
      arguments: tc.function?.arguments || '{}',
    })).filter((t) => t.name);
    return { content, toolCalls, finishReason: choice?.finish_reason };
  }

  let content = '';
  let finishReason: string | undefined;
  const partial = new Map<number, { id?: string; name?: string; arguments: string }>();
  let streamErr: Error | null = null;

  await consumeSse(res, (_event, data) => {
    if (streamErr) return;
    if (data === '[DONE]') return;
    let chunk: {
      error?: { message?: string };
      choices?: {
        delta?: {
          content?: string | null;
          tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
        };
        finish_reason?: string | null;
      }[];
    };
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    if (chunk.error) {
      streamErr = new Error(`Model stream error: ${chunk.error.message || JSON.stringify(chunk.error)}`);
      return;
    }
    const choice = chunk.choices?.[0];
    if (!choice) return;
    const delta = choice.delta;
    if (delta?.content) {
      content += delta.content;
      opts.onDelta?.(delta.content);
    }
    if (delta?.tool_calls) {
      for (const tc of delta.tool_calls) {
        const idx = typeof tc.index === 'number' ? tc.index : partial.size;
        const cur = partial.get(idx) || { arguments: '' };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name = (cur.name || '') + tc.function.name;
        if (tc.function?.arguments) cur.arguments += tc.function.arguments;
        partial.set(idx, cur);
      }
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
  });
  if (streamErr) throw streamErr;

  const toolCalls: LlmToolCall[] = [...partial.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, v]) => v.name)
    .map(([idx, v]) => ({
      id: v.id || randomCallId(idx),
      name: v.name as string,
      arguments: v.arguments || '{}',
    }));
  return { content, toolCalls, finishReason };
}

// ---------- Anthropic /v1/messages ----------

function toAnthropicMessages(messages: LlmMessage[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      if (m.images && m.images.length) {
        const blocks: Record<string, unknown>[] = [];
        for (const img of m.images) {
          blocks.push({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } });
        }
        if (m.content) blocks.push({ type: 'text', text: m.content });
        out.push({ role: 'user', content: blocks });
      } else {
        out.push({ role: 'user', content: m.content || '(empty)' });
      }
    } else if (m.role === 'assistant') {
      const blocks: Record<string, unknown>[] = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls || []) {
        let input: unknown = {};
        try {
          input = tc.arguments ? JSON.parse(tc.arguments) : {};
        } catch {
          input = {};
        }
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input });
      }
      if (!blocks.length) blocks.push({ type: 'text', text: '' });
      out.push({ role: 'assistant', content: blocks });
    } else {
      const resultBlock = { type: 'tool_result', tool_use_id: m.toolCallId || '', content: m.content || '' };
      const prev = out[out.length - 1];
      // Consecutive tool results must be merged into one user turn.
      if (prev && prev.role === 'user' && Array.isArray(prev.content) && (prev.content as Record<string, unknown>[]).every((b) => b.type === 'tool_result')) {
        (prev.content as Record<string, unknown>[]).push(resultBlock);
      } else {
        out.push({ role: 'user', content: [resultBlock] });
      }
    }
  }
  return out;
}

export async function streamAnthropic(
  runtime: ModelRuntime,
  opts: StreamOptions,
  fetchImpl: FetchLike = fetch,
): Promise<ChatResult> {
  const base = runtime.baseUrl.replace(/\/+$/, '');
  const body: Record<string, unknown> = {
    model: runtime.model,
    system: opts.system,
    messages: toAnthropicMessages(opts.messages),
    max_tokens: opts.maxTokens || 4096,
    temperature: 0.2,
    stream: true,
  };
  if (opts.tools && opts.tools.length) {
    body.tools = opts.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));
  }

  let res: Response;
  try {
    res = await fetchImpl(`${base}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': runtime.apiKey || '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (err) {
    throw friendlyFetchError(err, runtime);
  }
  if (!res.ok) throw new Error(`Anthropic error: ${await readErrorBody(res)}`);

  let content = '';
  let finishReason: string | undefined;
  let streamErr: Error | null = null;
  interface BlockState { type: string; id?: string; name?: string; json: string }
  const blocks = new Map<number, BlockState>();

  await consumeSse(res, (event, data) => {
    if (streamErr) return;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = (payload.type as string) || event || '';
    if (type === 'error') {
      const errObj = payload.error as { message?: string } | undefined;
      streamErr = new Error(`Anthropic stream error: ${errObj?.message || JSON.stringify(payload)}`);
      return;
    }
    if (type === 'message_start') {
      const msg = payload.message as { content?: unknown[] } | undefined;
      void msg;
      return;
    }
    if (type === 'content_block_start') {
      const index = Number(payload.index ?? 0);
      const block = payload.content_block as { type?: string; id?: string; name?: string } | undefined;
      if (block?.type === 'tool_use') {
        blocks.set(index, { type: 'tool_use', id: block.id, name: block.name, json: '' });
      } else {
        blocks.set(index, { type: 'text', json: '' });
      }
      return;
    }
    if (type === 'content_block_delta') {
      const index = Number(payload.index ?? 0);
      const delta = payload.delta as { type?: string; text?: string; partial_json?: string } | undefined;
      const state = blocks.get(index);
      if (delta?.type === 'text_delta' && delta.text) {
        content += delta.text;
        opts.onDelta?.(delta.text);
      } else if (delta?.type === 'input_json_delta' && state) {
        state.json += delta.partial_json || '';
      }
      return;
    }
    if (type === 'message_delta') {
      const delta = payload.delta as { stop_reason?: string } | undefined;
      if (delta?.stop_reason) finishReason = delta.stop_reason;
      return;
    }
  });
  if (streamErr) throw streamErr;

  const toolCalls: LlmToolCall[] = [];
  for (const state of blocks.values()) {
    if (state.type === 'tool_use' && state.name) {
      toolCalls.push({
        id: state.id || randomCallId(toolCalls.length),
        name: state.name,
        arguments: state.json || '{}',
      });
    }
  }
  return { content, toolCalls, finishReason };
}

// ---------- Public dispatch ----------

export async function streamCompletion(
  runtime: ModelRuntime,
  opts: StreamOptions,
  fetchImpl: FetchLike = fetch,
): Promise<ChatResult> {
  if (runtime.kind === 'ollama') return streamOllama(runtime, opts, fetchImpl);
  if (runtime.kind === 'anthropic') return streamAnthropic(runtime, opts, fetchImpl);
  return streamOpenAiCompatible(runtime, opts, fetchImpl);
}

/** Single non-streaming completion used by design generation and utilities. */
export async function completeOnce(
  runtime: ModelRuntime,
  opts: StreamOptions,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const res = await streamCompletion(runtime, { ...opts, onDelta: undefined }, fetchImpl);
  return res.content;
}
