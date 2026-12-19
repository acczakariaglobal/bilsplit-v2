import type { AppState } from '../types'
import { DEFAULT_SETTLEMENT_RULES, recordAndMatchDeposit } from './cashflow'
import { applyDailySale, formatDateISO, getMonthKey } from './engine'

const STORAGE_KEY = 'bilsplit_v2_state_v1'

export function createEmptyState(now: Date = new Date()): AppState {
  return {
    monthKey: getMonthKey(now),
    bills: [],
    sales: [],
    deposits: [],
    settings: {
      billAllocationPercent: 60,
      dueSoonDays: 5,
      businessName: 'My Restaurant',
      branches: ['Main Outlet'],
      defaultBranch: 'Main Outlet',
      openingCashOnHand: 0,
      openingBankBalance: 0,
      settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
    },
  }
}

export function normalizeAppState(raw: Partial<AppState> | null | undefined): AppState {
  const empty = createEmptyState()
  if (!raw || !Array.isArray(raw.bills) || !Array.isArray(raw.sales) || !raw.settings) {
    return createDemoState()
  }
  return {
    monthKey: raw.monthKey || empty.monthKey,
    bills: raw.bills,
    sales: raw.sales,
    deposits: Array.isArray(raw.deposits) ? raw.deposits : [],
    settings: {
      ...empty.settings,
      ...raw.settings,
      branches:
        Array.isArray(raw.settings.branches) && raw.settings.branches.length > 0
          ? raw.settings.branches
          : empty.settings.branches,
      defaultBranch: raw.settings.defaultBranch || empty.settings.defaultBranch,
      openingCashOnHand: Number(raw.settings.openingCashOnHand ?? 0),
      openingBankBalance: Number(raw.settings.openingBankBalance ?? 0),
      settlementRules: {
        ...DEFAULT_SETTLEMENT_RULES,
        ...(raw.settings.settlementRules ?? {}),
      },
    },
  }
}

/**
 * Generates realistic Malaysian restaurant demo data with multi-channel payments
 * (Tunai, DuitNow QR, Kad Debit/Kredit, Aplikasi Penghantaran) and deposits.
 */
