import type {
  AppState,
  CashFlowAlert,
  DepositRecord,
  PaymentChannel,
  ReceivableStatus,
  SaleLog,
  SalePaymentLine,
  SettlementRule,
} from '../types'
import {
  diffDays,
  formatDateISO,
  formatRM,
  generateId,
  getEffectiveDueDate,
  round2,
  sortBillsForSplit,
  startOfDay,
} from './engine'

export const BUILTIN_CHANNELS: PaymentChannel[] = [
  'cash',
  'duitnow_qr',
  'card',
  'delivery_app',
]

export const PAYMENT_CHANNELS: PaymentChannel[] = BUILTIN_CHANNELS

export const DEFAULT_SETTLEMENT_RULES: Record<string, SettlementRule> = {
  cash: {
    channel: 'cash',
    label: 'Tunai',
    days: 1,
    useBusinessDays: false,
    defaultFeePercent: 0,
  },
  duitnow_qr: {
    channel: 'duitnow_qr',
    label: 'DuitNow QR',
    days: 0,
    useBusinessDays: false,
    defaultFeePercent: 0,
  },
  card: {
    channel: 'card',
    label: 'Kad Debit/Kredit',
    days: 2,
    useBusinessDays: true,
    defaultFeePercent: 1.5,
  },
  delivery_app: {
    channel: 'delivery_app',
    label: 'Aplikasi Penghantaran',
    days: 2,
    useBusinessDays: true,
    defaultFeePercent: 25,
  },
}

export const CHANNEL_LABEL: Record<string, string> = {
  cash: 'Tunai',
  duitnow_qr: 'DuitNow QR',
  card: 'Kad Debit/Kredit',
  delivery_app: 'Aplikasi Penghantaran',
}

export function getActiveChannels(rules?: Record<string, SettlementRule>): PaymentChannel[] {
  if (!rules) return [...BUILTIN_CHANNELS]
  const keys = Object.keys(rules)
  const builtins = BUILTIN_CHANNELS.filter((k) => k in rules)
  const customs = keys.filter((k) => !BUILTIN_CHANNELS.includes(k))
  return [...builtins, ...customs]
}

export function getChannelLabel(
  channel: PaymentChannel,
  rules?: Record<string, SettlementRule>,
): string {
  return rules?.[channel]?.label || CHANNEL_LABEL[channel] || channel
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y || 2026, (m || 1) - 1, d || 1)
}

/**
 * Computes expected settlement date from a transaction date + settlement rule.
 * Supports instant (0 days), calendar days (e.g. cash next day), and business days (Mon-Fri).
 */
export function computeExpectedSettlementDate(
  saleDateISO: string,
  rule: SettlementRule,
): string {
  const date = parseISODate(saleDateISO)
  const daysToAdd = Math.max(0, Math.floor(rule.days))

  if (daysToAdd === 0) {
    return formatDateISO(date)
  }

  if (!rule.useBusinessDays) {
    date.setDate(date.getDate() + daysToAdd)
    return formatDateISO(date)
  }

  let added = 0
  while (added < daysToAdd) {
    date.setDate(date.getDate() + 1)
    const dow = date.getDay() // 0 Sun, 6 Sat
    if (dow !== 0 && dow !== 6) {
      added += 1
    }
  }
  return formatDateISO(date)
}

export function buildPaymentLine(
  input: {
    channel: PaymentChannel
    grossAmount: number
    feeAmount?: number
    refundAmount?: number
    netExpectedAmount?: number | null
    expectedSettlementDate?: string
    isOfficialFee?: boolean
    settlementRef?: string
  },
  saleDateISO: string,
  rules: Record<PaymentChannel, SettlementRule>,
): SalePaymentLine {
  const rule = rules[input.channel] ?? DEFAULT_SETTLEMENT_RULES[input.channel] ?? {
    channel: input.channel,
    label: input.channel,
    days: 0,
    useBusinessDays: false,
    defaultFeePercent: 0,
  }
  const gross = Math.max(0, round2(input.grossAmount))
  const refund = Math.max(0, round2(input.refundAmount ?? 0))
  const expectedSettlementDate =
    input.expectedSettlementDate?.trim() || computeExpectedSettlementDate(saleDateISO, rule)

  const isInstant = rule.days === 0

  // If netExpectedAmount is explicitly null -> user left it blank (unconfirmed; never fabricate!)
  if (input.netExpectedAmount === null && !isInstant) {
    return {
      id: generateId('pay'),
      channel: input.channel,
      grossAmount: gross,
      feeAmount: 0,
      refundAmount: refund,
      netExpectedAmount: 0,
      netExpectedConfirmed: false,
      isOfficialFee: false,
      expectedSettlementDate,
      status: 'unconfirmed',
      receivedAmount: 0,
      settlementRef: input.settlementRef?.trim() || undefined,
      varianceAmount: 0,
      expectedHistory: [],
    }
  }

  let net: number
  let impliedFee: number
  if (typeof input.netExpectedAmount === 'number') {
    net = Math.max(0, round2(input.netExpectedAmount))
    impliedFee = Math.max(0, round2(gross - net - refund))
  } else {
    const fee = Math.max(0, round2(input.feeAmount ?? 0))
    net = Math.max(0, round2(gross - fee - refund))
    impliedFee = fee
  }

  return {
    id: generateId('pay'),
    channel: input.channel,
    grossAmount: gross,
    feeAmount: impliedFee,
    refundAmount: refund,
    netExpectedAmount: net,
    netExpectedConfirmed: true,
    isOfficialFee: Boolean(input.isOfficialFee),
    expectedSettlementDate,
    status: isInstant ? 'received' : 'expected',
    receivedAmount: isInstant ? net : 0,
    receivedDate: isInstant ? saleDateISO : undefined,
    settlementRef: input.settlementRef?.trim() || undefined,
    varianceAmount: 0,
    expectedHistory: [],
  }
}

export function getImpliedDeduction(line: SalePaymentLine): number | null {
  if (line.netExpectedConfirmed === false) return null
  return round2(line.grossAmount - line.netExpectedAmount)
}

/**
 * Updates a payment line's expected net amount (before payment is received) and logs the change in expectedHistory.
 */
