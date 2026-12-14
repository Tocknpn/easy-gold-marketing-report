import type { MonthlyMarketingTarget } from '../types/target.types';
import { calculateRunRateComparison, getDaysInMonth, MONTH_NAMES, type DailyMetricRow } from './targetData';

const fields: Record<string, 'target_nc' | 'buy_trans' | 'buy_weight_g' | 'sell_trans' | 'sell_weight_g'> = {
  nc: 'target_nc', buy_tx: 'buy_trans', buy_wt: 'buy_weight_g', sell_tx: 'sell_trans', sell_wt: 'sell_weight_g',
};

export function buildTargetTrends(year: number, targets: MonthlyMarketingTarget[], rows: DailyMetricRow[]) {
  const plan = targets.filter(t => t.year === year);
  const lastDays = MONTH_NAMES.map(() => 0);
  for (const row of rows) {
    if (!row.date_id.startsWith(year + '-')) continue;
    const index = Number(row.date_id.slice(5, 7)) - 1;
    lastDays[index] = Math.max(lastDays[index], Number(row.date_id.slice(8, 10)));
  }
  const latest = lastDays.reduce((last, day, i) => day ? i : last, -1);
  if (latest < 0 || plan.length !== 12 || !MONTH_NAMES.every((_, i) => plan.some(t => t.month === i + 1))) return null;

  const daysInYear = getDaysInMonth(year, 2) === 29 ? 366 : 365;
  let elapsed = 0;
  const closedTotals: Record<string, number> = {};
  const months = MONTH_NAMES.map((name, i) => {
    const days = getDaysInMonth(year, i + 1);
    const day = i === latest ? lastDays[i] : days;
    const pace = (elapsed + day) * 100 / daysInYear;
    elapsed += days;
    // Reuse the cockpit's unit conversions and actuals. Never invoke its offline sample data.
    const report = lastDays[i] ? calculateRunRateComparison(year, i + 1, year, i + 1, day, plan, rows) : null;
    const metrics = report?.monthly_tracking.metrics.map(m => {
      const annual = report.ytd_tracking.metrics.find(a => a.id === m.id)!;
      const priorPlan = plan.reduce((sum, t) => t.month <= i ? sum + Number(t[fields[m.id]]) : sum, 0);
      const due = m.target * day / days;
      // Project only the open month. Prior months stay at their recorded totals.
      const estimate = day < days ? Math.round(m.actual * (days / day)) : null;
      const runningEstimate = estimate == null ? null : (closedTotals[m.id] ?? 0) + estimate;
      if (day === days) closedTotals[m.id] = annual.ytd_actual;
      return {
        id: m.id, label: m.label,
        monthly: { actual: m.actual, target: m.target, due, estimate },
        yearly: { actual: annual.ytd_actual, target: annual.ytd_target, due: priorPlan + due, estimate: runningEstimate },
      };
    });
    return { name, day, days, metrics, pace };
  });
  return { months, latest, gap: lastDays.slice(0, latest).includes(0) };
}

export type TrendData = NonNullable<ReturnType<typeof buildTargetTrends>>;
