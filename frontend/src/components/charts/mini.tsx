'use client';
import { useId } from 'react';
import { cn } from '@/lib/utils';

/** Fills a daily series so every day in the window has a value (missing days are 0, not interpolated). */
export function dailySeries(points: { day: string; count: number }[], days = 30) {
  const byDay = new Map(points.map((p) => [p.day.slice(0, 10), p.count]));
  const out: { day: string; count: number }[] = [];
  const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - (days - 1));
  for (let i = 0; i < days; i++) { const k = d.toISOString().slice(0, 10); out.push({ day: k, count: byDay.get(k) ?? 0 }); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const id = useId();
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${30 - (v / max) * 26}`).join(' ');
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={cn('h-10 w-full', className)} aria-hidden>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.22" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,32 ${pts} 100,32`} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Two-series daily area chart with a y-axis scale and date labels. Data comes straight from the API. */
export function AreaChart({ series, height = 220, label }: { series: { name: string; color: string; points: { day: string; count: number }[] }[]; height?: number; label: string }) {
  const id = useId();
  const n = series[0]?.points.length ?? 0;
  const max = Math.max(1, ...series.flatMap((s) => s.points.map((p) => p.count)));
  const top = Math.ceil(max / 4) * 4 || 4;
  const W = 600, H = height, padL = 28, padB = 22;
  const x = (i: number) => padL + (i / Math.max(1, n - 1)) * (W - padL - 4);
  const y = (v: number) => 6 + (1 - v / top) * (H - padB - 6);
  const ticks = [0, top / 4, top / 2, (3 * top) / 4, top];
  const labels = n ? [0, Math.floor((n - 1) / 2), n - 1] : [];
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
        {ticks.map((t) => <g key={t}><line x1={padL} x2={W - 4} y1={y(t)} y2={y(t)} stroke="var(--color-border)" strokeDasharray="3 4" /><text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="var(--color-muted-foreground)">{Math.round(t)}</text></g>)}
        {series.map((s, si) => {
          const line = s.points.map((p, i) => `${x(i)},${y(p.count)}`).join(' ');
          return (
            <g key={s.name}>
              <defs><linearGradient id={`${id}-${si}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity="0.25" /><stop offset="100%" stopColor={s.color} stopOpacity="0" /></linearGradient></defs>
              <polygon points={`${x(0)},${y(0)} ${line} ${x(n - 1)},${y(0)}`} fill={`url(#${id}-${si})`} />
              <polyline points={line} fill="none" stroke={s.color} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
            </g>
          );
        })}
        {labels.map((i) => <text key={i} x={x(i)} y={H - 4} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize="10" fill="var(--color-muted-foreground)">{new Date(`${series[0].points[i].day}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })}</text>)}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">{series.map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.name} ({s.points.reduce((a, p) => a + p.count, 0)})</span>)}</figcaption>
    </figure>
  );
}

/** Donut of parts of a whole, with a centre value and a legend. */
export function Donut({ parts, centre, caption, label }: { parts: { name: string; value: number; color: string }[]; centre: string; caption: string; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const R = 42, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <svg viewBox="0 0 100 100" className="h-36 w-36 shrink-0 -rotate-90" role="img" aria-label={label}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--color-muted)" strokeWidth="12" />
        {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
          const len = (p.value / total) * C;
          const el = <circle key={p.name} cx="50" cy="50" r={R} fill="none" stroke={p.color} strokeWidth="12" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset} />;
          offset += len;
          return el;
        })}
        <text x="50" y="49" textAnchor="middle" fontSize="16" fontWeight="700" fill="var(--color-foreground)" transform="rotate(90 50 50)">{centre}</text>
        <text x="50" y="62" textAnchor="middle" fontSize="7.5" fill="var(--color-muted-foreground)" transform="rotate(90 50 50)">{caption}</text>
      </svg>
      <ul className="w-full space-y-2 text-sm">{parts.map((p) => (
        <li key={p.name} className="flex items-center justify-between gap-3"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />{p.name}</span><span className="font-semibold tabular-nums">{p.value}<span className="ml-1.5 text-xs font-normal text-muted-foreground">{total ? Math.round((p.value / total) * 100) : 0}%</span></span></li>
      ))}</ul>
    </div>
  );
}