export function updatePaymentLineExpectedNet(
  state: AppState,
  input: {
    lineId: string
    newNetExpectedAmount: number | null // null = mark unconfirmed
    expectedSettlementDate?: string
    settlementRef?: string
    isOfficialFee?: boolean
    reason?: string
  },
): AppState {
  const nowIso = new Date().toISOString()

  const nextSales = state.sales.map((sale) => {
    if (!sale.paymentLines) return sale
    let touched = false
    const nextLines = sale.paymentLines.map((line) => {
      if (line.id !== input.lineId) return line
      if (line.status === 'received' || line.depositId) return line
      touched = true

      const prevAmount = line.netExpectedConfirmed === false ? null : line.netExpectedAmount
      const nextAmount =
        input.newNetExpectedAmount === null
          ? null
          : Math.max(0, round2(input.newNetExpectedAmount))

      const history = [...(line.expectedHistory ?? [])]
      if (prevAmount !== nextAmount) {
        history.push({
          previousAmount: prevAmount,
          newAmount: nextAmount,
          changedAt: nowIso,
          reason: input.reason?.trim() || undefined,
        })
      }

      const nextExpectedDate = input.expectedSettlementDate?.trim() || line.expectedSettlementDate
      const nextRef =
        input.settlementRef !== undefined ? input.settlementRef.trim() || undefined : line.settlementRef

      if (nextAmount === null) {
        return {
          ...line,
          netExpectedAmount: 0,
          netExpectedConfirmed: false,
          feeAmount: 0,
          isOfficialFee: false,
          expectedSettlementDate: nextExpectedDate,
          settlementRef: nextRef,
          status: 'unconfirmed' as ReceivableStatus,
          expectedHistory: history,
        }
      }

      const impliedDeduction = Math.max(0, round2(line.grossAmount - nextAmount - line.refundAmount))
      return {
        ...line,
        netExpectedAmount: nextAmount,
        netExpectedConfirmed: true,
        feeAmount: impliedDeduction,
        isOfficialFee:
          input.isOfficialFee !== undefined ? input.isOfficialFee : Boolean(line.isOfficialFee),
        expectedSettlementDate: nextExpectedDate,
        settlementRef: nextRef,
        status: 'expected' as ReceivableStatus,
        expectedHistory: history,
      }
    })

    if (!touched) return sale
    const nextNetTotal = round2(
      nextLines.reduce(
        (s, l) => s + (l.netExpectedConfirmed === false ? 0 : l.netExpectedAmount),
        0,
      ),
    )
    const nextFeesTotal = round2(
      nextLines.reduce((s, l) => s + (l.netExpectedConfirmed === false ? 0 : l.feeAmount), 0),
    )
    return {
      ...sale,
      amount: nextNetTotal,
      totalFees: nextFeesTotal,
      paymentLines: nextLines,
    }
  })

  return {
    ...state,
    sales: nextSales,
  }
}

/**
 * Normalizes legacy sales that may not have explicit paymentLines into a single cash/QR line.
 */
export function getNormalizedPaymentLines(
  sale: SaleLog,
  rules: Record<PaymentChannel, SettlementRule> = DEFAULT_SETTLEMENT_RULES,
): SalePaymentLine[] {
  if (sale.paymentLines && sale.paymentLines.length > 0) {
    return sale.paymentLines
  }
  return [
    {
      id: `${sale.id}_legacy`,
      channel: 'duitnow_qr',
      grossAmount: sale.amount,
      feeAmount: 0,
      refundAmount: 0,
      netExpectedAmount: sale.amount,
      expectedSettlementDate: computeExpectedSettlementDate(sale.date, rules.duitnow_qr),
      status: 'received',
      receivedAmount: sale.amount,
      receivedDate: sale.date,
      varianceAmount: 0,
    },
  ]
}

export function getEffectiveReceivableStatus(
  line: SalePaymentLine,
  today: Date = new Date(),
): ReceivableStatus {
  if (line.status === 'needs_review') return 'needs_review'
  if (line.status === 'received') return 'received'
  if (line.status === 'unconfirmed' || line.netExpectedConfirmed === false) return 'unconfirmed'
  const expectedDate = parseISODate(line.expectedSettlementDate)
  if (diffDays(startOfDay(today), expectedDate) < 0) {
    return 'overdue'
  }
  return 'expected'
}

export interface FlattenedReceivable {
  saleId: string
  saleDate: string
  branch: string
  saleNote?: string
  line: SalePaymentLine
  effectiveStatus: ReceivableStatus
  daysUntilExpected: number
}

export function flattenReceivables(
  sales: SaleLog[],
  rules: Record<PaymentChannel, SettlementRule>,
  today: Date = new Date(),
): FlattenedReceivable[] {
  const result: FlattenedReceivable[] = []
  const todayStart = startOfDay(today)

  for (const sale of sales) {
    const lines = getNormalizedPaymentLines(sale, rules)
    for (const line of lines) {
      const expectedDate = parseISODate(line.expectedSettlementDate)
      result.push({
        saleId: sale.id,
        saleDate: sale.date,
        branch: sale.branch || 'Main Outlet',
        saleNote: sale.note,
        line,
        effectiveStatus: getEffectiveReceivableStatus(line, today),
        daysUntilExpected: diffDays(todayStart, expectedDate),
      })
    }
  }

  return result.sort((a, b) => b.saleDate.localeCompare(a.saleDate))
}

export interface CashFlowPosition {
  cashOnHandBalance: number // Tunai di premis (opening + undeposited cash sales)
  bankBalance: number // Baki bank (opening + settled bank inflows - paid commitments)
  totalCashAndBank: number // Tunai di premis + baki bank
  salesReceivedToBank: number // Wang jualan sudah masuk bank
  cashPendingBankIn: number // Tunai di premis belum dimasukkan ke bank
  salesUnreceivedInTransit: number // Kad & delivery app belum diterima dari penyedia (disahkan)
  unconfirmedReceivablesCount: number // Bilangan transaksi belum disahkan jumlah bersih dijangka
  unconfirmedGrossAmount: number // Jumlah kasar transaksi yang belum disahkan jumlah bersihnya
  totalUnreceivedAll: number // Cash belum bank-in + kad/delivery belum diterima
  commitmentsPaid: number // Supplier & komitmen sudah dibayar
  commitmentsAllocatedUnpaid: number // Sudah diperuntukkan tetapi belum dibayar
  commitmentsStillNeeded: number // Masih perlu diperuntukkan
  freeAvailableCash: number // Baki bebas digunakan = (bank + cashOnHand) - allocatedUnpaid (NEVER includes in-transit!)
  freeAvailableBankOnly: number // Baki bank bebas digunakan = bankBalance - allocatedUnpaid
  overdueReceivablesAmount: number
  varianceReceivablesAmount: number
}

/**
 * Computes exact Cash Position without double-counting commitments or including unreceived receivables in free cash.
 */
