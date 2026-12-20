// Interval scheduler for unattended agent runs.
// Pure logic (no Electron imports) so it can be tested with an injected clock.
import type { ScheduleJob } from '../shared/types';
import { newId, type Store } from './store';

export interface SchedulerDeps {
  store: Pick<Store, 'listSchedules' | 'saveSchedule'>;
  onRun: (job: ScheduleJob) => Promise<void> | void;
  now?: () => number;
  sweepMs?: number;
  /** Called when a job's persisted state changes so the UI can refresh. */
  notify?: () => void;
}

export function nextRunAt(job: Pick<ScheduleJob, 'intervalMinutes'>, from: number): number {
  const minutes = Math.max(1, Math.floor(job.intervalMinutes || 1));
  return from + minutes * 60_000;
}

export class SchedulerEngine {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: SchedulerDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private notify(): void {
    try {
      this.deps.notify?.();
    } catch {
      // listeners are best-effort
    }
  }

  start(): void {
    if (this.timer) return;
    this.initMissingNextRuns();
    const ms = this.deps.sweepMs ?? 15_000;
    this.timer = setInterval(() => {
      void this.sweep();
    }, ms);
    if (typeof (this.timer as { unref?: () => void }).unref === 'function') {
      (this.timer as { unref: () => void }).unref();
    }
    void this.sweep();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  initMissingNextRuns(): void {
    const now = this.now();
    for (const job of this.deps.store.listSchedules()) {
      if (job.enabled && !job.nextRunAt) {
        job.nextRunAt = nextRunAt(job, now);
        this.deps.store.saveSchedule(job);
      }
    }
  }

  /** Run every job whose nextRunAt has arrived. Returns how many were triggered. */
  async sweep(): Promise<number> {
    const now = this.now();
    let ran = 0;
    for (const job of this.deps.store.listSchedules()) {
      if (!job.enabled) continue;
      if (!job.nextRunAt) {
        job.nextRunAt = nextRunAt(job, now);
        this.deps.store.saveSchedule(job);
        continue;
      }
      if (job.nextRunAt > now) continue;

      job.nextRunAt = nextRunAt(job, now);
      job.lastRunAt = now;
      job.lastStatus = 'running';
      this.deps.store.saveSchedule(job);
      this.notify();
      ran++;
      const stamp = now;
      Promise.resolve()
        .then(() => this.deps.onRun(job))
        .then(() => {
          const cur = this.deps.store.listSchedules().find((j) => j.id === job.id);
          if (cur && cur.lastRunAt === stamp) {
            cur.lastStatus = 'ok';
            this.deps.store.saveSchedule(cur);
            this.notify();
          }
        })
        .catch(() => {
          const cur = this.deps.store.listSchedules().find((j) => j.id === job.id);
          if (cur && cur.lastRunAt === stamp) {
            cur.lastStatus = 'error';
            this.deps.store.saveSchedule(cur);
            this.notify();
          }
        });
    }
    return ran;
  }

  async runNow(id: string): Promise<ScheduleJob | null> {
    const job = this.deps.store.listSchedules().find((j) => j.id === id);
    if (!job) return null;
    const now = this.now();
    job.lastRunAt = now;
    job.lastStatus = 'running';
    job.nextRunAt = nextRunAt(job, now);
    this.deps.store.saveSchedule(job);
    this.notify();
    try {
      await this.deps.onRun(job);
      job.lastStatus = 'ok';
    } catch {
      job.lastStatus = 'error';
    }
    this.deps.store.saveSchedule(job);
    this.notify();
    return job;
  }
}

export function makeScheduleJob(input: {
  name: string;
  prompt: string;
  projectPath: string;
  model?: string;
  intervalMinutes: number;
  enabled?: boolean;
}): ScheduleJob {
  const now = Date.now();
  return {
    id: newId('job'),
    name: input.name.trim() || 'Scheduled task',
    prompt: input.prompt,
    projectPath: input.projectPath,
    model: input.model || '',
    intervalMinutes: Math.max(1, Math.floor(input.intervalMinutes || 60)),
    enabled: input.enabled !== false,
    createdAt: now,
    nextRunAt: now + Math.max(1, Math.floor(input.intervalMinutes || 60)) * 60_000,
  };
}
