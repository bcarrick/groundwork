// Minimal markdown for Gemini's replies in the AI dialog: paragraphs, headings, bullet and numbered lists
// (nested by indent), **bold**, *italic*, `code`. Builds React elements only (never raw HTML), so model output
// can't inject markup.
import type { ReactNode } from 'react';

type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'list'; ordered: boolean; items: { text: string; children: Block[] }[] };

const LIST_RE = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;

/** Inline: **bold** / __bold__, *italic* / _italic_, `code`. Unmatched markers stay as plain text. */
export function renderInline(text: string, keyBase = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*|__)(.+?)\1|`([^`]+)`|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])|(?<![\w_])_(?!\s)([^_\n]+?)_(?![\w_])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyBase}-${n++}`;
    if (m[2] !== undefined) out.push(<strong key={key}>{renderInline(m[2], key)}</strong>);
    else if (m[3] !== undefined) out.push(<code key={key}>{m[3]}</code>);
    else out.push(<em key={key}>{renderInline((m[4] ?? m[5])!, key)}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const indentOf = (s: string) => s.replace(/\t/g, '  ').length;

function parseList(lines: string[], start: number, baseIndent: number): [Block, number] {
  const first = LIST_RE.exec(lines[start])!;
  const ordered = /\d/.test(first[2]);
  const items: { text: string; children: Block[] }[] = [];
  let i = start;
  while (i < lines.length) {
    const m = LIST_RE.exec(lines[i]);
    if (!m) {
      // A wrapped continuation line belongs to the current item.
      if (lines[i].trim() && indentOf(lines[i].match(/^\s*/)![0]) > baseIndent && items.length) {
        items[items.length - 1].text += ' ' + lines[i].trim();
        i++;
        continue;
      }
      break;
    }
    const ind = indentOf(m[1]);
    if (ind < baseIndent) break;
    if (ind > baseIndent && items.length) {
      const [child, next] = parseList(lines, i, ind);
      items[items.length - 1].children.push(child);
      i = next;
      continue;
    }
    items.push({ text: m[3], children: [] });
    i++;
  }
  return [{ kind: 'list', ordered, items }, i];
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', text: para.join('\n') });
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    const h = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: 'h', level: h[1].length, text: h[2].replace(/\s*#+\s*$/, '') });
      i++;
      continue;
    }
    const li = LIST_RE.exec(line);
    if (li) {
      flush();
      const [list, next] = parseList(lines, i, indentOf(li[1]));
      blocks.push(list);
      i = next;
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return blocks;
}

function renderBlocks(blocks: Block[], keyBase: string): ReactNode[] {
  return blocks.map((b, bi) => {
    const key = `${keyBase}-${bi}`;
    if (b.kind === 'h') return <div key={key} className="md-h">{renderInline(b.text, key)}</div>;
    if (b.kind === 'p')
      return (
        <p key={key}>
          {b.text.split('\n').flatMap((ln, li) => (li ? [<br key={`${key}-br${li}`} />, ...renderInline(ln, `${key}-${li}`)] : renderInline(ln, `${key}-${li}`)))}
        </p>
      );
    const Tag = b.ordered ? 'ol' : 'ul';
    return (
      <Tag key={key}>
        {b.items.map((it, ii) => (
          <li key={`${key}-${ii}`}>
            {renderInline(it.text, `${key}-${ii}`)}
            {it.children.length > 0 && renderBlocks(it.children, `${key}-${ii}c`)}
          </li>
        ))}
      </Tag>
    );
  });
}

export function Markdown({ text }: { text: string }) {
  return <div className="md">{renderBlocks(parseMarkdown(text), 'md')}</div>;
}
