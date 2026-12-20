const test = require('node:test');
const assert = require('node:assert/strict');
const { consumeSse, streamOpenAiCompatible, streamAnthropic, streamOllama } = require('../build/main/providers.js');

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

test('consumeSse splits events and handles data lines across chunks', async () => {
  const events = [];
  const res = sseResponse(['data: {"a":', '1}\n\n', 'event: ping\ndata: {"b":2}\n\n', 'data: [DONE]\n\n']);
  await consumeSse(res, (event, data) => events.push({ event, data }));
  assert.deepEqual(events, [
    { event: null, data: '{"a":1}' },
    { event: 'ping', data: '{"b":2}' },
    { event: null, data: '[DONE]' },
  ]);
});

test('streamOpenAiCompatible streams content and assembles tool calls', async () => {
  let seenUrl = '';
  let seenBody = null;
  const fakeFetch = async (url, init) => {
    seenUrl = url;
    seenBody = JSON.parse(init.body);
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"world"}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"pa"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"th\\":\\"a.ts\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
      'data: [DONE]\n\n',
    ]);
  };
  const deltas = [];
  const runtime = { providerId: 'or', kind: 'openai', model: 'meta/llama', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k' };
  const result = await streamOpenAiCompatible(
    runtime,
    {
      system: 'be helpful',
      messages: [{ role: 'user', content: 'read a.ts' }],
      tools: [{ name: 'read_file', description: 'read', parameters: { type: 'object', properties: {} } }],
      onDelta: (t) => deltas.push(t),
    },
    fakeFetch,
  );
  assert.equal(seenUrl, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(seenBody.model, 'meta/llama');
  assert.equal(seenBody.stream, true);
  assert.equal(seenBody.messages[0].role, 'system');
  assert.equal(seenBody.tools[0].function.name, 'read_file');
  assert.equal(deltas.join(''), 'Hello world');
  assert.equal(result.content, 'Hello world');
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0].name, 'read_file');
  assert.deepEqual(JSON.parse(result.toolCalls[0].arguments), { path: 'a.ts' });
  assert.equal(result.finishReason, 'tool_calls');
});

test('streamAnthropic parses content_block_delta and tool_use blocks', async () => {
  let seenBody = null;
  let seenHeaders = null;
  const fakeFetch = async (_url, init) => {
    seenBody = JSON.parse(init.body);
    seenHeaders = init.headers;
    return sseResponse([
      'event: message_start\ndata: {"type":"message_start","message":{"id":"m"}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi "}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"there"}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"write_file","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"x\\"}"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ]);
  };
  const runtime = { providerId: 'anth', kind: 'anthropic', model: 'claude-x', baseUrl: 'https://api.anthropic.com', apiKey: 'secret' };
  const deltas = [];
  const result = await streamAnthropic(
    runtime,
    {
      system: 'sys',
      messages: [{ role: 'user', content: 'do it' }],
      tools: [{ name: 'write_file', description: 'write', parameters: { type: 'object', properties: {} } }],
      onDelta: (t) => deltas.push(t),
    },
    fakeFetch,
  );
  assert.equal(seenHeaders['x-api-key'], 'secret');
  assert.equal(seenHeaders['anthropic-version'], '2023-06-01');
  assert.equal(seenBody.system, 'sys');
  assert.equal(seenBody.tools[0].name, 'write_file');
  assert.equal(deltas.join(''), 'Hi there');
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0].id, 'toolu_1');
  assert.deepEqual(JSON.parse(result.toolCalls[0].arguments), { path: 'x' });
});

test('streamOllama parses NDJSON chunks with content and tool_calls', async () => {
  const lines = [
    JSON.stringify({ message: { role: 'assistant', content: 'Part A ' }, done: false }),
    JSON.stringify({ message: { role: 'assistant', content: 'Part B' }, done: false }),
    JSON.stringify({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'list_files', arguments: { path: '.' } } }] }, done: true }),
  ];
  const body = lines.join('\n') + '\n';
  const fakeFetch = async (url, init) => {
    assert.match(url, /\/api\/chat$/);
    const parsed = JSON.parse(init.body);
    assert.equal(parsed.stream, true);
    assert.equal(parsed.model, 'qwen2.5-coder:7b');
    return new Response(body, { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
  };
  const runtime = { providerId: 'ollama', kind: 'ollama', model: 'qwen2.5-coder:7b', baseUrl: 'http://127.0.0.1:11434' };
  const deltas = [];
  const result = await streamOllama(
    runtime,
    { system: 'sys', messages: [{ role: 'user', content: 'list' }], onDelta: (t) => deltas.push(t) },
    fakeFetch,
  );
  assert.equal(deltas.join(''), 'Part A Part B');
  assert.equal(result.content, 'Part A Part B');
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0].name, 'list_files');
});
