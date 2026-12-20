const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyVision, defaultBaseUrl, discoverOllamaModels, buildCatalog } = require('../build/main/models.js');
const { parseModelKey, resolveModel } = require('../build/main/modelResolve.js');

test('classifyVision recognizes common vision families', () => {
  assert.equal(classifyVision('llava:13b'), true);
  assert.equal(classifyVision('qwen2.5vl:7b'), true);
  assert.equal(classifyVision('llama3.2-vision:latest'), true);
  assert.equal(classifyVision('gemma3:4b'), true);
  assert.equal(classifyVision('qwen2.5-coder:7b'), false);
  assert.equal(classifyVision('my-custom-model', ['clip']), true);
});

test('defaultBaseUrl per provider kind', () => {
  assert.equal(defaultBaseUrl('anthropic'), 'https://api.anthropic.com');
  assert.equal(defaultBaseUrl('openai'), 'https://api.openai.com/v1');
  assert.equal(defaultBaseUrl('ollama'), 'http://127.0.0.1:11434');
});

test('discoverOllamaModels parses /api/tags response', async () => {
  const fakeFetch = async (url) => {
    assert.match(url, /\/api\/tags$/);
    return new Response(
      JSON.stringify({
        models: [
          { name: 'qwen2.5-coder:7b', model: 'qwen2.5-coder:7b', size: 4_000_000_000, details: { family: 'qwen2', parameter_size: '7.6B' } },
          { name: 'llava:13b', model: 'llava:13b', size: 8_000_000_000, details: { family: 'llama' } },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const res = await discoverOllamaModels('http://127.0.0.1:11434', fakeFetch);
  assert.equal(res.ok, true);
  assert.equal(res.models.length, 2);
  const coder = res.models.find((m) => m.key === 'ollama::qwen2.5-coder:7b');
  const llava = res.models.find((m) => m.key === 'ollama::llava:13b');
  assert.ok(coder && llava);
  assert.equal(coder.local, true);
  assert.equal(coder.vision, false);
  assert.equal(llava.vision, true);
  assert.deepEqual(res.models.map((m) => m.model), ['llava:13b', 'qwen2.5-coder:7b']);
});

test('discoverOllamaModels reports unreachable cleanly', async () => {
  const fakeFetch = async () => {
    throw new Error('ECONNREFUSED');
  };
  const res = await discoverOllamaModels('http://127.0.0.1:11434', fakeFetch);
  assert.equal(res.ok, false);
  assert.ok(res.error);
  assert.equal(res.models.length, 0);
});

test('parseModelKey and resolveModel route ollama, cli and custom providers', () => {
  assert.deepEqual(parseModelKey('ollama::qwen2.5-coder:7b'), { providerId: 'ollama', model: 'qwen2.5-coder:7b' });
  assert.equal(parseModelKey('nope'), null);
  assert.equal(parseModelKey('::x'), null);

  const prefs = {
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    providers: [
      { id: 'openrouter', kind: 'openai', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k', models: ['m1'] },
    ],
  };
  const local = resolveModel(prefs, 'ollama::llava:13b');
  assert.equal(local.kind, 'ollama');
  assert.equal(local.baseUrl, 'http://127.0.0.1:11434');

  const cli = resolveModel(prefs, 'cli::claude');
  assert.equal(cli.kind, 'cli');
  assert.equal(resolveModel(prefs, 'cli::other'), null);

  const remote = resolveModel(prefs, 'openrouter::m1');
  assert.equal(remote.kind, 'openai');
  assert.equal(remote.apiKey, 'k');
  assert.equal(remote.baseUrl, 'https://openrouter.ai/api/v1');

  assert.equal(resolveModel(prefs, 'missing::m'), null);
});

test('buildCatalog combines local, cloud and CLI models', async () => {
  const prefs = {
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    providers: [{ id: 'or', kind: 'openai', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k', models: ['meta/llama-3.1-70b'], visionModels: ['qwen2.5-vl'] }],
    mcpServers: [],
  };
  const catalog = await buildCatalog(prefs, { discover: false, detectAgents: false });
  const keys = catalog.models.map((m) => m.key);
  assert.ok(keys.includes('or::meta/llama-3.1-70b'));
  assert.ok(keys.includes('or::qwen2.5-vl'));
  const vision = catalog.models.find((m) => m.key === 'or::qwen2.5-vl');
  assert.equal(vision.vision, true);
  assert.equal(vision.source, 'openai');
  assert.equal(catalog.ollama.reachable, false);
});
