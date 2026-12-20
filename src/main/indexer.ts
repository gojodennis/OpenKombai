// Codebase indexer: walks a project, detects the stack, extracts components
// and builds an import edge graph stored in .openkombai/context-graph.json.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ComponentInfo, ContextGraph } from '../shared/types';
import { detectTechStack } from '../shared/tech';
import { walkProject } from './tools';

const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte']);
const MAX_FILES = 2500;
const MAX_GRAPH_COMPONENTS = 600;
const MAX_EDGES = 4000;

interface ParsedFile {
  rel: string;
  source: string;
  imports: string[];
}

function extractImports(source: string): string[] {
  const specs: string[] = [];
  const re = /(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) specs.push(m[1]);
  return specs;
}

function extractComponents(rel: string, source: string): ComponentInfo[] {
  const found: ComponentInfo[] = [];
  const lines = source.split(/\r?\n/);
  const fileBase = path.basename(rel, path.extname(rel));
  const patterns: { re: RegExp; kind: ComponentInfo['kind'] }[] = [
    { re: /^\s*export\s+default\s+function\s+([A-Za-z_$][\w$]*)/, kind: 'default' },
    { re: /^\s*export\s+async\s+function\s+([A-Z][\w$]*)/, kind: 'function' },
    { re: /^\s*export\s+function\s+([A-Z][\w$]*)/, kind: 'function' },
    { re: /^\s*export\s+(?:const|let)\s+([A-Z][\w$]*)\s*=/, kind: 'const' },
    { re: /^\s*export\s+default\s+class\s+([A-Z][\w$]*)/, kind: 'class' },
    { re: /^\s*export\s+class\s+([A-Z][\w$]*)/, kind: 'class' },
  ];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const p of patterns) {
      const m = p.re.exec(line);
      if (m) {
        const name = m[1];
        if (!found.some((c) => c.name === name && c.line === i + 1)) {
          found.push({ name, file: rel, line: i + 1, kind: p.kind });
        }
        break;
      }
    }
    if (/^\s*export\s+default\s+function\s*\(/.test(line)) {
      found.push({ name: fileBase, file: rel, line: i + 1, kind: 'default' });
    }
  }
  return found;
}

function resolveImport(fromRel: string, spec: string, known: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const fromDir = path.posix.dirname(fromRel);
  const base = path.posix.normalize(path.posix.join(fromDir, spec));
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mjs`,
    `${base}.vue`,
    `${base}.svelte`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
    `${base}/index.jsx`,
  ];
  for (const c of candidates) {
    if (known.has(c)) return c;
  }
  return null;
}

export function buildContextGraph(projectPath: string): ContextGraph {
  const root = path.resolve(projectPath);
  let techStack: string[] = [];
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    techStack = detectTechStack(pkg.dependencies, pkg.devDependencies);
  } catch {
    techStack = [];
  }

  const parsed: ParsedFile[] = [];
  for (const entry of walkProject(root, MAX_FILES)) {
    const ext = path.extname(entry.abs).toLowerCase();
    if (!CODE_EXTS.has(ext)) continue;
    if (entry.size > 500 * 1024) continue;
    let source = '';
    try {
      source = fs.readFileSync(entry.abs, 'utf8');
    } catch {
      continue;
    }
    parsed.push({ rel: entry.rel, source, imports: extractImports(source).filter((s) => s.startsWith('.')) });
  }

  const known = new Set(parsed.map((f) => f.rel));
  const components: ComponentInfo[] = [];
  const edges: { from: string; to: string }[] = [];
  const seenEdges = new Set<string>();

  for (const file of parsed) {
    if (components.length < MAX_GRAPH_COMPONENTS) {
      components.push(...extractComponents(file.rel, file.source));
    }
    for (const spec of file.imports) {
      const target = resolveImport(file.rel, spec, known);
      if (!target) continue;
      const key = `${file.rel}->${target}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      if (edges.length < MAX_EDGES) edges.push({ from: file.rel, to: target });
    }
  }

  return {
    generatedAt: Date.now(),
    root,
    filesScanned: parsed.length,
    techStack,
    components: components.slice(0, MAX_GRAPH_COMPONENTS),
    edges,
  };
}
