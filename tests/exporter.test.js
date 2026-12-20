const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { threadToMarkdown, threadToJson, exportThread } = require('../build/main/exporter.js');
const { Store } = require('../build/main/store.js');

function makeStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'okb-exp-'));
  return new Store(dir);
}

test('threadToMarkdown renders messages, tools and attachments', () => {
  const thread = {
    id: 'thr_1',
    title: 'Fix the build',
    projectPath: 'C:/proj',
    model: 'ollama::qwen2.5-coder:7b',
    createdAt: 1700000000000,
    updatedAt: 1700000500000,
    messages: [
      {
        id: 'm1',
        role: 'user',
        content: 'Why does the build fail?',
        createdAt: 1700000000001,
        attachments: [{ kind: 'file', label: 'error.log', text: 'TypeError: x is undefined' }],
      },
      {
        id: 'm2',
        role: 'assistant',
        model: 'ollama::qwen2.5-coder:7b',
        content: 'The file `src/a.ts` imports a missing module.',
        createdAt: 1700000000002,
        tools: [{ id: 't1', name: 'read_file', args: { path: 'src/a.ts' }, ok: true, result: 'export const x = 1;', durationMs: 3 }],
      },
    ],
  };
  const md = threadToMarkdown(thread);
  assert.match(md, /^# Fix the build/);
  assert.match(md, /## User/);
  assert.match(md, /attached file: error\.log/i);
  assert.match(md, /TypeError: x is undefined/);
  assert.match(md, /## Assistant/);
  assert.match(md, /read_file \(ok\)/);
  const parsed = JSON.parse(threadToJson(thread));
  assert.equal(parsed.messages.length, 2);
});

test('exportThread writes md and json files under store exports dir', () => {
  const store = makeStore();
  const thread = store.createThread({ projectPath: store.workspaceDir, title: 'Export me', model: 'x::y' });
  store.appendMessage(thread.id, { id: 'm1', role: 'user', content: 'hello', createdAt: Date.now() });
  const md = exportThread(store, thread.id, 'md');
  assert.ok(fs.existsSync(md.path));
  assert.match(fs.readFileSync(md.path, 'utf8'), /hello/);
  const json = exportThread(store, thread.id, 'json');
  assert.ok(fs.existsSync(json.path));
  assert.equal(JSON.parse(fs.readFileSync(json.path, 'utf8')).id, thread.id);
  assert.throws(() => exportThread(store, 'missing', 'md'), /Thread not found/);
});