export function computeCashFlowPosition(
  state: AppState,
  options?: { branch?: string; today?: Date },
): CashFlowPosition {
  const today = options?.today ?? new Date()
  const branchFilter = options?.branch && options.branch !== 'all' ? options.branch : null

  const sales = branchFilter
    ? state.sales.filter((s) => (s.branch || state.settings.defaultBranch) === branchFilter)
    : state.sales
  const bills = branchFilter
    ? state.bills.filter((b) => !b.branch || b.branch === branchFilter)
    : state.bills
  const deposits = branchFilter
    ? state.deposits.filter((d) => d.branch === branchFilter)
    : state.deposits

  const receivables = flattenReceivables(sales, state.settings.settlementRules, today)

  let salesReceivedToBank = 0
  let cashPendingBankIn = 0
  let salesUnreceivedInTransit = 0
  let unconfirmedReceivablesCount = 0
  let unconfirmedGrossAmount = 0
  let overdueReceivablesAmount = 0
  let varianceReceivablesAmount = 0

  for (const item of receivables) {
    const { line, effectiveStatus } = item
    if (effectiveStatus === 'received' || (line.status === 'needs_review' && line.receivedAmount > 0)) {
      salesReceivedToBank = round2(salesReceivedToBank + line.receivedAmount)
    } else if (effectiveStatus === 'unconfirmed') {
      // Never fabricate expected net or include in available cash
      unconfirmedReceivablesCount += 1
      unconfirmedGrossAmount = round2(unconfirmedGrossAmount + line.grossAmount)
    } else if (line.channel === 'cash') {
      // Cash is physically at the restaurant premise until banked-in
      cashPendingBankIn = round2(cashPendingBankIn + line.netExpectedAmount)
      if (effectiveStatus === 'overdue') {
        overdueReceivablesAmount = round2(overdueReceivablesAmount + line.netExpectedAmount)
      }
    } else {
      // Card / delivery app money is still with provider (NOT available yet)
      salesUnreceivedInTransit = round2(salesUnreceivedInTransit + line.netExpectedAmount)
      if (effectiveStatus === 'overdue') {
        overdueReceivablesAmount = round2(overdueReceivablesAmount + line.netExpectedAmount)
      }
    }

    if (line.status === 'needs_review') {
      varianceReceivablesAmount = round2(varianceReceivablesAmount + Math.abs(line.varianceAmount))
    }
  }

  // Also add unmatched bank deposits so bank balance reflects actual deposits received
  const unmatchedDepositsTotal = round2(
    deposits
      .filter((d) => d.status === 'unmatched')
      .reduce((sum, d) => sum + d.amountReceived, 0),
  )

  // Commitments (No double counting: paid bills are deducted from bank; unpaid allocated bills are reserved from free cash)
  let commitmentsPaid = 0
  let commitmentsAllocatedUnpaid = 0
  let commitmentsStillNeeded = 0

  for (const bill of bills) {
    if (bill.paid) {
      commitmentsPaid = round2(commitmentsPaid + bill.targetAmount)
    } else {
      commitmentsAllocatedUnpaid = round2(commitmentsAllocatedUnpaid + bill.allocatedAmount)
      commitmentsStillNeeded = round2(
        commitmentsStillNeeded + Math.max(0, bill.targetAmount - bill.allocatedAmount),
      )
    }
  }

  const openingCash = branchFilter ? 0 : state.settings.openingCashOnHand
  const openingBank = branchFilter ? 0 : state.settings.openingBankBalance

  const cashOnHandBalance = round2(openingCash + cashPendingBankIn)
  const bankBalance = round2(
    openingBank + salesReceivedToBank + unmatchedDepositsTotal - commitmentsPaid,
  )
  const totalCashAndBank = round2(cashOnHandBalance + bankBalance)

  // Free cash NEVER counts in-transit unreceived sales AND deducts allocated-but-unpaid commitments
  const freeAvailableCash = round2(totalCashAndBank - commitmentsAllocatedUnpaid)
  const freeAvailableBankOnly = round2(bankBalance - commitmentsAllocatedUnpaid)

  return {
    cashOnHandBalance,
    bankBalance,
    totalCashAndBank,
    salesReceivedToBank: round2(salesReceivedToBank + unmatchedDepositsTotal),
    cashPendingBankIn,
    salesUnreceivedInTransit,
    unconfirmedReceivablesCount,
    unconfirmedGrossAmount,
    totalUnreceivedAll: round2(cashPendingBankIn + salesUnreceivedInTransit),
    commitmentsPaid,
    commitmentsAllocatedUnpaid,
    commitmentsStillNeeded,
    freeAvailableCash,
    freeAvailableBankOnly,
    overdueReceivablesAmount,
    varianceReceivablesAmount,
  }
}

export interface ProjectionDay {
  date: string
  confirmedInflow: number
  forecastedInflow: number
  expectedInflow: number
  scheduledOutflow: number
  netChange: number
  projectedTotalCash: number
  projectedFreeCash: number
  inflowNotes: string[]
  outflowNotes: string[]
}

export interface HistoricalSalesForecast {
  hasHistory: boolean
  operatingDays: number
  weekdayAvgNet: number
  weekendAvgNet: number
  overallAvgNet: number
  channelShares: Record<string, number>
}

/**
 * Computes statistical weekday vs. weekend net daily sales averages and payment channel mix
 * from the restaurant's logged sales history (aggregated per unique operating date).
 */
