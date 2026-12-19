import { AlertTriangle, CheckCircle2, Sparkles, TrendingUp, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  BUSINESS_BENCHMARKS,
  analyzeBillsAgainstBenchmark,
  type BusinessTypeId,
} from '../lib/benchmarks'
import { formatRM } from '../lib/engine'
import type { Bill } from '../types'

interface HealthyAllocationAdvisorProps {
  bills: Bill[]
  currentSplitPercent: number
  loggedMonthlySales: number
  onApplySplitPercent: (pct: number) => void
}

export function HealthyAllocationAdvisor({
  bills,
  currentSplitPercent,
  loggedMonthlySales,
  onApplySplitPercent,
}: HealthyAllocationAdvisorProps) {
  const [selectedType, setSelectedType] = useState<BusinessTypeId>('fnb')

  const totalBillTargets = useMemo(
    () => bills.reduce((sum, b) => sum + b.targetAmount, 0),
    [bills],
  )

  const defaultEstSales = useMemo(() => {
    if (loggedMonthlySales > 0) return Math.max(Math.round(loggedMonthlySales), 1000)
    if (totalBillTargets > 0) return Math.round(totalBillTargets / 0.7)
    return 15000
  }, [loggedMonthlySales, totalBillTargets])

  const [estimatedSalesInput, setEstimatedSalesInput] = useState<string>(() =>
    String(defaultEstSales),
  )

  const profile = useMemo(
    () => BUSINESS_BENCHMARKS.find((b) => b.id === selectedType) ?? BUSINESS_BENCHMARKS[0],
    [selectedType],
  )

  const estimatedSales = Math.max(0, Number(estimatedSalesInput) || 0)

  const rows = useMemo(
    () => analyzeBillsAgainstBenchmark(bills, profile, estimatedSales),
    [bills, profile, estimatedSales],
  )

  const isApplied = currentSplitPercent === profile.recommendedBillSplitPct

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Healthy Category Allocation Guide
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Researched SME &amp; Profit First benchmarks by business model. Compare your bills and apply a healthy auto-split %.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onApplySplitPercent(profile.recommendedBillSplitPct)}
          disabled={isApplied}
          className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
            isApplied
              ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700'
          }`}
        >
          {isApplied
            ? `Applied (${profile.recommendedBillSplitPct}% Bills)`
            : `Apply ${profile.recommendedBillSplitPct}% Auto-Split`}
        </button>
      </div>

      {/* Business Type Selector */}
      <div className="flex flex-wrap gap-2">
        {BUSINESS_BENCHMARKS.map((item) => {
          const active = item.id === selectedType
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedType(item.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200 dark:ring-emerald-500'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {item.name}
            </button>
          )
        })}
      </div>

      {/* Summary Banner for Selected Profile */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Recommended Bill Split
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {profile.recommendedBillSplitPct}% to Bills
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{profile.goldenRule}</p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900/70 dark:bg-emerald-950/40">
          <p className="flex items-center gap-1 text-[11px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
            <Wallet className="h-3.5 w-3.5" />
            Healthy Net Cash Buffer
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">
            {profile.recommendedBufferPct}% Kept
          </p>
          <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-300">
            {profile.bufferBreakdown}
          </p>
        </div>
      </div>

      {/* Estimated Monthly Sales Input */}
      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>Estimate monthly sales (RM) to calculate healthy RM limits per category:</span>
        </div>
        <div className="relative w-full sm:w-44">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-bold text-slate-400">
            RM
          </span>
          <input
            type="number"
            min="0"
            step="500"
            value={estimatedSalesInput}
            onChange={(e) => setEstimatedSalesInput(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Category Breakdown Table */}
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {rows.map((row) => (
          <div
            key={row.benchmark.category}
            className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {row.benchmark.label}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
                  Healthy: {row.benchmark.minPct}%–{row.benchmark.maxPct}% (ideal {row.benchmark.idealPct}%)
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {row.benchmark.note}
                {estimatedSales > 0 && (
                  <span className="tabular-nums">
                    {' '}
                    &middot; Suggested budget:{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {formatRM(row.recommendedIdealRM)}
                    </strong>{' '}
                    ({formatRM(row.recommendedMinRM)}–{formatRM(row.recommendedMaxRM)})
                  </span>
                )}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:text-right">
              {row.status === 'empty' ? (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  No bills yet
                </span>
              ) : row.status === 'over' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-800 dark:bg-rose-950/70 dark:text-rose-200 tabular-nums">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Your bills: {row.actualPctOfRevenue}% ({formatRM(row.actualTargetRM)})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200 tabular-nums">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Your bills: {row.actualPctOfRevenue}% ({formatRM(row.actualTargetRM)})
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
