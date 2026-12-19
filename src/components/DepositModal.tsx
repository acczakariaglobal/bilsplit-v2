import { CheckSquare, Square, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import {
  getActiveChannels,
  getChannelLabel,
  type FlattenedReceivable,
} from '../lib/cashflow'
import { formatDateISO, formatRM, round2 } from '../lib/engine'
import type { PaymentChannel, SettlementRule } from '../types'

interface DepositModalProps {
  branches: string[]
  defaultBranch: string
  settlementRules: Record<string, SettlementRule>
  pendingReceivables: FlattenedReceivable[]
  preselectedLineId?: string
  onClose: () => void
  onSubmit: (data: {
    date: string
    channel: PaymentChannel
    branch: string
    amountReceived: number
    referenceNo?: string
    matchedPaymentLineIds: string[]
    note?: string
  }) => string | undefined
}

export function DepositModal({
  branches,
  defaultBranch,
  settlementRules,
  pendingReceivables,
  preselectedLineId,
  onClose,
  onSubmit,
}: DepositModalProps) {
  const activeChannels = useMemo(
    () => getActiveChannels(settlementRules),
    [settlementRules],
  )
  const preselected = pendingReceivables.find((r) => r.line.id === preselectedLineId)

  const [date, setDate] = useState(formatDateISO())
  const [channel, setChannel] = useState<PaymentChannel>(preselected?.line.channel ?? 'cash')
  const [branch, setBranch] = useState(preselected?.branch ?? defaultBranch)
  const [selectedIds, setSelectedIds] = useState<string[]>(
    preselected ? [preselected.line.id] : [],
  )
  const [amountReceived, setAmountReceived] = useState(
    preselected ? String(preselected.line.netExpectedAmount) : '',
  )
  const [referenceNo, setReferenceNo] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  const channelCandidates = useMemo(
    () => pendingReceivables.filter((r) => r.line.channel === channel && !r.line.depositId),
    [pendingReceivables, channel],
  )

  const expectedSelectedTotal = useMemo(() => {
    const idSet = new Set(selectedIds)
    return round2(
      channelCandidates
        .filter((r) => idSet.has(r.line.id))
        .reduce((sum, r) => sum + r.line.netExpectedAmount, 0),
    )
  }, [channelCandidates, selectedIds])

  const numericReceived = round2(Number(amountReceived) || 0)
  const variance = selectedIds.length > 0 ? round2(numericReceived - expectedSelectedTotal) : 0

  const toggleLine = (id: string) => {
    setError('')
    setSelectedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      const nextTotal = round2(
        channelCandidates
          .filter((r) => next.includes(r.line.id))
          .reduce((sum, r) => sum + r.line.netExpectedAmount, 0),
      )
      if (next.length > 0 && (!amountReceived || Number(amountReceived) === expectedSelectedTotal)) {
        setAmountReceived(String(nextTotal))
      }
      return next
    })
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!Number.isFinite(numericReceived) || numericReceived <= 0) {
      setError('Masukkan jumlah deposit sebenar yang diterima (RM).')
      return
    }
    const err = onSubmit({
      date,
      channel,
      branch,
      amountReceived: numericReceived,
      referenceNo: referenceNo.trim() || undefined,
      matchedPaymentLineIds: selectedIds,
      note: note.trim() || undefined,
    })
    if (err) {
      setError(err)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs dark:bg-black/70">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Rekod Deposit &amp; Padankan Bayaran
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Padankan deposit bank / payout penyedia dengan jualan dijangka (elak rekod berganda).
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tarikh Masuk Bank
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
                Saluran Bayaran
              </label>
              <select
                value={channel}
                onChange={(e) => {
                  setChannel(e.target.value as PaymentChannel)
                  setSelectedIds([])
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {activeChannels.map((ch) => (
                  <option key={ch} value={ch}>
                    {getChannelLabel(ch, settlementRules)}
                  </option>
                ))}
              </select>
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
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Jumlah Sebenar Diterima (RM)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-bold text-slate-400">
                  RM
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountReceived}
                  onChange={(e) => setAmountReceived(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                No. Rujukan Bank / Payout <span className="font-normal text-slate-400">(elak pendua)</span>
              </label>
              <input
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="cth. GF-20261219 / CDM-014"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Pending Sales Selection for Batch/Single Matching */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-bold tracking-wide text-slate-600 uppercase dark:text-slate-300">
                Pilih Jualan Dijangka Untuk Dipadankan ({channelCandidates.length})
              </label>
              {selectedIds.length > 0 && (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  Dijangka: {formatRM(expectedSelectedTotal)}
                </span>
              )}
            </div>

            {channelCandidates.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Tiada jualan {getChannelLabel(channel, settlementRules)} yang menunggu padanan. Anda masih boleh simpan sebagai deposit belum dipadankan.
              </div>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-800">
                {channelCandidates.map((item) => {
                  const checked = selectedIds.includes(item.line.id)
                  return (
                    <button
                      key={item.line.id}
                      type="button"
                      onClick={() => toggleLine(item.line.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition cursor-pointer ${
                        checked
                          ? 'bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-100'
                          : 'bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {checked ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-semibold">
                            {item.saleDate} &middot; {item.branch}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Dijangka {item.line.expectedSettlementDate}
                            {item.line.feeAmount > 0 ? ` · Caj ${formatRM(item.line.feeAmount)}` : ''}
                            {item.line.refundAmount > 0 ? ` · Refund ${formatRM(item.line.refundAmount)}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-bold tabular-nums">
                        {formatRM(item.line.netExpectedAmount)}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Variance Preview */}
          {selectedIds.length > 0 && numericReceived > 0 && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                Math.abs(variance) <= 0.01
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200'
              }`}
            >
              <div className="flex items-center justify-between font-semibold tabular-nums">
                <span>
                  {Math.abs(variance) <= 0.01
                    ? 'Sepadan tepat dengan jumlah dijangka'
                    : 'Perbezaan jumlah dikesan (akan ditanda Perlu Disemak)'}
                </span>
                <span>Beza: {formatRM(variance)}</span>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Nota <span className="font-normal text-slate-400">(pilihan)</span>
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="cth. Penolakan caj promosi tambahan GrabFood"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
            >
              Simpan &amp; Padankan
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
