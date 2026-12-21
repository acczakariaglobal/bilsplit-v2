import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  Cloud,
  CloudOff,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Landmark,
  LayoutDashboard,
  Monitor,
  Moon,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Star,
  Sun,
  Trash2,
  TrendingUp,
  Undo2,
  Upload,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BillModal } from './components/BillModal'
import { CashFlowMonitor } from './components/CashFlowMonitor'
import { CollapsibleSection } from './components/CollapsibleSection'
import { DepositModal } from './components/DepositModal'
import { EditExpectedNetModal } from './components/EditExpectedNetModal'
import { HealthyAllocationAdvisor } from './components/HealthyAllocationAdvisor'
import { LogSaleModal } from './components/LogSaleModal'
import { PostSaleSummaryModal } from './components/PostSaleSummaryModal'
import { ReminderBanner } from './components/ReminderBanner'
import {
  BUILTIN_CHANNELS,
  acceptVarianceAndReconcile,
  addBranch,
  addPaymentChannel,
  autoMatchUnmatchedDeposits,
  deleteBranch,
  deletePaymentChannel,
  evaluateCashFlowAlerts,
  flattenReceivables,
  getActiveChannels,
  getChannelLabel,
  recordAndMatchDeposit,
  removeDeposit,
  renameBranch,
  updatePaymentLineExpectedNet,
} from './lib/cashflow'
import {
  PRIORITY_LABEL,
  applyDailySale,
  computeDashboardMetrics,
  evaluateReminders,
  formatDateISO,
  formatRM,
  formatShortDate,
  generateId,
  getEffectiveDueDate,
  getMonthKey,
  sortBillsForSplit,
  undoDailySale,
} from './lib/engine'
import {
  downloadCashFlowReportCsv,
  downloadPaymentReportCsv,
  downloadPaymentReportPdf,
} from './lib/export'
import { createDemoState, createEmptyState, loadAppState, saveAppState } from './lib/storage'
import {
  fetchCloudState,
  getWorkspaceId,
  isSupabaseConfigured,
  pushCloudState,
  setWorkspaceId,
} from './lib/supabase'
import {
  applyThemeToDocument,
  loadThemePreference,
  saveThemePreference,
  type ThemePreference,
} from './lib/theme'
import type { AppState, Bill, BillCategory, BillPriority, PaymentChannel, SaleLog } from './types'

type NavTab = 'dashboard' | 'cashflow' | 'bills' | 'sales' | 'settings'
type BillFilter = 'all' | 'unpaid' | 'ready' | 'paid'

const PRIORITY_BADGE: Record<BillPriority, string> = {
  urgent: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-900',
  high: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-900',
  medium: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/70 dark:text-sky-200 dark:border-sky-900',
  low: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
}

