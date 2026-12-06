'use client';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const axis = { fontSize: 11, fill: '#615d75' };

/** Health trend line chart (real data only; Part 21 forbids fake charts). */
export function TrendLine({ data, unit, target, label }: { data: { x: string; y: number }[]; unit: string; target?: number | null; label: string }) {
  if (data.length < 2) return <p className="py-8 text-center text-sm text-muted-foreground">Add at least two measurements to see a trend.</p>;
  return (
    <div className="h-64 w-full" role="img" aria-label={`${label} trend chart`}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: -4 }}>
          <CartesianGrid stroke="#ebe8f4" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="x" tick={axis} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tick={axis} tickLine={false} axisLine={false} domain={['auto', 'auto']} width={60} unit={` ${unit}`} />
          <Tooltip formatter={(v) => [`${v} ${unit}`, label]} contentStyle={{ borderRadius: 12, border: '1px solid #ebe8f4', fontSize: 12 }} />
          {/* extendDomain: a target outside the measured range (the usual case when losing weight) must still be drawn. */}
          {target != null && <ReferenceLine y={target} ifOverflow="extendDomain" stroke="#e8684a" strokeDasharray="4 4" label={{ value: 'Goal', fontSize: 11, fill: '#e8684a', position: 'insideTopRight' }} />}
          <Line type="monotone" dataKey="y" stroke="#6941c6" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DailyBars({ data, goal, unit }: { data: { x: string; y: number }[]; goal?: number | null; unit: string }) {
  return (
    <div className="h-56 w-full" role="img" aria-label="Daily activity chart">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="#ebe8f4" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="x" tick={axis} tickLine={false} axisLine={false} />
          <YAxis tick={axis} tickLine={false} axisLine={false} width={40} />
          <Tooltip formatter={(v) => [`${v} ${unit}`, 'Activity']} contentStyle={{ borderRadius: 12, border: '1px solid #ebe8f4', fontSize: 12 }} />
          {goal ? <ReferenceLine y={goal} stroke="#e8684a" strokeDasharray="4 4" /> : null}
          <Bar dataKey="y" fill="#6941c6" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** One lab test across visits, with its reference range shaded (real results only). */
export function LabTrend({ data, unit, low, high, label }: { data: { x: string; y: number }[]; unit: string | null; low: number | null; high: number | null; label: string }) {
  const u = unit ? ` ${unit}` : '';
  return (
    <div className="h-56 w-full" role="img" aria-label={`${label} across visits`} data-testid="lab-trend">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: -4 }}>
          <CartesianGrid stroke="#ebe8f4" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="x" tick={axis} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tick={axis} tickLine={false} axisLine={false} domain={['auto', 'auto']} width={64} unit={u} />
          <Tooltip formatter={(v) => [`${v}${u}`, label]} contentStyle={{ borderRadius: 12, border: '1px solid #ebe8f4', fontSize: 12 }} />
          {(low != null || high != null) && <ReferenceArea y1={low ?? undefined} y2={high ?? undefined} ifOverflow="extendDomain" fill="#12b76a" fillOpacity={0.08} stroke="none" label={{ value: 'Reference range', fontSize: 10, fill: '#027a48', position: 'insideTopLeft' }} />}
          <Line type="monotone" dataKey="y" stroke="#6941c6" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
