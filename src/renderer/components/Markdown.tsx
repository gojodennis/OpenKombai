// Minimal markdown renderer: fenced code blocks, inline code/bold/italic/links,
// headings and lists. Renders to React elements (no dangerouslySetInnerHTML).
import { Fragment, type ReactNode } from 'react';
import { api } from '../api';

interface Block {
  type: 'code' | 'text';
  lang?: string;
  code?: string;
  text?: string;
}

export function splitFences(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.split(/\r?\n/);
  let buffer: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let lang = '';
  const flushText = () => {
    if (buffer.length) {
      blocks.push({ type: 'text', text: buffer.join('\n') });
      buffer = [];
    }
  };
  for (const line of lines) {
    if (!inCode) {
      const open = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(line.trim());
      if (open) {
        flushText();
        inCode = true;
        lang = open[1] || '';
        codeLines = [];
      } else {
        buffer.push(line);
      }
    } else {
      if (/^```\s*$/.test(line.trim())) {
        blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
        inCode = false;
        codeLines = [];
        lang = '';
      } else {
        codeLines.push(line);
      }
    }
  }
  if (inCode) blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
  flushText();
  return blocks;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*\n]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (token.startsWith('**')) {
      out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      out.push(<code key={key} className="inline-code">{token.slice(1, -1)}</code>);
    } else if (token.startsWith('[')) {
      const lm = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      const url = lm?.[2] || '';
      out.push(
        <a
          key={key}
          href={url}
          className="md-link"
          onClick={(e) => {
            e.preventDefault();
            void api.app.openExternal(url);
          }}
        >
          {lm?.[1] || url}
        </a>,
      );
    } else if (token.startsWith('*')) {
      out.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function TextBlock({ text }: { text: string }) {
  const lines = text.split('\n');
  const nodes: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let listKey = 0;
  const flushParagraph = (k: string) => {
    if (!paragraph.length) return;
    nodes.push(
      <p key={`p-${k}`} className="md-p">
        {renderInline(paragraph.join(' '), `ip-${k}`).map((n, idx) => (
          <Fragment key={idx}>{n}</Fragment>
        ))}
      </p>,
    );
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    nodes.push(
      <ul key={`ul-${listKey++}`} className="md-ul">
        {list.map((item, idx) => (
          <li key={idx}>{renderInline(item, `li-${listKey}-${idx}`).map((n, j) => <Fragment key={j}>{n}</Fragment>)}</li>
        ))}
      </ul>,
    );
    list = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph(`h-${i}`);
      flushList();
      const level = heading[1].length;
      const content = renderInline(heading[2], `h-${i}`).map((n, idx) => <Fragment key={idx}>{n}</Fragment>);
      if (level === 1) nodes.push(<h3 key={`h-${i}`} className="md-h">{content}</h3>);
      else if (level === 2) nodes.push(<h4 key={`h-${i}`} className="md-h">{content}</h4>);
      else nodes.push(<h5 key={`h-${i}`} className="md-h">{content}</h5>);
    } else if (bullet) {
      flushParagraph(`l-${i}`);
      list.push(bullet[1]);
    } else if (!line.trim()) {
      flushParagraph(`b-${i}`);
      flushList();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph('end');
  flushList();
  return <>{nodes}</>;
}

export function Markdown({ text }: { text: string }) {
  const blocks = splitFences(text || '');
  return (
    <div className="md">
      {blocks.map((block, idx) => {
        if (block.type === 'code') {
          return (
            <div key={idx} className="code-block">
              <div className="code-block-head">
                <span>{block.lang || 'text'}</span>
                <button
                  className="link-btn"
                  onClick={() => {
                    void navigator.clipboard.writeText(block.code || '');
                  }}
                >
                  Copy
                </button>
              </div>
              <pre>
                <code>{block.code}</code>
              </pre>
            </div>
          );
        }
        return <TextBlock key={idx} text={block.text || ''} />;
      })}
    </div>
  );
}
