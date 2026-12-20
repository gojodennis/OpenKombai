// Thread export — Markdown and JSON. Fills a gap in the commercial app,
// which only exports design assets, never conversations.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Thread } from '../shared/types';
import type { Store } from './store';

function fenceFor(text: string): string {
  let ticks = '```';
  while (text.includes(ticks)) ticks += '`';
  return ticks;
}

export function threadToMarkdown(thread: Thread): string {
  const lines: string[] = [];
  lines.push(`# ${thread.title}`);
  lines.push('');
  lines.push(`- **Thread:** ${thread.id}`);
  lines.push(`- **Project:** ${thread.projectPath}`);
  lines.push(`- **Model:** ${thread.model || '(none)'}`);
  lines.push(`- **Created:** ${new Date(thread.createdAt).toISOString()}`);
  lines.push(`- **Updated:** ${new Date(thread.updatedAt).toISOString()}`);
  if (thread.scheduleId) lines.push(`- **Schedule:** ${thread.scheduleId}`);
  lines.push('');
  lines.push('---');
  lines.push('');

  for (const msg of thread.messages) {
    const who = msg.role === 'user' ? 'User' : msg.role === 'assistant' ? 'Assistant' : 'System';
    lines.push(`## ${who}`);
    lines.push('');
    if (msg.model) lines.push(`*model: ${msg.model}*`);
    lines.push('');
    if (msg.attachments && msg.attachments.length) {
      for (const a of msg.attachments) {
        if (a.kind === 'image') {
          lines.push(`![${a.label}](${a.path || ''})`);
        } else {
          const body = a.text || '';
          const fence = fenceFor(body);
          lines.push(`**Attached ${a.kind}: ${a.label}**`);
          lines.push('');
          lines.push(fence);
          lines.push(body.slice(0, 8000));
          lines.push(fence);
        }
        lines.push('');
      }
    }
    if (msg.content) {
      lines.push(msg.content);
      lines.push('');
    }
    if (msg.tools && msg.tools.length) {
      for (const t of msg.tools) {
        lines.push(`<details><summary>🔧 ${t.name} ${t.ok === false ? '(failed)' : t.ok ? '(ok)' : ''}</summary>`);
        lines.push('');
        lines.push('```json');
        lines.push(JSON.stringify(t.args ?? {}, null, 2));
        lines.push('```');
        if (t.result) {
          const fence = fenceFor(t.result);
          lines.push('');
          lines.push(fence);
          lines.push(t.result.slice(0, 4000));
          lines.push(fence);
        }
        lines.push('');
        lines.push('</details>');
        lines.push('');
      }
    }
    if (msg.error) {
      lines.push(`> **Error:** ${msg.error}`);
      lines.push('');
    }
    if (msg.stopped) {
      lines.push('> *Stopped by user.*');
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }
  return lines.join('\n');
}

export function threadToJson(thread: Thread): string {
  return JSON.stringify(thread, null, 2);
}

export interface ExportResult {
  path: string;
  filename: string;
  format: 'md' | 'json';
  content: string;
}

export function exportThread(store: Store, threadId: string, format: 'md' | 'json' = 'md'): ExportResult {
  const thread = store.getThread(threadId);
  if (!thread) throw new Error(`Thread not found: ${threadId}`);
  const content = format === 'json' ? threadToJson(thread) : threadToMarkdown(thread);
  const file = store.exportPath(thread.title || 'thread', format);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
  return { path: file, filename: path.basename(file), format, content };
}