export function computeHistoricalSalesForecast(
  state: AppState,
  branch?: string,
): HistoricalSalesForecast {
  const branchFilter = branch && branch !== 'all' ? branch : null
  const sales = branchFilter
    ? state.sales.filter((s) => (s.branch || state.settings.defaultBranch) === branchFilter)
    : state.sales

  if (sales.length === 0) {
    return {
      hasHistory: false,
      operatingDays: 0,
      weekdayAvgNet: 0,
      weekendAvgNet: 0,
      overallAvgNet: 0,
      channelShares: { cash: 0.25, duitnow_qr: 0.35, card: 0.2, delivery_app: 0.2 },
    }
  }

  const dailyTotals = new Map<string, number>()
  const channelTotals = new Map<string, number>()
  let grandTotal = 0

  for (const sale of sales) {
    const lines = getNormalizedPaymentLines(sale, state.settings.settlementRules)
    const confirmedLines = lines.filter((l) => l.netExpectedConfirmed !== false)
    const saleNet = round2(confirmedLines.reduce((s, l) => s + l.netExpectedAmount, 0))
    if (saleNet <= 0) continue

    dailyTotals.set(sale.date, round2((dailyTotals.get(sale.date) ?? 0) + saleNet))
    grandTotal = round2(grandTotal + saleNet)

    for (const line of confirmedLines) {
      channelTotals.set(
        line.channel,
        round2((channelTotals.get(line.channel) ?? 0) + line.netExpectedAmount),
      )
    }
  }

  let weekdaySum = 0
  let weekdayCount = 0
  let weekendSum = 0
  let weekendCount = 0

  for (const [dateISO, total] of dailyTotals.entries()) {
    const dow = parseISODate(dateISO).getDay()
    if (dow === 0 || dow === 6) {
      weekendSum = round2(weekendSum + total)
      weekendCount += 1
    } else {
      weekdaySum = round2(weekdaySum + total)
      weekdayCount += 1
    }
  }

  const operatingDays = dailyTotals.size
  const overallAvgNet = operatingDays > 0 ? round2(grandTotal / operatingDays) : 0
  const weekdayAvgNet = weekdayCount > 0 ? round2(weekdaySum / weekdayCount) : overallAvgNet
  const weekendAvgNet = weekendCount > 0 ? round2(weekendSum / weekendCount) : overallAvgNet

  const channelShares: Record<string, number> = {}
  if (grandTotal > 0) {
    for (const [ch, amt] of channelTotals.entries()) {
      channelShares[ch] = amt / grandTotal
    }
  } else {
    channelShares.duitnow_qr = 1
  }

  return {
    hasHistory: operatingDays > 0 && overallAvgNet > 0,
    operatingDays,
    weekdayAvgNet,
    weekendAvgNet,
    overallAvgNet,
    channelShares,
  }
}

/**
 * Generates an N-day cash flow projection combining:
 * - Confirmed incoming settlements (Card, Delivery, custom T+N channels)
 * - Optional statistical future daily sales forecast (weekday/weekend avg + channel settlement lag + auto-split)
 * - Scheduled unpaid bills (including rollover into next month if the window crosses month-end)
 */
export function buildCashFlowProjection(
  state: AppState,
  days: number = 14,
  today: Date = new Date(),
  branch?: string,
  options?: { includeSalesForecast?: boolean },
): ProjectionDay[] {
  const includeForecast = options?.includeSalesForecast ?? false
  const position = computeCashFlowPosition(state, { branch, today })
  const branchFilter = branch && branch !== 'all' ? branch : null

  const sales = branchFilter
    ? state.sales.filter((s) => (s.branch || state.settings.defaultBranch) === branchFilter)
    : state.sales
  const bills = branchFilter
    ? state.bills.filter((b) => !b.branch || b.branch === branchFilter)
    : state.bills

  const receivables = flattenReceivables(sales, state.settings.settlementRules, today).filter(
    (r) =>
      r.effectiveStatus !== 'received' &&
      r.effectiveStatus !== 'unconfirmed' &&
      r.line.status !== 'needs_review' &&
      r.line.channel !== 'cash', // cash is already in totalCashAndBank (premise)
  )

  const unpaidBills = bills.filter((b) => !b.paid)
  const forecast = includeForecast ? computeHistoricalSalesForecast(state, branch) : null

  // Pre-schedule forecasted inflows by settlement date across the projection horizon
  const start = startOfDay(today)
  const forecastedInflowByDate = new Map<string, number>()
  const forecastedSaleByDate = new Map<string, number>()

  if (forecast && forecast.hasHistory) {
    const rules = state.settings.settlementRules
    for (let i = 1; i < days; i++) {
      const d = new Date(start)
      d.setDate(d.getDate() + i)
      const saleISO = formatDateISO(d)
      const dow = d.getDay()
      const estDailyNet = dow === 0 || dow === 6 ? forecast.weekendAvgNet : forecast.weekdayAvgNet
      forecastedSaleByDate.set(saleISO, estDailyNet)

      for (const [ch, share] of Object.entries(forecast.channelShares)) {
        const chAmt = round2(estDailyNet * share)
        if (chAmt <= 0) continue
        // Cash is received physically on the sale date (enters cashOnHand immediately);
        // other channels settle on their expectedSettlementDate (T+0 or T+N business days)
        const rule = rules[ch] ?? DEFAULT_SETTLEMENT_RULES[ch]
        const settleISO =
          ch === 'cash' || !rule || rule.days === 0
            ? saleISO
            : computeExpectedSettlementDate(saleISO, rule)
        forecastedInflowByDate.set(
          settleISO,
          round2((forecastedInflowByDate.get(settleISO) ?? 0) + chAmt),
        )
      }
    }
  }

  let runningTotalCash = position.totalCashAndBank
  let runningAllocatedUnpaid = position.commitmentsAllocatedUnpaid

  // Track per-bill simulated allocations so cumulative forecasted allocations are released accurately on due days
  const orderedUnpaidBills = sortBillsForSplit(unpaidBills)
  const simBillAllocated = new Map<string, number>()
  const simBillPaid = new Set<string>()
  for (const bill of orderedUnpaidBills) {
    simBillAllocated.set(bill.id, round2(bill.allocatedAmount))
  }

  const result: ProjectionDay[] = []

  for (let i = 0; i < days; i++) {
    const d = new Date(start)
    d.setDate(d.getDate() + i)
    const iso = formatDateISO(d)
    const dayMonthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

    let confirmedInflow = 0
    const inflowNotes: string[] = []
    for (const r of receivables) {
      // Overdue items are projected on Day 0 (today) so they aren't lost
      const effectiveIso = r.daysUntilExpected < 0 ? formatDateISO(start) : r.line.expectedSettlementDate
      if (effectiveIso === iso) {
        confirmedInflow = round2(confirmedInflow + r.line.netExpectedAmount)
        inflowNotes.push(
          `${getChannelLabel(r.line.channel, state.settings.settlementRules)} (${formatRM(r.line.netExpectedAmount)})`,
        )
      }
    }

    const forecastedInflow = round2(forecastedInflowByDate.get(iso) ?? 0)
    if (forecastedInflow > 0) {
      inflowNotes.push(`Anggaran jualan masuk (${formatRM(forecastedInflow)})`)
    }

    // Apply waterfall auto-split from forecasted sales into still-unpaid, non-full current-month bills
    const estSaleToday = forecastedSaleByDate.get(iso) ?? 0
    if (estSaleToday > 0 && dayMonthKey === state.monthKey) {
      let poolLeft = round2(estSaleToday * (state.settings.billAllocationPercent / 100))
      for (const bill of orderedUnpaidBills) {
        if (poolLeft <= 0) break
        if (simBillPaid.has(bill.id)) continue
        const currentAlloc = simBillAllocated.get(bill.id) ?? 0
        const needed = round2(Math.max(0, bill.targetAmount - currentAlloc))
        if (needed <= 0) continue
        const add = round2(Math.min(needed, poolLeft))
        simBillAllocated.set(bill.id, round2(currentAlloc + add))
        runningAllocatedUnpaid = round2(runningAllocatedUnpaid + add)
        poolLeft = round2(poolLeft - add)
      }
    }

    let scheduledOutflow = 0
    let releasedAllocation = 0
    const outflowNotes: string[] = []

    if (dayMonthKey === state.monthKey) {
      for (const bill of orderedUnpaidBills) {
        if (simBillPaid.has(bill.id)) continue
        const dueDate = getEffectiveDueDate(state.monthKey, bill.dueDay)
        if (formatDateISO(dueDate) === iso) {
          scheduledOutflow = round2(scheduledOutflow + bill.targetAmount)
          const allocToRelease = simBillAllocated.get(bill.id) ?? 0
          releasedAllocation = round2(releasedAllocation + allocToRelease)
          simBillPaid.add(bill.id)
          simBillAllocated.set(bill.id, 0)
          outflowNotes.push(`${bill.name} (${formatRM(bill.targetAmount)})`)
        }
      }
    } else if (includeForecast) {
      // Next month recurring bills when the 14-day window crosses into the new month
      for (const bill of bills) {
        const nextMonthDue = getEffectiveDueDate(dayMonthKey, bill.dueDay)
        if (formatDateISO(nextMonthDue) === iso) {
          scheduledOutflow = round2(scheduledOutflow + bill.targetAmount)
          outflowNotes.push(`${bill.name} [Bulan depan] (${formatRM(bill.targetAmount)})`)
        }
      }
    }

    const expectedInflow = round2(confirmedInflow + forecastedInflow)
    const netChange = round2(expectedInflow - scheduledOutflow)
    runningTotalCash = round2(runningTotalCash + netChange)
    runningAllocatedUnpaid = Math.max(0, round2(runningAllocatedUnpaid - releasedAllocation))

    result.push({
      date: iso,
      confirmedInflow,
      forecastedInflow,
      expectedInflow,
      scheduledOutflow,
      netChange,
      projectedTotalCash: runningTotalCash,
      projectedFreeCash: round2(runningTotalCash - runningAllocatedUnpaid),
      inflowNotes,
      outflowNotes,
    })
  }

  return result
}

