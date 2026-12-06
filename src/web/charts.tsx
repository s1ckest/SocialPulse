import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtCompact, fmtDate } from '../shared/format.ts';

const AXIS = { fill: 'var(--text-3)', fontSize: 11 };
type Fmt = (v: number | null) => string;

export interface TrendDatum { date: string; current: number | null; previous?: number | null; previousDate?: string }

interface TipProps { active?: boolean; payload?: { payload: TrendDatum }[] }

/** Line chart of one metric, with the comparison period as a grey line aligned by position. */
export function TrendChart({ data, name, format = fmtCompact, compareLabel, height = 240 }: { data: TrendDatum[]; name: string; format?: Fmt; compareLabel?: string; height?: number }) {
  const hasPrev = data.some((d) => d.previous != null);
  const Tip = ({ active, payload }: TipProps) => {
    const d = active && payload?.[0]?.payload;
    if (!d) return null;
    return (
      <div className="chart-tip">
        <div className="chart-tip-row"><span><i className="key" style={{ background: 'var(--series-1)' }} />{fmtDate(d.date)}</span><strong className="num">{format(d.current)}</strong></div>
        {hasPrev && d.previousDate && <div className="chart-tip-row"><span><i className="key" style={{ background: 'var(--series-prev)' }} />{fmtDate(d.previousDate)}</span><span className="num">{format(d.previous ?? null)}</span></div>}
      </div>
    );
  };
  return (
    <div>
      {hasPrev && (
        <div className="legend" style={{ marginBottom: 8 }}>
          <span><i className="key" style={{ background: 'var(--series-1)' }} />{name}, this period</span>
          <span><i className="key" style={{ background: 'var(--series-prev)' }} />{compareLabel ?? 'Comparison period'}</span>
        </div>
      )}
      <ComposedChart responsive data={data} style={{ width: '100%', height }} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--border)' }} tickFormatter={(d: string) => fmtDate(d, false)} minTickGap={28} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width="auto" tickFormatter={(v: number) => format(v)} allowDecimals={false} />
        <Tooltip content={<Tip />} cursor={{ stroke: 'var(--border-strong)' }} isAnimationActive={false} />
        <Area type="linear" dataKey="current" stroke="none" fill="var(--series-1)" fillOpacity={0.08} isAnimationActive={false} connectNulls={false} />
        {hasPrev && <Line type="linear" dataKey="previous" name="Comparison" stroke="var(--series-prev)" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
        <Line type="linear" dataKey="current" name={name} stroke="var(--series-1)" strokeWidth={2} dot={data.length <= 2 ? { r: 4, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 } : false}
          activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
      </ComposedChart>
    </div>
  );
}

export interface BarDatum { label: string; value: number | null; posts: number; weak: boolean }

/** Horizontal bars with the value at the tip. Groups below the sample threshold are drawn faded. */
export function BarList({ data, format, valueName }: { data: BarDatum[]; format: Fmt; valueName: string }) {
  const rows = data.map((d) => ({ ...d, v: d.value ?? 0 }));
  const Tip = ({ active, payload }: { active?: boolean; payload?: { payload: BarDatum }[] }) => {
    const d = active && payload?.[0]?.payload;
    if (!d) return null;
    return (
      <div className="chart-tip">
        <div className="chart-tip-title">{d.label}</div>
        <div className="chart-tip-row"><span>{valueName}</span><strong className="num">{format(d.value)}</strong></div>
        <div className="chart-tip-row"><span>Posts</span><span className="num">{d.posts}</span></div>
        {d.weak && <div className="subtle" style={{ marginTop: 4 }}>Fewer than 5 posts: treat with caution.</div>}
      </div>
    );
  };
  return (
    <BarChart responsive layout="vertical" data={rows} style={{ width: '100%', height: Math.max(80, rows.length * 34 + 8) }} margin={{ top: 0, right: 72, bottom: 0, left: 0 }} accessibilityLayer>
      <XAxis type="number" hide domain={[0, 'dataMax']} />
      <YAxis type="category" dataKey="label" tick={{ ...AXIS, fill: 'var(--text-2)', fontSize: 12 }} tickLine={false} axisLine={false} width="auto" />
      <Tooltip content={<Tip />} cursor={{ fill: 'var(--hover)' }} isAnimationActive={false} />
      <Bar dataKey="v" barSize={14} radius={[0, 4, 4, 0]} isAnimationActive={false}>
        {rows.map((r) => <Cell key={r.label} fill="var(--series-1)" fillOpacity={r.weak ? 0.35 : 1} />)}
        <LabelList dataKey="value" position="right" formatter={(v: unknown) => format(v as number | null)} style={{ fill: 'var(--text-2)', fontSize: 11, fontVariantNumeric: 'tabular-nums' }} />
      </Bar>
    </BarChart>
  );
}
