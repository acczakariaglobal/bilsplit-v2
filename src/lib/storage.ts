import type { AppState } from '../types'
import { applyDailySale, formatDateISO, getMonthKey } from './engine'

const STORAGE_KEY = 'bilsplit_state_v1'

export function createEmptyState(now: Date = new Date()): AppState {
  return {
    monthKey: getMonthKey(now),
    bills: [],
    sales: [],
    settings: {
      billAllocationPercent: 60,
      dueSoonDays: 5,
      businessName: 'My Business',
    },
  }
}

/**
 * Generates realistic Malaysian SME demo data anchored to the current date
 * so overdue, ready-to-pay, due-soon, and behind-pace reminders are immediately visible.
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
    },
    bills: [
      {
        id: 'bill_rent',
        name: 'Shop Lot Rent',
        category: 'rent',
        targetAmount: 2800,
        allocatedAmount: 0,
        dueDay: clampDay(Math.max(1, todayDay - 2)), // Overdue or early month
        priority: 'urgent',
        paid: false,
        createdAt: '2026-01-01T08:00:00.000Z',
      },
      {
        id: 'bill_supplier',
        name: 'Coffee & Milk Supplier',
        category: 'suppliers',
        targetAmount: 1450,
        allocatedAmount: 0,
        dueDay: clampDay(todayDay + 3), // Due soon
        priority: 'high',
        paid: false,
        createdAt: '2026-01-01T08:01:00.000Z',
      },
      {
        id: 'bill_tnb',
        name: 'TNB Electricity',
        category: 'utilities',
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
        targetAmount: 299,
        allocatedAmount: 0,
        dueDay: 25,
        priority: 'low',
        paid: false,
        createdAt: '2026-01-01T08:04:00.000Z',
      },
    ],
    sales: [],
  }

  const dayOffset = (offset: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - offset))
    return formatDateISO(d)
  }

  // Run 4 realistic past daily sales through the real auto-split engine
  const sampleSales = [
    { amount: 1420, date: dayOffset(4), note: 'Weekday counter + GrabFood' },
    { amount: 1850, date: dayOffset(3), note: 'Friday rush + catering order' },
    { amount: 2150, date: dayOffset(2), note: 'Weekend peak sales' },
    { amount: 1380, date: dayOffset(1), note: 'Sunday walk-in sales' },
  ]

  let state = baseState
  for (const s of sampleSales) {
    state = applyDailySale(state, s).nextState
  }

  return state
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return createDemoState()
    }
    const parsed = JSON.parse(raw) as AppState
    if (!parsed || !Array.isArray(parsed.bills) || !Array.isArray(parsed.sales) || !parsed.settings) {
      return createDemoState()
    }
    return parsed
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
