import { describe, expect, it } from 'vitest'
import type { AppState, Bill } from '../types'
import {
  DEFAULT_SETTLEMENT_RULES,
  autoMatchUnmatchedDeposits,
  buildCashFlowProjection,
  computeCashFlowPosition,
  computeExpectedSettlementDate,
  computeHistoricalSalesForecast,
  recordAndMatchDeposit,
  removeDeposit,
} from './cashflow'
import {
  applyDailySale,
  getEffectiveDueDate,
  round2,
  simulateAutoSplit,
  undoDailySale,
} from './engine'

describe('Mathematical Precision & Accounting Invariants', () => {
  it('conserves exact cents in Auto-Split across awkward decimal sales & percentages', () => {
    const bills: Bill[] = [
      {
        id: 'b1',
        name: 'Rent',
        category: 'rent',
        targetAmount: 111.11,
        allocatedAmount: 0,
        dueDay: 10,
        priority: 'urgent',
        paid: false,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'b2',
        name: 'Supplier',
        category: 'suppliers',
        targetAmount: 222.22,
        allocatedAmount: 0,
        dueDay: 15,
        priority: 'high',
        paid: false,
        createdAt: '2026-12-01T00:01:00Z',
      },
    ]

    const testCases = [
      { sale: 333.33, pct: 33 },
      { sale: 1234.57, pct: 67 },
      { sale: 0.01, pct: 60 },
      { sale: 9999.99, pct: 75 },
      { sale: 19.95, pct: 55 },
    ]

    for (const tc of testCases) {
      const sim = simulateAutoSplit(bills, tc.sale, tc.pct)
      const allocSum = round2(sim.allocations.reduce((s, a) => s + a.amount, 0))

      // Exact sen conservation
      expect(allocSum).toBe(sim.totalAllocatedToBills)
      expect(round2(sim.totalAllocatedToBills + sim.netCashBufferAdded)).toBe(sim.saleAmount)
      expect(round2(sim.totalAllocatedToBills + sim.surplusToBuffer)).toBe(sim.intendedBillPool)
      expect(round2(sim.baseBuffer + sim.surplusToBuffer)).toBe(sim.netCashBufferAdded)
    }
  })

  it('conserves exact cents on batch deposit matching even with large negative or positive variance', () => {
    const base: AppState = {
      monthKey: '2026-12',
      bills: [],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Math Test',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 0,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    // Two sales with delivery_app lines: RM 100.00 and RM 50.00 (total expected RM 150.00)
    const s1 = applyDailySale(base, {
      amount: 0,
      date: '2026-12-10',
      paymentInputs: [{ channel: 'delivery_app', grossAmount: 100, feeAmount: 0, refundAmount: 0 }],
    }).nextState
    const s2 = applyDailySale(s1, {
      amount: 0,
      date: '2026-12-11',
      paymentInputs: [{ channel: 'delivery_app', grossAmount: 50, feeAmount: 0, refundAmount: 0 }],
    }).nextState

    const lineIds = s2.sales.flatMap((s) => (s.paymentLines ?? []).map((l) => l.id))

    // Large negative variance: actual payout only RM 80.00 (short by RM 70.00, > last line RM 50.00!)
    const matchedShort = recordAndMatchDeposit(s2, {
      date: '2026-12-14',
      channel: 'delivery_app',
      branch: 'Main Outlet',
      amountReceived: 80,
      referenceNo: 'BATCH-SHORT-1',
      matchedPaymentLineIds: lineIds,
    })

    const allLines = matchedShort.nextState.sales.flatMap((s) => s.paymentLines ?? [])
    const sumReceived = round2(allLines.reduce((s, l) => s + l.receivedAmount, 0))
    const sumVariance = round2(allLines.reduce((s, l) => s + l.varianceAmount, 0))

    expect(sumReceived).toBe(80)
    expect(sumVariance).toBe(-70)

    // Bank balance must equal exactly RM 80.00
    const pos = computeCashFlowPosition(matchedShort.nextState, { today: new Date(2026, 11, 15) })
    expect(pos.bankBalance).toBe(80)

    // Removing the deposit cleanly reverts bank balance to 0 and receivables back to 150
    const reverted = removeDeposit(matchedShort.nextState, matchedShort.deposit.id)
    const posReverted = computeCashFlowPosition(reverted, { today: new Date(2026, 11, 15) })
    expect(posReverted.bankBalance).toBe(0)
    expect(posReverted.salesUnreceivedInTransit).toBe(150)
  })

  it('maintains cash-flow projection identity without double-deducting allocated bills', () => {
    const state: AppState = {
      monthKey: '2026-12',
      bills: [
        {
          id: 'rent',
          name: 'Rent',
          category: 'rent',
          targetAmount: 1000,
          allocatedAmount: 600, // 600 already allocated, 400 still unfunded
          dueDay: 21,
          priority: 'urgent',
          paid: false,
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Proj Test',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 2000,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    // Today is 2026-12-19: totalCash = 2000, allocatedUnpaid = 600, freeCash = 1400
    const proj = buildCashFlowProjection(state, 5, new Date(2026, 11, 19))
    const dayBeforeDue = proj.find((p) => p.date === '2026-12-20')!
    const dueDay = proj.find((p) => p.date === '2026-12-21')!

    expect(dayBeforeDue.projectedTotalCash).toBe(2000)
    expect(dayBeforeDue.projectedFreeCash).toBe(1400)

    // On due day (Dec 21), RM 1000 paid -> totalCash drops by 1000 (to 1000),
    // allocatedUnpaid (600) is released -> freeCash drops by ONLY 400 (1400 -> 1000)!
    expect(dueDay.projectedTotalCash).toBe(1000)
    expect(dueDay.projectedFreeCash).toBe(1000)
  })

  it('clamps month-end due days properly (e.g. Feb 28/29) and handles weekend business-day rollovers', () => {
    // Non-leap year Feb 2026 -> 28 days
    expect(getEffectiveDueDate('2026-02', 31).getDate()).toBe(28)
    // Leap year Feb 2028 -> 29 days
    expect(getEffectiveDueDate('2028-02', 31).getDate()).toBe(29)

    // Saturday 2026-12-19 + 2 business days -> Mon Dec 21 (1), Tue Dec 22 (2)
    expect(computeExpectedSettlementDate('2026-12-19', DEFAULT_SETTLEMENT_RULES.card)).toBe(
      '2026-12-22',
    )
    // Thursday 2026-12-17 + 2 business days -> Fri Dec 18 (1), Mon Dec 21 (2)
    expect(computeExpectedSettlementDate('2026-12-17', DEFAULT_SETTLEMENT_RULES.card)).toBe(
      '2026-12-21',
    )
  })

  it('reverts linked deposit to unmatched when undoing a matched sale', () => {
    const base: AppState = {
      monthKey: '2026-12',
      bills: [],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Undo Test',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 0,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    const { nextState: withSale, sale } = applyDailySale(base, {
      amount: 0,
      date: '2026-12-15',
      paymentInputs: [{ channel: 'card', grossAmount: 200, feeAmount: 3, refundAmount: 0 }],
    })
    const lineId = sale.paymentLines![0].id
    const { nextState: matched } = recordAndMatchDeposit(withSale, {
      date: '2026-12-17',
      channel: 'card',
      branch: 'Main Outlet',
      amountReceived: 197,
      referenceNo: 'REF-UNDO-1',
      matchedPaymentLineIds: [lineId],
    })

    const undone = undoDailySale(matched, sale.id)
    expect(undone.sales).toHaveLength(0)
    expect(undone.deposits[0].status).toBe('unmatched')
    expect(undone.deposits[0].matchedPaymentLineIds).toHaveLength(0)
  })

  it('dynamically forecasts weekday/weekend inflows with T+N settlement lag in Smart Projection mode', () => {
    const base: AppState = {
      monthKey: '2026-12',
      bills: [
        {
          id: 'rent',
          name: 'Rent',
          category: 'rent',
          targetAmount: 1000,
          allocatedAmount: 1000,
          dueDay: 25,
          priority: 'urgent',
          paid: false,
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Forecast Cafe',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 5000,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    // 1 weekday sale (Fri Dec 18: RM 1000) & 1 weekend sale (Sat Dec 19: RM 1500), 50% QR + 50% Card
    let st = applyDailySale(base, {
      amount: 0,
      date: '2026-12-18',
      paymentInputs: [
        { channel: 'duitnow_qr', grossAmount: 500, feeAmount: 0, refundAmount: 0 },
        { channel: 'card', grossAmount: 500, feeAmount: 0, refundAmount: 0 },
      ],
    }).nextState
    st = applyDailySale(st, {
      amount: 0,
      date: '2026-12-19',
      paymentInputs: [
        { channel: 'duitnow_qr', grossAmount: 750, feeAmount: 0, refundAmount: 0 },
        { channel: 'card', grossAmount: 750, feeAmount: 0, refundAmount: 0 },
      ],
    }).nextState

    const stats = computeHistoricalSalesForecast(st)
    expect(stats.weekdayAvgNet).toBe(1000)
    expect(stats.weekendAvgNet).toBe(1500)
    expect(stats.channelShares.duitnow_qr).toBeCloseTo(0.5, 4)
    expect(stats.channelShares.card).toBeCloseTo(0.5, 4)

    const proj = buildCashFlowProjection(st, 10, new Date(2026, 11, 19), 'all', {
      includeSalesForecast: true,
    })

    // Future days should dynamically move with forecasted inflows (not frozen!)
    const dec23 = proj.find((p) => p.date === '2026-12-23')!
    const dec24 = proj.find((p) => p.date === '2026-12-24')!
    expect(dec23.forecastedInflow).toBeGreaterThan(0)
    expect(dec24.projectedTotalCash).toBeGreaterThan(dec23.projectedTotalCash)
    expect(dec24.projectedFreeCash).toBeGreaterThan(dec23.projectedFreeCash)
  })

  it('rounds negative and edge values symmetrically without -0 or NaN', () => {
    expect(round2(-1.005)).toBe(-1.01)
    expect(round2(1.005)).toBe(1.01)
    expect(Object.is(round2(-0.001), 0)).toBe(true)
    expect(round2(Number.NaN)).toBe(0)
    expect(round2(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('conserves exact money when batch-matching a mix of confirmed and unconfirmed payment lines', () => {
    const base: AppState = {
      monthKey: '2026-12',
      bills: [],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Mixed Batch Test',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 0,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    // Sale 1: Confirmed card RM 200 net
    const s1 = applyDailySale(base, {
      amount: 0,
      date: '2026-12-10',
      paymentInputs: [{ channel: 'card', grossAmount: 205, netExpectedAmount: 200 }],
    }).nextState

    // Sale 2: Unconfirmed card (netExpectedAmount = null, gross = 310)
    const s2 = applyDailySale(s1, {
      amount: 0,
      date: '2026-12-11',
      paymentInputs: [{ channel: 'card', grossAmount: 310, netExpectedAmount: null }],
    }).nextState

    const lineIds = s2.sales.flatMap((s) => (s.paymentLines ?? []).map((l) => l.id))

    // Single bank payout of RM 500 covering both lines (200 confirmed + 300 unconfirmed)
    const res = recordAndMatchDeposit(s2, {
      date: '2026-12-14',
      channel: 'card',
      branch: 'Main Outlet',
      amountReceived: 500,
      referenceNo: 'MIXED-BATCH-01',
      matchedPaymentLineIds: lineIds,
    })

    const allLines = res.nextState.sales.flatMap((s) => s.paymentLines ?? [])
    const sumReceived = round2(allLines.reduce((s, l) => s + l.receivedAmount, 0))
    expect(sumReceived).toBe(500)

    const pos = computeCashFlowPosition(res.nextState, { today: new Date(2026, 11, 15) })
    expect(pos.bankBalance).toBe(500)
    expect(pos.unconfirmedReceivablesCount).toBe(0)
  })

  it('preserves bank balance conservation when undoing one sale from a batch-matched deposit', () => {
    const base: AppState = {
      monthKey: '2026-12',
      bills: [],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Batch Undo Test',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 0,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    const r1 = applyDailySale(base, {
      amount: 0,
      date: '2026-12-10',
      paymentInputs: [{ channel: 'card', grossAmount: 100, feeAmount: 0, refundAmount: 0 }],
    })
    const r2 = applyDailySale(r1.nextState, {
      amount: 0,
      date: '2026-12-11',
      paymentInputs: [{ channel: 'card', grossAmount: 50, feeAmount: 0, refundAmount: 0 }],
    })

    const lineIds = r2.nextState.sales.flatMap((s) => (s.paymentLines ?? []).map((l) => l.id))
    const matched = recordAndMatchDeposit(r2.nextState, {
      date: '2026-12-14',
      channel: 'card',
      branch: 'Main Outlet',
      amountReceived: 150,
      referenceNo: 'BATCH-UNDO-01',
      matchedPaymentLineIds: lineIds,
    }).nextState

    // Undo Sale 1 (RM 100) while Sale 2 (RM 50) remains
    const undone = undoDailySale(matched, r1.sale.id)
    const pos = computeCashFlowPosition(undone, { today: new Date(2026, 11, 15) })

    // The RM 150 bank deposit still exists -> bankBalance MUST remain RM 150 (never lose RM 100!)
    expect(pos.bankBalance).toBe(150)
    // Deposit is cleanly reverted to unmatched so Sale 2 is pending again for re-matching
    expect(undone.deposits[0].status).toBe('unmatched')
    expect(undone.deposits[0].matchedPaymentLineIds).toHaveLength(0)
    expect(pos.salesUnreceivedInTransit).toBe(50)
  })

  it('properly releases cumulative forecasted allocations when unpaid bills are paid in Smart Projection', () => {
    const base: AppState = {
      monthKey: '2026-12',
      bills: [
        {
          id: 'rent',
          name: 'Rent',
          category: 'rent',
          targetAmount: 1000,
          allocatedAmount: 200, // 800 still unfunded
          dueDay: 24,
          priority: 'urgent',
          paid: false,
          createdAt: '2026-12-01T00:00:00Z',
        },
        {
          id: 'util',
          name: 'Utilities',
          category: 'utilities',
          targetAmount: 500,
          allocatedAmount: 100, // 400 still unfunded
          dueDay: 24, // Same due day as Rent!
          priority: 'high',
          paid: false,
          createdAt: '2026-12-01T00:01:00Z',
        },
      ],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Cumulative Alloc Test',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 5000,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    // Add 1 historical weekday sale of RM 1000 (100% DuitNow QR T+0) so forecast = RM 1000/day
    const st = applyDailySale(base, {
      amount: 0,
      date: '2026-12-18',
      paymentInputs: [{ channel: 'duitnow_qr', grossAmount: 1000, feeAmount: 0, refundAmount: 0 }],
    }).nextState

    // Project from Dec 20 through Dec 26 (Dec 24 is due day for BOTH bills)
    const proj = buildCashFlowProjection(st, 7, new Date(2026, 11, 20), 'all', {
      includeSalesForecast: true,
    })

    const dec24 = proj.find((p) => p.date === '2026-12-24')!
    const dec25 = proj.find((p) => p.date === '2026-12-25')!

    // Once ALL current-month bills are paid on Dec 24, zero unpaid allocations remain ->
    // projectedFreeCash MUST equal projectedTotalCash on Dec 24 and Dec 25!
    expect(dec24.projectedFreeCash).toBe(dec24.projectedTotalCash)
    expect(dec25.projectedFreeCash).toBe(dec25.projectedTotalCash)
  })

  it('excludes unconfirmed zero-net days from diluting historical daily sales average and prevents auto-matching unconfirmed lines', () => {
    const base: AppState = {
      monthKey: '2026-12',
      bills: [],
      sales: [],
      deposits: [],
      settings: {
        businessName: 'Unconfirmed Exclusion Test',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['HQ', 'Branch B'],
        defaultBranch: 'HQ',
        openingCashOnHand: 0,
        openingBankBalance: 0,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
    }

    // Confirmed weekday sale: RM 1000
    const s1 = applyDailySale(base, {
      amount: 0,
      date: '2026-12-16',
      branch: 'HQ',
      paymentInputs: [{ channel: 'duitnow_qr', grossAmount: 1000, feeAmount: 0, refundAmount: 0 }],
    }).nextState

    // Unconfirmed weekday sale: gross RM 800, netExpectedAmount = null
    const s2 = applyDailySale(s1, {
      amount: 0,
      date: '2026-12-17',
      branch: 'HQ',
      paymentInputs: [{ channel: 'delivery_app', grossAmount: 800, netExpectedAmount: null }],
    }).nextState

    const stats = computeHistoricalSalesForecast(s2)
    // Unconfirmed day must NOT dilute average to RM 500!
    expect(stats.weekdayAvgNet).toBe(1000)
    expect(stats.operatingDays).toBe(1)

    // Unmatched deposit of RM 0.01 must NOT auto-match the unconfirmed line (netExpectedAmount === 0)
    const withUnmatched = recordAndMatchDeposit(s2, {
      date: '2026-12-18',
      channel: 'delivery_app',
      branch: 'HQ',
      amountReceived: 0.01,
      matchedPaymentLineIds: [],
    }).nextState

    const autoRes = autoMatchUnmatchedDeposits(withUnmatched)
    expect(autoRes.matchedCount).toBe(0)
  })
})
