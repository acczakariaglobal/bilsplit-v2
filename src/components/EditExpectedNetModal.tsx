import { History, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { getChannelLabel, type FlattenedReceivable } from '../lib/cashflow'
import { formatRM, round2 } from '../lib/engine'
import type { SettlementRule } from '../types'

interface EditExpectedNetModalProps {
  receivable: FlattenedReceivable
  settlementRules: Record<string, SettlementRule>
  onClose: () => void
  onSave: (input: {
    lineId: string
    newNetExpectedAmount: number | null
    expectedSettlementDate: string
    settlementRef: string
    isOfficialFee: boolean
    reason: string
  }) => void
}

export function EditExpectedNetModal({
  receivable,
  settlementRules,
  onClose,
  onSave,
}: EditExpectedNetModalProps) {
  const { line } = receivable
  const [netInput, setNetInput] = useState<string>(
    line.netExpectedConfirmed === false ? '' : String(line.netExpectedAmount),
  )
  const [expectedDate, setExpectedDate] = useState<string>(line.expectedSettlementDate)
  const [settlementRef, setSettlementRef] = useState<string>(line.settlementRef ?? '')
  const [isOfficialFee, setIsOfficialFee] = useState<boolean>(Boolean(line.isOfficialFee))
  const [reason, setReason] = useState<string>('')

  const isBlank = netInput.trim() === ''
  const parsedNet = isBlank ? null : Math.max(0, round2(Number(netInput) || 0))
  const impliedDeduction = parsedNet === null ? null : round2(line.grossAmount - parsedNet)

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    onSave({
      lineId: line.id,
      newNetExpectedAmount: parsedNet,
      expectedSettlementDate: expectedDate,
      settlementRef,
      isOfficialFee,
      reason,
    })
  }

  const history = line.expectedHistory ?? []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs dark:bg-black/70">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Kemas Kini Jumlah Bersih Dijangka
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {getChannelLabel(line.channel, settlementRules)} &middot; Transaksi {receivable.saleDate} ({receivable.branch})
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
          {/* Gross Reference */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <span className="font-medium text-slate-600 dark:text-slate-400">
              Jumlah Jualan Kasar
            </span>
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatRM(line.grossAmount)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Jumlah Bersih Dijangka (RM)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  RM
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={netInput}
                  onChange={(e) => setNetInput(e.target.value)}
                  placeholder="Kosong = Belum disahkan"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  autoFocus
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Biarkan kosong untuk kekalkan status Belum Disahkan.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tarikh Deposit Dijangka
              </label>
              <input
                type="date"
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Live Implied Deduction Display */}
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs dark:border-amber-900/60 dark:bg-amber-950/30">
            {impliedDeduction === null ? (
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                Status: Belum disahkan (tiada jumlah bersih direka).
              </p>
            ) : (
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="font-semibold text-amber-950 dark:text-amber-200">
                    {isOfficialFee ? 'Caj Rasmi Penyedia:' : 'Anggaran Potongan (Tersirat):'}
                  </span>{' '}
                  <strong className="tabular-nums text-amber-900 dark:text-amber-100">
                    {formatRM(impliedDeduction)}
                  </strong>
                  <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                    Dikira sebagai Jumlah Kasar ({formatRM(line.grossAmount)}) &minus; Jumlah Bersih Dijangka ({formatRM(parsedNet!)}).
                  </p>
                </div>
                <label className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-amber-950 dark:text-amber-200">
                  <input
                    type="checkbox"
                    checked={isOfficialFee}
                    onChange={(e) => setIsOfficialFee(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  Caj rasmi penyedia
                </label>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                No. Rujukan / Catatan Penyelesaian
              </label>
              <input
                type="text"
                value={settlementRef}
                onChange={(e) => setSettlementRef(e.target.value)}
                placeholder="cth. GF-BATCH-1219"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Sebab Perubahan <span className="font-normal text-slate-400">(disimpan dalam sejarah)</span>
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="cth. Terima penyata harian GrabFood"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Change History Audit Log */}
          {history.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-600 uppercase dark:text-slate-300">
                <History className="h-3.5 w-3.5" />
                Sejarah Perubahan ({history.length})
              </div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
                {[...history].reverse().map((h, idx) => (
                  <div
                    key={`${h.changedAt}_${idx}`}
                    className="rounded-lg bg-white px-3 py-2 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between gap-2 tabular-nums">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {h.previousAmount === null ? 'Belum disahkan' : formatRM(h.previousAmount)}{' '}
                        &rarr;{' '}
                        {h.newAmount === null ? 'Belum disahkan' : formatRM(h.newAmount)}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(h.changedAt).toLocaleString('en-MY')}
                      </span>
                    </div>
                    {h.reason && (
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {h.reason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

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
              Simpan Perubahan
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
