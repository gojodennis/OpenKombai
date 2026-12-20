const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { SchedulerEngine, makeScheduleJob, nextRunAt } = require('../build/main/scheduler.js');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'okb-sched-'));
}

async function settle(check, tries = 50) {
  for (let i = 0; i < tries; i++) {
    if (check()) return true;
    await new Promise((resolve) => setImmediate(resolve));
  }
  return check();
}

function fakeStore(initial = []) {
  let jobs = initial.map((j) => ({ ...j }));
  return {
    listSchedules: () => jobs.map((j) => ({ ...j })),
    saveSchedule: (job) => {
      const idx = jobs.findIndex((j) => j.id === job.id);
      if (idx === -1) jobs.push({ ...job });
      else jobs[idx] = { ...job };
    },
  };
}

test('makeScheduleJob sets first run one interval ahead', () => {
  const job = makeScheduleJob({ name: 'Nightly', prompt: 'run tests', projectPath: tempDir(), intervalMinutes: 30 });
  assert.equal(job.intervalMinutes, 30);
  assert.ok(job.nextRunAt > Date.now() + 29 * 60_000);
  assert.equal(job.enabled, true);
  assert.ok(job.id.startsWith('job_'));
});

test('nextRunAt clamps interval to at least one minute', () => {
  assert.equal(nextRunAt({ intervalMinutes: 0 }, 1000), 1000 + 60_000);
});

test('sweep triggers only due enabled jobs and advances nextRunAt', async () => {
  let now = 1_000_000;
  const store = fakeStore([
    { id: 'a', name: 'A', prompt: 'p', projectPath: '.', model: '', intervalMinutes: 10, enabled: true, createdAt: 0, nextRunAt: now - 1 },
    { id: 'b', name: 'B', prompt: 'p', projectPath: '.', model: '', intervalMinutes: 10, enabled: true, createdAt: 0, nextRunAt: now + 500_000 },
    { id: 'c', name: 'C', prompt: 'p', projectPath: '.', model: '', intervalMinutes: 10, enabled: false, createdAt: 0, nextRunAt: now - 1 },
  ]);
  const ran = [];
  const engine = new SchedulerEngine({ store, onRun: (job) => { ran.push(job.id); }, now: () => now });

  const count = await engine.sweep();
  assert.equal(count, 1);
  assert.ok(await settle(() => store.listSchedules().find((j) => j.id === 'a').lastStatus === 'ok'));
  assert.deepEqual(ran, ['a']);
  const a = store.listSchedules().find((j) => j.id === 'a');
  assert.equal(a.lastStatus, 'ok');
  assert.equal(a.nextRunAt, now + 600_000);
  assert.equal(a.lastRunAt, now);
});

test('failing job is marked error but next run still scheduled', async () => {
  const now = 5_000_000;
  const store = fakeStore([
    { id: 'x', name: 'X', prompt: 'p', projectPath: '.', model: '', intervalMinutes: 5, enabled: true, createdAt: 0, nextRunAt: now - 10 },
  ]);
  const engine = new SchedulerEngine({
    store,
    onRun: async () => {
      throw new Error('model offline');
    },
    now: () => now,
  });
  await engine.sweep();
  assert.ok(await settle(() => store.listSchedules().find((j) => j.id === 'x').lastStatus === 'error'));
  const x = store.listSchedules().find((j) => j.id === 'x');
  assert.equal(x.lastStatus, 'error');
  assert.equal(x.nextRunAt, now + 5 * 60_000);
});

test('runNow executes immediately and updates status', async () => {
  const store = fakeStore([
    { id: 'r', name: 'R', prompt: 'p', projectPath: '.', model: '', intervalMinutes: 15, enabled: true, createdAt: 0, nextRunAt: 999 },
  ]);
  let calls = 0;
  const engine = new SchedulerEngine({
    store,
    onRun: () => {
      calls++;
    },
    now: () => 4242,
  });
  const job = await engine.runNow('r');
  assert.equal(calls, 1);
  assert.equal(job.lastStatus, 'ok');
  assert.equal(job.nextRunAt, 4242 + 15 * 60_000);
  assert.equal(await engine.runNow('missing'), null);
});
