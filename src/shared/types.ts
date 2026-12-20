// Shared domain types for OpenKombai (main process, workers, preload, renderer).

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: string;
  ok?: boolean;
  durationMs?: number;
}

export interface Attachment {
  kind: 'image' | 'page' | 'file';
  label: string;
  /** For images: path relative to the assets dir (served over okb://asset/<rel>). */
  path?: string;
  /** For page/file context: the text handed to the model. */
  text?: string;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
  model?: string;
  tools?: ToolCallRecord[];
  attachments?: Attachment[];
  error?: string;
  stopped?: boolean;
}

export interface Thread {
  id: string;
  title: string;
  projectPath: string;
  model: string;
  createdAt: number;
  updatedAt: number;
  scheduleId?: string;
  messages: ChatMessage[];
}

export interface ThreadSummary {
  id: string;
  title: string;
  projectPath: string;
  model: string;
  createdAt: number;
  updatedAt: number;
  scheduleId?: string;
  messageCount: number;
  preview: string;
}

export interface ProjectInfo {
  path: string;
  name: string;
  lastOpenedAt: number;
}

export interface SkillInfo {
  name: string;
  content: string;
}

export interface ProjectContext {
  path: string;
  name: string;
  rules: string;
  memory: string;
  skills: SkillInfo[];
  hasGit: boolean;
  techStack: string[];
}

export type ProviderKind = 'ollama' | 'openai' | 'anthropic';

export interface ProviderConfig {
  id: string;
  kind: ProviderKind;
  name: string;
  baseUrl: string;
  apiKey?: string;
  models: string[];
  visionModels?: string[];
}

export interface ModelInfo {
  /** `${providerId}::${model}` — model names may contain ':', so the first '::' is the split point. */
  key: string;
  providerId: string;
  providerName: string;
  model: string;
  vision: boolean;
  local: boolean;
  source: ProviderKind | 'cli';
  sizeBytes?: number;
}

export interface ExternalAgentInfo {
  id: 'claude' | 'codex';
  name: string;
  found: boolean;
  path?: string;
  version?: string;
}

export interface ModelCatalog {
  models: ModelInfo[];
  externalAgents: ExternalAgentInfo[];
  ollama: { baseUrl: string; reachable: boolean; error?: string };
}

/** Resolved runtime routing info handed to the worker or one-shot helpers. */
export interface ModelRuntime {
  providerId: string;
  kind: ProviderKind | 'cli';
  model: string;
  baseUrl: string;
  apiKey?: string;
}

export interface DesignSystem {
  id: string;
  name: string;
  colors: string[];
  fonts: string[];
  radius: number;
  notes?: string;
  updatedAt: number;
}

export interface DesignScreen {
  id: string;
  name: string;
  mode: 'ui' | 'wireframe' | 'figma';
  prompt: string;
  html: string;
  createdAt: number;
  designSystemId?: string;
  figma?: unknown;
}

export interface CanvasState {
  screens: DesignScreen[];
  activeScreenId?: string;
}

export interface ScheduleJob {
  id: string;
  name: string;
  prompt: string;
  projectPath: string;
  model: string;
  intervalMinutes: number;
  enabled: boolean;
  createdAt: number;
  nextRunAt?: number;
  lastRunAt?: number;
  lastStatus?: 'ok' | 'error' | 'running';
  lastThreadId?: string;
}

export interface AuditIssue {
  severity: 'error' | 'warn' | 'info';
  rule: string;
  category: 'accessibility' | 'seo' | 'performance';
  message: string;
}

export interface AuditResult {
  score: number;
  issues: AuditIssue[];
  counts: { error: number; warn: number; info: number };
  categories: { accessibility: number; seo: number; performance: number };
  title?: string;
}

export interface ComponentInfo {
  name: string;
  file: string;
  line: number;
  kind: 'function' | 'const' | 'class' | 'default';
}

export interface ContextGraph {
  generatedAt: number;
  root: string;
  filesScanned: number;
  techStack: string[];
  components: ComponentInfo[];
  edges: { from: string; to: string }[];
}

export interface InspectionPayload {
  url: string;
  title: string;
  html: string;
  text: string;
  react?: { detected: boolean; components?: string[]; fiberCount?: number };
  capturedAt: number;
  source?: string;
}

export interface InboxEntry extends InspectionPayload {
  id: string;
  receivedAt: number;
}

export interface InboxStatus {
  enabled: boolean;
  listening: boolean;
  port: number;
  error?: string;
  count: number;
}

export interface McpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  enabled: boolean;
}

export interface McpServerStatus {
  id: string;
  name: string;
  command: string;
  connected: boolean;
  tools: string[];
  error?: string;
}

export interface AppPrefs {
  defaultModel: string;
  designModel: string;
  ollamaBaseUrl: string;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  figmaToken?: string;
  exportDir?: string;
  autoApproveTools: boolean;
  recentProjects: ProjectInfo[];
  lastProjectPath?: string;
  extensionInboxPort: number;
  extensionInboxEnabled?: boolean;
  controlPort?: number;
  tabsState?: unknown;
}

export interface McpInfo {
  stdioEntry: string;
  command: string;
  tools: { name: string; description: string }[];
  clients: { name: string; config: string }[];
  inboxPort: number;
}

export interface GitWorktree {
  path: string;
  head?: string;
  branch?: string;
  bare?: boolean;
}

export interface GitStatus {
  isRepo: boolean;
  branch?: string;
  dirty: string[];
  error?: string;
}

export interface FigmaFrame {
  id: string;
  name: string;
  width: number;
  height: number;
  outline: string;
}

export interface FigmaImportResult {
  fileKey: string;
  name: string;
  palette: string[];
  fonts: string[];
  frames: FigmaFrame[];
}

export interface AppInfo {
  name: string;
  version: string;
  dataDir: string;
  exportsDir: string;
  workspaceDir: string;
  platform: string;
  electron: string;
  node: string;
  chrome: string;
  extensionDir: string;
  rendererDir: string;
}

export interface ResourceStats {
  processRssMb: number;
  systemFreeMb: number;
  systemTotalMb: number;
  activeRuns: number;
  uptimeSec: number;
}

/** Streamed over the okb:agent-stream channel (main -> renderer). */
export interface StreamEvent {
  threadId?: string;
  runId?: string;
  type:
    | 'run_started'
    | 'step'
    | 'delta'
    | 'tool_call'
    | 'tool_result'
    | 'file_changed'
    | 'done'
    | 'error'
    | 'stopped'
    | 'thread_updated'
    | 'schedule_updated'
    | 'inbox_updated'
    | 'deep_link'
    | string;
  text?: string;
  step?: number;
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
  ok?: boolean;
  output?: string;
  durationMs?: number;
  message?: string;
  path?: string;
  op?: string;
  url?: string;
  [k: string]: unknown;
}