export interface ChannelSummaryRow {
  channel: PaymentChannel
  label: string
  transactionCount: number
  grossAmount: number
  feeAmount: number
  refundAmount: number
  netExpectedAmount: number
  receivedAmount: number
  pendingAmount: number
  overdueAmount: number
}

export function summarizeByChannel(
  receivables: FlattenedReceivable[],
  rules?: Record<string, SettlementRule>,
): ChannelSummaryRow[] {
  const ordered = getActiveChannels(rules)
  const map = new Map<PaymentChannel, ChannelSummaryRow>()
  for (const ch of ordered) {
    map.set(ch, {
      channel: ch,
      label: getChannelLabel(ch, rules),
      transactionCount: 0,
      grossAmount: 0,
      feeAmount: 0,
      refundAmount: 0,
      netExpectedAmount: 0,
      receivedAmount: 0,
      pendingAmount: 0,
      overdueAmount: 0,
    })
  }

  for (const item of receivables) {
    if (!map.has(item.line.channel)) {
      ordered.push(item.line.channel)
      map.set(item.line.channel, {
        channel: item.line.channel,
        label: getChannelLabel(item.line.channel, rules),
        transactionCount: 0,
        grossAmount: 0,
        feeAmount: 0,
        refundAmount: 0,
        netExpectedAmount: 0,
        receivedAmount: 0,
        pendingAmount: 0,
        overdueAmount: 0,
      })
    }
    const row = map.get(item.line.channel)!
    row.transactionCount += 1
    row.grossAmount = round2(row.grossAmount + item.line.grossAmount)
    row.feeAmount = round2(row.feeAmount + item.line.feeAmount)
    row.refundAmount = round2(row.refundAmount + item.line.refundAmount)
    row.netExpectedAmount = round2(row.netExpectedAmount + item.line.netExpectedAmount)

    if (item.effectiveStatus === 'received' || item.line.status === 'needs_review') {
      row.receivedAmount = round2(row.receivedAmount + item.line.receivedAmount)
    } else {
      row.pendingAmount = round2(row.pendingAmount + item.line.netExpectedAmount)
      if (item.effectiveStatus === 'overdue') {
        row.overdueAmount = round2(row.overdueAmount + item.line.netExpectedAmount)
      }
    }
  }

  return ordered.map((ch) => map.get(ch)!)
}

/**
 * Matches a bank deposit / payout against selected payment line IDs (or records it as unmatched).
 * Prevents duplicate reference numbers and prevents double-matching already matched lines.
 */
