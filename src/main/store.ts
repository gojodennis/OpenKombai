// Local JSON store rooted at ~/.openkombai (or OPENKOMBAI_HOME).
// No Electron imports so it is directly unit-testable.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type {
  AppPrefs,
  CanvasState,
  ChatMessage,
  ContextGraph,
  DesignSystem,
  ProjectContext,
  ProjectInfo,
  ScheduleJob,
  SkillInfo,
  Thread,
  ThreadSummary,
} from '../shared/types';
import { detectTechStack } from '../shared/tech';

export const DEFAULT_PREFS: AppPrefs = {
  defaultModel: '',
  designModel: '',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  providers: [],
  mcpServers: [],
  autoApproveTools: true,
  recentProjects: [],
  extensionInboxPort: 18925,
  extensionInboxEnabled: true,
  controlPort: 18920,
};

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function safeTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'untitled'
  );
}

export function defaultDataRoot(): string {
  return process.env.OPENKOMBAI_HOME || path.join(os.homedir(), '.openkombai');
}

export class Store {
  readonly root: string;
  readonly dataDir: string;
  readonly threadsDir: string;
  readonly assetsDir: string;
  readonly designDir: string;
  readonly exportsDir: string;
  readonly workspaceDir: string;

  constructor(rootDir?: string) {
    this.root = rootDir || defaultDataRoot();
    this.dataDir = path.join(this.root, 'data');
    this.threadsDir = path.join(this.dataDir, 'threads');
    this.assetsDir = path.join(this.dataDir, 'assets');
    this.designDir = path.join(this.dataDir, 'design');
    this.exportsDir = path.join(this.root, 'exports');
    this.workspaceDir = path.join(this.root, 'workspace');
    for (const d of [this.root, this.dataDir, this.threadsDir, this.assetsDir, this.designDir, this.exportsDir, this.workspaceDir]) {
      fs.mkdirSync(d, { recursive: true });
    }
  }

  // ---------- low-level JSON helpers ----------
  private readJson<T>(file: string, fallback: T): T {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(file: string, value: unknown): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }

  // ---------- prefs ----------
  getPrefs(): AppPrefs {
    const stored = this.readJson<Partial<AppPrefs>>(path.join(this.root, 'prefs.json'), {});
    const prefs: AppPrefs = { ...DEFAULT_PREFS, ...stored };
    if (!Array.isArray(prefs.providers)) prefs.providers = [];
    if (!Array.isArray(prefs.recentProjects)) prefs.recentProjects = [];
    if (!Array.isArray(prefs.mcpServers)) prefs.mcpServers = [];
    return prefs;
  }

  updatePrefs(patch: Partial<AppPrefs>): AppPrefs {
    const current = this.getPrefs();
    const next: AppPrefs = { ...current, ...patch };
    this.writeJson(path.join(this.root, 'prefs.json'), next);
    return next;
  }

  touchRecentProject(projectPath: string): ProjectInfo[] {
    const prefs = this.getPrefs();
    const resolved = path.resolve(projectPath);
    const info: ProjectInfo = { path: resolved, name: path.basename(resolved) || resolved, lastOpenedAt: Date.now() };
    const rest = prefs.recentProjects.filter((p) => p.path !== resolved);
    const recentProjects = [info, ...rest].slice(0, 20);
    this.updatePrefs({ recentProjects, lastProjectPath: resolved });
    return recentProjects;
  }

  ensureWorkspace(): string {
    fs.mkdirSync(this.workspaceDir, { recursive: true });
    return this.workspaceDir;
  }

  // ---------- threads ----------
  private threadFile(id: string): string {
    return path.join(this.threadsDir, `${id}.json`);
  }

  createThread(init: { projectPath: string; title?: string; model?: string; scheduleId?: string }): Thread {
    const now = Date.now();
    const thread: Thread = {
      id: newId('thr'),
      title: init.title || 'New Chat',
      projectPath: init.projectPath,
      model: init.model || '',
      createdAt: now,
      updatedAt: now,
      scheduleId: init.scheduleId,
      messages: [],
    };
    this.saveThread(thread);
    return thread;
  }

  saveThread(thread: Thread): Thread {
    thread.updatedAt = Date.now();
    this.writeJson(this.threadFile(thread.id), thread);
    return thread;
  }

  getThread(id: string): Thread | null {
    if (!/^[a-zA-Z0-9_]+$/.test(id)) return null;
    return this.readJson<Thread | null>(this.threadFile(id), null);
  }

