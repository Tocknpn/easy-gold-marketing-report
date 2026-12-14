'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { 
  MonthlyMarketingTarget, 
  RunRateComparisonPayload 
} from '@/lib/types/target.types';
import { 
  DEFAULT_2026_TARGETS, 
  MONTH_NAMES, 
  LATEST_DATA_DATE,
  calculateRunRateComparison, 
  getDaysInMonth,
  DailyMetricRow
} from '@/lib/constants/targetData';
import { createClient } from '@/lib/supabase/client';
import { ClassicRunRateTables } from './ClassicRunRateTables';
import { TargetTrends } from './TargetTrends';
import { VisualTargetTrackingCockpit } from './VisualTargetTrackingCockpit';
import { Skeleton } from '../Skeleton';
import { ForecastImpactTable } from './ForecastImpactTable';
import type { MtdForecastMethod } from '@/lib/types/mtd.types';
import {
  FORECAST_METHOD_ORDER,
  FORECAST_METHOD_LABEL,
  FORECAST_METHOD_HELP,
  ForecastEstimates,
  ForecastMetricKey,
  forecastMultiplier,
  isForecastMethodAvailable,
} from '@/lib/forecast/methods';
import { useForecastEstimates } from '@/lib/hooks/useForecastEstimates';
import { Table2, Download, Target as TargetIcon, TrendingUp, CheckCircle2, RefreshCw } from 'lucide-react';

// Dynamic day cap calculation
const getDayCap = (month: number, latestCapMonth: number = 10, latestCapDay: number = 19, year: number = 2026) =>
  month === latestCapMonth ? latestCapDay : getDaysInMonth(year, month);

const selectClass =
  'w-full bg-slate-50 border border-slate-300 hover:border-slate-400 rounded-xl px-3 py-2 text-sm font-black text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0c4ca3] transition-all cursor-pointer shadow-2xs';
const labelClass = 'text-xs font-black uppercase text-slate-600 tracking-wider';

const FORECAST_KEYS: ForecastMetricKey[] = [
  'buy_weight_g', 'buy_transactions', 'sell_weight_g', 'sell_transactions',
  'withdraw_15g', 'new_customers', 'total_transactions',
];

/** Multipliers (month-end / MTD) for every metric under one forecast style; empty = linear. */
function buildMultipliers(estimates: ForecastEstimates | null, method: MtdForecastMethod) {
  const out: Partial<Record<ForecastMetricKey, number>> = {};
  for (const k of FORECAST_KEYS) {
    const m = forecastMultiplier(estimates, k, method);
    if (m !== undefined) out[k] = m;
  }
  return out;
}

const isoDate = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

interface ForecastStyleSelectProps {
  value: MtdForecastMethod;
  onChange: (m: MtdForecastMethod) => void;
  estimates: ForecastEstimates | null;
}

function ForecastStyleSelect({ value, onChange, estimates }: ForecastStyleSelectProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className={labelClass}>Forecast Style</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as MtdForecastMethod)}
        className={selectClass}
        title={FORECAST_METHOD_HELP}
      >
        {FORECAST_METHOD_ORDER.map((m) => {
          const ok = isForecastMethodAvailable(estimates, m);
          return (
            <option key={m} value={m} disabled={!ok}>
              {ok ? FORECAST_METHOD_LABEL[m] : `${FORECAST_METHOD_LABEL[m]} (not available)`}
            </option>
          );
        })}
      </select>
    </div>
  );
}

interface CutoffSliderProps {
  month: number;
  day: number;
  onChange: (day: number) => void;
  timeGonePct: number;
  latestCapDay: number;
  latestCapMonth: number;
  year: number;
}

