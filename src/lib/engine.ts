import type {
  AppState,
  Bill,
  BillPriority,
  PaymentChannel,
  ReminderItem,
  ReminderType,
  SaleAllocation,
  SaleLog,
  SalePaymentLine,
  SplitSimulation,
} from '../types'
import { DEFAULT_SETTLEMENT_RULES, buildPaymentLine } from './cashflow'

export const PRIORITY_RANK: Record<BillPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

export const PRIORITY_LABEL: Record<BillPriority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0
  const sign = value < 0 ? -1 : 1
  const rounded = (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100
  return rounded === 0 ? 0 : rounded
}

export function formatRM(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  return `RM ${safe.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function getMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export function formatDateISO(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getDaysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate()
}

export function getEffectiveDueDate(monthKey: string, dueDay: number): Date {
  const [yearStr, monthStr] = monthKey.split('-')
  const year = Number(yearStr)
  const monthIndex = Number(monthStr) - 1
  const maxDay = getDaysInMonth(year, monthIndex)
  const clampedDay = Math.max(1, Math.min(Math.floor(dueDay), maxDay))
  return new Date(year, monthIndex, clampedDay)
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function diffDays(from: Date, to: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / msPerDay)
}

export function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
  })
}

export function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Sorts unpaid bills for auto-split:
 * 1. Priority: urgent -> high -> medium -> low
 * 2. Earlier due day first (so more time-sensitive bills fill first within same priority)
 * 3. Creation timestamp as deterministic tiebreaker
 */
export function sortBillsForSplit(bills: Bill[]): Bill[] {
  return [...bills].sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    if (pDiff !== 0) return pDiff
    if (a.dueDay !== b.dueDay) return a.dueDay - b.dueDay
    return a.createdAt.localeCompare(b.createdAt)
  })
}

/**
 * Pure waterfall auto-split simulation.
 * Splits `allocationPercent`% of `saleAmount` across unpaid, non-full bills in priority order.
 * Leftover rolls into subsequent bills; any leftover after all bills are 100% funded rolls into Net Cash Buffer.
 */
export function simulateAutoSplit(
  bills: Bill[],
  saleAmount: number,
  allocationPercent: number,
): SplitSimulation {
  const cleanSale = Math.max(0, round2(saleAmount))
  const cleanPct = Math.max(0, Math.min(100, allocationPercent))

  const intendedBillPool = round2(cleanSale * (cleanPct / 100))
  const baseBuffer = round2(cleanSale - intendedBillPool)

  const candidates = sortBillsForSplit(
    bills.filter((b) => !b.paid && round2(b.targetAmount - b.allocatedAmount) > 0),
  )

  let poolLeft = intendedBillPool
  const allocations: SaleAllocation[] = []

  for (const bill of candidates) {
    if (poolLeft <= 0) break
    const remaining = round2(bill.targetAmount - bill.allocatedAmount)
    if (remaining <= 0) continue

    const amount = round2(Math.min(remaining, poolLeft))
    if (amount <= 0) continue

    const afterAmount = round2(bill.allocatedAmount + amount)
    allocations.push({
      billId: bill.id,
      billName: bill.name,
      amount,
      beforeAmount: bill.allocatedAmount,
      afterAmount,
      targetAmount: bill.targetAmount,
      reachedFull: afterAmount >= round2(bill.targetAmount),
    })

    poolLeft = round2(poolLeft - amount)
  }

  const totalAllocatedToBills = round2(intendedBillPool - poolLeft)
  const surplusToBuffer = round2(poolLeft)
  const netCashBufferAdded = round2(baseBuffer + surplusToBuffer)

  return {
    saleAmount: cleanSale,
    allocationPercent: cleanPct,
    intendedBillPool,
    baseBuffer,
    totalAllocatedToBills,
    surplusToBuffer,
    netCashBufferAdded,
    allocations,
  }
}

export function applyDailySale(
  state: AppState,
  input: {
    amount: number
    date: string
    branch?: string
    note?: string
    allocationPercent?: number
    paymentInputs?: Array<{
      channel: PaymentChannel
      grossAmount: number
      feeAmount?: number
      refundAmount?: number
      netExpectedAmount?: number | null
      expectedSettlementDate?: string
      isOfficialFee?: boolean
      settlementRef?: string
    }>
  },
): { nextState: AppState; sale: SaleLog } {
  const rules = state.settings.settlementRules ?? DEFAULT_SETTLEMENT_RULES
  const paymentLines: SalePaymentLine[] =
    input.paymentInputs && input.paymentInputs.length > 0
      ? input.paymentInputs
          .filter((p) => p.grossAmount > 0)
          .map((p) => buildPaymentLine(p, input.date, rules))
      : [
          buildPaymentLine(
            { channel: 'duitnow_qr', grossAmount: input.amount, feeAmount: 0, refundAmount: 0 },
            input.date,
            rules,
          ),
        ]

  const grossAmount = round2(paymentLines.reduce((sum, l) => sum + l.grossAmount, 0))
  const totalFees = round2(paymentLines.reduce((sum, l) => sum + l.feeAmount, 0))
  const totalRefunds = round2(paymentLines.reduce((sum, l) => sum + l.refundAmount, 0))
  const netExpectedTotal = round2(paymentLines.reduce((sum, l) => sum + l.netExpectedAmount, 0))
  const effectiveSaleAmount = paymentLines.length > 0 ? netExpectedTotal : input.amount

  const pct = input.allocationPercent ?? state.settings.billAllocationPercent
  const sim = simulateAutoSplit(state.bills, effectiveSaleAmount, pct)

  const allocByBillId = new Map<string, number>()
  for (const alloc of sim.allocations) {
    allocByBillId.set(alloc.billId, alloc.amount)
  }

  const nextBills = state.bills.map((bill) => {
    const added = allocByBillId.get(bill.id)
    if (!added) return bill
    return {
      ...bill,
      allocatedAmount: round2(bill.allocatedAmount + added),
    }
  })

  const sale: SaleLog = {
    id: generateId('sale'),
    date: input.date,
    branch: input.branch || state.settings.defaultBranch || 'Main Outlet',
    amount: sim.saleAmount,
    grossAmount,
    totalFees,
    totalRefunds,
    paymentLines,
    allocationPercent: sim.allocationPercent,
    intendedBillPool: sim.intendedBillPool,
    totalAllocatedToBills: sim.totalAllocatedToBills,
    surplusToBuffer: sim.surplusToBuffer,
    netCashBufferAdded: sim.netCashBufferAdded,
    allocations: sim.allocations,
    note: input.note?.trim() || undefined,
    createdAt: new Date().toISOString(),
  }

  return {
    nextState: {
      ...state,
      bills: nextBills,
      sales: [sale, ...state.sales],
    },
    sale,
  }
}

export function undoDailySale(state: AppState, saleId: string): AppState {
  const target = state.sales.find((s) => s.id === saleId)
  if (!target) return state

  const subtractByBillId = new Map<string, number>()
  for (const alloc of target.allocations) {
    subtractByBillId.set(alloc.billId, (subtractByBillId.get(alloc.billId) ?? 0) + alloc.amount)
  }

  const nextBills = state.bills.map((bill) => {
    const sub = subtractByBillId.get(bill.id)
    if (!sub) return bill
    return {
      ...bill,
      allocatedAmount: Math.max(0, round2(bill.allocatedAmount - sub)),
    }
  })

  const removedLineIds = new Set((target.paymentLines ?? []).map((l) => l.id))
  const invalidatedDepositIds = new Set<string>()
  const nextDeposits = state.deposits.map((dep) => {
    const linkedBySale = dep.matchedSaleIds.includes(saleId)
    const linkedByLine = dep.matchedPaymentLineIds.some((id) => removedLineIds.has(id))
    if (!linkedBySale && !linkedByLine) return dep
    // Revert the affected deposit cleanly to 'unmatched' so bank balance is conserved (never loses funds)
    // and any sibling payment lines from other sales return to pending for accurate re-matching.
    invalidatedDepositIds.add(dep.id)
    return {
      ...dep,
      matchedSaleIds: [],
      matchedPaymentLineIds: [],
      expectedMatchedAmount: 0,
      varianceAmount: 0,
      status: 'unmatched' as const,
    }
  })

  const remainingSales = state.sales
    .filter((s) => s.id !== saleId)
    .map((s) => {
      if (invalidatedDepositIds.size === 0 || !s.paymentLines) return s
      let touched = false
      const resetLines = s.paymentLines.map((l) => {
        if (!l.depositId || !invalidatedDepositIds.has(l.depositId)) return l
        touched = true
        return {
          ...l,
          status: 'expected' as const,
          receivedAmount: 0,
          receivedDate: undefined,
          depositId: undefined,
          varianceAmount: 0,
          reviewNote: undefined,
        }
      })
      return touched ? { ...s, paymentLines: resetLines } : s
    })

  return {
    ...state,
    bills: nextBills,
    sales: remainingSales,
    deposits: nextDeposits,
  }
}

const REMINDER_SEVERITY: Record<ReminderType, number> = {
  overdue: 0,
  ready: 1,
  due_soon: 2,
  behind_pace: 3,
}

/**
 * Evaluates automatic reminders for unpaid bills:
 * - overdue: past due date and still unpaid
 * - ready: 100% funded and ready to pay
 * - due_soon: due within `dueSoonDays` and not yet 100% funded
 * - behind_pace: funding % lags behind elapsed month progress toward due date by > 15%
 */
export function evaluateReminders(
  bills: Bill[],
  monthKey: string,
  today: Date = new Date(),
  dueSoonDays: number = 5,
): ReminderItem[] {
  const reminders: ReminderItem[] = []
  const todayStart = startOfDay(today)

  const [yearStr, monthStr] = monthKey.split('-')
  const year = Number(yearStr)
  const monthIndex = Number(monthStr) - 1
  const monthStart = new Date(year, monthIndex, 1)

  for (const bill of bills) {
    if (bill.paid) continue

    const dueDate = getEffectiveDueDate(monthKey, bill.dueDay)
    const daysUntilDue = diffDays(todayStart, dueDate)
    const remainingAmount = Math.max(0, round2(bill.targetAmount - bill.allocatedAmount))
    const fundedPercent =
      bill.targetAmount > 0
        ? Math.min(100, Math.round((bill.allocatedAmount / bill.targetAmount) * 100))
        : 100
    const isFullyFunded = remainingAmount <= 0
    const dueDateStr = formatShortDate(dueDate)

    const base = {
      billId: bill.id,
      billName: bill.name,
      priority: bill.priority,
      dueDateStr,
      daysUntilDue,
      allocatedAmount: bill.allocatedAmount,
      targetAmount: bill.targetAmount,
      remainingAmount,
      fundedPercent,
      isFullyFunded,
    }

    if (daysUntilDue < 0) {
      const overdueDays = Math.abs(daysUntilDue)
      reminders.push({
        ...base,
        id: `${bill.id}_overdue`,
        type: 'overdue',
        title: `${bill.name} is overdue by ${overdueDays} day${overdueDays === 1 ? '' : 's'}`,
        detail: isFullyFunded
          ? `100% funded (${formatRM(bill.targetAmount)}) — pay now and mark as paid.`
          : `${formatRM(remainingAmount)} still needed (${fundedPercent}% funded). Due ${dueDateStr}.`,
      })
      continue
    }

    if (isFullyFunded) {
      reminders.push({
        ...base,
        id: `${bill.id}_ready`,
        type: 'ready',
        title: `${bill.name} is 100% funded & ready to pay`,
        detail: `${formatRM(bill.targetAmount)} set aside. Due ${dueDateStr}${daysUntilDue === 0 ? ' (today)' : ` (in ${daysUntilDue}d)`}.`,
      })
      continue
    }

    if (daysUntilDue <= dueSoonDays) {
      reminders.push({
        ...base,
        id: `${bill.id}_due_soon`,
        type: 'due_soon',
        title:
          daysUntilDue === 0
            ? `${bill.name} is due today`
            : `${bill.name} is due in ${daysUntilDue} day${daysUntilDue === 1 ? '' : 's'}`,
        detail: `${formatRM(remainingAmount)} remaining (${fundedPercent}% funded of ${formatRM(bill.targetAmount)}).`,
      })
      continue
    }

    // Check behind pace: compare actual funded ratio vs elapsed days toward due date
    const totalWindowDays = Math.max(1, diffDays(monthStart, dueDate) + 1)
    const elapsedDays = Math.max(0, diffDays(monthStart, todayStart) + 1)
    if (elapsedDays >= 3) {
      const expectedRatio = Math.min(1, elapsedDays / totalWindowDays)
      const actualRatio = bill.targetAmount > 0 ? bill.allocatedAmount / bill.targetAmount : 1
      if (actualRatio < expectedRatio - 0.15) {
        const expectedPct = Math.round(expectedRatio * 100)
        reminders.push({
          ...base,
          id: `${bill.id}_behind_pace`,
          type: 'behind_pace',
          title: `${bill.name} is behind pace`,
          detail: `${fundedPercent}% funded vs ${expectedPct}% expected by today. ${formatRM(remainingAmount)} left before ${dueDateStr}.`,
        })
      }
    }
  }

  return reminders.sort((a, b) => {
    const sevDiff = REMINDER_SEVERITY[a.type] - REMINDER_SEVERITY[b.type]
    if (sevDiff !== 0) return sevDiff
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    if (pDiff !== 0) return pDiff
    return a.daysUntilDue - b.daysUntilDue
  })
}

export interface DashboardMetrics {
  totalSales: number
  totalAllocatedToBills: number
  netCashBuffer: number
  totalBillTargets: number
  totalBillsFunded: number
  totalBillsRemaining: number
  overallBillProgressPct: number
  paidCount: number
  readyToPayCount: number
  unpaidCount: number
}

export function computeDashboardMetrics(state: AppState): DashboardMetrics {
  const totalSales = round2(state.sales.reduce((sum, s) => sum + s.amount, 0))
  const totalAllocatedToBills = round2(
    state.sales.reduce((sum, s) => sum + s.totalAllocatedToBills, 0),
  )
  const netCashBuffer = round2(state.sales.reduce((sum, s) => sum + s.netCashBufferAdded, 0))

  const totalBillTargets = round2(state.bills.reduce((sum, b) => sum + b.targetAmount, 0))
  const totalBillsFunded = round2(
    state.bills.reduce((sum, b) => sum + Math.min(b.allocatedAmount, b.targetAmount), 0),
  )
  const totalBillsRemaining = round2(
    state.bills.reduce(
      (sum, b) => (b.paid ? sum : sum + Math.max(0, b.targetAmount - b.allocatedAmount)),
      0,
    ),
  )

  const overallBillProgressPct =
    totalBillTargets > 0 ? Math.min(100, Math.round((totalBillsFunded / totalBillTargets) * 100)) : 0

  const paidCount = state.bills.filter((b) => b.paid).length
  const readyToPayCount = state.bills.filter(
    (b) => !b.paid && round2(b.allocatedAmount) >= round2(b.targetAmount),
  ).length
  const unpaidCount = state.bills.length - paidCount

  return {
    totalSales,
    totalAllocatedToBills,
    netCashBuffer,
    totalBillTargets,
    totalBillsFunded,
    totalBillsRemaining,
    overallBillProgressPct,
    paidCount,
    readyToPayCount,
    unpaidCount,
  }
}