export function recordAndMatchDeposit(
  state: AppState,
  input: {
    date: string
    channel: PaymentChannel
    branch: string
    amountReceived: number
    referenceNo?: string
    matchedPaymentLineIds: string[]
    note?: string
  },
): { nextState: AppState; deposit: DepositRecord; error?: string } {
  const cleanRef = input.referenceNo?.trim()
  if (cleanRef) {
    const duplicate = state.deposits.find(
      (d) =>
        d.referenceNo?.toLowerCase() === cleanRef.toLowerCase() &&
        d.channel === input.channel,
    )
    if (duplicate) {
      return {
        nextState: state,
        deposit: duplicate,
        error: `Rekod deposit dengan rujukan "${cleanRef}" sudah wujud (elak pendua).`,
      }
    }
  }

  const lineIdSet = new Set(input.matchedPaymentLineIds)
  const matchedSaleIds = new Set<string>()
  let expectedMatchedAmount = 0

  // Validate no double-matching
  let hasUnconfirmedLine = false
  for (const sale of state.sales) {
    const lines = getNormalizedPaymentLines(sale, state.settings.settlementRules)
    for (const line of lines) {
      if (lineIdSet.has(line.id)) {
        if (line.depositId) {
          return {
            nextState: state,
            deposit: state.deposits[0],
            error: `Transaksi ${line.id} sudah dipadankan dengan deposit lain.`,
          }
        }
        matchedSaleIds.add(sale.id)
        if (line.netExpectedConfirmed === false) {
          hasUnconfirmedLine = true
        } else {
          expectedMatchedAmount = round2(expectedMatchedAmount + line.netExpectedAmount)
        }
      }
    }
  }

  const depositId = generateId('dep')
  const amountReceived = Math.max(0, round2(input.amountReceived))
  // If all matched lines were unconfirmed, confirming deposit sets actual received without false variance
  const varianceAmount =
    lineIdSet.size > 0 && !hasUnconfirmedLine
      ? round2(amountReceived - expectedMatchedAmount)
      : 0
  const hasVariance = lineIdSet.size > 0 && !hasUnconfirmedLine && Math.abs(varianceAmount) > 0.01

  const deposit: DepositRecord = {
    id: depositId,
    date: input.date,
    channel: input.channel,
    branch: input.branch || state.settings.defaultBranch,
    amountReceived,
    referenceNo: cleanRef || undefined,
    matchedSaleIds: Array.from(matchedSaleIds),
    matchedPaymentLineIds: Array.from(lineIdSet),
    expectedMatchedAmount,
    varianceAmount,
    status: lineIdSet.size === 0 ? 'unmatched' : hasVariance ? 'variance' : 'matched',
    note: input.note?.trim() || undefined,
    createdAt: new Date().toISOString(),
  }

  // Distribute actual received amount across matched lines so sum(received) === amountReceived ALWAYS
  const matchedList = Array.from(lineIdSet)
  const receivedByLineId = new Map<string, { received: number; variance: number }>()

  if (matchedList.length > 0) {
    // Collect expected amounts, gross amounts, and confirmed flags in deterministic order
    const lineMeta = new Map<string, { expected: number; gross: number; unconfirmed: boolean }>()
    for (const sale of state.sales) {
      const lines = getNormalizedPaymentLines(sale, state.settings.settlementRules)
      for (const line of lines) {
        if (lineIdSet.has(line.id)) {
          lineMeta.set(line.id, {
            expected: line.netExpectedAmount,
            gross: line.grossAmount,
            unconfirmed: line.netExpectedConfirmed === false,
          })
        }
      }
    }

    if (hasUnconfirmedLine) {
      // Allocate confirmed lines first (capped at amountReceived), then distribute remainder across unconfirmed lines
      let remaining = amountReceived
      const unconfirmedIds: string[] = []
      for (const id of matchedList) {
        const meta = lineMeta.get(id)
        if (!meta || meta.unconfirmed) {
          unconfirmedIds.push(id)
          continue
        }
        const rec = round2(Math.min(meta.expected, Math.max(0, remaining)))
        remaining = round2(remaining - rec)
        receivedByLineId.set(id, { received: rec, variance: round2(rec - meta.expected) })
      }

      const totalUnconfirmedGross = round2(
        unconfirmedIds.reduce((sum, id) => sum + (lineMeta.get(id)?.gross ?? 0), 0),
      )
      let unconfirmedRemaining = Math.max(0, remaining)
      unconfirmedIds.forEach((id, idx) => {
        const isLast = idx === unconfirmedIds.length - 1
        let rec: number
        if (isLast) {
          rec = round2(unconfirmedRemaining)
        } else if (totalUnconfirmedGross > 0) {
          const share = (lineMeta.get(id)?.gross ?? 0) / totalUnconfirmedGross
          rec = round2(Math.min(unconfirmedRemaining, remaining * share))
        } else {
          rec = round2(unconfirmedRemaining / (unconfirmedIds.length - idx))
        }
        unconfirmedRemaining = round2(unconfirmedRemaining - rec)
        receivedByLineId.set(id, { received: rec, variance: 0 })
      })
    } else if (varianceAmount >= 0) {
      const lastId = matchedList[matchedList.length - 1]
      for (const id of matchedList) {
        const exp = lineMeta.get(id)?.expected ?? 0
        const isLast = id === lastId
        const rec = isLast ? round2(exp + varianceAmount) : exp
        receivedByLineId.set(id, { received: rec, variance: round2(rec - exp) })
      }
    } else {
      let remaining = amountReceived
      for (const id of matchedList) {
        const exp = lineMeta.get(id)?.expected ?? 0
        const rec = round2(Math.min(exp, Math.max(0, remaining)))
        remaining = round2(remaining - rec)
        receivedByLineId.set(id, { received: rec, variance: round2(rec - exp) })
      }
    }
  }

  const nextSales = state.sales.map((sale) => {
    const lines = getNormalizedPaymentLines(sale, state.settings.settlementRules)
    let touched = false
    const updatedLines = lines.map((line) => {
      const dist = receivedByLineId.get(line.id)
      if (!dist) return line
      touched = true
      return {
        ...line,
        netExpectedAmount:
          line.netExpectedConfirmed === false ? dist.received : line.netExpectedAmount,
        netExpectedConfirmed: true,
        feeAmount:
          line.netExpectedConfirmed === false
            ? Math.max(0, round2(line.grossAmount - dist.received - line.refundAmount))
            : line.feeAmount,
        status: (hasVariance ? 'needs_review' : 'received') as ReceivableStatus,
        receivedAmount: dist.received,
        receivedDate: input.date,
        depositId,
        settlementRef: cleanRef || line.settlementRef,
        varianceAmount: dist.variance,
        reviewNote: hasVariance
          ? `Perbezaan ${formatRM(varianceAmount)} pada deposit ${cleanRef || input.date}`
          : undefined,
      }
    })

    if (!touched) return sale
    return {
      ...sale,
      paymentLines: updatedLines,
    }
  })

  return {
    nextState: {
      ...state,
      sales: nextSales,
      deposits: [deposit, ...state.deposits],
    },
    deposit,
  }
}

/**
 * Deletes a deposit and cleanly reverts any matched payment lines back to 'expected'.
 */
export function removeDeposit(state: AppState, depositId: string): AppState {
  const target = state.deposits.find((d) => d.id === depositId)
  if (!target) return state

  const lineIds = new Set(target.matchedPaymentLineIds)
  const nextSales = state.sales.map((sale) => {
    if (!sale.paymentLines) return sale
    let touched = false
    const nextLines = sale.paymentLines.map((line) => {
      if (!lineIds.has(line.id) && line.depositId !== depositId) return line
      touched = true
      return {
        ...line,
        status: 'expected' as ReceivableStatus,
        receivedAmount: 0,
        receivedDate: undefined,
        depositId: undefined,
        varianceAmount: 0,
        reviewNote: undefined,
      }
    })
    return touched ? { ...sale, paymentLines: nextLines } : sale
  })

  return {
    ...state,
    sales: nextSales,
    deposits: state.deposits.filter((d) => d.id !== depositId),
  }
}