function CutoffSlider({ month, day, onChange, timeGonePct, latestCapDay, latestCapMonth, year }: CutoffSliderProps) {
  const cap = getDayCap(month, latestCapMonth, latestCapDay, year);
  const total = getDaysInMonth(year, month);
  const isCurrent = month === latestCapMonth;
  const quick = [11, 15, 19].filter((d) => d < cap);

  return (
    <div className="flex flex-col gap-1.5 sm:col-span-2">
      <div className="flex items-center justify-between flex-wrap gap-1">
        <label className={labelClass}>
          As-Of Cutoff Day (Elapsed: <span className="text-slate-900 font-black">{day} / {total} days</span> = <span className="text-[#0c4ca3] font-black">{timeGonePct}%</span>)
        </label>
        <div className="flex items-center gap-1.5 text-xs font-bold">
          {quick.map((d) => (
            <button
              key={d}
              onClick={() => onChange(d)}
              className={`px-2 py-0.5 rounded-lg transition-all cursor-pointer ${day === d ? 'bg-[#0c4ca3] text-white shadow-xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}`}
            >
              Day {d}
            </button>
          ))}
          <button
            onClick={() => onChange(cap)}
            className={`px-2.5 py-0.5 rounded-lg transition-all cursor-pointer ${day === cap ? 'bg-[#0c4ca3] text-white shadow-xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}`}
          >
            {isCurrent ? `Latest (D${cap})` : 'Full Month'}
          </button>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={1}
          max={cap}
          value={day}
          onChange={(e) => onChange(Math.min(cap, parseInt(e.target.value, 10)))}
          className="w-full accent-[#0c4ca3] cursor-pointer h-2 bg-slate-200 rounded-lg"
        />
        <span className="font-mono font-black text-xs text-[#0c4ca3] px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 shrink-0">
          D{day}
        </span>
      </div>
    </div>
  );
}

