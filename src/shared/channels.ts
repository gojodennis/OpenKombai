// IPC channel names. The preload bridge exposes one invoke/on pair over these;
// every invoke payload is (channel, method, params).
export const IPC = {
  agentStream: 'okb:agent-stream',
  projects: 'okb:projects',
  threads: 'okb:threads',
  chat: 'okb:chat',
  models: 'okb:models',
  design: 'okb:design',
  browser: 'okb:browser',
  schedule: 'okb:schedule',
  index: 'okb:index',
  git: 'okb:git',
  mcp: 'okb:mcp',
  prefs: 'okb:prefs',
  app: 'okb:app',
  window: 'okb:window',
  report: 'okb:report',
  resources: 'okb:resources',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
