// MCP tool catalog exposed by the OpenKombai stdio bridge (and mirrored in the UI).
export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'openkombai_chat_start',
    description:
      'Start a new OpenKombai agent chat in the desktop app. The agent works inside the project folder with file and shell tools. Returns a threadId and runId.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The task or question for the agent.' },
        projectPath: { type: 'string', description: 'Absolute project folder path. Defaults to the last opened project.' },
        modelKey: { type: 'string', description: 'Model key like "ollama::qwen2.5-coder:7b" or "cli::claude". Defaults to the app default model.' },
        title: { type: 'string', description: 'Optional chat title.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'openkombai_chat_status',
    description:
      'Check an OpenKombai chat run. Optionally waits up to waitSeconds for it to finish and returns the final assistant answer.',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: { type: 'string', description: 'Thread id returned by openkombai_chat_start.' },
        waitSeconds: { type: 'number', description: 'How long to wait for completion (0-120, default 25).' },
      },
      required: ['threadId'],
      additionalProperties: false,
    },
  },
  {
    name: 'openkombai_list_projects',
    description: 'List recently opened OpenKombai projects.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'openkombai_search_threads',
    description: 'Search OpenKombai chat threads across all projects by title or message content.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Search text. Empty returns recent threads.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'openkombai_export_thread',
    description: 'Export an OpenKombai chat thread to Markdown or JSON on disk and return the file path.',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: { type: 'string', description: 'Thread id to export.' },
        format: { type: 'string', enum: ['md', 'json'], description: 'Export format (default md).' },
      },
      required: ['threadId'],
      additionalProperties: false,
    },
  },
];