export function TargetReportView() {
  // Targets are read-only (seeded defaults, or previously saved values)
  const [targets] = useState<MonthlyMarketingTarget[]>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('easy_gold_2026_targets');
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (e) {
          // ignore
        }
      }
    }
    return DEFAULT_2026_TARGETS;
  });

  // ---- Live Supabase Data State ----
  const [dailyRows, setDailyRows] = useState<DailyMetricRow[] | undefined>(undefined);
  const [isLiveConnected, setIsLiveConnected] = useState<boolean>(false);
  const [isLoadingLive, setIsLoadingLive] = useState<boolean>(true);

  // Dynamic calendar bounds discovered from Supabase
  const [currentYear, setCurrentYear] = useState<number>(LATEST_DATA_DATE.year);
  const [latestMonth, setLatestMonth] = useState<number>(LATEST_DATA_DATE.month);
  const [latestDay, setLatestDay] = useState<number>(LATEST_DATA_DATE.day);

  // ---- Section 1: Target Tracking filters (default = current month, latest day) ----
  const [tgtMonth, setTgtMonth] = useState<number>(LATEST_DATA_DATE.month);
  const [tgtDay, setTgtDay] = useState<number>(LATEST_DATA_DATE.day);

  // ---- Section 2: Run Rate filters ----
  const [rrMonth, setRrMonth] = useState<number>(LATEST_DATA_DATE.month);
  const [rrCompYear, setRrCompYear] = useState<number>(2026);
  const [rrCompMonth, setRrCompMonth] = useState<number>(Math.max(1, LATEST_DATA_DATE.month - 1));
  const [rrDay, setRrDay] = useState<number>(LATEST_DATA_DATE.day);

  // ---- Forecast style per section (default Linear, never remembered) ----
  const [tgtMethod, setTgtMethod] = useState<MtdForecastMethod>('standard');
  const [rrMethod, setRrMethod] = useState<MtdForecastMethod>('standard');

  // Months selectable as "current" (dynamically updates when new months like Nov arrive)
  const selectableMonths = useMemo(() => {
    const maxSelectable = Math.min(12, Math.max(latestMonth, 10));
    return MONTH_NAMES.map((name, idx) => ({ name, value: idx + 1 })).filter(
      (m) => m.value <= maxSelectable
    );
  }, [latestMonth]);

  // Dynamically sync true daily summary rows from Supabase
  const fetchLiveData = async () => {
    setIsLoadingLive(true);
    try {
      const supabase = createClient();
      const { data: rows, error } = await supabase
        .from('summary_daily_metrics')
        .select('*')
        .order('date_id', { ascending: true });

      if (!error && rows && rows.length > 0) {
        setDailyRows(rows as DailyMetricRow[]);
        setIsLiveConnected(true);

        const lastRow = rows[rows.length - 1];
        if (lastRow?.date_id) {
          const parts = String(lastRow.date_id).split('-');
          const y = parseInt(parts[0], 10);
          const m = parseInt(parts[1], 10);
          const d = parseInt(parts[2], 10);
          if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
            setCurrentYear(y);
            setLatestMonth(m);
            setLatestDay(d);
            setTgtMonth(m);
            setTgtDay(d);
            setRrMonth(m);
            setRrCompMonth(Math.max(1, m - 1));
            setRrDay(d);
          }
        }
      }
    } catch (e) {
      console.warn('Could not fetch live Supabase summary_daily_metrics:', e);
    } finally {
      setIsLoadingLive(false);
    }
  };

  useEffect(() => {
    fetchLiveData();
  }, []);

  // Forecast estimates for each section's cutoff date (sql/65). Null = Linear only.
  const tgtEstimates = useForecastEstimates(
    isoDate(currentYear, tgtMonth, Math.min(tgtDay, getDaysInMonth(currentYear, tgtMonth))),
    isLiveConnected
  );
  const rrEstimates = useForecastEstimates(
    isoDate(currentYear, rrMonth, Math.min(rrDay, getDaysInMonth(currentYear, rrMonth))),
    isLiveConnected
  );
  // A style that is not available for this date falls back to Linear.
  const tgtActiveMethod: MtdForecastMethod = isForecastMethodAvailable(tgtEstimates, tgtMethod) ? tgtMethod : 'standard';
  const rrActiveMethod: MtdForecastMethod = isForecastMethodAvailable(rrEstimates, rrMethod) ? rrMethod : 'standard';

  const tgtData: RunRateComparisonPayload = useMemo(
    () =>
      calculateRunRateComparison(
        currentYear, tgtMonth, currentYear, Math.max(1, tgtMonth - 1), tgtDay, targets, dailyRows,
        buildMultipliers(tgtEstimates, tgtActiveMethod)
      ),
    [currentYear, tgtMonth, tgtDay, targets, dailyRows, tgtEstimates, tgtActiveMethod]
  );

  const rrData: RunRateComparisonPayload = useMemo(
    () =>
      calculateRunRateComparison(
        currentYear, rrMonth, rrCompYear, rrCompMonth, rrDay, targets, dailyRows,
        buildMultipliers(rrEstimates, rrActiveMethod)
      ),
    [currentYear, rrMonth, rrCompYear, rrCompMonth, rrDay, targets, dailyRows, rrEstimates, rrActiveMethod]
  );

  // Past month at full cutoff = final achievement, so no estimate is shown.
  const showEst = !(tgtMonth < latestMonth && tgtDay === getDayCap(tgtMonth, latestMonth, latestDay, currentYear));

  const handleTgtMonth = (m: number) => {
    setTgtMonth(m);
    setTgtDay(getDayCap(m, latestMonth, latestDay, currentYear));
  };

  const handleRrMonth = (m: number) => {
    setRrMonth(m);
    setRrDay(getDayCap(m, latestMonth, latestDay, currentYear));
  };

  // Export RR table to CSV
  const handleExportCsv = () => {
    const csvRows = [
      [`Forecast Style: ${FORECAST_METHOD_LABEL[rrActiveMethod]}`],
      ['Metric', `${rrData.comparison_month_label} Full`, `${rrData.current_month_label} MTD`, 'RR Proj', 'Diff', 'MoM %', 'Monthly Target', 'Vs Target %', `${rrData.comparison_month_label} Same Date`, 'Diff Same', '% Change Same', 'Vs Target Same %'],
      ...rrData.rows.map((r) => [
        `"${r.label}"`,
        r.comp_full_month,
        r.cur_mtd,
        r.rr_projected,
        r.diff_full,
        `${r.mom_full_pct}%`,
        r.target_val || '-',
        r.vs_target_pct ? `${r.vs_target_pct}%` : '-',
        r.comp_same_period,
        r.diff_same,
        `${r.mom_same_pct}%`,
        r.vs_target_same_pct ? `${r.vs_target_same_pct}%` : '-',
      ]),
    ];

    const csvContent = 'data:text/csv;charset=utf-8,' + csvRows.map((e) => e.join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `easy_gold_run_rate_${rrData.current_month_label}_vs_${rrData.comparison_month_label}_day${rrDay}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="w-full space-y-6 animate-in fade-in duration-300">


      {/* ==================================================================== */}
      {/* SECTION 1: TARGET TRACKING (UNIFIED IN SINGLE CARD BORDER)           */}
      {/* ==================================================================== */}
      <section className="space-y-3">
        <VisualTargetTrackingCockpit
          data={tgtData}
          showEst={showEst}
          isSkeleton={isLoadingLive}
          filterControls={
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end">
              <div className="flex flex-col gap-1.5">
                <label className={labelClass}>Select Month (2026)</label>
                <select
                  value={tgtMonth}
                  onChange={(e) => handleTgtMonth(parseInt(e.target.value, 10))}
                  className={selectClass}
                >
                  {selectableMonths.map((m) => (
                    <option key={`tgt-${m.name}`} value={m.value}>
                      {m.name} 2026
                    </option>
                  ))}
                </select>
              </div>
              <ForecastStyleSelect value={tgtMethod} onChange={setTgtMethod} estimates={tgtEstimates} />
              <CutoffSlider
                month={tgtMonth}
                day={tgtDay}
                onChange={setTgtDay}
                timeGonePct={tgtData.time_gone_pct}
                latestCapDay={latestDay}
                latestCapMonth={latestMonth}
                year={currentYear}
              />
            </div>
          }
        />
      </section>

      <TargetTrends year={currentYear} rows={dailyRows} targets={targets} loading={isLoadingLive} />

      {/* ==================================================================== */}
      {/* SECTION 2: RUN RATE                                                  */}
      {/* ==================================================================== */}
      <section className="space-y-3">
        <div className="bg-white rounded-2xl border border-slate-300/80 shadow-xs p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-black text-slate-900">
              <TrendingUp className="w-4 h-4 text-[#0c4ca3]" />
              <span>Run Rate (RR)</span>
            </div>
            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs shadow-xs transition-all"
              title="Export Run Rate Table to CSV"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
          </div>
          {isLoadingLive ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100" aria-busy="true">
              <div className="flex flex-col gap-1">
                <label className={labelClass}>Current Month (2026)</label>
                <Skeleton className="h-9 w-full rounded-xl" />
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass}>Comparison Period</label>
                <Skeleton className="h-9 w-full rounded-xl" />
              </div>
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Skeleton className="h-3 w-64" />
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-col gap-1">
              <label className={labelClass}>Current Month (2026)</label>
              <select
                value={rrMonth}
                onChange={(e) => handleRrMonth(parseInt(e.target.value, 10))}
                className={selectClass}
              >
                {selectableMonths.map((m) => (
                  <option key={`rr-curr-${m.name}`} value={m.value}>
                    {m.name} 2026
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className={labelClass}>Comparison Period</label>
              <select
                value={`${rrCompYear}-${rrCompMonth}`}
                onChange={(e) => {
                  const [y, m] = e.target.value.split('-').map(Number);
                  setRrCompYear(y);
                  setRrCompMonth(m);
                }}
                className={selectClass}
              >
                <optgroup label="2026 Months">
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={`rr-comp-2026-${name}`} value={`2026-${idx + 1}`}>
                      {name} 2026
                    </option>
                  ))}
                </optgroup>
                <optgroup label="2025 Historical (YoY)">
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={`rr-comp-2025-${name}`} value={`2025-${idx + 1}`}>
                      {name} 2025 (Last Year)
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            <ForecastStyleSelect value={rrMethod} onChange={setRrMethod} estimates={rrEstimates} />
            <CutoffSlider
              month={rrMonth}
              day={rrDay}
              onChange={setRrDay}
              timeGonePct={rrData.time_gone_pct}
              latestCapDay={latestDay}
              latestCapMonth={latestMonth}
              year={currentYear}
            />
          </div>
          )}
        </div>

        {isLoadingLive ? (
          <div className="bg-white rounded-2xl border border-slate-300/80 shadow-xs p-4 space-y-2.5" aria-busy="true">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 flex-1" />
              </div>
            ))}
          </div>
        ) : (
          <ClassicRunRateTables data={rrData} />
        )}
      </section>

      {!isLoadingLive && showEst && (
        <ForecastImpactTable data={tgtData} estimates={tgtEstimates} selected={tgtActiveMethod} />
      )}
    </div>
  );
}