const CATEGORY_LABEL: Record<BillCategory, string> = {
  rent: 'Rent',
  utilities: 'Utilities',
  suppliers: 'Suppliers',
  salaries: 'Salaries',
  other: 'Other',
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadAppState())
  const [workspaceId, setWorkspaceIdState] = useState<string>(() => getWorkspaceId())
  const [workspaceDraft, setWorkspaceDraft] = useState<string>(() => getWorkspaceId())
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'offline' | 'error'>(
    isSupabaseConfigured ? 'syncing' : 'offline',
  )
  const [syncError, setSyncError] = useState<string>('')

  const [themePref, setThemePref] = useState<ThemePreference>(() => loadThemePreference())
  const [isDark, setIsDark] = useState<boolean>(() => applyThemeToDocument(loadThemePreference()))

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard')
  const [billFilter, setBillFilter] = useState<BillFilter>('all')

  const [billModalOpen, setBillModalOpen] = useState(false)
  const [editingBill, setEditingBill] = useState<Bill | null>(null)
  const [logSaleOpen, setLogSaleOpen] = useState(false)
  const [recentSale, setRecentSale] = useState<SaleLog | null>(null)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [depositModalOpen, setDepositModalOpen] = useState(false)
  const [preselectedLineId, setPreselectedLineId] = useState<string | undefined>(undefined)
  const [editingReceivableLineId, setEditingReceivableLineId] = useState<string | null>(null)
  const [autoMatchMessage, setAutoMatchMessage] = useState<string>('')
  const [newBranchName, setNewBranchName] = useState<string>('')
  const [editingBranch, setEditingBranch] = useState<string | null>(null)
  const [editingBranchDraft, setEditingBranchDraft] = useState<string>('')
  const [newChannelLabel, setNewChannelLabel] = useState<string>('')
  const [newChannelDays, setNewChannelDays] = useState<string>('1')
  const [newChannelBusinessDays, setNewChannelBusinessDays] = useState<boolean>(true)
  const [newChannelFee, setNewChannelFee] = useState<string>('0')
  const [channelError, setChannelError] = useState<string>('')
  const [settingsOpen, setSettingsOpen] = useState<Record<string, boolean>>({
    theme: false,
    rules: false,
    cashflow: false,
    benchmarks: false,
    supabase: false,
    backup: false,
  })
  const toggleSettingsSection = (key: string) =>
    setSettingsOpen((prev) => ({ ...prev, [key]: !prev[key] }))
  const allSettingsExpanded = Object.values(settingsOpen).every(Boolean)
  const toggleAllSettings = () => {
    const next = !allSettingsExpanded
    setSettingsOpen({
      theme: next,
      rules: next,
      cashflow: next,
      benchmarks: next,
      supabase: next,
      backup: next,
    })
  }

  const hasLoadedCloudRef = useRef(false)
  const skipNextPushRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Apply theme & listen to system changes when in 'system' mode
  useEffect(() => {
    saveThemePreference(themePref)
    setIsDark(applyThemeToDocument(themePref))

    if (themePref !== 'system' || typeof window === 'undefined' || !window.matchMedia) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setIsDark(applyThemeToDocument('system'))
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [themePref])

  const handleToggleDarkQuick = () => {
    setThemePref(isDark ? 'light' : 'dark')
  }

  // Save to localStorage on every state update
  useEffect(() => {
    saveAppState(state)
  }, [state])

  // Initial load from Supabase if configured
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setSyncStatus('offline')
      return
    }
    let cancelled = false
    setSyncStatus('syncing')
    setSyncError('')

    fetchCloudState(workspaceId)
      .then((cloudState) => {
        if (cancelled) return
        hasLoadedCloudRef.current = true
        if (cloudState) {
          skipNextPushRef.current = true
          setState(cloudState)
          setSyncStatus('synced')
        } else {
          // Seed cloud workspace with current local state
          return pushCloudState(workspaceId, state).then(() => {
            if (!cancelled) setSyncStatus('synced')
          })
        }
      })
      .catch((err) => {
        if (cancelled) return
        hasLoadedCloudRef.current = true
        setSyncStatus('error')
        setSyncError(err instanceof Error ? err.message : 'Cloud sync error')
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId])

  // Push updates to Supabase (debounced)
  useEffect(() => {
    if (!isSupabaseConfigured || !hasLoadedCloudRef.current) return
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false
      return
    }

    setSyncStatus('syncing')
    const timer = window.setTimeout(() => {
      pushCloudState(workspaceId, state)
        .then(() => {
          setSyncStatus('synced')
          setSyncError('')
        })
        .catch((err) => {
          setSyncStatus('error')
          setSyncError(err instanceof Error ? err.message : 'Cloud sync failed')
        })
    }, 350)

    return () => window.clearTimeout(timer)
  }, [state, workspaceId])

  const today = useMemo(() => new Date(), [])

  const metrics = useMemo(() => computeDashboardMetrics(state), [state])
  const reminders = useMemo(
    () => evaluateReminders(state.bills, state.monthKey, today, state.settings.dueSoonDays),
    [state.bills, state.monthKey, today, state.settings.dueSoonDays],
  )
  const cashFlowAlerts = useMemo(
    () => evaluateCashFlowAlerts(state, today),
    [state, today],
  )
  const pendingReceivables = useMemo(
    () =>
      flattenReceivables(state.sales, state.settings.settlementRules, today).filter(
        (r) => !r.line.depositId && r.line.status !== 'received',
      ),
    [state.sales, state.settings.settlementRules, today],
  )

  const sortedBills = useMemo(() => {
    const unpaid = sortBillsForSplit(state.bills.filter((b) => !b.paid))
    const paid = sortBillsForSplit(state.bills.filter((b) => b.paid))
    return [...unpaid, ...paid]
  }, [state.bills])

  const filteredBills = useMemo(() => {
    return sortedBills.filter((b) => {
      if (billFilter === 'unpaid') return !b.paid
      if (billFilter === 'paid') return b.paid
      if (billFilter === 'ready') return !b.paid && b.allocatedAmount >= b.targetAmount
      return true
    })
  }, [sortedBills, billFilter])

  const monthLabel = useMemo(() => {
    const [y, m] = state.monthKey.split('-').map(Number)
    return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-MY', {
      month: 'long',
      year: 'numeric',
    })
  }, [state.monthKey])

  // Handlers
  const handleSaveBill = (data: {
    id?: string
    name: string
    category: BillCategory
    branch: string
    targetAmount: number
    dueDay: number
    priority: BillPriority
  }) => {
    setState((prev) => {
      if (data.id) {
        return {
          ...prev,
          bills: prev.bills.map((b) =>
            b.id === data.id
              ? {
                  ...b,
                  name: data.name,
                  category: data.category,
                  branch: data.branch,
                  targetAmount: data.targetAmount,
                  dueDay: data.dueDay,
                  priority: data.priority,
                }
              : b,
          ),
        }
      }
      const newBill: Bill = {
        id: generateId('bill'),
        name: data.name,
        category: data.category,
        branch: data.branch,
        targetAmount: data.targetAmount,
        allocatedAmount: 0,
        dueDay: data.dueDay,
        priority: data.priority,
        paid: false,
        createdAt: new Date().toISOString(),
      }
      return {
        ...prev,
        bills: [...prev.bills, newBill],
      }
    })
    setBillModalOpen(false)
    setEditingBill(null)
  }

  const handleDeleteBill = (billId: string) => {
    setState((prev) => ({
      ...prev,
      bills: prev.bills.filter((b) => b.id !== billId),
    }))
  }

  const handleTogglePaid = (billId: string) => {
    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((b) => {
        if (b.id !== billId) return b
        const nextPaid = !b.paid
        return {
          ...b,
          paid: nextPaid,
          paidAt: nextPaid ? new Date().toISOString() : undefined,
        }
      }),
    }))
  }

  const handleMarkPaid = (billId: string) => {
    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((b) =>
        b.id === billId ? { ...b, paid: true, paidAt: new Date().toISOString() } : b,
      ),
    }))
  }

  const handleLogSale = (input: {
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
  }) => {
    const { nextState, sale } = applyDailySale(state, input)
    setState(nextState)
    setLogSaleOpen(false)
    setRecentSale(sale)
  }

  const handleSaveExpectedNet = (input: {
    lineId: string
    newNetExpectedAmount: number | null
    expectedSettlementDate: string
    settlementRef: string
    isOfficialFee: boolean
    reason: string
  }) => {
    setState((prev) => updatePaymentLineExpectedNet(prev, input))
    setEditingReceivableLineId(null)
  }

  const handleAcceptVariance = (lineId: string) => {
    setState((prev) => acceptVarianceAndReconcile(prev, lineId))
  }

  const handleRecordDeposit = (input: {
    date: string
    channel: PaymentChannel
    branch: string
    amountReceived: number
    referenceNo?: string
    matchedPaymentLineIds: string[]
    note?: string
  }): string | undefined => {
    const res = recordAndMatchDeposit(state, input)
    if (res.error) return res.error
    setState(res.nextState)
    setDepositModalOpen(false)
    setPreselectedLineId(undefined)
    return undefined
  }

  const handleQuickConfirmReceived = (lineId: string) => {
    const target = pendingReceivables.find((r) => r.line.id === lineId)
    if (!target) return
    const res = recordAndMatchDeposit(state, {
      date: formatDateISO(),
      channel: target.line.channel,
      branch: target.branch,
      amountReceived: target.line.netExpectedAmount,
      matchedPaymentLineIds: [lineId],
      note: 'Disahkan diterima tepat',
    })
    if (!res.error) {
      setState(res.nextState)
    }
  }

  const handleDeleteDeposit = (depositId: string) => {
    setState((prev) => removeDeposit(prev, depositId))
  }

  const handleAutoMatchDeposits = () => {
    const { nextState, matchedCount } = autoMatchUnmatchedDeposits(state)
    setState(nextState)
    setAutoMatchMessage(
      matchedCount > 0
        ? `Berjaya auto-padankan ${matchedCount} rekod deposit dengan jualan dijangka.`
        : 'Tiada padanan automatik ditemui (jumlah atau saluran tidak sepadan tepat). Gunakan padanan manual.',
    )
  }

  const handleAddBranch = () => {
    if (!newBranchName.trim()) return
    setState((prev) => addBranch(prev, newBranchName))
    setNewBranchName('')
  }

  const handleSaveRenameBranch = (oldName: string) => {
    if (editingBranchDraft.trim() && editingBranchDraft.trim() !== oldName) {
      setState((prev) => renameBranch(prev, oldName, editingBranchDraft))
    }
    setEditingBranch(null)
    setEditingBranchDraft('')
  }

  const handleSetDefaultBranch = (branchName: string) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        defaultBranch: branchName,
      },
    }))
  }

  const handleDeleteBranch = (branchName: string) => {
    setState((prev) => deleteBranch(prev, branchName))
  }

  const handleAddPaymentChannel = () => {
    setChannelError('')
    const res = addPaymentChannel(state, {
      label: newChannelLabel,
      days: Number(newChannelDays) || 0,
      useBusinessDays: newChannelBusinessDays,
      defaultFeePercent: Number(newChannelFee) || 0,
    })
    if (res.error) {
      setChannelError(res.error)
      return
    }
    setState(res.nextState)
    setNewChannelLabel('')
    setNewChannelDays('1')
    setNewChannelBusinessDays(true)
    setNewChannelFee('0')
  }

  const handleDeletePaymentChannel = (channelKey: PaymentChannel) => {
    setState((prev) => deletePaymentChannel(prev, channelKey))
  }

  const handleUndoSale = (saleId: string) => {
    setState((prev) => undoDailySale(prev, saleId))
  }

  const handleStartNewMonth = () => {
    const nextMonthKey = getMonthKey(new Date())
    setState((prev) => ({
      ...prev,
      monthKey: nextMonthKey,
      bills: prev.bills.map((b) => ({
        ...b,
        allocatedAmount: 0,
        paid: false,
        paidAt: undefined,
      })),
      sales: [],
      deposits: [],
    }))
  }

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `bilsplit-backup-${state.monthKey}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportCsv = () => {
    downloadPaymentReportCsv(state)
  }

  const handleExportPdf = async () => {
    if (exportingPdf) return
    setExportingPdf(true)
    try {
      await downloadPaymentReportPdf(state)
    } finally {
      setExportingPdf(false)
    }
  }

  const handleImportJson = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AppState
        if (parsed && Array.isArray(parsed.bills) && Array.isArray(parsed.sales) && parsed.settings) {
          setState(parsed)
        }
      } catch {
        // ignore malformed file
      }
    }
    reader.readAsText(file)
  }

  const handleSwitchWorkspace = () => {
    const nextId = setWorkspaceId(workspaceDraft)
    setWorkspaceDraft(nextId)
    hasLoadedCloudRef.current = false
    setWorkspaceIdState(nextId)
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-20 transition-colors dark:bg-slate-950 sm:pb-10">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Zap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-bold text-slate-900 dark:text-slate-100 sm:text-lg">
                  BilSplit
                </h1>
                <span className="hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:inline-block">
                  {monthLabel}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">{state.settings.businessName}</span>
                <span className="text-slate-300 dark:text-slate-600">&middot;</span>
                {syncStatus === 'synced' && (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                    <Cloud className="h-3.5 w-3.5" />
                    Synced
                  </span>
                )}
                {syncStatus === 'syncing' && (
                  <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    Syncing
                  </span>
                )}
                {syncStatus === 'offline' && (
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <CloudOff className="h-3.5 w-3.5" />
                    Local
                  </span>
                )}
                {syncStatus === 'error' && (
                  <span
                    className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400"
                    title={syncError}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Sync issue
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleDarkQuick}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
              title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              aria-label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingBill(null)
                setBillModalOpen(true)
              }}
              className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:inline-flex cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Bill
            </button>
            <button
              type="button"
              onClick={() => setLogSaleOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 cursor-pointer"
            >
              <TrendingUp className="h-4 w-4" />
              <span>Log Sale</span>
            </button>
          </div>
        </div>

        {/* Desktop Nav Tabs */}
        <div className="mx-auto hidden max-w-6xl border-t border-slate-100 px-4 dark:border-slate-800 sm:flex sm:px-6">
          {(
            [
              { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, badge: 0 },
              { id: 'cashflow', label: 'Cash Flow', icon: Activity, badge: cashFlowAlerts.length },
              { id: 'bills', label: `Monthly Bills (${state.bills.length})`, icon: Receipt, badge: 0 },
              { id: 'sales', label: `Daily Sales (${state.sales.length})`, icon: TrendingUp, badge: 0 },
              { id: 'settings', label: 'Settings', icon: Settings, badge: 0 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition cursor-pointer ${
                  active
                    ? 'border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
                {tab.badge > 0 && (
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* DASHBOARD TAB */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* KPI Summary Grid */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Total Sales Logged</span>
                  <TrendingUp className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatRM(metrics.totalSales)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {state.sales.length} daily log{state.sales.length === 1 ? '' : 's'} &middot;{' '}
                  {state.settings.billAllocationPercent}% split rule
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Bills Funded</span>
                  <Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatRM(metrics.totalBillsFunded)}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${metrics.overallBillProgressPct}%` }}
                    />
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {metrics.overallBillProgressPct}%
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-2xs dark:border-emerald-900/70 dark:bg-emerald-950/40">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 uppercase dark:text-emerald-300">
                  <span>Net Cash Buffer</span>
                  <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <p className="mt-2 text-2xl font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">
                  {formatRM(metrics.netCashBuffer)}
                </p>
                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                  Safe to keep for stock, profit &amp; ops
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Remaining to Fund</span>
                  <Calendar className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatRM(metrics.totalBillsRemaining)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {metrics.readyToPayCount} ready to pay &middot; {metrics.paidCount}/
                  {state.bills.length} paid
                </p>
              </div>
            </section>

            {/* Automatic Reminders Section */}
            <CollapsibleSection
              title="Automatic Reminders"
              subtitle={`Tracks overdue, due soon (<= ${state.settings.dueSoonDays}d), behind pace & 100% funded`}
              icon={<Bell className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
              defaultOpen={false}
              badge={
                reminders.length > 0 ? (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 tabular-nums">
                    {reminders.length}
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                    All caught up
                  </span>
                )
              }
            >
              <ReminderBanner reminders={reminders} onMarkPaid={handleMarkPaid} />
            </CollapsibleSection>

            {/* Monthly Bills Progress Overview */}
            <CollapsibleSection
              title="Monthly Bills Auto-Split Queue"
              subtitle="Ordered by priority (Urgent -> High -> Medium -> Low) and due date"
              icon={<Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
              defaultOpen={false}
              badge={
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
                  {sortedBills.length} bills &middot; {metrics.overallBillProgressPct}%
                </span>
              }
              actions={
                <>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    title="Export payment report as CSV"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    disabled={exportingPdf}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    title="Export payment report as PDF"
                  >
                    <FileText className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                    {exportingPdf ? '...' : 'PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('bills')}
                    className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
                  >
                    Manage
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </>
              }
            >

              {sortedBills.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No monthly bills yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Add your rent, utilities, suppliers, or staff salaries to start auto-splitting daily sales.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBill(null)
                      setBillModalOpen(true)
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Add First Bill
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {sortedBills.map((bill) => {
                    const pct =
                      bill.targetAmount > 0
                        ? Math.min(100, Math.round((bill.allocatedAmount / bill.targetAmount) * 100))
                        : 100
                    const isReady = !bill.paid && bill.allocatedAmount >= bill.targetAmount
                    const dueDate = getEffectiveDueDate(state.monthKey, bill.dueDay)
                    return (
                      <div
                        key={bill.id}
                        className={`rounded-xl border p-4 transition ${
                          bill.paid
                            ? 'border-slate-100 bg-slate-50/70 opacity-75 dark:border-slate-800/80 dark:bg-slate-950/50'
                            : isReady
                              ? 'border-emerald-200 bg-emerald-50/30 dark:border-emerald-900/70 dark:bg-emerald-950/25'
                              : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/40'
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PRIORITY_BADGE[bill.priority]}`}
                              >
                                {PRIORITY_LABEL[bill.priority]}
                              </span>
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                {CATEGORY_LABEL[bill.category]}
                              </span>
                              <span className="text-xs text-slate-400 dark:text-slate-600">&middot;</span>
                              <span className="text-xs text-slate-600 dark:text-slate-300">
                                Due {formatShortDate(dueDate)}
                              </span>
                              {bill.paid && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Paid
                                </span>
                              )}
                              {isReady && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                                  <CheckCircle2 className="h-3 w-3" />
                                  100% Ready to Pay
                                </span>
                              )}
                            </div>

                            <div className="mt-1.5 flex items-baseline justify-between gap-2">
                              <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100 sm:text-base">
                                {bill.name}
                              </h3>
                              <div className="shrink-0 text-right text-xs sm:text-sm tabular-nums">
                                <span className="font-bold text-slate-900 dark:text-slate-100">
                                  {formatRM(bill.allocatedAmount)}
                                </span>{' '}
                                <span className="text-slate-500 dark:text-slate-400">
                                  / {formatRM(bill.targetAmount)}
                                </span>
                              </div>
                            </div>

                            <div className="mt-2 flex items-center gap-2.5">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    bill.paid
                                      ? 'bg-slate-400 dark:bg-slate-600'
                                      : isReady
                                        ? 'bg-emerald-500'
                                        : 'bg-emerald-600'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="w-10 text-right text-xs font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                                {pct}%
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2 sm:pl-2">
                            <button
                              type="button"
                              onClick={() => handleTogglePaid(bill.id)}
                              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                                bill.paid
                                  ? 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                  : isReady
                                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              {bill.paid ? 'Mark Unpaid' : 'Mark Paid'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CollapsibleSection>
          </div>
        )}

        {/* CASH FLOW TAB */}
        {activeTab === 'cashflow' && (
          <CashFlowMonitor
            state={state}
            onOpenDepositModal={(lineId) => {
              setPreselectedLineId(lineId)
              setDepositModalOpen(true)
            }}
            onEditExpectedNet={(lineId) => setEditingReceivableLineId(lineId)}
            onAcceptVariance={handleAcceptVariance}
            onQuickConfirmReceived={handleQuickConfirmReceived}
            onDeleteDeposit={handleDeleteDeposit}
            onAutoMatchDeposits={handleAutoMatchDeposits}
            onExportCashFlowCsv={(filters) => downloadCashFlowReportCsv(state, filters)}
            autoMatchMessage={autoMatchMessage}
          />
        )}

        {/* MONTHLY BILLS TAB */}
        {activeTab === 'bills' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Monthly Bills</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Total target:{' '}
                  <strong className="text-slate-800 dark:text-slate-200 tabular-nums">
                    {formatRM(metrics.totalBillTargets)}
                  </strong>{' '}
                  &middot; Funded:{' '}
                  <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatRM(metrics.totalBillsFunded)}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  {exportingPdf ? 'Generating PDF...' : 'Export PDF'}
                </button>
                <button
                  type="button"
                  onClick={handleStartNewMonth}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Start New Month
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingBill(null)
                    setBillModalOpen(true)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Add Monthly Bill
                </button>
              </div>
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'all', label: `All (${state.bills.length})` },
                  { id: 'unpaid', label: `Unpaid (${metrics.unpaidCount})` },
                  { id: 'ready', label: `100% Ready (${metrics.readyToPayCount})` },
                  { id: 'paid', label: `Paid (${metrics.paidCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBillFilter(f.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    billFilter === f.id
                      ? 'bg-slate-900 text-white dark:bg-emerald-600 dark:text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Bills Table / Cards */}
            <div className="thin-scroll max-h-[65vh] space-y-3 overflow-y-auto pr-1">
              {filteredBills.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                  No bills match this filter.
                </div>
              ) : (
                filteredBills.map((bill) => {
                  const pct =
                    bill.targetAmount > 0
                      ? Math.min(100, Math.round((bill.allocatedAmount / bill.targetAmount) * 100))
                      : 100
                  const remaining = Math.max(0, bill.targetAmount - bill.allocatedAmount)
                  const dueDate = getEffectiveDueDate(state.monthKey, bill.dueDay)
                  return (
                    <div
                      key={bill.id}
                      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PRIORITY_BADGE[bill.priority]}`}
                          >
                            {PRIORITY_LABEL[bill.priority]}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {CATEGORY_LABEL[bill.category]} &middot; Due {formatShortDate(dueDate)}
                          </span>
                          {bill.paid && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              Paid
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                          {bill.name}
                        </h3>
                        <div className="mt-2 flex items-center gap-3">
                          <div className="h-2 max-w-xs flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded-full bg-emerald-600"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            {formatRM(bill.allocatedAmount)} / {formatRM(bill.targetAmount)} ({pct}%)
                          </span>
                          {!bill.paid && remaining > 0 && (
                            <span className="hidden text-xs text-slate-400 dark:text-slate-500 sm:inline tabular-nums">
                              &middot; {formatRM(remaining)} left
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleTogglePaid(bill.id)}
                          className={`rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
                            bill.paid
                              ? 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                              : 'bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          {bill.paid ? 'Unmark Paid' : 'Mark Paid'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBill(bill)
                            setBillModalOpen(true)
                          }}
                          className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          title="Edit bill"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBill(bill.id)}
                          className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-900 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                          title="Delete bill"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}

        {/* DAILY SALES TAB */}
        {activeTab === 'sales' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  Daily Sales &amp; Split History
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Every logged sale automatically splits into unpaid bills and your net cash buffer.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileText className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  {exportingPdf ? 'Generating PDF...' : 'Export PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => setLogSaleOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Log Daily Sale
                </button>
              </div>
            </div>

            {state.sales.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No daily sales logged yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  At the end of the day, key in your total sales in RM to auto-fund your bills.
                </p>
                <button
                  type="button"
                  onClick={() => setLogSaleOpen(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <TrendingUp className="h-4 w-4" />
                  Log Today&apos;s Sale
                </button>
              </div>
            ) : (
              <div className="thin-scroll max-h-[65vh] space-y-3 overflow-y-auto pr-1">
                {state.sales.map((sale) => (
                  <div
                    key={sale.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
                            {sale.date}
                          </span>
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            {sale.allocationPercent}% Bills / {100 - sale.allocationPercent}% Buffer
                          </span>
                        </div>
                        <p className="mt-2 text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatRM(sale.amount)}
                        </p>
                        {sale.note && (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {sale.note}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        <div className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs dark:bg-slate-800/80 tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400">To Bills:</span>{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {formatRM(sale.totalAllocatedToBills)}
                          </strong>
                        </div>
                        <div className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs dark:bg-emerald-950/60 tabular-nums">
                          <span className="text-emerald-700 dark:text-emerald-300">Cash Buffer:</span>{' '}
                          <strong className="text-emerald-900 dark:text-emerald-100">
                            +{formatRM(sale.netCashBufferAdded)}
                          </strong>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUndoSale(sale.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-rose-900 dark:hover:bg-rose-950/60 dark:hover:text-rose-300 cursor-pointer"
                          title="Undo this sale and reverse its bill allocations"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                          Undo
                        </button>
                      </div>
                    </div>

                    {sale.paymentLines && sale.paymentLines.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {sale.paymentLines.map((pl) => (
                          <span
                            key={pl.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300 tabular-nums"
                          >
                            {getChannelLabel(pl.channel, state.settings.settlementRules)}: {formatRM(pl.netExpectedAmount)}
                          </span>
                        ))}
                      </div>
                    )}

                    {sale.allocations.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                        {sale.allocations.map((a) => (
                          <div
                            key={`${sale.id}_${a.billId}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                          >
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {a.billName}
                            </span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              +{formatRM(a.amount)}
                            </span>
                            {a.reachedFull && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SETTINGS TAB */}
        {activeTab === 'settings' && (
          <div className="mx-auto max-w-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Tetapan</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Klik mana-mana bahagian untuk buka atau tutup.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleAllSettings}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                {allSettingsExpanded ? (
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

            {/* Appearance / Dark Theme */}
            <CollapsibleSection
              title="Appearance & Theme"
              subtitle={`Current: ${themePref === 'system' ? 'System' : themePref === 'dark' ? 'Dark' : 'Light'}`}
              icon={
                isDark ? (
                  <Moon className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Sun className="h-4 w-4 text-emerald-600" />
                )
              }
              open={settingsOpen.theme}
              onToggle={() => toggleSettingsSection('theme')}
            >
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Choose Light, Dark, or follow your device&apos;s system theme automatically.
                </p>
                <div className="grid grid-cols-3 gap-2.5 pt-1">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Monitor },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon
                    const active = themePref === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setThemePref(opt.id)}
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200 dark:ring-emerald-500'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Auto-Split & Reminder Rules"
              subtitle={`${state.settings.billAllocationPercent}% Bills · ${100 - state.settings.billAllocationPercent}% Buffer · Due soon ${state.settings.dueSoonDays}d`}
              icon={<SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
              open={settingsOpen.rules}
              onToggle={() => toggleSettingsSection('rules')}
            >
              <div className="space-y-5">

              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Business Name
                </label>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400 dark:text-slate-500" />
                  <input
                    type="text"
                    value={state.settings.businessName}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, businessName: e.target.value },
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Default Auto-Split Percentage to Bills
                  </label>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 tabular-nums">
                    {state.settings.billAllocationPercent}% Bills &middot;{' '}
                    {100 - state.settings.billAllocationPercent}% Cash Buffer
                  </span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="95"
                  step="5"
                  value={state.settings.billAllocationPercent}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      settings: {
                        ...prev.settings,
                        billAllocationPercent: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-full accent-emerald-600 cursor-pointer"
                />
                <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="bg-emerald-600 transition-all"
                    style={{ width: `${state.settings.billAllocationPercent}%` }}
                  />
                  <div
                    className="bg-emerald-200 transition-all dark:bg-emerald-900/70"
                    style={{ width: `${100 - state.settings.billAllocationPercent}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  For every RM 1,000 in daily sales,{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {formatRM(state.settings.billAllocationPercent * 10)}
                  </strong>{' '}
                  goes to unpaid bills (priority order with rollover) and{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {formatRM((100 - state.settings.billAllocationPercent) * 10)}
                  </strong>{' '}
                  stays in your Net Cash Buffer.
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    &ldquo;Due Soon&rdquo; Reminder Window
                  </label>
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {state.settings.dueSoonDays} days before due date
                  </span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="14"
                  value={state.settings.dueSoonDays}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, dueSoonDays: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </div>
              </div>
            </CollapsibleSection>

            {/* Cash Flow Balances, Branches & Settlement Rules */}
            <CollapsibleSection
              title="Tetapan Cash Flow, Cawangan & Tempoh Penyelesaian"
              subtitle={`${state.settings.branches.length} cawangan · ${getActiveChannels(state.settings.settlementRules).length} saluran bayaran`}
              icon={<Landmark className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
              open={settingsOpen.cashflow}
              onToggle={() => toggleSettingsSection('cashflow')}
            >
              <div className="space-y-5">

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Baki Awal Tunai di Premis (RM)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={state.settings.openingCashOnHand}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        settings: {
                          ...prev.settings,
                          openingCashOnHand: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Baki Awal Akaun Bank (RM)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={state.settings.openingBankBalance}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        settings: {
                          ...prev.settings,
                          openingBankBalance: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Branches Management (Add / Edit / Set Default / Delete) */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Pengurusan Cawangan (Tambah / Edit / Lalai)
                </label>
                <div className="mb-2.5 space-y-2">
                  {state.settings.branches.map((b) => {
                    const isEditing = editingBranch === b
                    const isDefault = state.settings.defaultBranch === b
                    return (
                      <div
                        key={b}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        {isEditing ? (
                          <div className="flex flex-1 items-center gap-2">
                            <input
                              type="text"
                              value={editingBranchDraft}
                              onChange={(e) => setEditingBranchDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRenameBranch(b)
                                if (e.key === 'Escape') {
                                  setEditingBranch(null)
                                  setEditingBranchDraft('')
                                }
                              }}
                              className="flex-1 rounded-lg border border-emerald-500 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRenameBranch(b)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBranch(null)
                                setEditingBranchDraft('')
                              }}
                              className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
                              title="Batal"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                                {b}
                              </span>
                              {isDefault && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                                  <Star className="h-2.5 w-2.5 fill-current" />
                                  Lalai
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {!isDefault && (
                                <button
                                  type="button"
                                  onClick={() => handleSetDefaultBranch(b)}
                                  className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                                  title="Jadikan cawangan lalai"
                                >
                                  Set Lalai
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBranch(b)
                                  setEditingBranchDraft(b)
                                }}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-white hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                                title="Edit nama cawangan"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              {state.settings.branches.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBranch(b)}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-900 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                                  title="Padam cawangan (rekod dipindahkan ke cawangan lalai)"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddBranch()
                    }}
                    placeholder="Tambah cawangan baru (cth. Bangi Outlet)"
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleAddBranch}
                    className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
                  >
                    Tambah
                  </button>
                </div>
              </div>

              {/* Editable Settlement Rules + Add Custom Payment Method */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Aturan Tempoh Penerimaan &amp; Caj Lalai
                </p>
                {getActiveChannels(state.settings.settlementRules).map((ch) => {
                  const rule = state.settings.settlementRules[ch]
                  if (!rule) return null
                  const isBuiltIn = BUILTIN_CHANNELS.includes(ch)
                  return (
                    <div
                      key={ch}
                      className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-2 min-w-0 sm:w-44">
                        <input
                          type="text"
                          value={rule.label}
                          onChange={(e) =>
                            setState((prev) => ({
                              ...prev,
                              settings: {
                                ...prev.settings,
                                settlementRules: {
                                  ...prev.settings.settlementRules,
                                  [ch]: { ...rule, label: e.target.value },
                                },
                              },
                            }))
                          }
                          className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs font-bold text-slate-800 outline-none hover:border-slate-200 focus:border-emerald-500 focus:bg-white dark:text-slate-200 dark:hover:border-slate-700 dark:focus:bg-slate-950"
                          title="Klik untuk edit nama saluran"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500">T+</span>
                          <input
                            type="number"
                            min="0"
                            max="30"
                            value={rule.days}
                            onChange={(e) =>
                              setState((prev) => ({
                                ...prev,
                                settings: {
                                  ...prev.settings,
                                  settlementRules: {
                                    ...prev.settings.settlementRules,
                                    [ch]: { ...rule, days: Math.max(0, Number(e.target.value) || 0) },
                                  },
                                },
                              }))
                            }
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <span className="text-[11px] text-slate-500">hari</span>
                        </div>

                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={rule.useBusinessDays}
                            onChange={(e) =>
                              setState((prev) => ({
                                ...prev,
                                settings: {
                                  ...prev.settings,
                                  settlementRules: {
                                    ...prev.settings.settlementRules,
                                    [ch]: { ...rule, useBusinessDays: e.target.checked },
                                  },
                                },
                              }))
                            }
                            className="accent-emerald-600"
                          />
                          Hari bekerja
                        </label>

                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500">Caj %</span>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            max="50"
                            value={rule.defaultFeePercent}
                            onChange={(e) =>
                              setState((prev) => ({
                                ...prev,
                                settings: {
                                  ...prev.settings,
                                  settlementRules: {
                                    ...prev.settings.settlementRules,
                                    [ch]: {
                                      ...rule,
                                      defaultFeePercent: Math.max(0, Number(e.target.value) || 0),
                                    },
                                  },
                                },
                              }))
                            }
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>

                        {!isBuiltIn && (
                          <button
                            type="button"
                            onClick={() => handleDeletePaymentChannel(ch)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-900 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                            title="Padam cara penerimaan ini"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}

                {/* Add New Payment Method Row */}
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-950/40">
                  <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    + Tambah Cara Penerimaan Baru (cth. Touch &apos;n Go, GrabFood, Foodpanda, Invois Katering)
                  </p>
                  {channelError && (
                    <p className="mb-2 text-xs font-medium text-rose-600 dark:text-rose-400">
                      {channelError}
                    </p>
                  )}
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <input
                      type="text"
                      value={newChannelLabel}
                      onChange={(e) => {
                        setNewChannelLabel(e.target.value)
                        setChannelError('')
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddPaymentChannel()
                      }}
                      placeholder="Nama saluran (cth. GrabFood)"
                      className="flex-1 min-w-[160px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-slate-500">T+</span>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={newChannelDays}
                          onChange={(e) => setNewChannelDays(e.target.value)}
                          className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <span className="text-[11px] text-slate-500">hari</span>
                      </div>
                      <label className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={newChannelBusinessDays}
                          onChange={(e) => setNewChannelBusinessDays(e.target.checked)}
                          className="accent-emerald-600"
                        />
                        Hari bekerja
                      </label>
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-slate-500">Caj %</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          value={newChannelFee}
                          onChange={(e) => setNewChannelFee(e.target.value)}
                          className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleAddPaymentChannel}
                        className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        Tambah
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              </div>
            </CollapsibleSection>

            {/* Healthy Category Allocation Guide */}
            <CollapsibleSection
              title="Healthy Category Allocation Guide"
              subtitle="Researched SME & Profit First benchmarks by business model"
              icon={<TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
              open={settingsOpen.benchmarks}
              onToggle={() => toggleSettingsSection('benchmarks')}
            >
              <HealthyAllocationAdvisor
                bills={state.bills}
                currentSplitPercent={state.settings.billAllocationPercent}
                loggedMonthlySales={metrics.totalSales}
                onApplySplitPercent={(pct) =>
                  setState((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, billAllocationPercent: pct },
                  }))
                }
              />
            </CollapsibleSection>

            {/* Supabase Cloud Workspace */}
            <CollapsibleSection
              title="Supabase Cloud Sync"
              subtitle={`Workspace: ${workspaceId}`}
              icon={<Cloud className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
              badge={
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    isSupabaseConfigured
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {isSupabaseConfigured ? 'Connected' : 'Local Only'}
                </span>
              }
              open={settingsOpen.supabase}
              onToggle={() => toggleSettingsSection('supabase')}
            >
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Use the same Workspace ID on your phone and laptop to keep bills and daily sales synced in Supabase.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={workspaceDraft}
                    onChange={(e) => setWorkspaceDraft(e.target.value)}
                    placeholder="default"
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleSwitchWorkspace}
                    className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white cursor-pointer"
                  >
                    Switch Workspace
                  </button>
                </div>
              </div>
            </CollapsibleSection>

            {/* Data Management & Reports */}
            <CollapsibleSection
              title="Payment Reports & Backup"
              subtitle="Export CSV, PDF, JSON backup, sample data & reset"
              icon={<Download className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
              open={settingsOpen.backup}
              onToggle={() => toggleSettingsSection('backup')}
            >
              <div className="space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Export your monthly bills, payment statuses, and daily sales auto-split ledger for review or bookkeeping.
                </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Export Payment Report (CSV)
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white cursor-pointer"
                >
                  <FileText className="h-4 w-4" />
                  {exportingPdf ? 'Generating PDF...' : 'Export Payment Report (PDF)'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  Import JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) handleImportJson(file)
                    e.target.value = ''
                  }}
                />
                <button
                  type="button"
                  onClick={() => setState(createDemoState())}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950 cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  Load Sample Cafe Data
                </button>
                <button
                  type="button"
                  onClick={() => setState(createEmptyState())}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-950 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                  Clear All Data
                </button>
              </div>
              </div>
            </CollapsibleSection>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed right-0 bottom-0 left-0 z-30 flex border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 sm:hidden">
        {(
          [
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'cashflow', label: 'Cash Flow', icon: Activity },
            { id: 'bills', label: 'Bills', icon: Receipt },
            { id: 'sales', label: 'Sales', icon: TrendingUp },
            { id: 'settings', label: 'Settings', icon: Settings },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold ${
                active
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              {tab.label}
            </button>
          )
        })}
      </nav>

      {/* Modals */}
      {billModalOpen && (
        <BillModal
          initialBill={editingBill}
          branches={state.settings.branches}
          defaultBranch={state.settings.defaultBranch}
          onClose={() => {
            setBillModalOpen(false)
            setEditingBill(null)
          }}
          onSave={handleSaveBill}
        />
      )}

      {logSaleOpen && (
        <LogSaleModal
          bills={state.bills}
          branches={state.settings.branches}
          defaultBranch={state.settings.defaultBranch}
          defaultAllocationPercent={state.settings.billAllocationPercent}
          settlementRules={state.settings.settlementRules}
          onClose={() => setLogSaleOpen(false)}
          onSubmit={handleLogSale}
        />
      )}

      {depositModalOpen && (
        <DepositModal
          branches={state.settings.branches}
          defaultBranch={state.settings.defaultBranch}
          settlementRules={state.settings.settlementRules}
          pendingReceivables={pendingReceivables}
          preselectedLineId={preselectedLineId}
          onClose={() => {
            setDepositModalOpen(false)
            setPreselectedLineId(undefined)
          }}
          onSubmit={handleRecordDeposit}
        />
      )}

      {editingReceivableLineId && (() => {
        const targetRec = pendingReceivables.find((r) => r.line.id === editingReceivableLineId)
        if (!targetRec) return null
        return (
          <EditExpectedNetModal
            receivable={targetRec}
            settlementRules={state.settings.settlementRules}
            onClose={() => setEditingReceivableLineId(null)}
            onSave={handleSaveExpectedNet}
          />
        )
      })()}

      {recentSale && (
        <PostSaleSummaryModal
          sale={recentSale}
          reminders={reminders}
          onMarkPaid={handleMarkPaid}
          onClose={() => setRecentSale(null)}
        />
      )}
    </div>
  )
}