export function createDemoState(now: Date = new Date()): AppState {
  const monthKey = getMonthKey(now)
  const todayDay = now.getDate()
  const clampDay = (d: number) => Math.max(1, Math.min(28, d))

  const baseState: AppState = {
    monthKey,
    settings: {
      billAllocationPercent: 60,
      dueSoonDays: 5,
      businessName: 'Kopi & Co. Cafe',
      branches: ['Main Outlet', 'Subang Branch'],
      defaultBranch: 'Main Outlet',
      openingCashOnHand: 450,
      openingBankBalance: 4200,
      settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
    },
    bills: [
      {
        id: 'bill_rent',
        name: 'Shop Lot Rent',
        category: 'rent',
        branch: 'Main Outlet',
        targetAmount: 2800,
        allocatedAmount: 0,
        dueDay: clampDay(Math.max(1, todayDay - 2)),
        priority: 'urgent',
        paid: false,
        createdAt: '2026-01-01T08:00:00.000Z',
      },
      {
        id: 'bill_supplier',
        name: 'Coffee & Milk Supplier',
        category: 'suppliers',
        branch: 'Main Outlet',
        targetAmount: 1450,
        allocatedAmount: 0,
        dueDay: clampDay(todayDay + 3),
        priority: 'high',
        paid: false,
        createdAt: '2026-01-01T08:01:00.000Z',
      },
      {
        id: 'bill_tnb',
        name: 'TNB Electricity',
        category: 'utilities',
        branch: 'Main Outlet',
        targetAmount: 680,
        allocatedAmount: 0,
        dueDay: clampDay(todayDay + 6),
        priority: 'high',
        paid: false,
        createdAt: '2026-01-01T08:02:00.000Z',
      },
      {
        id: 'bill_salaries',
        name: 'Staff Salaries (3 Pax)',
        category: 'salaries',
        branch: 'Main Outlet',
        targetAmount: 4800,
        allocatedAmount: 0,
        dueDay: 28,
        priority: 'medium',
        paid: false,
        createdAt: '2026-01-01T08:03:00.000Z',
      },
      {
        id: 'bill_wifi',
        name: 'Unifi & POS Subscription',
        category: 'utilities',
        branch: 'Subang Branch',
        targetAmount: 299,
        allocatedAmount: 0,
        dueDay: 25,
        priority: 'low',
        paid: false,
        createdAt: '2026-01-01T08:04:00.000Z',
      },
    ],
    sales: [],
    deposits: [],
  }

  const dayOffset = (offset: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - offset))
    return formatDateISO(d)
  }

  let state = baseState

  // Sale 1 (4 days ago): Mixed Cash, DuitNow QR, Card, Delivery App
  state = applyDailySale(state, {
    amount: 0,
    date: dayOffset(4),
    branch: 'Main Outlet',
    note: 'Weekday counter + GrabFood',
    paymentInputs: [
      { channel: 'cash', grossAmount: 420, feeAmount: 0, refundAmount: 0 },
      { channel: 'duitnow_qr', grossAmount: 460, feeAmount: 0, refundAmount: 0 },
      { channel: 'card', grossAmount: 340, feeAmount: 5.1, refundAmount: 0 },
      { channel: 'delivery_app', grossAmount: 360, feeAmount: 90, refundAmount: 15 },
    ],
  }).nextState

  // Sale 2 (3 days ago)
  state = applyDailySale(state, {
    amount: 0,
    date: dayOffset(3),
    branch: 'Main Outlet',
    note: 'Friday rush + catering',
    paymentInputs: [
      { channel: 'cash', grossAmount: 550, feeAmount: 0, refundAmount: 0 },
      { channel: 'duitnow_qr', grossAmount: 620, feeAmount: 0, refundAmount: 0 },
      { channel: 'card', grossAmount: 480, feeAmount: 7.2, refundAmount: 0 },
      { channel: 'delivery_app', grossAmount: 420, feeAmount: 105, refundAmount: 0 },
    ],
  }).nextState

  // Sale 3 (1 day ago — yesterday): Cash still on hand, Card & Delivery in transit
  state = applyDailySale(state, {
    amount: 0,
    date: dayOffset(1),
    branch: 'Subang Branch',
    note: 'Weekend walk-in + Foodpanda',
    paymentInputs: [
      { channel: 'cash', grossAmount: 480, feeAmount: 0, refundAmount: 0 },
      { channel: 'duitnow_qr', grossAmount: 510, feeAmount: 0, refundAmount: 0 },
      { channel: 'card', grossAmount: 390, feeAmount: 5.85, refundAmount: 0 },
      { channel: 'delivery_app', grossAmount: 320, feeAmount: 80, refundAmount: 0 },
    ],
  }).nextState

  // Match Sale 1's cash bank-in and card payout so the user sees matched + pending + overdue examples
  const oldestSale = state.sales[state.sales.length - 1]
  if (oldestSale?.paymentLines) {
    const cashLine = oldestSale.paymentLines.find((l) => l.channel === 'cash')
    const cardLine = oldestSale.paymentLines.find((l) => l.channel === 'card')
    if (cashLine) {
      state = recordAndMatchDeposit(state, {
        date: dayOffset(3),
        channel: 'cash',
        branch: 'Main Outlet',
        amountReceived: cashLine.netExpectedAmount,
        referenceNo: 'CDM-MAYBANK-001',
        matchedPaymentLineIds: [cashLine.id],
        note: 'Bank-in tunai operasi harian',
      }).nextState
    }
    if (cardLine) {
      state = recordAndMatchDeposit(state, {
        date: dayOffset(2),
        channel: 'card',
        branch: 'Main Outlet',
        amountReceived: cardLine.netExpectedAmount,
        referenceNo: 'MERCHANT-SET-882',
        matchedPaymentLineIds: [cardLine.id],
        note: 'Penyelesaian terminal kad',
      }).nextState
    }
  }

  return state
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return createDemoState()
    return normalizeAppState(JSON.parse(raw) as Partial<AppState>)
  } catch {
    return createDemoState()
  }
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota errors
  }
}
