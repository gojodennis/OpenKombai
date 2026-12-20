// Git helpers: status, branches, worktrees, and push + PR via gh CLI.
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { GitStatus, GitWorktree } from '../shared/types';

interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

function run(cmd: string, args: string[], cwd: string, timeoutMs = 30_000): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const e = err as (NodeJS.ErrnoException & { code?: number | string }) | null;
        let code = 0;
        if (e) code = typeof e.code === 'number' ? e.code : 1;
        resolve({ code, stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
  });
}

async function git(cwd: string, args: string[], timeoutMs = 30_000): Promise<ExecResult> {
  return run('git', args, cwd, timeoutMs);
}

function describeFailure(res: ExecResult): string {
  return (res.stderr || res.stdout).trim().slice(0, 1200) || `exited with code ${res.code}`;
}

export function isGitDir(projectPath: string): boolean {
  return fs.existsSync(path.join(projectPath, '.git'));
}

export async function gitStatus(projectPath: string): Promise<GitStatus> {
  if (!fs.existsSync(projectPath)) return { isRepo: false, dirty: [], error: 'Project folder does not exist' };
  const inside = await git(projectPath, ['rev-parse', '--is-inside-work-tree']);
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') {
    return { isRepo: false, dirty: [], error: inside.code !== 0 ? undefined : 'Not a git repository' };
  }
  const branchRes = await git(projectPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const statusRes = await git(projectPath, ['status', '--porcelain']);
  const dirty = statusRes.stdout
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean)
    .slice(0, 500);
  return {
    isRepo: true,
    branch: branchRes.code === 0 ? branchRes.stdout.trim() : undefined,
    dirty,
  };
}

export async function listBranches(projectPath: string): Promise<string[]> {
  const res = await git(projectPath, ['branch', '--format=%(refname:short)']);
  if (res.code !== 0) return [];
  return res.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

export function parseWorktreeList(output: string): GitWorktree[] {
  const trees: GitWorktree[] = [];
  let current: GitWorktree | null = null;
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      if (current) trees.push(current);
      current = null;
      continue;
    }
    if (line.startsWith('worktree ')) {
      if (current) trees.push(current);
      current = { path: line.slice('worktree '.length) };
    } else if (current) {
      if (line.startsWith('HEAD ')) current.head = line.slice(5);
      else if (line.startsWith('branch ')) current.branch = line.slice(7).replace(/^refs\/heads\//, '');
      else if (line === 'bare') current.bare = true;
    }
  }
  if (current) trees.push(current);
  return trees;
}

export async function listWorktrees(projectPath: string): Promise<GitWorktree[]> {
  if (!isGitDir(projectPath)) return [];
  const res = await git(projectPath, ['worktree', 'list', '--porcelain']);
  if (res.code !== 0) return [];
  return parseWorktreeList(res.stdout);
}

function sanitizeBranch(branch: string): string {
  return branch.trim().replace(/[^a-zA-Z0-9._/-]+/g, '-').replace(/^-+|-+$/g, '');
}

export async function addWorktree(
  projectPath: string,
  branchInput: string,
  createBranch: boolean,
): Promise<{ path: string; branch: string }> {
  const branch = sanitizeBranch(branchInput);
  if (!branch) throw new Error('A branch name is required.');
  if (!isGitDir(projectPath)) throw new Error('Project is not a git repository.');
  const root = path.resolve(projectPath);
  const dirName = `${path.basename(root)}--wt-${branch.replace(/[\\/]+/g, '-')}`;
  const target = path.join(path.dirname(root), dirName);
  if (fs.existsSync(target)) throw new Error(`Worktree folder already exists: ${target}`);
  const branches = await listBranches(root);
  let args: string[];
  if (branches.includes(branch)) {
    args = ['worktree', 'add', target, branch];
  } else if (createBranch) {
    args = ['worktree', 'add', '-b', branch, target];
  } else {
    throw new Error(`Branch "${branch}" does not exist. Enable "create new branch" to create it.`);
  }
  const res = await git(root, args, 60_000);
  if (res.code !== 0) throw new Error(`git worktree add failed: ${describeFailure(res)}`);
  return { path: target, branch };
}

export async function removeWorktree(projectPath: string, worktreePath: string): Promise<void> {
  if (!isGitDir(projectPath)) throw new Error('Project is not a git repository.');
  const trees = await listWorktrees(projectPath);
  const resolved = path.resolve(worktreePath);
  if (!trees.some((t) => path.resolve(t.path) === resolved)) {
    throw new Error('That path is not a registered worktree of this repository.');
  }
  if (path.resolve(trees[0]?.path || '') === resolved) {
    throw new Error('Refusing to remove the main worktree.');
  }
  const res = await git(projectPath, ['worktree', 'remove', resolved], 60_000);
  if (res.code !== 0) throw new Error(`git worktree remove failed: ${describeFailure(res)}`);
}

export async function pushAndCreatePr(
  projectPath: string,
  input: { title: string; body?: string; base?: string },
): Promise<{ url: string; output: string }> {
  const status = await gitStatus(projectPath);
  if (!status.isRepo) throw new Error('Project is not a git repository.');
  if (!status.branch) throw new Error('Could not determine the current branch (detached HEAD?).');
  if (status.branch === 'main' || status.branch === 'master') {
    throw new Error(`Create a feature branch or worktree first — PRs cannot be opened from "${status.branch}".`);
  }
  const title = (input.title || '').trim();
  if (!title) throw new Error('PR title is required.');

  const push = await git(projectPath, ['push', '-u', 'origin', status.branch], 120_000);
  if (push.code !== 0) throw new Error(`git push failed: ${describeFailure(push)}`);

  const ghArgs = ['pr', 'create', '--title', title, '--body', input.body || '', '--base', input.base || 'main'];
  const pr = await run('gh', ghArgs, projectPath, 60_000);
  if (pr.code !== 0) throw new Error(`gh pr create failed: ${describeFailure(pr)}`);
  const output = (pr.stdout || '').trim();
  const urlMatch = /https?:\/\/\S+/.exec(output);
  return { url: urlMatch ? urlMatch[0] : output.split(/\r?\n/).pop() || '', output };
}
