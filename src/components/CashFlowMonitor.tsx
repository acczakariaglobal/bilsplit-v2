import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Building,
  Calendar,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Info,
  Landmark,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  buildCashFlowProjection,
  computeCashFlowPosition,
  computeHistoricalSalesForecast,
  evaluateCashFlowAlerts,
  flattenReceivables,
  getActiveChannels,
  getChannelLabel,
  getImpliedDeduction,
  parseISODate,
  summarizeByChannel,
} from '../lib/cashflow'
import { diffDays, formatDateISO, formatRM, startOfDay } from '../lib/engine'
import { downloadCashFlowProjectionPdf } from '../lib/export'
import type { AppState, ReceivableStatus } from '../types'
import { CollapsibleSection } from './CollapsibleSection'

interface CashFlowMonitorProps {
  state: AppState
  onOpenDepositModal: (preselectedLineId?: string) => void
  onEditExpectedNet: (lineId: string) => void
  onAcceptVariance: (lineId: string) => void
  onQuickConfirmReceived: (lineId: string) => void
  onDeleteDeposit: (depositId: string) => void
  onAutoMatchDeposits: () => void
  onExportCashFlowCsv: (filters: {
    branch: string
    channel: string
    dateRangeDays: number
    startDate?: string
    endDate?: string
  }) => void
  autoMatchMessage?: string
}

const STATUS_STYLE: Record<ReceivableStatus, { label: string; cls: string }> = {
  unconfirmed: {
    label: 'Belum Disahkan',
    cls: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  },
  received: {
    label: 'Telah Diterima',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  },
  expected: {
    label: 'Dijangka Diterima',
    cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
  },
  overdue: {
    label: 'Lewat',
    cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  },
  needs_review: {
    label: 'Perlu Disemak',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  },
}

