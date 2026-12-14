'use client';

import React, { useMemo, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import type { MonthlyMarketingTarget } from '@/lib/types/target.types';
import type { DailyMetricRow } from '@/lib/constants/targetData';
import { buildTargetTrends, type TrendData } from '@/lib/constants/targetTrends';

const colors: Record<string, string> = {
  nc: '#7439be', buy_tx: '#1158cb', buy_wt: '#008477', sell_tx: '#c35108', sell_wt: '#c12b68',
};
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const ratio = ({ actual, target }: { actual: number; target: number }) =>
  target > 0 && Number.isFinite(actual / target) ? actual * 100 / target : null;
const estimatedRatio = (value?: { estimate: number | null; target: number }) =>
  value?.estimate == null ? null : ratio({ actual: value.estimate, target: value.target });

interface Props {
  year: number;
  targets: MonthlyMarketingTarget[];
  rows?: DailyMetricRow[];
  loading: boolean;
}

export function TargetTrends({ year, targets, rows, loading }: Props) {
  const data = useMemo(() => buildTargetTrends(year, targets, rows ?? []), [year, targets, rows]);
  const [month, setMonth] = useState<number>();
  const [focus, setFocus] = useState<string>();
  const last = data?.months[data.latest];
  const selected = month ?? data?.latest ?? 0;
  return (
    <section className="rounded-3xl border border-slate-300 bg-white p-3 sm:p-5 lg:p-6 space-y-4" aria-label="Target achievement trends">
      <div className="flex items-center flex-wrap gap-2 text-[#0c4ca3]">
        <TrendingUp size={22} />
        <h2 className="font-black text-xl tracking-tight">Target achievement trends · {year}</h2>
        {last && <span className="sm:ml-auto text-xs font-bold">
          Actuals through {last.day} {last.name}
          {last.day < last.days && <span className="text-amber-800 bg-amber-50 rounded-lg px-2 py-1 ml-2">Partial · {last.day}/{last.days} days</span>}
        </span>}
      </div>
      {loading ? <p role="status">Loading trends…</p> : !data || !last ?
        <p>Trends need daily results and 12 monthly targets for {year}.</p> : <>
        <div className="flex items-center flex-wrap gap-2">
          {[{ id: '', label: 'All metrics' }, ...last.metrics!].map(({ id, label }) =>
            <button type="button" key={id} aria-pressed={(focus ?? '') === id}
              onClick={() => setFocus(id && focus !== id ? id : undefined)}
              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-slate-200 text-slate-700 hover:bg-slate-50 aria-pressed:border-blue-600 aria-pressed:bg-blue-50">
              {id && <span className="w-3 h-1 rounded" style={{ background: colors[id] }} />}{label}
            </button>)}
          <span className="text-xs text-slate-600 sm:ml-auto">Independent of month filters · Tap or hover a month to compare.</span>
        </div>
        {data.gap && <p className="text-sm text-amber-800">Some months have no data. Running totals include only reported results.</p>}
        <div className="grid xl:grid-cols-2 gap-4">
          {(['monthly', 'yearly'] as const).map(mode =>
            <TrendChart key={mode} {...{ data, mode, selected, focus, setMonth }} />)}
        </div>
        <p className="text-xs text-slate-600">Plan shows the target share due by the selected date.
          {last.day < last.days && <> Open circles show actuals so far. Diamonds show where each metric would land on {last.days} {last.name} if this month’s average daily pace continues.</>}
        </p>
      </>}
    </section>
  );
}

// Monotone cubic interpolation for evenly spaced months. Flatten at a
// reversal, and use only the visible side's slope at the edge of a gap.
function tangent(points: (number | null)[], i: number) {
  const left = points[i - 1], current = points[i]!, right = points[i + 1];
  if (left == null) return right == null ? 0 : right - current;
  if (right == null) return current - left;
  const a = current - left, b = right - current;
  return a * b <= 0 ? 0 : 2 * a * b / (a + b);
}

function TrendChart({ data, mode, selected, focus, setMonth }: {
  data: TrendData; mode: 'monthly' | 'yearly'; selected: number; focus?: string;
  setMonth: (i: number) => void;
}) {
  const annual = mode === 'yearly';
  const { months, latest } = data;
  const active = months[selected];
  const series = months[latest].metrics!.filter(m => !focus || m.id === focus).map(({ id, label }) => ({
    id, label, values: months.map(month => month.metrics?.find(m => m.id === id)?.[mode]),
  }));
  const peak = Math.max(100, ...series.flatMap(s => s.values.map(v =>
    v ? Math.max(ratio(v) ?? 0, estimatedRatio(v) ?? 0) : 0)));
  const showEstimate = active.day < active.days;
  const step = peak <= 125 ? 25 : peak <= 250 ? 50 : Math.ceil(peak / 500) * 100;
  const max = Math.ceil(peak / step) * step;
  const x = (i: number) => (i + 0.5) * 100 / 12;
  const y = (pct: number) => 220 - pct * 210 / max;
  const pace = annual ? active.pace : active.day * 100 / active.days;
  return (
    <article className="min-w-0 rounded-2xl border border-slate-200 p-2 sm:p-4 shadow-sm">
      <h3 className="font-black text-lg text-slate-900">{annual ? 'Running annual achievement' : 'Monthly achievement'}</h3>
      <p className="text-xs text-slate-600 mb-3">
        {annual ? 'January to date ÷ full-year target' : 'Monthly actual ÷ monthly target'}
        <span className="inline-block ml-3 w-5 align-middle border-t-2 border-dashed border-slate-500" />
        {annual ? ' Year elapsed' : ' 100% target'}
        {months[latest].day < months[latest].days &&
          <span className="inline-block ml-3 font-bold text-[#0c4ca3]">◆ Est. {months[latest].days} {months[latest].name}</span>}
      </p>
      <div className="relative ml-10 h-[250px]">
        {Array.from({ length: max / step + 1 }, (_, i) => i * step).map(tick =>
          <div key={tick} className="absolute w-full border-t border-slate-100" style={{ top: y(tick) }}>
            <span className="absolute right-full pr-1 -translate-y-1/2 text-[10px] text-slate-600">{tick}%</span>
          </div>)}
        <div className="absolute top-0 h-[225px] bg-blue-50/80 rounded" style={{ left: selected * 100 / 12 + '%', width: '8.333%' }} />
        <svg aria-hidden="true" className="absolute w-full h-[230px] overflow-visible">
          <svg viewBox="0 0 100 230" preserveAspectRatio="none" width="100%" height="230">
            <polyline points={months.map((m,i) => x(i) + ',' + y(annual ? m.pace : 100)).join(' ')}
              stroke="#64748b" strokeDasharray="5 4" strokeWidth="1.6" vectorEffect="non-scaling-stroke" fill="none" />
            {series.map(s => {
              const points = s.values.map((v, i) => {
                const pct = v && ratio(v);
                if (pct == null || (!annual && months[i].day < months[i].days)) return null;
                return y(pct);
              });
              return points.map((end, i) => {
                const start = points[i - 1];
                if (start == null || end == null) return null;
                const c1 = start + tangent(points, i - 1) / 3;
                const c2 = end - tangent(points, i) / 3;
                const partial = months[i].day < months[i].days;
                return <path key={s.id + i} fill="none"
                  d={`M ${x(i-1)} ${start} C ${x(i-2/3)} ${c1} ${x(i-1/3)} ${c2} ${x(i)} ${end}`}
                  stroke={colors[s.id]} strokeWidth="2.5" strokeDasharray={partial ? '4 3' : undefined}
                  vectorEffect="non-scaling-stroke" />;
              });
            })}
          </svg>
          {series.map(s => {
            const value = s.values[latest];
            const actual = value && ratio(value);
            const estimate = estimatedRatio(value);
            if (actual == null || estimate == null) return null;
            const end = x(latest + 0.3) + '%';
            return <g key={s.id}>
              <line x1={x(latest) + '%'} y1={y(actual)} x2={end} y2={y(estimate)}
                stroke={colors[s.id]} strokeWidth="2" strokeDasharray="3 2" />
              <svg x={end} y={y(estimate)} width="1" height="1" overflow="visible">
                <path d="M0 -5 L5 0 0 5 -5 0Z" fill={colors[s.id]} stroke="white" />
              </svg>
            </g>;
          })}
          {series.map(s => s.values.map((v,i) => {
            const pct = v && ratio(v);
            if (pct == null) return null;
            const partial = months[i].day < months[i].days;
            return <circle key={s.id + i} cx={x(i) + '%'} cy={y(pct)} r={selected === i ? 4 : 3}
              fill={partial ? 'white' : colors[s.id]} stroke={partial ? colors[s.id] : 'white'} strokeWidth={partial ? 2 : 1} />;
          }))}
        </svg>
        <div className="absolute inset-0 grid grid-cols-12">
          {months.map((m,i) =>
            <button key={m.name} type="button" aria-pressed={selected === i} disabled={!m.metrics}
              aria-label={m.name + (m.day < m.days ? ' partial' : '')}
              onMouseEnter={() => m.metrics && setMonth(i)} onClick={() => setMonth(i)} onFocus={() => setMonth(i)}
              className="flex items-end justify-center text-[9px] sm:text-xs text-slate-600 disabled:text-slate-400 aria-pressed:font-black aria-pressed:text-blue-800">
              {m.name}
            </button>)}
        </div>
      </div>
      <div className="mt-3 border-t pt-2 text-xs">
        <div className="flex justify-between font-bold mb-1 text-[#0c4ca3]">
          <span>{annual && 'Jan to '}{active.name}{active.day < active.days && ' · partial'}</span>
          <span>{pace.toFixed(1)}% of {annual ? 'year' : 'month'} elapsed</span>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-left text-[11px] sm:text-xs tabular-nums text-slate-800">
          <thead className="text-slate-500"><tr><th>Metric</th><th className="text-right">Actual / target</th><th className="text-right">Plan</th><th className="text-right">Hit</th>
            {showEstimate && <th className="text-right text-[#0c4ca3] pl-2">Est. {active.days} {active.name}</th>}
          </tr></thead>
          <tbody>{series.map(s => {
            const v = s.values[selected];
            const pct = v && ratio(v);
            const plan = v && ratio({ actual: v.due, target: v.target });
            const estimate = estimatedRatio(v);
            return <tr key={s.id}>
              <th className="py-1 font-semibold"><span className="inline-block rounded-full w-2 h-2 mr-1" style={{ background: colors[s.id] }} />{s.label}</th>
              <td className="text-right">{v ? number.format(v.actual) + ' / ' + number.format(v.target) : '—'}</td>
              <td className="text-right pl-1 text-slate-600">{plan == null ? '—' : plan.toFixed(1) + '%'}</td>
              <td className="text-right pl-1 font-bold">{pct == null ? '—' : pct.toFixed(1) + '%'}</td>
              {showEstimate && <td className="text-right pl-2 text-[#0c4ca3]">
                {v?.estimate != null && <span className="inline-block mr-2">{number.format(v.estimate)}</span>}
                <strong className="inline-block min-w-[3.5rem]">{estimate == null ? '—' : estimate.toFixed(1) + '%'}</strong>
              </td>}
            </tr>;
          })}</tbody>
        </table>
        </div>
      </div>
    </article>
  );
}