/**
 * Auto-matches unmatched deposits against pending payment lines of the same channel & matching amount (±RM 0.05).
 */
export function autoMatchUnmatchedDeposits(state: AppState): {
  nextState: AppState
  matchedCount: number
} {
  let current = state
  let matchedCount = 0

  const unmatchedDeposits = current.deposits.filter((d) => d.status === 'unmatched')
  for (const dep of unmatchedDeposits) {
    const candidates = flattenReceivables(current.sales, current.settings.settlementRules).filter(
      (r) =>
        r.line.channel === dep.channel &&
        (!dep.branch || r.branch === dep.branch) &&
        !r.line.depositId &&
        r.line.netExpectedConfirmed !== false &&
        r.line.status !== 'received' &&
        r.line.status !== 'unconfirmed' &&
        r.line.status !== 'needs_review' &&
        r.saleDate <= dep.date,
    )

    // Exact single-line match first
    const exact = candidates.find(
      (c) => Math.abs(c.line.netExpectedAmount - dep.amountReceived) <= 0.05,
    )
    if (exact) {
      // Remove unmatched deposit and re-record as matched
      const withoutDep = removeDeposit(current, dep.id)
      const res = recordAndMatchDeposit(withoutDep, {
        date: dep.date,
        channel: dep.channel,
        branch: dep.branch,
        amountReceived: dep.amountReceived,
        referenceNo: dep.referenceNo,
        matchedPaymentLineIds: [exact.line.id],
        note: dep.note ? `${dep.note} (Auto-matched)` : 'Auto-matched',
      })
      if (!res.error) {
        current = res.nextState
        matchedCount += 1
      }
    }
  }

  return { nextState: current, matchedCount }
}

/**
 * Evaluates cash flow alerts: overdue deposits, variance mismatches, unmatched deposits,
 * and upcoming bills with insufficient projected cash.
 */
export function evaluateCashFlowAlerts(
  state: AppState,
  today: Date = new Date(),
  branch?: string,
): CashFlowAlert[] {
  const alerts: CashFlowAlert[] = []
  const branchFilter = branch && branch !== 'all' ? branch : null

  const sales = branchFilter
    ? state.sales.filter((s) => (s.branch || state.settings.defaultBranch) === branchFilter)
    : state.sales
  const deposits = branchFilter
    ? state.deposits.filter((d) => d.branch === branchFilter)
    : state.deposits

  const receivables = flattenReceivables(sales, state.settings.settlementRules, today)

  for (const r of receivables) {
    if (r.effectiveStatus === 'overdue') {
      const daysLate = Math.abs(r.daysUntilExpected)
      alerts.push({
        id: `overdue_${r.line.id}`,
        type: 'overdue_deposit',
        severity: 'critical',
        title: `Deposit ${getChannelLabel(r.line.channel, state.settings.settlementRules)} lewat ${daysLate} hari`,
        detail: `Jualan ${r.saleDate} (${r.branch}): dijangka masuk ${r.line.expectedSettlementDate}, baki ${formatRM(r.line.netExpectedAmount)} belum diterima.`,
        amount: r.line.netExpectedAmount,
        date: r.line.expectedSettlementDate,
      })
    } else if (r.line.status === 'needs_review') {
      alerts.push({
        id: `var_${r.line.id}`,
        type: 'variance_mismatch',
        severity: 'warning',
        title: `Jumlah tidak sepadan (${getChannelLabel(r.line.channel, state.settings.settlementRules)})`,
        detail: `Jualan ${r.saleDate}: dijangka ${formatRM(r.line.netExpectedAmount)}, diterima ${formatRM(r.line.receivedAmount)} (beza ${formatRM(r.line.varianceAmount)}).`,
        amount: r.line.varianceAmount,
        date: r.line.receivedDate || r.saleDate,
        lineId: r.line.id,
      })
    }
  }

  for (const dep of deposits) {
    if (dep.status === 'unmatched') {
      alerts.push({
        id: `unmatched_${dep.id}`,
        type: 'unmatched_deposit',
        severity: 'warning',
        title: `Deposit ${getChannelLabel(dep.channel, state.settings.settlementRules)} belum dipadankan`,
        detail: `${dep.date} · ${formatRM(dep.amountReceived)}${dep.referenceNo ? ` (Ruj: ${dep.referenceNo})` : ''} perlu dipadankan dengan jualan.`,
        amount: dep.amountReceived,
        date: dep.date,
      })
    }
  }

  // Check projected cash insufficiency over next dueSoonDays + 2
  const projection = buildCashFlowProjection(
    state,
    Math.max(7, state.settings.dueSoonDays + 2),
    today,
    branch,
  )
  const shortfallDay = projection.find(
    (p) => p.scheduledOutflow > 0 && p.projectedTotalCash < 0,
  )
  if (shortfallDay) {
    alerts.push({
      id: `shortfall_${shortfallDay.date}`,
      type: 'insufficient_projected_cash',
      severity: 'critical',
      title: `Unjuran baki tunai tidak mencukupi pada ${shortfallDay.date}`,
      detail: `Komitmen dijadualkan: ${shortfallDay.outflowNotes.join(', ')}. Unjuran baki selepas bayaran: ${formatRM(shortfallDay.projectedTotalCash)}.`,
      amount: shortfallDay.projectedTotalCash,
      date: shortfallDay.date,
    })
  }

  return alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1))
}

/**
 * Adds a new branch if non-empty and not duplicate (case-insensitive).
 */
export function addBranch(state: AppState, name: string): AppState {
  const clean = name.trim()
  if (!clean) return state
  if (state.settings.branches.some((b) => b.toLowerCase() === clean.toLowerCase())) {
    return state
  }
  return {
    ...state,
    settings: {
      ...state.settings,
      branches: [...state.settings.branches, clean],
    },
  }
}

/**
 * Renames a branch and cascades the rename across defaultBranch, bills, sales, and deposits.
 */
export function renameBranch(state: AppState, oldName: string, newName: string): AppState {
  const clean = newName.trim()
  if (!clean || clean === oldName) return state
  if (
    state.settings.branches.some(
      (b) => b !== oldName && b.toLowerCase() === clean.toLowerCase(),
    )
  ) {
    return state
  }

  return {
    ...state,
    settings: {
      ...state.settings,
      branches: state.settings.branches.map((b) => (b === oldName ? clean : b)),
      defaultBranch:
        state.settings.defaultBranch === oldName ? clean : state.settings.defaultBranch,
    },
    bills: state.bills.map((bill) =>
      bill.branch === oldName ? { ...bill, branch: clean } : bill,
    ),
    sales: state.sales.map((sale) =>
      sale.branch === oldName ? { ...sale, branch: clean } : sale,
    ),
    deposits: state.deposits.map((dep) =>
      dep.branch === oldName ? { ...dep, branch: clean } : dep,
    ),
  }
}

