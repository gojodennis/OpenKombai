// Turn a model key (`providerId::model`) into runtime routing info.
import type { AppPrefs, ModelRuntime } from '../shared/types';
import { defaultBaseUrl } from './models';

export function parseModelKey(key: string): { providerId: string; model: string } | null {
  if (!key) return null;
  const i = key.indexOf('::');
  if (i <= 0) return null;
  const providerId = key.slice(0, i);
  const model = key.slice(i + 2);
  if (!model) return null;
  return { providerId, model };
}

export function resolveModel(prefs: AppPrefs, key: string): ModelRuntime | null {
  const parsed = parseModelKey(key);
  if (!parsed) return null;
  if (parsed.providerId === 'ollama') {
    return {
      providerId: 'ollama',
      kind: 'ollama',
      model: parsed.model,
      baseUrl: prefs.ollamaBaseUrl || 'http://127.0.0.1:11434',
    };
  }
  if (parsed.providerId === 'cli') {
    if (parsed.model !== 'claude' && parsed.model !== 'codex') return null;
    return { providerId: 'cli', kind: 'cli', model: parsed.model, baseUrl: '' };
  }
  const provider = (prefs.providers || []).find((p) => p.id === parsed.providerId);
  if (!provider) return null;
  return {
    providerId: provider.id,
    kind: provider.kind,
    model: parsed.model,
    baseUrl: (provider.baseUrl || defaultBaseUrl(provider.kind)).replace(/\/+$/, ''),
    apiKey: provider.apiKey,
  };
}
