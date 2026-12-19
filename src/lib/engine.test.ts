import { describe, expect, it } from 'vitest'
import type { AppState, Bill } from '../types'
import { DEFAULT_SETTLEMENT_RULES } from './cashflow'
import {
  applyDailySale,
  evaluateReminders,
  simulateAutoSplit,
  undoDailySale,
} from './engine'

const makeBill = (overrides: Partial<Bill>): Bill => ({
  id: 'b1',
  name: 'Rent',
  category: 'rent',
  targetAmount: 1000,
  allocatedAmount: 0,
  dueDay: 15,
  priority: 'high',
  paid: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
})

describe('Auto-Split Engine', () => {
  it('prioritizes urgent and high bills first, rolling leftovers into next bills and keeping net cash buffer', () => {
    const bills: Bill[] = [
      makeBill({ id: 'low', name: 'Internet', targetAmount: 200, priority: 'low', dueDay: 5 }),
      makeBill({ id: 'urgent', name: 'Shop Rent', targetAmount: 500, priority: 'urgent', dueDay: 20 }),
      makeBill({ id: 'high', name: 'Electricity', targetAmount: 400, priority: 'high', dueDay: 10 }),
    ]

    // 60% of RM 1,000 = RM 600 bill pool, RM 400 base cash buffer
    const sim = simulateAutoSplit(bills, 1000, 60)

    expect(sim.intendedBillPool).toBe(600)
    expect(sim.totalAllocatedToBills).toBe(600)
    expect(sim.netCashBufferAdded).toBe(400)
    expect(sim.allocations).toHaveLength(2)

    // Urgent bill fills completely (RM 500), leftover RM 100 rolls into High priority bill
    expect(sim.allocations[0]).toMatchObject({
      billId: 'urgent',
      amount: 500,
      reachedFull: true,
    })
    expect(sim.allocations[1]).toMatchObject({
      billId: 'high',
      amount: 100,
      reachedFull: false,
    })
  })

  it('rolls surplus into net cash buffer when all unpaid bills reach 100%', () => {
    const bills: Bill[] = [
      makeBill({ id: 'b1', name: 'Rent', targetAmount: 300, allocatedAmount: 200, priority: 'urgent' }),
      makeBill({ id: 'b2', name: 'Water', targetAmount: 100, allocatedAmount: 100, priority: 'high' }),
      makeBill({ id: 'b3', name: 'Paid Bill', targetAmount: 500, allocatedAmount: 0, priority: 'urgent', paid: true }),
    ]

    // 60% of RM 1,000 = RM 600 pool, only RM 100 needed for b1 -> RM 500 surplus rolls to cash buffer
    const sim = simulateAutoSplit(bills, 1000, 60)
    expect(sim.totalAllocatedToBills).toBe(100)
    expect(sim.surplusToBuffer).toBe(500)
    expect(sim.netCashBufferAdded).toBe(900)
    expect(sim.allocations).toHaveLength(1)
    expect(sim.allocations[0].reachedFull).toBe(true)
  })

  it('applies and cleanly undoes a daily sale', () => {
    const state: AppState = {
      monthKey: '2026-12',
      bills: [makeBill({ id: 'b1', name: 'Rent', targetAmount: 1000, allocatedAmount: 100 })],
      sales: [],
      deposits: [],
      settings: {
        billAllocationPercent: 50,
        dueSoonDays: 5,
        businessName: 'Test',
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 0,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    const { nextState, sale } = applyDailySale(state, { amount: 800, date: '2026-12-15' })
    expect(nextState.bills[0].allocatedAmount).toBe(500)
    expect(nextState.sales).toHaveLength(1)

    const reverted = undoDailySale(nextState, sale.id)
    expect(reverted.bills[0].allocatedAmount).toBe(100)
    expect(reverted.sales).toHaveLength(0)
  })
})

describe('Automatic Reminders Engine', () => {
  const today = new Date(2026, 11, 15) // Dec 15, 2026

  it('detects overdue, ready to pay, due soon, and behind pace bills', () => {
    const bills: Bill[] = [
      makeBill({ id: 'overdue', name: 'Rent', targetAmount: 1000, allocatedAmount: 400, dueDay: 10, priority: 'urgent' }),
      makeBill({ id: 'ready', name: 'Supplier', targetAmount: 500, allocatedAmount: 500, dueDay: 20, priority: 'high' }),
      makeBill({ id: 'soon', name: 'TNB', targetAmount: 600, allocatedAmount: 300, dueDay: 18, priority: 'high' }),
      makeBill({ id: 'behind', name: 'Salaries', targetAmount: 4000, allocatedAmount: 200, dueDay: 28, priority: 'medium' }),
      makeBill({ id: 'paid', name: 'Wifi', targetAmount: 200, allocatedAmount: 200, dueDay: 5, paid: true }),
    ]

    const reminders = evaluateReminders(bills, '2026-12', today, 5)
    expect(reminders.map((r) => [r.billId, r.type])).toEqual([
      ['overdue', 'overdue'],
      ['ready', 'ready'],
      ['soon', 'due_soon'],
      ['behind', 'behind_pace'],
    ])
  })
})