/**
 * Deletes a branch (keeps at least 1 branch) and reassigns linked records to the fallback default branch.
 */
export function deleteBranch(state: AppState, branchName: string): AppState {
  if (state.settings.branches.length <= 1) return state
  const remaining = state.settings.branches.filter((b) => b !== branchName)
  if (remaining.length === state.settings.branches.length) return state

  const nextDefault =
    state.settings.defaultBranch === branchName ? remaining[0] : state.settings.defaultBranch

  return {
    ...state,
    settings: {
      ...state.settings,
      branches: remaining,
      defaultBranch: nextDefault,
    },
    bills: state.bills.map((bill) =>
      bill.branch === branchName ? { ...bill, branch: nextDefault } : bill,
    ),
    sales: state.sales.map((sale) =>
      sale.branch === branchName ? { ...sale, branch: nextDefault } : sale,
    ),
    deposits: state.deposits.map((dep) =>
      dep.branch === branchName ? { ...dep, branch: nextDefault } : dep,
    ),
  }
}

/**
 * Adds a custom payment receiving channel to settlementRules.
 */
export function addPaymentChannel(
  state: AppState,
  input: {
    label: string
    days: number
    useBusinessDays: boolean
    defaultFeePercent: number
  },
): { nextState: AppState; channelKey?: string; error?: string } {
  const cleanLabel = input.label.trim()
  if (!cleanLabel) {
    return { nextState: state, error: 'Sila masukkan nama cara penerimaan.' }
  }

  const existing = Object.values(state.settings.settlementRules)
  if (existing.some((r) => r.label.toLowerCase() === cleanLabel.toLowerCase())) {
    return { nextState: state, error: `Cara penerimaan "${cleanLabel}" sudah wujud.` }
  }

  let baseSlug = cleanLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!baseSlug) baseSlug = 'custom_channel'

  let key = baseSlug
  let idx = 2
  while (key in state.settings.settlementRules) {
    key = `${baseSlug}_${idx++}`
  }

  const rule: SettlementRule = {
    channel: key,
    label: cleanLabel,
    days: Math.max(0, Math.floor(input.days || 0)),
    useBusinessDays: Boolean(input.useBusinessDays),
    defaultFeePercent: Math.max(0, round2(input.defaultFeePercent || 0)),
    isCustom: true,
  }

  return {
    nextState: {
      ...state,
      settings: {
        ...state.settings,
        settlementRules: {
          ...state.settings.settlementRules,
          [key]: rule,
        },
      },
    },
    channelKey: key,
  }
}

/**
 * Deletes a custom payment channel from settlementRules (built-in channels cannot be deleted).
 */
export function deletePaymentChannel(state: AppState, channelKey: PaymentChannel): AppState {
  if (BUILTIN_CHANNELS.includes(channelKey)) return state
  if (!(channelKey in state.settings.settlementRules)) return state
  const nextRules = { ...state.settings.settlementRules }
  delete nextRules[channelKey]
  return {
    ...state,
    settings: {
      ...state.settings,
      settlementRules: nextRules,
    },
  }
}

/**
 * 1-click resolution for a variance_mismatch ('needs_review') payment line:
 * Accepts the actual received amount as the final net amount, logs the change in expectedHistory,
 * marks the line as 'received', and updates the linked DepositRecord to 'matched' if fully resolved.
 */
export function acceptVarianceAndReconcile(
  state: AppState,
  lineId: string,
  reason: string = 'Diterima & dilaraskan mengikut deposit sebenar',
): AppState {
  const nowIso = new Date().toISOString()
  let linkedDepositId: string | undefined

  const nextSales = state.sales.map((sale) => {
    if (!sale.paymentLines) return sale
    let touched = false
    const nextLines = sale.paymentLines.map((line) => {
      if (line.id !== lineId || line.status !== 'needs_review') return line
      touched = true
      linkedDepositId = line.depositId

      const prevExpected = line.netExpectedConfirmed === false ? null : line.netExpectedAmount
      const finalNet = round2(line.receivedAmount)
      const history = [
        ...(line.expectedHistory ?? []),
        {
          previousAmount: prevExpected,
          newAmount: finalNet,
          changedAt: nowIso,
          reason: `${reason} (beza asal ${formatRM(line.varianceAmount)})`,
        },
      ]

      return {
        ...line,
        netExpectedAmount: finalNet,
        netExpectedConfirmed: true,
        feeAmount: Math.max(0, round2(line.grossAmount - finalNet - line.refundAmount)),
        varianceAmount: 0,
        status: 'received' as ReceivableStatus,
        reviewNote: undefined,
        expectedHistory: history,
      }
    })

    if (!touched) return sale
    const nextNetTotal = round2(
      nextLines.reduce(
        (s, l) => s + (l.netExpectedConfirmed === false ? 0 : l.netExpectedAmount),
        0,
      ),
    )
    const nextFeesTotal = round2(
      nextLines.reduce((s, l) => s + (l.netExpectedConfirmed === false ? 0 : l.feeAmount), 0),
    )
    return {
      ...sale,
      amount: nextNetTotal,
      totalFees: nextFeesTotal,
      paymentLines: nextLines,
    }
  })

  if (!linkedDepositId) {
    return { ...state, sales: nextSales }
  }

  // Recalculate linked deposit expectedMatchedAmount & variance
  const lineById = new Map<string, SalePaymentLine>()
  for (const s of nextSales) {
    for (const l of s.paymentLines ?? []) {
      lineById.set(l.id, l)
    }
  }

  const nextDeposits = state.deposits.map((dep) => {
    if (dep.id !== linkedDepositId) return dep
    const newExpected = round2(
      dep.matchedPaymentLineIds.reduce(
        (sum, id) => sum + (lineById.get(id)?.netExpectedAmount ?? 0),
        0,
      ),
    )
    const newVariance = round2(dep.amountReceived - newExpected)
    const resolved = Math.abs(newVariance) <= 0.01
    return {
      ...dep,
      expectedMatchedAmount: newExpected,
      varianceAmount: resolved ? 0 : newVariance,
      status: resolved ? ('matched' as const) : ('variance' as const),
    }
  })

  return {
    ...state,
    sales: nextSales,
    deposits: nextDeposits,
  }
}
