// Model catalog: local Ollama discovery, BYOK providers, external CLI agents.
import { execFile } from 'node:child_process';
import * as os from 'node:os';
import type {
  AppPrefs,
  ExternalAgentInfo,
  ModelCatalog,
  ModelInfo,
  ProviderConfig,
} from '../shared/types';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const VISION_RE =
  /llava|vision|moondream|qwen2\.?5?-?vl|qwen2\.5vl|qwen3-vl|minicpm-v|gemma3|pixtral|granite-?vision|internvl|janus|llama-?3\.2-?11b|llama-?3\.2-?90b/i;

export function classifyVision(model: string, families?: string[]): boolean {
  if (VISION_RE.test(model)) return true;
  if (families && families.some((f) => /clip|vision/i.test(f))) return true;
  return false;
}

export function defaultBaseUrl(kind: ProviderConfig['kind']): string {
  if (kind === 'anthropic') return 'https://api.anthropic.com';
  if (kind === 'openai') return 'https://api.openai.com/v1';
  return 'http://127.0.0.1:11434';
}

export interface OllamaDiscovery {
  ok: boolean;
  models: ModelInfo[];
  error?: string;
}

export async function discoverOllamaModels(
  baseUrl: string,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 1500,
): Promise<OllamaDiscovery> {
  const base = (baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${base}/api/tags`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      models?: { name?: string; model?: string; size?: number; details?: { family?: string; families?: string[] } }[];
    };
    const models: ModelInfo[] = (json.models || [])
      .map((m) => m.name || m.model || '')
      .filter(Boolean)
      .map((name) => {
        const raw = (json.models || []).find((m) => (m.name || m.model) === name);
        const families = [raw?.details?.family, ...(raw?.details?.families || [])].filter(Boolean) as string[];
        return {
          key: `ollama::${name}`,
          providerId: 'ollama',
          providerName: 'Ollama',
          model: name,
          vision: classifyVision(name, families),
          local: true,
          source: 'ollama' as const,
          sizeBytes: raw?.size,
        };
      })
      .sort((a, b) => a.model.localeCompare(b.model));
    return { ok: true, models };
  } catch (err) {
    return { ok: false, models: [], error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- external CLI agents (Claude Code / Codex) ----------
interface AgentCache {
  at: number;
  value: ExternalAgentInfo[];
}
let agentCache: AgentCache | null = null;
const AGENT_TTL_MS = 60_000;

function which(cmd: string): Promise<string | null> {
  return new Promise((resolve) => {
    const finder = process.platform === 'win32' ? 'where' : 'which';
    execFile(finder, [cmd], { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const first = String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0];
      resolve(first || null);
    });
  });
}

function versionOf(bin: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(bin, ['--version'], { timeout: 4000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(undefined);
      resolve(String(stdout).trim().split(/\r?\n/)[0]);
    });
  });
}

export async function detectExternalAgents(force = false): Promise<ExternalAgentInfo[]> {
  if (!force && agentCache && Date.now() - agentCache.at < AGENT_TTL_MS) return agentCache.value;
  const defs: { id: 'claude' | 'codex'; name: string; bin: string }[] = [
    { id: 'claude', name: 'Claude Code CLI', bin: 'claude' },
    { id: 'codex', name: 'Codex CLI', bin: 'codex' },
  ];
  const value = await Promise.all(
    defs.map(async (d): Promise<ExternalAgentInfo> => {
      const found = await which(d.bin);
      if (!found) return { id: d.id, name: d.name, found: false };
      return { id: d.id, name: d.name, found: true, path: found, version: await versionOf(found) };
    }),
  );
  agentCache = { at: Date.now(), value };
  return value;
}

export interface CatalogOptions {
  discover?: boolean;
  detectAgents?: boolean;
  forceAgents?: boolean;
  fetchImpl?: FetchLike;
  ollamaTimeoutMs?: number;
}

export async function buildCatalog(prefs: AppPrefs, opts: CatalogOptions = {}): Promise<ModelCatalog> {
  const fetchImpl = opts.fetchImpl || fetch;
  const discover = opts.discover !== false;
  const discovered = discover
    ? await discoverOllamaModels(prefs.ollamaBaseUrl, fetchImpl, opts.ollamaTimeoutMs ?? 1500)
    : { ok: false, models: [], error: undefined };

  const models: ModelInfo[] = [...discovered.models];

  for (const p of prefs.providers || []) {
    const names: string[] = [];
    for (const m of [...(p.models || []), ...(p.visionModels || [])]) {
      if (m && !names.includes(m)) names.push(m);
    }
    for (const model of names) {
      models.push({
        key: `${p.id}::${model}`,
        providerId: p.id,
        providerName: p.name || p.kind,
        model,
        vision: classifyVision(model) || (p.visionModels || []).includes(model),
        local: p.kind === 'ollama' && /localhost|127\.0\.0\.1/.test(p.baseUrl || ''),
        source: p.kind,
      });
    }
  }

  const agents = opts.detectAgents === false ? [] : await detectExternalAgents(opts.forceAgents);
  for (const a of agents) {
    if (!a.found) continue;
    models.push({
      key: `cli::${a.id}`,
      providerId: 'cli',
      providerName: a.name,
      model: a.id,
      vision: false,
      local: true,
      source: 'cli',
    });
  }

  return {
    models,
    externalAgents: agents,
    ollama: { baseUrl: prefs.ollamaBaseUrl, reachable: discovered.ok, error: discovered.error },
  };
}

export async function testProvider(
  config: ProviderConfig,
  fetchImpl: FetchLike = fetch,
): Promise<{ ok: boolean; message: string }> {
  const base = (config.baseUrl || defaultBaseUrl(config.kind)).replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    if (config.kind === 'ollama') {
      const res = await fetchImpl(`${base}/api/tags`, { signal: ctrl.signal });
      if (!res.ok) return { ok: false, message: `Ollama responded HTTP ${res.status}` };
      const j = (await res.json()) as { models?: unknown[] };
      return { ok: true, message: `Ollama reachable — ${j.models?.length ?? 0} model(s)` };
    }
    if (config.kind === 'openai') {
      const res = await fetchImpl(`${base}/models`, {
        headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
        signal: ctrl.signal,
      });
      return res.ok
        ? { ok: true, message: `OpenAI-compatible endpoint reachable (HTTP ${res.status})` }
        : { ok: false, message: `Endpoint responded HTTP ${res.status}` };
    }
    // anthropic
    const res = await fetchImpl(`${base}/v1/models`, {
      headers: {
        'x-api-key': config.apiKey || '',
        'anthropic-version': '2023-06-01',
      },
      signal: ctrl.signal,
    });
    return res.ok
      ? { ok: true, message: `Anthropic endpoint reachable (HTTP ${res.status})` }
      : { ok: false, message: `Anthropic responded HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export function suggestedOllamaModels(): string[] {
  const memGb = Math.round(os.totalmem() / 1024 ** 3);
  return memGb >= 16
    ? ['qwen2.5-coder:7b', 'llama3.2-vision', 'qwen2.5-coder:14b', 'llama3.1:8b']
    : ['qwen2.5-coder:1.5b', 'moondream', 'llama3.2:3b'];
}
