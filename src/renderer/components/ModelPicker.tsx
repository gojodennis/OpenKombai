import { RefreshCw } from 'lucide-react';
import { useMemo } from 'react';
import type { ModelCatalog } from '../../shared/types';
import { modelKeyLabel } from '../api';

interface Props {
  catalog: ModelCatalog | null;
  value: string;
  onChange: (key: string) => void;
  loading?: boolean;
  onRefresh?: () => void;
  compact?: boolean;
}

export function ModelPicker({ catalog, value, onChange, loading, onRefresh, compact }: Props) {
  const groups = useMemo(() => {
    const models = catalog?.models || [];
    const local: { key: string; label: string; tag: string }[] = [];
    const cloud: { key: string; label: string; tag: string }[] = [];
    const cli: { key: string; label: string; tag: string }[] = [];
    for (const m of models) {
      const label = modelKeyLabel(m.key);
      if (m.source === 'cli') cli.push({ key: m.key, label, tag: 'CLI' });
      else if (m.local) local.push({ key: m.key, label, tag: m.vision ? 'local · vision' : 'local' });
      else cloud.push({ key: m.key, label, tag: `${m.providerName}${m.vision ? ' · vision' : ''}` });
    }
    return { local, cloud, cli };
  }, [catalog]);

  const total = (catalog?.models || []).length;
  const selectedKnown = (catalog?.models || []).some((m) => m.key === value);

  return (
    <div className={compact ? 'model-picker compact' : 'model-picker'}>
      <select
        className="select model-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        title="Model"
      >
        {!value && <option value="">Select model…</option>}
        {value && !selectedKnown && <option value={value}>{modelKeyLabel(value)} (unavailable)</option>}
        {groups.local.length > 0 && (
          <optgroup label="Local — Ollama">
            {groups.local.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label} ({m.tag})
              </option>
            ))}
          </optgroup>
        )}
        {groups.cloud.length > 0 && (
          <optgroup label="API providers (BYOK)">
            {groups.cloud.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label} ({m.tag})
              </option>
            ))}
          </optgroup>
        )}
        {groups.cli.length > 0 && (
          <optgroup label="External CLI agents">
            {groups.cli.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {onRefresh && (
        <button className="btn btn-ghost btn-sm" onClick={onRefresh} disabled={loading} title="Refresh model catalog">
          {loading ? '…' : <RefreshCw size={15} />}
        </button>
      )}
      {!compact && catalog && (
        <span className="model-meta" title={`Ollama at ${catalog.ollama.baseUrl}`}>
          <span className={catalog.ollama.reachable ? 'dot dot-ok' : 'dot dot-off'} />
          {catalog.ollama.reachable ? 'Ollama connected' : 'Ollama offline'}
          {' · '}
          {total} model{total === 1 ? '' : 's'}
        </span>
      )}
    </div>
  );
}
