import React from 'react';

function renderInlineSegments(text: string): React.ReactNode[] {
  // Split inline formatting cleanly without innerHTML
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\{[^}]+\}|<[@#][!&]?\d+>|https?:\/\/[^\s]+|\*[^*]+\*|__[^_]+__|~~[^~]+~~)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  for (const m of text.matchAll(tokenRe)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }
    const tok = m[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={keyIdx++} className="font-semibold">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code key={keyIdx++} className="rounded bg-black/25 px-1 py-0.5 font-mono text-[0.85em]">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('{') && tok.endsWith('}')) {
      nodes.push(
        <span key={keyIdx++} className="rounded bg-[#006FEE]/20 px-1 py-0.5 font-mono text-[0.85em] text-[#38BDF8]">
          {tok}
        </span>
      );
    } else if (tok.startsWith('<@') || tok.startsWith('<#')) {
      nodes.push(
        <span key={keyIdx++} className="rounded bg-[#5865F2]/25 px-1 font-medium text-[#8ea1e1]">
          {tok}
        </span>
      );
    } else if (tok.startsWith('http')) {
      nodes.push(
        <a key={keyIdx++} href={tok} target="_blank" rel="noreferrer" className="text-[#38BDF8] underline">
          {tok}
        </a>
      );
    } else if (tok.startsWith('__') && tok.endsWith('__')) {
      nodes.push(<u key={keyIdx++}>{tok.slice(2, -2)}</u>);
    } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
      nodes.push(
        <del key={keyIdx++} className="opacity-70">
          {tok.slice(2, -2)}
        </del>
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      nodes.push(<em key={keyIdx++}>{tok.slice(1, -1)}</em>);
    } else {
      nodes.push(tok);
    }
    lastIndex = idx + tok.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function DiscordMarkdown({ text }: { text: string }) {
  const lines = (text || '').split('\n');
  return (
    <div className="space-y-1 text-sm leading-relaxed break-words">
      {lines.map((line, i) => {
        if (line.startsWith('### ')) {
          return (
            <h4 key={i} className="text-sm font-bold">
              {renderInlineSegments(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={i} className="text-base font-bold">
              {renderInlineSegments(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <h2 key={i} className="text-lg font-bold">
              {renderInlineSegments(line.slice(2))}
            </h2>
          );
        }
        if (!line.trim()) return <div key={i} className="h-2" />;
        return <p key={i}>{renderInlineSegments(line)}</p>;
      })}
    </div>
  );
}
