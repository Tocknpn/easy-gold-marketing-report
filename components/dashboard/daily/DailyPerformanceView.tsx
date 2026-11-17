'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import {
  DEFAULT_2026_TARGETS,
  calculateRunRateComparison,
} from '@/lib/constants/targetData';
import { MonthlyMarketingTarget, RunRateComparisonPayload } from '@/lib/types/target.types';
import { useLiveDailyMetrics } from '@/lib/hooks/useLiveDailyMetrics';
import {
  DailyMetricKey,
  addDays,
  buildCompare,
  buildSeries,
  fmtInt,
  formatLongDate,
  toDailyMap,
} from '@/lib/utils/dailyPerformance';
import { BRAND, GOLD, TrendChart } from './TrendChart';
import { ChangeChip, ComparePanel, DOWN, HeroNumber, UP } from './ComparePanel';

const IDLE_RESET_MS = 10 * 60 * 1000; // go back to the latest day if someone leaves an old day selected
const TEAL = '#0891b2';

/* ------------------------------------------------------------------ */
/* small layout helpers                                                */
/* ------------------------------------------------------------------ */
const CHART_RANGES = [30, 60, 90] as const;
type ChartRange = (typeof CHART_RANGES)[number];
const DEFAULT_RANGE: ChartRange = 30;