export function CashFlowMonitor({
  state,
  onOpenDepositModal,
  onEditExpectedNet,
  onAcceptVariance,
  onQuickConfirmReceived,
  onDeleteDeposit,
  onAutoMatchDeposits,
  onExportCashFlowCsv,
  autoMatchMessage,
}: CashFlowMonitorProps) {
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [channelFilter, setChannelFilter] = useState<string>('all')
  const [dateRangeMode, setDateRangeMode] = useState<'7' | '14' | '30' | 'all' | 'custom'>('30')
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date()
    d.setDate(d.getDate() - 14)
    return formatDateISO(d)
  })
  const [customEndDate, setCustomEndDate] = useState<string>(() => formatDateISO())
  const [summaryMode, setSummaryMode] = useState<'daily' | 'weekly'>('daily')
  const [projectionRangeMode, setProjectionRangeMode] = useState<'7' | '14' | '30' | 'custom'>('14')
  const [projectionStartDate, setProjectionStartDate] = useState<string>(() => formatDateISO())
  const [projectionEndDate, setProjectionEndDate] = useState<string>(() => {
    const d = new Date()
    d.setDate(d.getDate() + 13)
    return formatDateISO(d)
  })
  const [selectedProjectionDate, setSelectedProjectionDate] = useState<string | null>(null)
  const [includeSalesForecast, setIncludeSalesForecast] = useState<boolean>(true)
  const [exportingProjPdf, setExportingProjPdf] = useState<boolean>(false)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    channelSummary: false,
    periodSummary: false,
    receivables: false,
    deposits: false,
    projection: false,
  })

  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))

  const allExpanded = Object.values(openSections).every(Boolean)
  const handleToggleAllSections = () => {
    const next = !allExpanded
    setOpenSections({
      channelSummary: next,
      periodSummary: next,
      receivables: next,
      deposits: next,
      projection: next,
    })
  }

  const today = useMemo(() => new Date(), [])

  const { cutoffStartISO, cutoffEndISO } = useMemo(() => {
    if (dateRangeMode === 'custom') {
      const s = customStartDate || '1970-01-01'
      const e = customEndDate || '9999-12-31'
      return s <= e ? { cutoffStartISO: s, cutoffEndISO: e } : { cutoffStartISO: e, cutoffEndISO: s }
    }
    if (dateRangeMode === 'all') {
      return { cutoffStartISO: '1970-01-01', cutoffEndISO: '9999-12-31' }
    }
    const d = new Date(today)
    d.setDate(d.getDate() - Number(dateRangeMode))
    return { cutoffStartISO: formatDateISO(d), cutoffEndISO: '9999-12-31' }
  }, [today, dateRangeMode, customStartDate, customEndDate])

  const position = useMemo(
    () => computeCashFlowPosition(state, { branch: branchFilter, today }),
    [state, branchFilter, today],
  )

  const alerts = useMemo(
    () => evaluateCashFlowAlerts(state, today, branchFilter),
    [state, today, branchFilter],
  )

  const forecastStats = useMemo(
    () => computeHistoricalSalesForecast(state, branchFilter),
    [state, branchFilter],
  )

  const todayISO = useMemo(() => formatDateISO(today), [today])

  const effectiveProjectionDays = useMemo(() => {
    if (projectionRangeMode !== 'custom') return Number(projectionRangeMode)
    const s = parseISODate(projectionStartDate || todayISO)
    const e = parseISODate(projectionEndDate || projectionStartDate || todayISO)
    const span = diffDays(startOfDay(s), startOfDay(e)) + 1
    return Math.max(1, Math.min(90, span))
  }, [projectionRangeMode, projectionStartDate, projectionEndDate, todayISO])

  const projection = useMemo(() => {
    const startObj = parseISODate(projectionStartDate || todayISO)
    const offsetFromToday = diffDays(startOfDay(today), startOfDay(startObj))

    if (offsetFromToday > 0) {
      // Simulate continuously from today through (startDate + effectiveProjectionDays), then slice from startDate
      const totalDaysNeeded = Math.min(180, offsetFromToday + effectiveProjectionDays)
      const full = buildCashFlowProjection(state, totalDaysNeeded, today, branchFilter, {
        includeSalesForecast,
      })
      return full.slice(offsetFromToday, offsetFromToday + effectiveProjectionDays)
    }

    return buildCashFlowProjection(state, effectiveProjectionDays, startObj, branchFilter, {
      includeSalesForecast,
    })
  }, [
    state,
    effectiveProjectionDays,
    projectionStartDate,
    today,
    todayISO,
    branchFilter,
    includeSalesForecast,
  ])

  const selectedProjectionRow = useMemo(() => {
    if (!selectedProjectionDate) return null
    return projection.find((p) => p.date === selectedProjectionDate) ?? null
  }, [projection, selectedProjectionDate])

  const allReceivables = useMemo(
    () => flattenReceivables(state.sales, state.settings.settlementRules, today),
    [state.sales, state.settings.settlementRules, today],
  )

  const filteredReceivables = useMemo(() => {
    return allReceivables.filter((r) => {
      if (branchFilter !== 'all' && r.branch !== branchFilter) return false
      if (channelFilter !== 'all' && r.line.channel !== channelFilter) return false
      if (r.saleDate < cutoffStartISO || r.saleDate > cutoffEndISO) return false
      return true
    })
  }, [allReceivables, branchFilter, channelFilter, cutoffStartISO, cutoffEndISO])

  const activeChannels = useMemo(
    () => getActiveChannels(state.settings.settlementRules),
    [state.settings.settlementRules],
  )

  const channelSummary = useMemo(
    () => summarizeByChannel(filteredReceivables, state.settings.settlementRules),
    [filteredReceivables, state.settings.settlementRules],
  )

  const filteredDeposits = useMemo(() => {
    return state.deposits.filter((d) => {
      if (branchFilter !== 'all' && d.branch !== branchFilter) return false
      if (channelFilter !== 'all' && d.channel !== channelFilter) return false
      if (d.date < cutoffStartISO || d.date > cutoffEndISO) return false
      return true
    })
  }, [state.deposits, branchFilter, channelFilter, cutoffStartISO, cutoffEndISO])

  // Daily or Weekly grouping by date/week
  const periodSummary = useMemo(() => {
    const groups = new Map<
      string,
      { label: string; gross: number; fees: number; refunds: number; net: number; received: number; pending: number }
    >()
    for (const r of filteredReceivables) {
      let key = r.saleDate
      if (summaryMode === 'weekly') {
        const d = new Date(r.saleDate)
        const day = d.getDay()
        const diffToMon = (day === 0 ? -6 : 1) - day
        d.setDate(d.getDate() + diffToMon)
        key = `Minggu ${formatDateISO(d)}`
      }
      const cur = groups.get(key) ?? {
        label: key,
        gross: 0,
        fees: 0,
        refunds: 0,
        net: 0,
        received: 0,
        pending: 0,
      }
      cur.gross = Math.round((cur.gross + r.line.grossAmount) * 100) / 100
      cur.fees = Math.round((cur.fees + r.line.feeAmount) * 100) / 100
      cur.refunds = Math.round((cur.refunds + r.line.refundAmount) * 100) / 100
      cur.net = Math.round((cur.net + r.line.netExpectedAmount) * 100) / 100
      if (r.effectiveStatus === 'received' || r.line.status === 'needs_review') {
        cur.received = Math.round((cur.received + r.line.receivedAmount) * 100) / 100
      } else {
        cur.pending = Math.round((cur.pending + r.line.netExpectedAmount) * 100) / 100
      }
      groups.set(key, cur)
    }
    return Array.from(groups.values()).sort((a, b) => b.label.localeCompare(a.label))
  }, [filteredReceivables, summaryMode])

  const unmatchedDepositsCount = state.deposits.filter((d) => d.status === 'unmatched').length

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Pemantauan Cash Flow Restoran
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Kedudukan tunai sebenar, wang dalam transit, peruntukan komitmen &amp; padanan deposit tanpa kiraan berganda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onExportCashFlowCsv({
                branch: branchFilter,
                channel: channelFilter,
                dateRangeDays:
                  dateRangeMode === 'all' || dateRangeMode === 'custom'
                    ? 0
                    : Number(dateRangeMode),
                startDate: dateRangeMode === 'custom' ? cutoffStartISO : undefined,
                endDate: dateRangeMode === 'custom' ? cutoffEndISO : undefined,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Export CSV
          </button>

          {unmatchedDepositsCount > 0 && (
            <button
              type="button"
              onClick={onAutoMatchDeposits}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              Auto-Padan ({unmatchedDepositsCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenDepositModal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Rekod &amp; Padan Deposit
          </button>
        </div>
      </div>

      {autoMatchMessage && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200">
          {autoMatchMessage}
        </div>
      )}

      {/* Filter Bar: Date Range (Preset + Custom Dari-Hingga), Branch, Payment Channel */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <select
          value={dateRangeMode}
          onChange={(e) =>
            setDateRangeMode(e.target.value as '7' | '14' | '30' | 'all' | 'custom')
          }
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="7">7 Hari Lepas</option>
          <option value="14">14 Hari Lepas</option>
          <option value="30">30 Hari Lepas</option>
          <option value="all">Semua Tarikh</option>
          <option value="custom">Pilih Julat Tarikh...</option>
        </select>

        {dateRangeMode === 'custom' && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/60 px-2.5 py-1 dark:border-emerald-900/70 dark:bg-emerald-950/35">
            <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              Dari
            </span>
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              aria-label="Tarikh mula penapis"
              className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              hingga
            </span>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              aria-label="Tarikh akhir penapis"
              className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        )}

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="all">Semua Cawangan</option>
          {state.settings.branches.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>

        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="all">Semua Kaedah Bayaran</option>
          {activeChannels.map((ch) => (
            <option key={ch} value={ch}>
              {getChannelLabel(ch, state.settings.settlementRules)}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleToggleAllSections}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          {allExpanded ? (
            <>
              <ChevronsDownUp className="h-3.5 w-3.5" />
              Minimize Semua
            </>
          ) : (
            <>
              <ChevronsUpDown className="h-3.5 w-3.5" />
              Buka Semua
            </>
          )}
        </button>
      </div>

      {/* Cash Flow Alerts */}
      {alerts.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-900/60 dark:bg-rose-950/25">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-rose-800 uppercase dark:text-rose-300">
            <AlertOctagon className="h-4 w-4" />
            Amaran Cash Flow ({alerts.length})
          </div>
          <div className="thin-scroll max-h-56 space-y-2 overflow-y-auto pr-1">
            {alerts.map((a) => (
              <div
                key={a.id}
                className={`flex flex-col gap-2 rounded-xl border px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                  a.severity === 'critical'
                    ? 'border-rose-200 bg-white text-rose-950 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-100'
                    : 'border-amber-200 bg-white text-amber-950 dark:border-amber-900 dark:bg-slate-900 dark:text-amber-100'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      a.severity === 'critical'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <div>
                    <p className="font-bold">{a.title}</p>
                    <p className="mt-0.5 text-slate-600 dark:text-slate-400">{a.detail}</p>
                  </div>
                </div>
                {a.type === 'variance_mismatch' && a.lineId && (
                  <button
                    type="button"
                    onClick={() => onAcceptVariance(a.lineId!)}
                    className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-amber-700 cursor-pointer"
                    title="Terima jumlah deposit sebenar sebagai jumlah bersih akhir & rekod dalam sejarah perubahan"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Terima &amp; Laraskan Beza
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* True Cash Position Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
            <span>Tunai Premis &amp; Bank</span>
            <Landmark className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatRM(position.totalCashAndBank)}
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <div className="flex justify-between">
              <span className="inline-flex items-center gap-1">
                <Banknote className="h-3.5 w-3.5" /> Tunai di premis:
              </span>
              <strong className="text-slate-800 dark:text-slate-200">
                {formatRM(position.cashOnHandBalance)}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="inline-flex items-center gap-1">
                <Building className="h-3.5 w-3.5" /> Baki bank:
              </span>
              <strong className="text-slate-800 dark:text-slate-200">
                {formatRM(position.bankBalance)}
              </strong>
            </div>
          </div>
        </div>

        <div
          className={`rounded-2xl border p-4 shadow-2xs ${
            position.freeAvailableCash >= 0
              ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/70 dark:bg-emerald-950/35'
              : 'border-rose-200 bg-rose-50/70 dark:border-rose-900/70 dark:bg-rose-950/35'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 uppercase dark:text-emerald-300">
            <span>Baki Bebas Digunakan</span>
            <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">
            {formatRM(position.freeAvailableCash)}
          </p>
          <p className="mt-1.5 text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
            Tidak termasuk wang belum diterima &amp; sudah tolak peruntukan komitmen ({formatRM(position.commitmentsAllocatedUnpaid)}).
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
            <span>Jualan Belum Diterima</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatRM(position.salesUnreceivedInTransit)}
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <div className="flex justify-between">
              <span>Kad &amp; Delivery (transit):</span>
              <strong className="text-amber-700 dark:text-amber-400">
                {formatRM(position.salesUnreceivedInTransit)}
              </strong>
            </div>
            <div className="flex justify-between">
              <span>Tunai belum bank-in:</span>
              <strong className="text-slate-700 dark:text-slate-300">
                {formatRM(position.cashPendingBankIn)}
              </strong>
            </div>
            {position.unconfirmedReceivablesCount > 0 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-300">
                <span>Belum disahkan ({position.unconfirmedReceivablesCount}):</span>
                <strong>Kasar {formatRM(position.unconfirmedGrossAmount)}</strong>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
            <span>Komitmen &amp; Supplier</span>
            <CheckCircle2 className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatRM(position.commitmentsAllocatedUnpaid)}
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <div className="flex justify-between">
              <span>Diperuntukkan (belum bayar):</span>
              <strong className="text-emerald-700 dark:text-emerald-400">
                {formatRM(position.commitmentsAllocatedUnpaid)}
              </strong>
            </div>
            <div className="flex justify-between">
              <span>Sudah dibayar / Perlu lagi:</span>
              <strong className="text-slate-700 dark:text-slate-300">
                {formatRM(position.commitmentsPaid)} / {formatRM(position.commitmentsStillNeeded)}
              </strong>
            </div>
          </div>
        </div>
      </section>

      {/* Channel Summary Table */}
      <CollapsibleSection
        title="Ringkasan Mengikut Saluran Bayaran"
        subtitle="Jumlah kasar, caj/komisen, refund, bersih dijangka & belum diterima"
        open={openSections.channelSummary}
        onToggle={() => toggleSection('channelSummary')}
        badge={
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
            {channelSummary.length} saluran
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900">
              <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-3">Saluran</th>
                <th className="py-2.5 px-2 text-right">Kasar</th>
                <th className="py-2.5 px-2 text-right">Caj / Komisen</th>
                <th className="py-2.5 px-2 text-right">Refund</th>
                <th className="py-2.5 px-2 text-right">Bersih Dijangka</th>
                <th className="py-2.5 px-2 text-right">Telah Diterima</th>
                <th className="py-2.5 pl-2 text-right">Belum Diterima</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {channelSummary.map((row) => (
                <tr key={row.channel} className="text-slate-800 dark:text-slate-200">
                  <td className="py-2.5 pr-3 font-semibold">
                    {row.label}{' '}
                    <span className="font-normal text-slate-400">({row.transactionCount})</span>
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatRM(row.grossAmount)}</td>
                  <td className="py-2.5 px-2 text-right text-amber-700 dark:text-amber-400 tabular-nums">
                    -{formatRM(row.feeAmount)}
                  </td>
                  <td className="py-2.5 px-2 text-right text-rose-700 dark:text-rose-400 tabular-nums">
                    -{formatRM(row.refundAmount)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-bold tabular-nums">
                    {formatRM(row.netExpectedAmount)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatRM(row.receivedAmount)}
                  </td>
                  <td className="py-2.5 pl-2 text-right font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                    {formatRM(row.pendingAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Daily / Weekly Summary */}
      <CollapsibleSection
        title={`Ringkasan ${summaryMode === 'daily' ? 'Harian' : 'Mingguan'}`}
        subtitle="Pecahan jualan kasar, potongan, bersih diterima & belum masuk"
        open={openSections.periodSummary}
        onToggle={() => toggleSection('periodSummary')}
        badge={
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
            {periodSummary.length} tempoh
          </span>
        }
        actions={
          <div className="inline-flex rounded-xl border border-slate-200 p-0.5 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setSummaryMode('daily')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                summaryMode === 'daily'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Harian
            </button>
            <button
              type="button"
              onClick={() => setSummaryMode('weekly')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                summaryMode === 'weekly'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Mingguan
            </button>
          </div>
        }
      >

        {periodSummary.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tiada rekod jualan bagi penapis yang dipilih.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900">
                <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3">Tempoh</th>
                  <th className="py-2 px-2 text-right">Kasar</th>
                  <th className="py-2 px-2 text-right">Caj + Refund</th>
                  <th className="py-2 px-2 text-right">Bersih</th>
                  <th className="py-2 px-2 text-right">Diterima</th>
                  <th className="py-2 pl-2 text-right">Belum Masuk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {periodSummary.map((row) => (
                  <tr key={row.label} className="text-slate-800 dark:text-slate-200">
                    <td className="py-2 pr-3 font-semibold tabular-nums">{row.label}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatRM(row.gross)}</td>
                    <td className="py-2 px-2 text-right text-amber-700 dark:text-amber-400 tabular-nums">
                      -{formatRM(row.fees + row.refunds)}
                    </td>
                    <td className="py-2 px-2 text-right font-bold tabular-nums">{formatRM(row.net)}</td>
                    <td className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatRM(row.received)}
                    </td>
                    <td className="py-2 pl-2 text-right text-amber-700 dark:text-amber-300 tabular-nums">
                      {formatRM(row.pending)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleSection>

      {/* Incoming Receivables Tracking */}
      <CollapsibleSection
        title="Jejak Wang Masuk & Status Penyelesaian"
        subtitle="Tarikh penerimaan automatik mengikut kaedah bayaran dan hari bekerja"
        open={openSections.receivables}
        onToggle={() => toggleSection('receivables')}
        badge={
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
            {filteredReceivables.length} transaksi
          </span>
        }
      >

        {filteredReceivables.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tiada transaksi bagi penapis ini.
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredReceivables.map((item) => {
              const st = STATUS_STYLE[item.effectiveStatus]
              const isUnconfirmed = item.effectiveStatus === 'unconfirmed'
              const isPending =
                item.effectiveStatus === 'expected' ||
                item.effectiveStatus === 'overdue' ||
                isUnconfirmed
              const implied = getImpliedDeduction(item.line)
              const historyCount = item.line.expectedHistory?.length ?? 0
              return (
                <div
                  key={item.line.id}
                  className="flex flex-col gap-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {getChannelLabel(item.line.channel, state.settings.settlementRules)}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>
                        {st.label}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {item.branch} &middot; Transaksi {item.saleDate}
                      </span>
                      {item.line.settlementRef && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Ruj: {item.line.settlementRef}
                        </span>
                      )}
                      {historyCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                          <History className="h-2.5 w-2.5" />
                          {historyCount} suntingan
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      Kasar {formatRM(item.line.grossAmount)}
                      {implied !== null && implied > 0
                        ? ` · ${item.line.isOfficialFee ? 'Caj rasmi' : 'Anggaran potongan'} -${formatRM(implied)}`
                        : ''}
                      {' · '}
                      <strong>Dijangka: {item.line.expectedSettlementDate}</strong>
                      {item.line.receivedDate ? ` · Sebenar: ${item.line.receivedDate}` : ''}
                    </p>
                    {item.line.reviewNote && (
                      <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                        {item.line.reviewNote}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <div className="text-right tabular-nums">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {isUnconfirmed ? 'Belum disahkan' : formatRM(item.line.netExpectedAmount)}
                      </p>
                      {item.line.status === 'received' && item.line.receivedDate && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          Diterima {formatRM(item.line.receivedAmount)}
                        </p>
                      )}
                      {item.line.status === 'needs_review' && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">
                          Diterima {formatRM(item.line.receivedAmount)} (Beza {formatRM(item.line.varianceAmount)})
                        </p>
                      )}
                    </div>
                    {item.line.status === 'needs_review' && (
                      <button
                        type="button"
                        onClick={() => onAcceptVariance(item.line.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                        title="Terima jumlah deposit sebenar & selesaikan amaran beza"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Terima &amp; Laraskan
                      </button>
                    )}
                    {isPending && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditExpectedNet(item.line.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          title="Kemas kini jumlah bersih dijangka & lihat sejarah perubahan"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          {isUnconfirmed ? 'Isi Bersih' : 'Edit'}
                        </button>
                        {!isUnconfirmed && (
                          <button
                            type="button"
                            onClick={() => onQuickConfirmReceived(item.line.id)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            title="Sahkan diterima tepat seperti jumlah dijangka"
                          >
                            Sahkan
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenDepositModal(item.line.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          Padan
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CollapsibleSection>

      {/* Deposit Reconciliation Ledger */}
      <CollapsibleSection
        title="Rekod Deposit & Padanan Bank"
        subtitle="Deposit sebenar yang dipadankan dengan transaksi jualan"
        open={openSections.deposits}
        onToggle={() => toggleSection('deposits')}
        badge={
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
            {filteredDeposits.length} rekod
          </span>
        }
      >

        {filteredDeposits.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Belum ada rekod deposit bank. Klik &ldquo;Rekod &amp; Padan Deposit&rdquo; apabila wang masuk ke akaun bank.
          </p>
        ) : (
          <div className="space-y-2">
            {filteredDeposits.map((dep) => (
              <div
                key={dep.id}
                className="flex flex-col gap-2 rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {dep.date} &middot; {getChannelLabel(dep.channel, state.settings.settlementRules)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        dep.status === 'matched'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                          : dep.status === 'variance'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {dep.status === 'matched'
                        ? 'Sepadan'
                        : dep.status === 'variance'
                          ? `Beza ${formatRM(dep.varianceAmount)}`
                          : 'Belum Dipadankan'}
                    </span>
                    {dep.referenceNo && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Ruj: {dep.referenceNo}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {dep.branch} &middot; Dipadankan dengan {dep.matchedPaymentLineIds.length} transaksi
                    {dep.note ? ` · ${dep.note}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    +{formatRM(dep.amountReceived)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteDeposit(dep.id)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-900 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                    title="Padam rekod deposit & kembalikan status transaksi"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CollapsibleSection>

      {/* Cash Flow Projection (7 / 14 / 30 days + Selected Date) */}
      <CollapsibleSection
        title={`Unjuran Baki Tunai (${effectiveProjectionDays} Hari dari ${projectionStartDate})`}
        subtitle={
          includeSalesForecast && forecastStats.hasHistory
            ? `Unjuran Pintar · Hari Biasa ~${formatRM(forecastStats.weekdayAvgNet)}/hari · Hujung Minggu ~${formatRM(forecastStats.weekendAvgNet)}/hari`
            : 'Mod Konservatif (Disahkan Sahaja)'
        }
        open={openSections.projection}
        onToggle={() => toggleSection('projection')}
        badge={
          projection.length > 0 ? (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 tabular-nums">
              Akhir: {formatRM(projection[projection.length - 1].projectedFreeCash)}
            </span>
          ) : undefined
        }
        actions={
          <button
            type="button"
            disabled={exportingProjPdf || projection.length === 0}
            onClick={async () => {
              if (exportingProjPdf || projection.length === 0) return
              setExportingProjPdf(true)
              try {
                await downloadCashFlowProjectionPdf({
                  businessName: state.settings.businessName,
                  branchLabel: branchFilter === 'all' ? 'Semua Cawangan' : branchFilter,
                  startDate: projection[0].date,
                  endDate: projection[projection.length - 1].date,
                  includeSalesForecast,
                  forecastStats,
                  projection,
                })
              } finally {
                setExportingProjPdf(false)
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            title="Muat turun jadual Unjuran Baki Tunai dalam bentuk PDF"
          >
            <FileText className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
            {exportingProjPdf ? 'Menjana...' : 'PDF'}
          </button>
        }
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {includeSalesForecast && forecastStats.hasHistory
              ? `Unjuran Pintar: purata Hari Biasa ~${formatRM(forecastStats.weekdayAvgNet)}/hari · Hujung Minggu ~${formatRM(forecastStats.weekendAvgNet)}/hari (${forecastStats.operatingDays} hari sejarah, ikut T+hari bekerja).`
              : 'Mod Konservatif: hanya kira wang dalam transit yang sudah direkod & komitmen bil belum dibayar.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {/* Selected Start Date (and End Date when custom range) Picker */}
            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-950">
              <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <input
                type="date"
                value={projectionStartDate}
                onChange={(e) => {
                  const val = e.target.value || todayISO
                  setProjectionStartDate(val)
                  setSelectedProjectionDate(val)
                }}
                aria-label="Pilih tarikh mula unjuran"
                className="bg-transparent text-xs font-semibold text-slate-800 outline-none dark:text-slate-200"
              />
              {projectionRangeMode === 'custom' && (
                <>
                  <span className="text-[11px] text-slate-400">&rarr;</span>
                  <input
                    type="date"
                    value={projectionEndDate}
                    min={projectionStartDate}
                    onChange={(e) => setProjectionEndDate(e.target.value || projectionStartDate)}
                    aria-label="Pilih tarikh akhir unjuran"
                    className="bg-transparent text-xs font-semibold text-slate-800 outline-none dark:text-slate-200"
                  />
                </>
              )}
              {projectionStartDate !== todayISO && (
                <button
                  type="button"
                  onClick={() => {
                    setProjectionStartDate(todayISO)
                    setSelectedProjectionDate(null)
                  }}
                  className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Hari Ini
                </button>
              )}
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 p-0.5 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setIncludeSalesForecast(true)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  includeSalesForecast
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
                title="Masukkan anggaran jualan harian berdasarkan sejarah purata hari biasa & hujung minggu"
              >
                Unjuran Pintar
              </button>
              <button
                type="button"
                onClick={() => setIncludeSalesForecast(false)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  !includeSalesForecast
                    ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
                title="Hanya tunjuk transaksi yang sudah disahkan tanpa anggaran jualan masa depan"
              >
                Disahkan Sahaja
              </button>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 p-0.5 dark:border-slate-700">
              {(
                [
                  { id: '7', label: '7H' },
                  { id: '14', label: '14H' },
                  { id: '30', label: '30H' },
                  { id: 'custom', label: 'Julat' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setProjectionRangeMode(opt.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    projectionRangeMode === opt.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Selected Date Detail Summary Card */}
        {selectedProjectionRow && (
          <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900/70 dark:bg-emerald-950/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-emerald-950 dark:text-emerald-100">
                Tarikh Dipilih: <span className="tabular-nums">{selectedProjectionRow.date}</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProjectionDate(null)}
                className="text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-300 cursor-pointer"
              >
                Tutup
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 tabular-nums">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Wang Masuk</span>
                <p className="font-bold text-emerald-700 dark:text-emerald-400">
                  +{formatRM(selectedProjectionRow.expectedInflow)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Komitmen Keluar</span>
                <p className="font-bold text-rose-700 dark:text-rose-400">
                  -{formatRM(selectedProjectionRow.scheduledOutflow)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Unjuran Tunai + Bank</span>
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  {formatRM(selectedProjectionRow.projectedTotalCash)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Unjuran Baki Bebas</span>
                <p className="font-bold text-emerald-900 dark:text-emerald-200">
                  {formatRM(selectedProjectionRow.projectedFreeCash)}
                </p>
              </div>
            </div>
            {(selectedProjectionRow.inflowNotes.length > 0 ||
              selectedProjectionRow.outflowNotes.length > 0) && (
              <p className="mt-2 text-[11px] text-slate-600 dark:text-slate-300">
                Butiran:{' '}
                {[...selectedProjectionRow.inflowNotes, ...selectedProjectionRow.outflowNotes].join(
                  ' · ',
                )}
              </p>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900">
              <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                <th className="py-2 pr-3">Tarikh (Klik untuk pilih)</th>
                <th className="py-2 px-2 text-right">Wang Masuk</th>
                <th className="py-2 px-2 text-right">Komitmen Keluar</th>
                <th className="py-2 px-2 text-right">Aliran Bersih</th>
                <th className="py-2 px-2 text-right">Unjuran Tunai + Bank</th>
                <th className="py-2 pl-2 text-right">Unjuran Baki Bebas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {projection.map((p) => {
                const isLow = p.projectedTotalCash < 0 || p.projectedFreeCash < 0
                const isSelected = selectedProjectionDate === p.date
                return (
                  <tr
                    key={p.date}
                    onClick={() =>
                      setSelectedProjectionDate((prev) => (prev === p.date ? null : p.date))
                    }
                    className={`cursor-pointer transition ${
                      isSelected
                        ? 'bg-emerald-50/90 text-emerald-950 ring-1 ring-inset ring-emerald-400 dark:bg-emerald-950/50 dark:text-emerald-100 dark:ring-emerald-700'
                        : isLow
                          ? 'bg-rose-50/70 text-rose-900 hover:bg-rose-100/70 dark:bg-rose-950/30 dark:text-rose-200'
                          : 'text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="py-2 pr-3 font-semibold tabular-nums">
                      {p.date}
                      {(p.inflowNotes.length > 0 || p.outflowNotes.length > 0) && (
                        <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          {[...p.inflowNotes, ...p.outflowNotes].join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {p.expectedInflow > 0 ? (
                        <span className="inline-flex items-center gap-0.5 font-semibold">
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          {formatRM(p.expectedInflow)}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="py-2 px-2 text-right text-rose-700 dark:text-rose-400 tabular-nums">
                      {p.scheduledOutflow > 0 ? (
                        <span className="inline-flex items-center gap-0.5 font-semibold">
                          <ArrowDownRight className="h-3.5 w-3.5" />
                          {formatRM(p.scheduledOutflow)}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td
                      className={`py-2 px-2 text-right font-semibold tabular-nums ${
                        p.netChange > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : p.netChange < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {p.netChange > 0
                        ? `+${formatRM(p.netChange)}`
                        : p.netChange < 0
                          ? `-${formatRM(Math.abs(p.netChange))}`
                          : '-'}
                    </td>
                    <td className="py-2 px-2 text-right font-bold tabular-nums">
                      {formatRM(p.projectedTotalCash)}
                    </td>
                    <td className="py-2 pl-2 text-right font-bold tabular-nums">
                      {formatRM(p.projectedFreeCash)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Honest API Integration Readiness Note */}
      <section className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-100/70 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
        <div>
          <p className="font-semibold text-slate-800 dark:text-slate-200">
            Mod Kemas Kini &amp; Padanan Manual Aktif (Sedia Untuk Integrasi API)
          </p>
          <p className="mt-1">
            Aplikasi ini tidak mengandaikan sambungan POS, bank, DuitNow, terminal kad, atau aplikasi penghantaran sudah aktif. Untuk automasi penuh pada masa depan, integrasi memerlukan akses API / webhook daripada penyedia POS (cth. StoreHub/Qashier), bank (Open Banking / penyata CSV), merchant acquirer kad, serta GrabFood/Foodpanda Partner API. Buat masa ini, semua rekod jualan, semakan tarikh terimaan, dan padanan deposit boleh dilakukan secara manual atau melalui butang <strong>Auto-Padan</strong>.
          </p>
        </div>
      </section>
    </div>
  )
}
