import { Fragment } from 'react';

/**
 * Minimal, safe renderer for admin-authored article text (Markdown subset): "#"/"##"/"###" headings,
 * "-" lists, "1." lists, paragraphs, **bold** and [links](https://...). Never injects HTML.
 */
function inline(text: string, key: string) {
  const parts: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<strong key={`${key}-b${i++}`}>{m[1]}</strong>);
    else parts.push(<a key={`${key}-a${i++}`} href={m[3]} className="text-primary underline" {...(m[3].startsWith('http') ? { target: '_blank', rel: 'noreferrer noopener' } : {})}>{m[2]}</a>);
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function ArticleBody({ body }: { body: string }) {
  const blocks = body.replace(/\r\n/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="space-y-4 leading-relaxed">
      {blocks.map((b, i) => {
        const k = `b${i}`;
        const h = /^(#{1,3})\s+(.*)$/.exec(b);
        if (h && !b.includes('\n')) { const lvl = h[1].length; const cls = lvl === 1 ? 'text-2xl' : lvl === 2 ? 'text-xl' : 'text-lg'; return lvl === 1 ? <h2 key={k} className={`${cls} font-semibold`}>{inline(h[2], k)}</h2> : lvl === 2 ? <h3 key={k} className={`${cls} font-semibold`}>{inline(h[2], k)}</h3> : <h4 key={k} className={`${cls} font-semibold`}>{inline(h[2], k)}</h4>; }
        const lines = b.split('\n');
        if (lines.every((l) => /^[-*]\s+/.test(l))) return <ul key={k} className="list-disc space-y-1 pl-6">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^[-*]\s+/, ''), `${k}-${j}`)}</li>)}</ul>;
        if (lines.every((l) => /^\d+[.)]\s+/.test(l))) return <ol key={k} className="list-decimal space-y-1 pl-6">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\d+[.)]\s+/, ''), `${k}-${j}`)}</li>)}</ol>;
        return <p key={k}>{lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l, `${k}-${j}`)}</Fragment>)}</p>;
      })}
    </div>
  );
}
