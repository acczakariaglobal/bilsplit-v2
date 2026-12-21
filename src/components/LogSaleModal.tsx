import { ArrowRight, CheckCircle2, Sparkles, Wallet, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import {
  computeExpectedSettlementDate,
  getActiveChannels,
  getChannelLabel,
} from '../lib/cashflow'
import { formatDateISO, formatRM, round2, simulateAutoSplit } from '../lib/engine'
import type { Bill, PaymentChannel, SettlementRule } from '../types'

interface LogSaleModalProps {
  bills: Bill[]
  branches: string[]
  defaultBranch: string
  defaultAllocationPercent: number
  settlementRules: Record<string, SettlementRule>
  onClose: () => void
  onSubmit: (data: {
    amount: number
    date: string
    branch: string
    note?: string
    allocationPercent: number
    paymentInputs: Array<{
      channel: PaymentChannel
      grossAmount: number
      feeAmount?: number
      refundAmount?: number
      netExpectedAmount?: number | null
      expectedSettlementDate?: string
      isOfficialFee?: boolean
      settlementRef?: string
    }>
  }) => void
}

interface ChannelDraft {
  gross: string
  netExpected: string // Blank for delayed channels = Belum Disahkan (never fabricated!)
  refund: string
  expectedDate: string
  settlementRef: string
  isOfficialFee: boolean
}

export function LogSaleModal({
  bills,
  branches,
  defaultBranch,
  defaultAllocationPercent,
  settlementRules,
  onClose,
  onSubmit,
}: LogSaleModalProps) {
  const [date, setDate] = useState(formatDateISO())
  const [branch, setBranch] = useState(defaultBranch || branches[0] || 'Main Outlet')
  const [note, setNote] = useState('')
  const [allocationPercent, setAllocationPercent] = useState(defaultAllocationPercent)
  const [showDetails, setShowDetails] = useState(false)
  const [error, setError] = useState('')

  const activeChannels = useMemo(
    () => getActiveChannels(settlementRules),
    [settlementRules],
  )

  const [drafts, setDrafts] = useState<Record<string, ChannelDraft>>(() => {
    const initial: Record<string, ChannelDraft> = {}
    for (const ch of getActiveChannels(settlementRules)) {
      initial[ch] = {
        gross: '',
        netExpected: '',
        refund: '',
        expectedDate: '',
        settlementRef: '',
        isOfficialFee: false,
      }
    }
    return initial
  })

  const updateChannel = (
    channel: PaymentChannel,
    field: keyof ChannelDraft,
    value: string | boolean,
  ) => {
    setError('')
    setDrafts((prev) => {
      const current = prev[channel] ?? {
        gross: '',
        netExpected: '',
        refund: '',
        expectedDate: '',
        settlementRef: '',
        isOfficialFee: false,
      }
      return { ...prev, [channel]: { ...current, [field]: value } }
    })
  }

  const parsedLines = useMemo(() => {
    return activeChannels.map((channel) => {
      const rule = settlementRules[channel]
      const d = drafts[channel] ?? {
        gross: '',
        netExpected: '',
        refund: '',
        expectedDate: '',
        settlementRef: '',
        isOfficialFee: false,
      }
      const grossAmount = Math.max(0, round2(Number(d.gross) || 0))
      const refundAmount = Math.max(0, round2(Number(d.refund) || 0))
      const isDelayedProvider = channel !== 'cash' && rule && rule.days > 0

      // For delayed provider channels (Card / Delivery / custom T+N):
      // Leaving netExpected blank => null (Belum Disahkan — NEVER fabricated from default %)
      let netExpectedAmount: number | null
      if (isDelayedProvider) {
        netExpectedAmount =
          d.netExpected.trim() === ''
            ? null
            : Math.max(0, round2(Number(d.netExpected) || 0))
      } else {
        netExpectedAmount =
          d.netExpected.trim() !== ''
            ? Math.max(0, round2(Number(d.netExpected) || 0))
            : Math.max(0, round2(grossAmount - refundAmount))
      }

      const impliedDeduction =
        netExpectedAmount === null ? null : round2(grossAmount - netExpectedAmount)
      const autoDate = computeExpectedSettlementDate(date, rule)
      const expectedDate = d.expectedDate.trim() || autoDate

      return {
        channel,
        grossAmount,
        refundAmount,
        netExpectedAmount,
        impliedDeduction,
        isDelayedProvider,
        expectedDate,
        settlementRef: d.settlementRef.trim(),
        isOfficialFee: d.isOfficialFee,
      }
    })
  }, [activeChannels, drafts, date, settlementRules])

  const activeLines = parsedLines.filter((l) => l.grossAmount > 0)
  const totalGross = round2(activeLines.reduce((s, l) => s + l.grossAmount, 0))
  const totalImpliedDeductions = round2(
    activeLines.reduce(
      (s, l) => s + (l.impliedDeduction !== null && l.impliedDeduction > 0 ? l.impliedDeduction : 0),
      0,
    ),
  )
  const totalConfirmedNet = round2(
    activeLines.reduce((s, l) => s + (l.netExpectedAmount ?? 0), 0),
  )
  const unconfirmedCount = activeLines.filter((l) => l.netExpectedAmount === null).length

  const preview = useMemo(
    () => simulateAutoSplit(bills, totalConfirmedNet, allocationPercent),
    [bills, totalConfirmedNet, allocationPercent],
  )

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (activeLines.length === 0 || totalGross <= 0) {
      setError('Masukkan sekurang-kurangnya satu jumlah jualan kasar.')
      return
    }
    onSubmit({
      amount: totalConfirmedNet,
      date,
      branch,
      note: note.trim() || undefined,
      allocationPercent,
      paymentInputs: activeLines.map((l) => ({
        channel: l.channel,
        grossAmount: l.grossAmount,
        refundAmount: l.refundAmount,
        netExpectedAmount: l.netExpectedAmount,
        expectedSettlementDate: l.expectedDate,
        isOfficialFee: l.isOfficialFee,
        settlementRef: l.settlementRef || undefined,
      })),
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs dark:bg-black/70">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Rekod Jualan Harian &amp; Jumlah Bersih Dijangka
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Masukkan jumlah bersih dijangka masuk bank bagi Kad/Delivery, atau biar kosong untuk tanda Belum Disahkan.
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

          {/* Date, Branch, Split % */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tarikh Transaksi
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Cawangan
              </label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {branches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Auto-Split ke Bil</span>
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

          {/* Multi-Channel Payment Inputs */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wide text-slate-600 uppercase dark:text-slate-300">
                Pecahan Mengikut Saluran Bayaran (RM)
              </span>
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
              >
                {showDetails ? 'Sembunyi Tarikh & Rujukan' : 'Edit Tarikh Dijangka / Rujukan / Refund'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {parsedLines.map((line) => {
                const rule = settlementRules[line.channel]
                const draft = drafts[line.channel] ?? {
                  gross: '',
                  netExpected: '',
                  refund: '',
                  expectedDate: '',
                  settlementRef: '',
                  isOfficialFee: false,
                }
                return (
                  <div
                    key={line.channel}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {getChannelLabel(line.channel, settlementRules)}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {rule.days === 0 ? 'Serta-merta' : `Dijangka ${line.expectedDate}`}
                      </span>
                    </div>

                    <div className="mt-2 space-y-2">
                      <div className="relative">
                        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[11px] font-bold text-slate-400">
                          RM
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={draft.gross}
                          onChange={(e) => updateChannel(line.channel, 'gross', e.target.value)}
                          placeholder="Jumlah jualan kasar"
                          className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>

                      {/* Manual Expected Net field for delayed provider channels (Card, Delivery, custom T+N) */}
                      {line.isDelayedProvider && (
                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            Jumlah bersih dijangka masuk bank (biar kosong jika belum tahu)
                          </label>
                          <div className="relative">
                            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              RM
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={draft.netExpected}
                              onChange={(e) =>
                                updateChannel(line.channel, 'netExpected', e.target.value)
                              }
                              placeholder="Kosong = Belum disahkan"
                              className="w-full rounded-lg border border-emerald-300/80 bg-white py-1.5 pr-3 pl-9 text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-500 dark:border-emerald-900/70 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>
                        </div>
                      )}

                      {showDetails && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div>
                            <label className="block text-[10px] text-slate-500 dark:text-slate-400">
                              Tarikh Dijangka
                            </label>
                            <input
                              type="date"
                              value={draft.expectedDate || line.expectedDate}
                              onChange={(e) =>
                                updateChannel(line.channel, 'expectedDate', e.target.value)
                              }
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 dark:text-slate-400">
                              No. Rujukan / Catatan
                            </label>
                            <input
                              type="text"
                              value={draft.settlementRef}
                              onChange={(e) =>
                                updateChannel(line.channel, 'settlementRef', e.target.value)
                              }
                              placeholder="cth. Batch #12"
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 dark:text-slate-400">
                              Bayaran Balik (RM)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={draft.refund}
                              onChange={(e) =>
                                updateChannel(line.channel, 'refund', e.target.value)
                              }
                              placeholder="0.00"
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            />
                          </div>
                          {line.isDelayedProvider && (
                            <label className="flex items-center gap-1.5 pt-4 text-[10px] text-slate-600 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={draft.isOfficialFee}
                                onChange={(e) =>
                                  updateChannel(line.channel, 'isOfficialFee', e.target.checked)
                                }
                                className="accent-emerald-600"
                              />
                              Caj rasmi penyedia
                            </label>
                          )}
                        </div>
                      )}
                    </div>

                    {line.grossAmount > 0 && (
                      <div className="mt-2 border-t border-slate-200/70 pt-1.5 text-[11px] dark:border-slate-800">
                        {line.netExpectedAmount === null ? (
                          <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
                            <span className="font-semibold">Status: Belum disahkan</span>
                            <span>Tidak direka dari %</span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between tabular-nums">
                            <span className="text-slate-500 dark:text-slate-400">
                              {line.impliedDeduction && line.impliedDeduction > 0
                                ? `${line.isOfficialFee ? 'Caj rasmi' : 'Anggaran potongan'}: -${formatRM(line.impliedDeduction)}`
                                : 'Tiada potongan'}
                            </span>
                            <strong className="text-emerald-700 dark:text-emerald-400">
                              Bersih: {formatRM(line.netExpectedAmount)}
                            </strong>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Gross / Implied Deduction / Confirmed Net Summary Strip */}
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-950 sm:grid-cols-4">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Jumlah Kasar</span>
                <p className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatRM(totalGross)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Anggaran Potongan</span>
                <p className="font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                  -{formatRM(totalImpliedDeductions)}
                </p>
              </div>
              <div>
                <span className="text-emerald-700 dark:text-emerald-400">Bersih Disahkan</span>
                <p className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {formatRM(totalConfirmedNet)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Belum Disahkan</span>
                <p className="font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                  {unconfirmedCount} saluran
                </p>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Catatan <span className="font-normal text-slate-400">(pilihan)</span>
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="cth. Jualan shift petang + GrabFood & Foodpanda"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {/* Live Auto-Split Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-600 uppercase dark:text-slate-300">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Live Auto-Split Preview (Atas Jumlah Bersih Disahkan)
              </div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {allocationPercent}% Bil / {100 - allocationPercent}% Buffer
              </span>
            </div>

            {totalConfirmedNet <= 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {unconfirmedCount > 0
                  ? 'Semua saluran yang diisi masih Belum Disahkan — auto-split akan dikira atas jumlah bersih setelah disahkan.'
                  : 'Masukkan jumlah jualan di atas untuk lihat pecahan automatik ke bil bulanan.'}
              </p>
            ) : (
              <div className="space-y-2">
                {preview.allocations.length > 0 ? (
                  <div className="space-y-1.5">
                    {preview.allocations.map((alloc) => (
                      <div
                        key={alloc.billId}
                        className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 text-xs shadow-2xs dark:bg-slate-900"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                            {alloc.billName}
                          </span>
                          {alloc.reachedFull && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              100%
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
                    Semua bil sudah 100% penuh! Keseluruhan jualan bersih masuk ke Net Cash Buffer.
                  </p>
                )}

                <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-900/70 dark:bg-emerald-950/50">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-900 dark:text-emerald-200">
                    <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Net Cash Buffer Disimpan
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
              Batal
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
            >
              Simpan &amp; Auto-Split
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