/** 30D / 60D / 90D segmented control for the trend charts. */
function RangeToggle({ value, onChange }: { value: ChartRange; onChange: (v: ChartRange) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Chart range"
      className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 shadow-2xs"
    >
      {CHART_RANGES.map((r) => {
        const active = r === value;
        return (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={active}
            title={`Last ${r} days`}
            onClick={() => onChange(r)}
            className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
              active ? 'bg-[#0c53ac] text-white shadow-2xs' : 'text-slate-600 hover:text-[#0c4ca3] hover:bg-white'
            }`}
          >
            {r}D
          </button>
        );
      })}
    </div>
  );
}

function Panel({
  no,
  title,
  hint,
  children,
}: {
  no: number;
  title: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-white rounded-2xl shadow-[0_2px_14px_rgba(12,83,172,0.10)] border border-white/80 flex flex-col min-h-0 min-w-0 overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-[1em] pt-[0.7em] pb-[0.45em] border-b border-slate-100 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-[1.7em] h-[1.7em] rounded-lg text-white text-[0.85em] font-black flex items-center justify-center shrink-0"
            style={{ background: `linear-gradient(135deg, ${BRAND}, #2f7be0)` }}
          >
            {no}
          </span>
          <h2 className="text-[1.15em] font-black tracking-tight text-slate-900 truncate">{title}</h2>
        </div>
        {hint && <div className="text-[0.85em] font-bold text-slate-500 whitespace-nowrap">{hint}</div>}
      </header>
      <div className="flex-1 min-h-0 p-[0.8em]">{children}</div>
    </section>
  );
}

function hitColor(pct: number) {
  if (pct >= 100) return UP;
  if (pct >= 90) return BRAND;
  return DOWN;
}

function hitLabel(pct: number) {
  if (pct >= 100) return 'On track';
  if (pct >= 90) return 'Close';
  return 'Behind';
}

/* ------------------------------------------------------------------ */
/* Block 3: target hit                                                 */
/* ------------------------------------------------------------------ */
function TargetHitTable({ data }: { data: RunRateComparisonPayload }) {
  const mt = data.monthly_tracking;
  const ytd = data.ytd_tracking;
  const names: Record<string, string> = {
    nc: 'New Register',
    buy_tx: 'Buy Transactions',
    buy_wt: 'Buy Weight (g)',
    sell_tx: 'Sell Transactions',
    sell_wt: 'Sell Weight (g)',
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="grid grid-cols-[1.5fr_1.15fr_1.6fr_0.85fr_0.95fr] gap-x-[0.6em] px-1 pb-[0.4em] text-[0.8em] font-bold uppercase tracking-wide text-slate-400 shrink-0">
        <span>Metric</span>
        <span className="text-right">This month</span>
        <span>Hit so far</span>
        <span className="text-center">Month-end est.</span>
        <span className="text-center">Year to date</span>
      </div>

      <div className="flex-1 min-h-0 flex flex-col justify-between">
        {mt.metrics.map((m) => {
          const y = ytd.metrics.find((q) => q.id === m.id);
          const c = hitColor(m.est_target_hit_pct);
          const yc = y ? hitColor(y.est_year_end_pct) : '#64748b';
          return (
            <div
              key={m.id}
              className="grid grid-cols-[1.5fr_1.15fr_1.6fr_0.85fr_0.95fr] gap-x-[0.6em] items-center rounded-xl px-1 py-[0.35em] odd:bg-slate-50"
            >
              <div className="font-black text-slate-800 text-[1em] leading-tight">{names[m.id] ?? m.label}</div>

              <div className="text-right tabular-nums leading-tight">
                <div className="font-black text-slate-900">{fmtInt(m.actual)}</div>
                <div className="text-[0.8em] font-semibold text-slate-500">of {fmtInt(m.target)}</div>
              </div>

              <div className="relative h-[1.5em] rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full flex items-center justify-end pr-[0.5em] transition-all duration-700"
                  style={{
                    width: `${Math.min(100, Math.max(12, m.current_pct))}%`,
                    background: `linear-gradient(90deg, ${c}cc, ${c})`,
                  }}
                >
                  <span className="text-white text-[0.8em] font-black tabular-nums">{m.current_pct}%</span>
                </div>
                {/* where the month "should" be today */}
                <div
                  className="absolute top-0 bottom-0 w-[2px] bg-slate-700/70"
                  style={{ left: `${Math.min(100, mt.days_gone_pct)}%` }}
                  title={`${mt.days_gone_pct}% of the month has passed`}
                />
              </div>

              <div className="text-center leading-tight">
                <div className="font-black tabular-nums text-[1.15em]" style={{ color: c }}>
                  {m.est_target_hit_pct}%
                </div>
                <div className="text-[0.75em] font-bold" style={{ color: c }}>
                  {hitLabel(m.est_target_hit_pct)}
                </div>
              </div>

              <div className="text-center leading-tight">
                <div className="font-black tabular-nums text-[1.15em]" style={{ color: yc }}>
                  {y ? `${y.current_pct}%` : '–'}
                </div>
                <div className="text-[0.75em] font-semibold text-slate-500 tabular-nums">
                  {y ? `Year-end est. ${y.est_year_end_pct}%` : ''}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Block 4: MTD vs previous month                                      */
/* ------------------------------------------------------------------ */
function MtdVsLastMonth({ data }: { data: RunRateComparisonPayload }) {
  const cmp = data.comparison_month_label;
  const cur = data.current_month_label;

  const tiles = [
    { id: 'buy_weight_g', label: 'Buy Weight (Baht)', div: 15 },
    { id: 'buy_transactions', label: 'Buy Transactions', div: 1 },
    { id: 'sell_weight_g', label: 'Sell Weight (Baht)', div: 15 },
    { id: 'sell_transactions', label: 'Sell Transactions', div: 1 },
    { id: 'new_customer', label: 'New Register', div: 1 },
    // Same 7 metrics as the MTD Forecast cards, so "Average of the 7 measures" matches that page
    { id: 'withdraw_15g', label: 'Withdraw (15g)', div: 1 },
    { id: 'total_transactions', label: 'Total Transactions', div: 1 },
  ]
    .map((t) => {
      const r = t.id === 'withdraw_15g'
        ? data.withdraw_15g_row
        : data.rows.find((q) => q.id === t.id);
      return r ? { ...t, r } : null;
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);

  const avgSame = tiles.length
    ? tiles.reduce((s, t) => s + t.r.mom_same_pct, 0) / tiles.length
    : 0;
  const avgFull = tiles.length
    ? tiles.reduce((s, t) => s + t.r.mom_full_pct, 0) / tiles.length
    : 0;

  const roundSame = Math.round(avgSame);
  const roundFull = Math.round(avgFull);
  const colorSame = roundSame >= 0 ? UP : DOWN;
  const colorFull = roundFull >= 0 ? UP : DOWN;

  return (
    <div className="h-full grid grid-cols-4 grid-rows-2 gap-[0.6em] min-h-0">
      {tiles.map((t) => {
        const up = t.r.mom_same_pct > 0;
        const down = t.r.mom_same_pct < 0;
        const accent = up ? UP : down ? DOWN : '#94a3b8';
        const fullPct = t.r.mom_full_pct;
        return (
          <div
            key={t.id}
            className="relative rounded-xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 px-[0.8em] py-[0.55em] flex flex-col justify-between min-h-0 overflow-hidden"
          >
            <span className="absolute left-0 top-0 bottom-0 w-[0.3em]" style={{ background: accent }} />
            <div className="text-[0.85em] font-black text-slate-600 leading-tight">{t.label}</div>
            <div>
              <div className="font-black leading-none tabular-nums text-slate-900" style={{ fontSize: '2em' }}>
                {fmtInt(t.r.cur_mtd / t.div)}
              </div>
              <div className="flex items-center gap-1.5 mt-[0.25em] flex-wrap">
                <ChangeChip pct={t.r.mom_same_pct} size="sm" />
                <span className="text-[0.75em] font-semibold text-slate-500">
                  vs {cmp} same days ({fmtInt(t.r.comp_same_period / t.div)})
                </span>
              </div>
            </div>
            <div className="border-t border-slate-200 pt-[0.3em] flex items-center justify-between gap-1 text-[0.8em]">
              <div className="leading-tight">
                <div className="font-semibold text-slate-500">Expected {cur} total</div>
                <div className="font-black text-slate-800 tabular-nums">{fmtInt(t.r.rr_projected / t.div)}</div>
              </div>
              <div className="text-right leading-tight">
                <div className="font-semibold text-slate-500">vs full {cmp}</div>
                <div className="font-black tabular-nums" style={{ color: fullPct >= 0 ? UP : DOWN }}>
                  {fullPct >= 0 ? '▲ +' : '▼ '}
                  {fullPct}%
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {/* overall summary tile - white card with conditional green/red dual metric */}
      <div className="relative rounded-xl border border-slate-200 bg-white shadow-2xs px-[0.8em] py-[0.55em] flex flex-col justify-between min-h-0 overflow-hidden">
        <span
          className="absolute left-0 top-0 bottom-0 w-[0.3em]"
          style={{ background: roundSame >= 0 ? UP : DOWN }}
        />
        <div className="flex items-center justify-between text-[0.82em] font-black uppercase tracking-wide text-slate-600">
          <span>Overall Performance</span>
          <span className="text-[0.8em] font-bold text-slate-400 lowercase">{cur} vs {cmp}</span>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 my-auto">
          {/* Left: Same days */}
          <div className="text-center min-w-0">
            <div className="font-black leading-none tabular-nums" style={{ fontSize: '1.75em', color: colorSame }}>
              {roundSame >= 0 ? '▲ +' : '▼ '}
              {roundSame}%
            </div>
            <div className="text-[0.72em] font-bold text-slate-600 mt-1 leading-tight truncate">
              Same {data.days_elapsed} days
            </div>
          </div>

          {/* Divider */}
          <div className="h-8 w-[1.5px] bg-slate-200 mx-0.5" />

          {/* Right: Est. month-end vs full month */}
          <div className="text-center min-w-0">
            <div className="font-black leading-none tabular-nums" style={{ fontSize: '1.75em', color: colorFull }}>
              {roundFull >= 0 ? '▲ +' : '▼ '}
              {roundFull}%
            </div>
            <div className="text-[0.72em] font-bold text-slate-600 mt-1 leading-tight truncate">
              Est. vs full {cmp}
            </div>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-[0.25em] text-[0.72em] text-center font-bold text-slate-400">
          Average of the 7 measures
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main screen                                                         */
/* ------------------------------------------------------------------ */
export function DailyPerformanceView({ onBack }: { onBack?: () => void } = {}) {
  const { rows, status, updatedAt, reload } = useLiveDailyMetrics();
  const [picked, setPicked] = useState<string | null>(null);
  const [range, setRange] = useState<ChartRange>(DEFAULT_RANGE);
  const [now, setNow] = useState<Date>(() => new Date());

  // targets: same source as the Business Target report
  const targets: MonthlyMarketingTarget[] = useMemo(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('easy_gold_2026_targets');
        if (saved) return JSON.parse(saved);
      } catch {
        /* ignore */
      }
    }
    return DEFAULT_2026_TARGETS;
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Wall screen safety: an old day left selected goes back to the latest day.
  useEffect(() => {
    if (!picked) return;
    const t = setTimeout(() => setPicked(null), IDLE_RESET_MS);
    return () => clearTimeout(t);
  }, [picked]);

  // Same for the chart range: a longer range goes back to the default 30 days.
  useEffect(() => {
    if (range === DEFAULT_RANGE) return;
    const t = setTimeout(() => setRange(DEFAULT_RANGE), IDLE_RESET_MS);
    return () => clearTimeout(t);
  }, [range]);

  const map = useMemo(() => toDailyMap(rows), [rows]);
  const firstDate = rows.length ? String(rows[0].date_id).slice(0, 10) : null;
  const latestDate = rows.length ? String(rows[rows.length - 1].date_id).slice(0, 10) : null;
  const selected = picked && map.has(picked) ? picked : latestDate;
  const isLatest = selected === latestDate;

  const series = useMemo(() => {
    if (!selected) return null;
    const keys: DailyMetricKey[] = ['new_customers', 'buy_transactions', 'sell_transactions'];
    const [nc, buy, sell] = keys.map((k) => ({
      points: buildSeries(map, selected, k, range),
      cmp: buildCompare(map, selected, k),
    }));
    return { nc, buy, sell };
  }, [map, selected, range]);

  const runRate = useMemo(() => {
    if (!selected) return null;
    const [y, m, d] = selected.split('-').map(Number);
    const compYear = m === 1 ? y - 1 : y;
    const compMonth = m === 1 ? 12 : m - 1;
    return calculateRunRateComparison(y, m, compYear, compMonth, d, targets, rows);
  }, [selected, targets, rows]);

  const step = (n: number) => {
    if (!selected || !firstDate || !latestDate) return;
    let next = addDays(selected, n);
    // skip days without data
    let guard = 0;
    while (!map.has(next) && guard < 14) {
      next = addDays(next, n > 0 ? 1 : -1);
      guard++;
    }
    if (!map.has(next) || next < firstDate || next > latestDate) return;
    setPicked(next === latestDate ? null : next);
  };

  const statusText =
    status === 'live' ? 'Live' : status === 'polling' ? 'Auto-refresh' : status === 'loading' ? 'Loading…' : 'Connection problem';
  const statusColor = status === 'live' || status === 'polling' ? '#34d399' : status === 'loading' ? '#fbbf24' : '#f87171';

  return (
    <div className="flex flex-col select-none text-slate-900 min-w-0">
      {/* ---------- 4 blocks, one screen, no scrolling ---------- */}
      {!series || !runRate || !selected ? (
        <div className="flex-1 flex items-center justify-center text-slate-600 font-bold text-[1.4em]">
          {status === 'error' ? 'Cannot load data. Retrying automatically…' : 'Loading latest performance…'}
        </div>
      ) : (
        <main className="grid grid-cols-1 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-3.5 items-stretch">
          {/* 1. New register */}
          <Panel
            no={1}
            title="New Register"
            hint={
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  disabled={!selected || !firstDate || selected <= firstDate}
                  className="p-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-20 cursor-pointer transition-colors"
                  title="Previous Day"
                  aria-label="Previous Day"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                {/* Interactive Clickable Date Picker & Status */}
                <label
                  className="group relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-[#0c4ca3] cursor-pointer transition-all shadow-2xs"
                  title="Click to select date to view data"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: statusColor }}
                    title={statusText}
                  />
                  <span className="text-[11px] sm:text-xs font-mono font-bold whitespace-nowrap">
                    {formatLongDate(selected)}
                  </span>
                  <input
                    type="date"
                    value={selected ?? ''}
                    min={firstDate ?? undefined}
                    max={latestDate ?? undefined}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v) return;
                      if (map.has(v)) setPicked(v === latestDate ? null : v);
                    }}
                    className="sr-only"
                    tabIndex={0}
                    aria-label="Select date to see data"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => step(1)}
                  disabled={!selected || !latestDate || selected >= latestDate}
                  className="p-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-20 cursor-pointer transition-colors"
                  title="Next Day"
                  aria-label="Next Day"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <RangeToggle value={range} onChange={setRange} />

                {!isLatest && (
                  <button
                    type="button"
                    onClick={() => setPicked(null)}
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#e5a812] text-slate-900 hover:bg-[#d89e10] transition-colors cursor-pointer shadow-2xs"
                    title="Return to latest day"
                  >
                    Latest
                  </button>
                )}
              </div>
            }
          >
            <div className="h-full flex flex-col justify-between min-h-0">
              {/* Top row: Left Hero Card, Right Compare table */}
              <div className="grid grid-cols-[auto_1fr] gap-3 items-stretch shrink-0 pb-1.5">
                <div className="rounded-xl border border-teal-200/80 bg-gradient-to-br from-teal-50/60 via-white to-slate-50/40 p-[0.65em] shadow-2xs flex flex-col justify-center min-w-[10.5em]">
                  <HeroNumber
                    title="New Register"
                    value={series.nc.cmp.latest}
                    yesterdayPct={series.nc.cmp.rows[0].pct}
                    accent={TEAL}
                    stacked
                    large
                  />
                </div>
                <div className="min-w-0 flex flex-col justify-center">
                  <ComparePanel rows={series.nc.cmp.rows} />
                </div>
              </div>
              {/* Bottom: full-width daily trend chart */}
              <div className="flex-1 min-h-0 pt-1">
                <TrendChart
                  series={[{ name: 'New Register', color: TEAL, points: series.nc.points, area: true, trend: 'focus' }]}
                />
              </div>
            </div>
          </Panel>

          {/* 2. Buy & Sell */}
          <Panel no={2} title="Buy & Sell Transactions" hint={<RangeToggle value={range} onChange={setRange} />}>
            <div className="h-full grid grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] gap-[0.8em] min-h-0">
              <div className="flex flex-col justify-between min-h-0 gap-[0.55em]">
                {/* Buy section card container */}
                <div className="rounded-xl border border-blue-200/90 bg-gradient-to-br from-blue-50/40 via-white to-slate-50/30 p-[0.45em] space-y-[0.3em] shadow-2xs">
                  <HeroNumber
                    title="Buy"
                    value={series.buy.cmp.latest}
                    yesterdayPct={series.buy.cmp.rows[0].pct}
                    accent={BRAND}
                    horizontalBar
                  />
                  <ComparePanel rows={series.buy.cmp.rows} />
                </div>

                {/* Sell section card container */}
                <div className="rounded-xl border border-amber-200/90 bg-gradient-to-br from-amber-50/40 via-white to-slate-50/30 p-[0.45em] space-y-[0.3em] shadow-2xs">
                  <HeroNumber
                    title="Sell"
                    value={series.sell.cmp.latest}
                    yesterdayPct={series.sell.cmp.rows[0].pct}
                    accent={GOLD}
                    horizontalBar
                  />
                  <ComparePanel rows={series.sell.cmp.rows} />
                </div>
              </div>
              <div className="min-h-0">
                <TrendChart
                  legend
                  series={[
                    { name: 'Buy', color: BRAND, points: series.buy.points, area: true, trend: true },
                    { name: 'Sell', color: GOLD, points: series.sell.points, trend: true },
                  ]}
                />
              </div>
            </div>
          </Panel>

          {/* 3. Target hit */}
          <Panel
            no={3}
            title={`Target Hit · ${runRate.current_month_label} & Year to Date`}
            hint={`Day ${runRate.days_elapsed}/${runRate.total_days_in_month}`}
          >
            <TargetHitTable data={runRate} />
          </Panel>

          {/* 4. MTD vs previous month */}
          <Panel
            no={4}
            title={`${runRate.current_month_label} So Far vs ${runRate.comparison_month_label}`}
            hint={`Same ${runRate.days_elapsed} days compared`}
          >
            <MtdVsLastMonth data={runRate} />
          </Panel>
        </main>
      )}
    </div>
  );
}
