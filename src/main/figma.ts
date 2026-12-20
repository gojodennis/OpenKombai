// Figma REST import: fetches a file, extracts frames, palette and fonts,
// and renders a bounded outline the design generator can consume.
import type { FigmaFrame, FigmaImportResult } from '../shared/types';

interface FigmaNode {
  id?: string;
  name?: string;
  type?: string;
  characters?: string;
  children?: FigmaNode[];
  fills?: { type?: string; visible?: boolean; opacity?: number; color?: { r: number; g: number; b: number; a?: number } }[];
  style?: { fontFamily?: string; fontSize?: number };
  absoluteBoundingBox?: { width?: number; height?: number };
}

function extractFileKey(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Enter a Figma file URL or file key.');
  const urlMatch = /figma\.com\/(?:design|file|board|proto)\/([A-Za-z0-9]+)/.exec(trimmed);
  if (urlMatch) return urlMatch[1];
  if (/^[A-Za-z0-9]{10,}$/.test(trimmed)) return trimmed;
  throw new Error('Could not read a file key from that Figma URL. Expected https://www.figma.com/design/<key>/…');
}

function componentToHex(v: number): string {
  const n = Math.max(0, Math.min(255, Math.round(v * 255)));
  return n.toString(16).padStart(2, '0');
}

function colorHex(c: { r: number; g: number; b: number }): string {
  return `#${componentToHex(c.r)}${componentToHex(c.g)}${componentToHex(c.b)}`;
}

function describeNode(node: FigmaNode): string {
  const box = node.absoluteBoundingBox;
  const dims = box ? ` ${Math.round(box.width || 0)}x${Math.round(box.height || 0)}` : '';
  const parts: string[] = [`${node.type || 'NODE'} "${node.name || 'unnamed'}"${dims}`];
  const fill = (node.fills || []).find((f) => f.type === 'SOLID' && f.visible !== false && f.color);
  if (fill?.color) parts.push(`fill=${colorHex(fill.color)}`);
  if (node.style?.fontFamily) parts.push(`font=${node.style.fontFamily}${node.style.fontSize ? `/${Math.round(node.style.fontSize)}px` : ''}`);
  if (node.type === 'TEXT' && node.characters) parts.push(`text="${node.characters.replace(/\s+/g, ' ').slice(0, 120)}"`);
  return parts.join(' ');
}

function outlineNode(node: FigmaNode, depth: number, maxDepth: number, lines: string[], counter: { n: number }): void {
  if (counter.n >= 220) return;
  counter.n++;
  lines.push(`${'  '.repeat(depth)}- ${describeNode(node)}`);
  if (depth >= maxDepth || !node.children) return;
  for (const child of node.children) outlineNode(child, depth + 1, maxDepth, lines, counter);
}

function collectStyle(node: FigmaNode, palette: Set<string>, fonts: Set<string>): void {
  for (const fill of node.fills || []) {
    if (fill.type === 'SOLID' && fill.visible !== false && fill.color) palette.add(colorHex(fill.color));
  }
  if (node.style?.fontFamily) fonts.add(node.style.fontFamily);
  for (const child of node.children || []) collectStyle(child, palette, fonts);
}

function collectFrames(node: FigmaNode, frames: FigmaFrame[], canopies: boolean): void {
  if (frames.length >= 12) return;
  if (node.type === 'CANVAS') {
    for (const child of node.children || []) collectFrames(child, frames, true);
    return;
  }
  if (canopies && node.type === 'FRAME' && node.id) {
    const box = node.absoluteBoundingBox;
    const lines: string[] = [];
    outlineNode(node, 0, 4, lines, { n: 0 });
    frames.push({
      id: node.id,
      name: node.name || 'Frame',
      width: Math.round(box?.width || 0),
      height: Math.round(box?.height || 0),
      outline: lines.join('\n'),
    });
    return;
  }
  for (const child of node.children || []) collectFrames(child, frames, canopies);
}

export async function importFigmaFile(
  urlOrKey: string,
  token: string,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): Promise<FigmaImportResult> {
  if (!token || !token.trim()) {
    throw new Error('A Figma personal access token is required. Add it in Design → Figma import (stored locally only).');
  }
  const fileKey = extractFileKey(urlOrKey);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetchImpl(`https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}?geometry=paths`, {
      headers: { 'X-Figma-Token': token.trim() },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      if (res.status === 403 || res.status === 401) throw new Error('Figma rejected the token (HTTP ' + res.status + '). Check the token scopes and expiry.');
      if (res.status === 404) throw new Error(`Figma file not found (${fileKey}).`);
      throw new Error(`Figma API error: HTTP ${res.status}`);
    }
    const json = (await res.json()) as { name?: string; document?: FigmaNode };
    const doc = json.document;
    if (!doc) throw new Error('Figma response had no document.');
    const palette = new Set<string>();
    const fonts = new Set<string>();
    collectStyle(doc, palette, fonts);
    const frames: FigmaFrame[] = [];
    for (const canvas of doc.children || []) collectFrames(canvas, frames, true);
    return {
      fileKey,
      name: json.name || fileKey,
      palette: [...palette].slice(0, 24),
      fonts: [...fonts].slice(0, 12),
      frames,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error('Figma request timed out after 20s.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const figmaInternals = { extractFileKey, colorHex, outlineNode };
