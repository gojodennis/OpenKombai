import { CalendarClock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ModelCatalog, ScheduleJob } from '../../shared/types';
import { api, formatWhen } from '../api';
import { ModelPicker } from './ModelPicker';

interface Props {
  projectPath: string;
  projectName: string;
  catalog: ModelCatalog | null;
  catalogLoading: boolean;
  onRefreshCatalog: () => void;
  defaultModel: string;
  openThread: (threadId: string) => void;
  refreshTick: number;
}

export function ScheduleView({
  projectPath,
  projectName,
  catalog,
  catalogLoading,
  onRefreshCatalog,
  defaultModel,
  openThread,
  refreshTick,
}: Props) {
  const [jobs, setJobs] = useState<ScheduleJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [modelKey, setModelKey] = useState('');
  const [project, setProject] = useState(projectPath);

  const reload = useCallback(async () => {
    try {
      setJobs(await api.schedule.list());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, refreshTick]);

  useEffect(() => {
    setProject(projectPath);
  }, [projectPath]);

  useEffect(() => {
    if (!modelKey) setModelKey(defaultModel || (catalog?.models[0]?.key ?? ''));
  }, [defaultModel, catalog, modelKey]);

  const create = async () => {
    setError(null);
    setNotice(null);
    if (!prompt.trim()) {
      setError('Enter a prompt for the scheduled run.');
      return;
    }
    try {
      const job = await api.schedule.create({
        name: name.trim() || 'Scheduled task',
        prompt: prompt.trim(),
        projectPath: project,
        modelKey: modelKey || defaultModel,
        intervalMinutes,
        enabled: true,
      });
      setJobs(await api.schedule.list());
      setNotice(`Created "${job.name}" — first run at ${new Date(job.nextRunAt || 0).toLocaleString()}.`);
      setName('');
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const patchJob = async (id: string, patch: Partial<ScheduleJob>) => {
    try {
      await api.schedule.update(id, patch);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runNow = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      const job = await api.schedule.runNow(id);
      setNotice(`Ran "${job.name}" — ${job.lastStatus || 'done'}.`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (job: ScheduleJob) => {
    if (!window.confirm(`Delete scheduled task "${job.name}"?`)) return;
    try {
      await api.schedule.delete(job.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="schedule-view">
      <div className="view-header">
        <div className="view-title">
          <h2>Scheduled tasks</h2>
          <span className="muted small">Run recurring prompts while OpenKombai is open.</span>
        </div>
      </div>
      {error && <div className="banner banner-err">{error}</div>}
      {notice && <div className="banner banner-ok">{notice}</div>}

      <div className="schedule-layout">
        <section className="panel">
          <div className="panel-head"><h3>New scheduled task</h3></div>
          <label className="field">
            <span>Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nightly test sweep" />
          </label>
          <label className="field">
            <span>Prompt</span>
            <textarea
              className="textarea"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Run the test suite, summarise failures, and propose fixes in the thread."
            />
          </label>
          <label className="field">
            <span>Project folder</span>
            <input className="input" value={project} onChange={(e) => setProject(e.target.value)} />
          </label>
          <div className="form-grid two">
            <label className="field">
              <span>Interval (minutes)</span>
              <input
                className="input"
                type="number"
                min={1}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="field">
              <span>Model</span>
              <ModelPicker
                catalog={catalog}
                value={modelKey}
                onChange={setModelKey}
                loading={catalogLoading}
                onRefresh={onRefreshCatalog}
                compact
              />
            </label>
          </div>
          <button className="btn btn-primary" onClick={() => void create()}>Create scheduled task</button>
          <div className="muted small">OpenKombai checks for due tasks every 15 seconds. Each run starts a new chat.</div>
        </section>

        <section className="panel">
          <div className="panel-head"><h3>Tasks ({jobs.length})</h3></div>
          {jobs.length === 0 && (
            <div className="empty-stage">
              <CalendarClock />
              <h3>No tasks scheduled</h3>
              <p className="muted">Choose a prompt and an interval to schedule your first run.</p>
            </div>
          )}
          <div className="job-list">
            {jobs.map((job) => (
              <div key={job.id} className="job-card">
                <div className="job-head">
                  <div>
                    <strong>{job.name}</strong>
                    <div className="muted small">{job.projectPath}</div>
                  </div>
                  <div className="row gap-6">
                    <span className={`badge ${job.enabled ? 'badge-ok' : 'badge-muted'}`}>{job.enabled ? 'enabled' : 'paused'}</span>
                    <span className={`badge badge-${job.lastStatus === 'error' ? 'err' : job.lastStatus === 'running' ? 'warn' : job.lastStatus === 'ok' ? 'ok' : 'info'}`}>
                      {job.lastStatus || 'never run'}
                    </span>
                  </div>
                </div>
                <div className="job-prompt"><code>{job.prompt}</code></div>
                <div className="job-meta muted small">
                  Every {job.intervalMinutes} min · next: {job.nextRunAt ? formatWhen(job.nextRunAt) : '—'} · last: {job.lastRunAt ? formatWhen(job.lastRunAt) : 'never'} · model: {job.model || defaultModel || 'default'}
                </div>
                <div className="row gap-6 wrap">
                  <button className="btn btn-sm" onClick={() => void runNow(job.id)} disabled={busyId === job.id}>
                    {busyId === job.id ? 'Running…' : 'Run now'}
                  </button>
                  <button className="btn btn-sm" onClick={() => void patchJob(job.id, { enabled: !job.enabled })}>
                    {job.enabled ? 'Pause' : 'Enable'}
                  </button>
                  {job.lastThreadId && (
                    <button className="btn btn-sm" onClick={() => openThread(job.lastThreadId as string)}>Open last thread</button>
                  )}
                  <button className="btn btn-danger btn-sm" onClick={() => void remove(job)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