  appendMessage(threadId: string, message: ChatMessage): Thread | null {
    const thread = this.getThread(threadId);
    if (!thread) return null;
    thread.messages.push(message);
    return this.saveThread(thread);
  }

  listThreads(): ThreadSummary[] {
    const out: ThreadSummary[] = [];
    let files: string[] = [];
    try {
      files = fs.readdirSync(this.threadsDir).filter((f) => f.endsWith('.json'));
    } catch {
      return out;
    }
    for (const f of files) {
      const t = this.readJson<Thread | null>(path.join(this.threadsDir, f), null);
      if (!t || !t.id) continue;
      const firstUser = t.messages.find((m) => m.role === 'user');
      const firstAssistant = t.messages.find((m) => m.role === 'assistant');
      out.push({
        id: t.id,
        title: t.title,
        projectPath: t.projectPath,
        model: t.model,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        scheduleId: t.scheduleId,
        messageCount: t.messages.length,
        preview: (firstUser?.content || firstAssistant?.content || '').replace(/\s+/g, ' ').slice(0, 140),
      });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  searchThreads(query: string): ThreadSummary[] {
    const q = query.trim().toLowerCase();
    const all = this.listThreads();
    if (!q) return all;
    const matched: ThreadSummary[] = [];
    for (const s of all) {
      if (s.title.toLowerCase().includes(q) || s.preview.toLowerCase().includes(q)) {
        matched.push(s);
        continue;
      }
      const t = this.getThread(s.id);
      if (t && t.messages.some((m) => m.content.toLowerCase().includes(q))) matched.push(s);
    }
    return matched;
  }

  deleteThread(id: string): boolean {
    try {
      fs.rmSync(this.threadFile(id), { force: true });
      fs.rmSync(path.join(this.assetsDir, id), { recursive: true, force: true });
      return true;
    } catch {
      return false;
    }
  }

  // ---------- assets ----------
  saveDataUrlAsset(threadId: string, dataUrl: string): { relPath: string; mime: string } {
    const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
    if (!m) throw new Error('Unsupported image payload (expected a base64 data URL)');
    const mime = m[1];
    const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg';
    const dir = path.join(this.assetsDir, threadId);
    fs.mkdirSync(dir, { recursive: true });
    const name = `${crypto.randomBytes(6).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(m[2], 'base64'));
    return { relPath: `${threadId}/${name}`, mime };
  }

  assetAbsPath(relPath: string): string | null {
    const abs = path.resolve(this.assetsDir, relPath);
    if (abs !== this.assetsDir && !abs.startsWith(this.assetsDir + path.sep)) return null;
    return abs;
  }

  readAssetBase64(relPath: string): { data: string; mime: string } | null {
    const abs = this.assetAbsPath(relPath);
    if (!abs) return null;
    try {
      const buf = fs.readFileSync(abs);
      const ext = path.extname(abs).toLowerCase().slice(1);
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
      return { data: buf.toString('base64'), mime };
    } catch {
      return null;
    }
  }

  // ---------- design ----------
  getDesignSystems(): DesignSystem[] {
    const file = path.join(this.designDir, 'systems.json');
    let systems = this.readJson<DesignSystem[]>(file, []);
    if (!systems.length) {
      systems = [
        {
          id: 'sys_neutral',
          name: 'Neutral',
          colors: ['#0f172a', '#334155', '#6366f1', '#f8fafc', '#22c55e'],
          fonts: ['Inter', 'system-ui'],
          radius: 10,
          notes: 'Clean neutral starter palette.',
          updatedAt: Date.now(),
        },
      ];
      this.writeJson(file, systems);
    }
    return systems;
  }

  saveDesignSystem(partial: Partial<DesignSystem> & { name: string }): DesignSystem {
    const systems = this.getDesignSystems();
    const existing = partial.id ? systems.find((s) => s.id === partial.id) : undefined;
    const next: DesignSystem = {
      id: existing?.id || partial.id || newId('sys'),
      name: partial.name,
      colors: partial.colors ?? existing?.colors ?? ['#0f172a', '#6366f1', '#f8fafc'],
      fonts: partial.fonts ?? existing?.fonts ?? ['Inter', 'system-ui'],
      radius: partial.radius ?? existing?.radius ?? 8,
      notes: partial.notes ?? existing?.notes,
      updatedAt: Date.now(),
    };
    const rest = systems.filter((s) => s.id !== next.id);
    this.writeJson(path.join(this.designDir, 'systems.json'), [...rest, next]);
    return next;
  }

  deleteDesignSystem(id: string): void {
    const rest = this.getDesignSystems().filter((s) => s.id !== id);
    this.writeJson(path.join(this.designDir, 'systems.json'), rest);
  }

  private canvasFile(projectPath: string): string {
    const hash = crypto.createHash('sha1').update(path.resolve(projectPath)).digest('hex').slice(0, 12);
    return path.join(this.designDir, `canvas-${hash}.json`);
  }

  getCanvas(projectPath: string): CanvasState {
    return this.readJson<CanvasState>(this.canvasFile(projectPath), { screens: [] });
  }

  saveCanvas(projectPath: string, canvas: CanvasState): CanvasState {
    this.writeJson(this.canvasFile(projectPath), canvas);
    return canvas;
  }

  // ---------- schedules ----------
  listSchedules(): ScheduleJob[] {
    return this.readJson<ScheduleJob[]>(path.join(this.dataDir, 'schedules.json'), []);
  }

  saveSchedule(job: ScheduleJob): ScheduleJob {
    const rest = this.listSchedules().filter((j) => j.id !== job.id);
    this.writeJson(path.join(this.dataDir, 'schedules.json'), [...rest, job]);
    return job;
  }

  deleteSchedule(id: string): void {
    this.writeJson(
      path.join(this.dataDir, 'schedules.json'),
      this.listSchedules().filter((j) => j.id !== id),
    );
  }

  // ---------- project folder (.openkombai) ----------
  projectMetaDir(projectPath: string): string {
    return path.join(projectPath, '.openkombai');
  }

  private readText(file: string): string {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  }

  getProjectContext(projectPath: string): ProjectContext {
    const resolved = path.resolve(projectPath);
    const meta = this.projectMetaDir(resolved);
    const rules = this.readText(path.join(meta, 'rules.md'));
    const memory = this.readText(path.join(meta, 'memory.md'));
    const skills: SkillInfo[] = [];
    try {
      const dir = path.join(meta, 'skills');
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.md')) continue;
        skills.push({ name: f.replace(/\.md$/i, ''), content: this.readText(path.join(dir, f)) });
      }
    } catch {
      // no skills folder yet
    }
    let techStack: string[] = [];
    try {
      const pkg = JSON.parse(this.readText(path.join(resolved, 'package.json')) || '{}');
      techStack = detectTechStack(pkg.dependencies, pkg.devDependencies);
    } catch {
      techStack = [];
    }
    return {
      path: resolved,
      name: path.basename(resolved) || resolved,
      rules,
      memory,
      skills,
      hasGit: fs.existsSync(path.join(resolved, '.git')),
      techStack,
    };
  }

  writeProjectDoc(projectPath: string, kind: 'rules' | 'memory', content: string): ProjectContext {
    const meta = this.projectMetaDir(projectPath);
    fs.mkdirSync(meta, { recursive: true });
    fs.writeFileSync(path.join(meta, kind === 'rules' ? 'rules.md' : 'memory.md'), content, 'utf8');
    return this.getProjectContext(projectPath);
  }

  saveSkill(projectPath: string, name: string, content: string): ProjectContext {
    const safe = name.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '') || 'skill';
    const dir = path.join(this.projectMetaDir(projectPath), 'skills');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${safe}.md`), content, 'utf8');
    return this.getProjectContext(projectPath);
  }

  deleteSkill(projectPath: string, name: string): ProjectContext {
    const safe = name.replace(/[^a-zA-Z0-9_-]/g, '-');
    fs.rmSync(path.join(this.projectMetaDir(projectPath), 'skills', `${safe}.md`), { force: true });
    return this.getProjectContext(projectPath);
  }

  // ---------- context graph ----------
  readContextGraph(projectPath: string): ContextGraph | null {
    return this.readJson<ContextGraph | null>(path.join(this.projectMetaDir(projectPath), 'context-graph.json'), null);
  }

  writeContextGraph(projectPath: string, graph: ContextGraph): ContextGraph {
    const meta = this.projectMetaDir(projectPath);
    fs.mkdirSync(meta, { recursive: true });
    this.writeJson(path.join(meta, 'context-graph.json'), graph);
    return graph;
  }

  // ---------- exports ----------
  exportPath(title: string, ext: string): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    return path.join(this.exportsDir, `${safeTitle(title)}-${stamp}.${ext}`);
  }
}
