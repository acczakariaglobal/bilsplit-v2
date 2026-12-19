import { ArrowRight, CheckCircle2, Sparkles, Wallet, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { formatDateISO, formatRM, simulateAutoSplit } from '../lib/engine'
import type { Bill } from '../types'

interface LogSaleModalProps {
  bills: Bill[]
  defaultAllocationPercent: number
  onClose: () => void
  onSubmit: (data: { amount: number; date: string; note?: string; allocationPercent: number }) => void
}

export function LogSaleModal({
  bills,
  defaultAllocationPercent,
  onClose,
  onSubmit,
}: LogSaleModalProps) {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(formatDateISO())
  const [note, setNote] = useState('')
  const [allocationPercent, setAllocationPercent] = useState(defaultAllocationPercent)
  const [error, setError] = useState('')

  const numericAmount = Number(amount) || 0
  const preview = useMemo(
    () => simulateAutoSplit(bills, numericAmount, allocationPercent),
    [bills, numericAmount, allocationPercent],
  )

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Enter today’s total sales amount in RM.')
      return
    }
    onSubmit({
      amount: numericAmount,
      date,
      note: note.trim() || undefined,
      allocationPercent,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs dark:bg-black/70">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Log Daily Sales</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-splits into unpaid bills by priority &amp; keeps the rest as cash buffer.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Total Daily Sales (RM)
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-base font-bold text-slate-400 dark:text-slate-500">
                RM
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value)
                  setError('')
                }}
                placeholder="1500.00"
                className="w-full rounded-xl border border-slate-300 bg-white py-3 pr-4 pl-13 text-lg font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                autoFocus
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Sale Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center justify-between text-sm font-medium text-slate-700 dark:text-slate-300">
                <span>Split to Bills</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {allocationPercent}%
                </span>
              </label>
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                value={allocationPercent}
                onChange={(e) => setAllocationPercent(Number(e.target.value))}
                className="mt-2 w-full accent-emerald-600 cursor-pointer"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Note <span className="font-normal text-slate-400 dark:text-slate-500">(optional)</span>
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Walk-in + GrabFood + QR Pay"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          {/* Live Auto-Split Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-600 uppercase dark:text-slate-300">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Live Auto-Split Preview
              </div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {allocationPercent}% Bills / {100 - allocationPercent}% Cash Buffer
              </span>
            </div>

            {numericAmount <= 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your sales amount above to see how BilSplit automatically distributes it across unpaid bills.
              </p>
            ) : (
              <div className="space-y-2.5">
                {preview.allocations.length > 0 ? (
                  <div className="space-y-1.5">
                    {preview.allocations.map((alloc) => (
                      <div
                        key={alloc.billId}
                        className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-xs shadow-2xs dark:bg-slate-900"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                            {alloc.billName}
                          </span>
                          {alloc.reachedFull && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              100% Full
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          +{formatRM(alloc.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-white px-3 py-2 text-xs text-emerald-700 dark:bg-slate-900 dark:text-emerald-300">
                    All unpaid bills are already 100% funded! Entire sale rolls into Net Cash Buffer.
                  </p>
                )}

                <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-900/70 dark:bg-emerald-950/50">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-900 dark:text-emerald-200">
                    <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Net Cash Buffer Kept
                    {preview.surplusToBuffer > 0 && (
                      <span className="font-normal text-emerald-700 dark:text-emerald-300">
                        (incl. {formatRM(preview.surplusToBuffer)} rollover)
                      </span>
                    )}
                  </div>
                  <span className="font-bold text-emerald-900 dark:text-emerald-100 tabular-nums">
                    +{formatRM(preview.netCashBufferAdded)}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
            >
              Save &amp; Auto-Split
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
