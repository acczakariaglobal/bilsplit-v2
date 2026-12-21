import { describe, expect, it } from 'vitest'
import type { AppState } from '../types'
import {
  DEFAULT_SETTLEMENT_RULES,
  acceptVarianceAndReconcile,
  addBranch,
  addPaymentChannel,
  autoMatchUnmatchedDeposits,
  computeCashFlowPosition,
  computeExpectedSettlementDate,
  deleteBranch,
  deletePaymentChannel,
  evaluateCashFlowAlerts,
  flattenReceivables,
  getImpliedDeduction,
  recordAndMatchDeposit,
  renameBranch,
  summarizeByChannel,
  updatePaymentLineExpectedNet,
} from './cashflow'
import { applyDailySale } from './engine'

function makeState(): AppState {
  return {
    monthKey: '2026-12',
    settings: {
      businessName: 'Test Bistro',
      billAllocationPercent: 50,
      dueSoonDays: 5,
      branches: ['Main Outlet', 'Subang'],
      defaultBranch: 'Main Outlet',
      openingCashOnHand: 200,
      openingBankBalance: 1000,
      settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
    },
    bills: [
      {
        id: 'bill_rent',
        name: 'Shop Rent',
        category: 'rent',
        branch: 'Main Outlet',
        targetAmount: 1000,
        allocatedAmount: 0,
        dueDay: 20,
        priority: 'urgent',
        paid: false,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ],
    sales: [],
    deposits: [],
  }
}

describe('Cash Flow Monitoring Engine', () => {
  it('calculates settlement dates by payment channel and business days', () => {
    // 2026-12-18 is Friday
    expect(computeExpectedSettlementDate('2026-12-18', DEFAULT_SETTLEMENT_RULES.duitnow_qr)).toBe(
      '2026-12-18',
    )
    // Cash: next calendar day -> Saturday 2026-12-19
    expect(computeExpectedSettlementDate('2026-12-18', DEFAULT_SETTLEMENT_RULES.cash)).toBe(
      '2026-12-19',
    )
    // Card & Delivery: 2 business days -> skips Sat/Sun -> Tuesday 2026-12-22
    expect(computeExpectedSettlementDate('2026-12-18', DEFAULT_SETTLEMENT_RULES.card)).toBe(
      '2026-12-22',
    )
    expect(computeExpectedSettlementDate('2026-12-18', DEFAULT_SETTLEMENT_RULES.delivery_app)).toBe(
      '2026-12-22',
    )
  })

  it('excludes unreceived in-transit sales and earmarked allocations from free available cash without double-counting', () => {
    const base = makeState()
    // Log sale on Friday 2026-12-18:
    // DuitNow QR RM 400 (instant -> bank)
    // Cash RM 200 (on hand at premise)
    // Card RM 400 gross - RM 10 fee = RM 390 net (in transit, NOT available yet!)
    // Total net = RM 990 -> 50% auto-split = RM 495 allocated to Rent bill (unpaid)
    const { nextState } = applyDailySale(base, {
      amount: 0,
      date: '2026-12-18',
      branch: 'Main Outlet',
      paymentInputs: [
        { channel: 'duitnow_qr', grossAmount: 400, feeAmount: 0, refundAmount: 0 },
        { channel: 'cash', grossAmount: 200, feeAmount: 0, refundAmount: 0 },
        { channel: 'card', grossAmount: 400, feeAmount: 10, refundAmount: 0 },
      ],
    })

    const pos = computeCashFlowPosition(nextState, { today: new Date(2026, 11, 19) })

    // Cash on hand = 200 opening + 200 cash sale = 400
    expect(pos.cashOnHandBalance).toBe(400)
    // Bank = 1000 opening + 400 DuitNow QR = 1400 (Card RM 390 NOT in bank yet!)
    expect(pos.bankBalance).toBe(1400)
    expect(pos.salesUnreceivedInTransit).toBe(390)
    // Allocated unpaid = 495
    expect(pos.commitmentsAllocatedUnpaid).toBe(495)
    // Free available cash = (400 + 1400) - 495 = 1305 (excludes RM 390 in-transit AND deducts RM 495 allocated!)
    expect(pos.freeAvailableCash).toBe(1305)

    // Now mark the RM 1,000 Rent bill as PAID:
    // Bank drops by RM 1,000 (1400 -> 400), allocatedUnpaid drops to 0 (no double-deduction!)
    const paidState: AppState = {
      ...nextState,
      bills: nextState.bills.map((b) => ({ ...b, paid: true, paidAt: '2026-12-19T09:00:00Z' })),
    }
    const posAfterPaid = computeCashFlowPosition(paidState, { today: new Date(2026, 11, 19) })
    expect(posAfterPaid.bankBalance).toBe(400)
    expect(posAfterPaid.commitmentsPaid).toBe(1000)
    expect(posAfterPaid.commitmentsAllocatedUnpaid).toBe(0)
    expect(posAfterPaid.freeAvailableCash).toBe(800) // 400 cash + 400 bank - 0 allocated
  })

  it('prevents duplicate deposits, flags variance mismatches, and supports auto-matching', () => {
    const base = makeState()
    const { nextState: withSale } = applyDailySale(base, {
      amount: 0,
      date: '2026-12-15',
      branch: 'Main Outlet',
      paymentInputs: [
        { channel: 'delivery_app', grossAmount: 500, feeAmount: 100, refundAmount: 0 }, // net 400, due 2026-12-17
      ],
    })

    const lineId = withSale.sales[0].paymentLines![0].id

    // Match with a RM 15 shortfall (actual received RM 385 instead of RM 400)
    const matched = recordAndMatchDeposit(withSale, {
      date: '2026-12-17',
      channel: 'delivery_app',
      branch: 'Main Outlet',
      amountReceived: 385,
      referenceNo: 'GF-001',
      matchedPaymentLineIds: [lineId],
    })

    expect(matched.error).toBeUndefined()
    expect(matched.deposit.status).toBe('variance')
    expect(matched.deposit.varianceAmount).toBe(-15)
    expect(matched.nextState.sales[0].paymentLines![0].status).toBe('needs_review')

    // Duplicate reference number must be rejected
    const dup = recordAndMatchDeposit(matched.nextState, {
      date: '2026-12-17',
      channel: 'delivery_app',
      branch: 'Main Outlet',
      amountReceived: 385,
      referenceNo: 'GF-001',
      matchedPaymentLineIds: [],
    })
    expect(dup.error).toContain('sudah wujud')

    // Alerts should include variance_mismatch
    const alerts = evaluateCashFlowAlerts(matched.nextState, new Date(2026, 11, 18))
    expect(alerts.some((a) => a.type === 'variance_mismatch')).toBe(true)

    // Test auto-match on a fresh unmatched deposit
    const { nextState: withCardSale } = applyDailySale(base, {
      amount: 0,
      date: '2026-12-15',
      branch: 'Main Outlet',
      paymentInputs: [{ channel: 'card', grossAmount: 300, feeAmount: 4.5, refundAmount: 0 }], // net 295.50
    })
    const { nextState: withUnmatched } = recordAndMatchDeposit(withCardSale, {
      date: '2026-12-17',
      channel: 'card',
      branch: 'Main Outlet',
      amountReceived: 295.5,
      referenceNo: 'CARD-AUTO-1',
      matchedPaymentLineIds: [],
    })
    expect(withUnmatched.deposits[0].status).toBe('unmatched')

    const autoRes = autoMatchUnmatchedDeposits(withUnmatched)
    expect(autoRes.matchedCount).toBe(1)
    expect(autoRes.nextState.deposits[0].status).toBe('matched')
  })

  it('adds, renames, and deletes branches while cascading updates across bills, sales, and deposits', () => {
    const base = makeState()
    const withSale = applyDailySale(base, {
      amount: 0,
      date: '2026-12-18',
      branch: 'Main Outlet',
      paymentInputs: [{ channel: 'duitnow_qr', grossAmount: 100, feeAmount: 0, refundAmount: 0 }],
    }).nextState

    // Add new branch
    const added = addBranch(withSale, 'Bangi Outlet')
    expect(added.settings.branches).toContain('Bangi Outlet')

    // Rename Main Outlet -> Shah Alam HQ (should cascade to bill, sale, and defaultBranch)
    const renamed = renameBranch(added, 'Main Outlet', 'Shah Alam HQ')
    expect(renamed.settings.branches).toContain('Shah Alam HQ')
    expect(renamed.settings.branches).not.toContain('Main Outlet')
    expect(renamed.settings.defaultBranch).toBe('Shah Alam HQ')
    expect(renamed.bills[0].branch).toBe('Shah Alam HQ')
    expect(renamed.sales[0].branch).toBe('Shah Alam HQ')

    // Delete Shah Alam HQ -> reassigns records to next remaining branch
    const deleted = deleteBranch(renamed, 'Shah Alam HQ')
    expect(deleted.settings.branches).not.toContain('Shah Alam HQ')
    expect(deleted.settings.defaultBranch).toBe('Subang')
    expect(deleted.bills[0].branch).toBe('Subang')
    expect(deleted.sales[0].branch).toBe('Subang')
  })

  it('adds and deletes custom payment channels and integrates them into sales and cashflow summary', () => {
    const base = makeState()
    const added = addPaymentChannel(base, {
      label: "Touch 'n Go eWallet",
      days: 1,
      useBusinessDays: true,
      defaultFeePercent: 0.5,
    })

    expect(added.error).toBeUndefined()
    expect(added.channelKey).toBe('touch_n_go_ewallet')
    const key = added.channelKey!

    // Duplicate label rejected
    const dup = addPaymentChannel(added.nextState, {
      label: "touch 'n go ewallet",
      days: 1,
      useBusinessDays: true,
      defaultFeePercent: 0.5,
    })
    expect(dup.error).toContain('sudah wujud')

    // Log a sale on Friday 2026-12-18 using the custom channel -> T+1 business day = Monday 2026-12-21
    const withSale = applyDailySale(added.nextState, {
      amount: 0,
      date: '2026-12-18',
      branch: 'Main Outlet',
      paymentInputs: [{ channel: key, grossAmount: 200, feeAmount: 1, refundAmount: 0 }],
    }).nextState

    const line = withSale.sales[0].paymentLines![0]
    expect(line.netExpectedAmount).toBe(199)
    expect(line.expectedSettlementDate).toBe('2026-12-21')

    const summary = summarizeByChannel(
      flattenReceivables(withSale.sales, withSale.settings.settlementRules, new Date(2026, 11, 19)),
      withSale.settings.settlementRules,
    )
    const customRow = summary.find((r) => r.channel === key)
    expect(customRow?.label).toBe("Touch 'n Go eWallet")
    expect(customRow?.pendingAmount).toBe(199)

    // Delete custom channel works, built-in channel stays protected
    const afterDelete = deletePaymentChannel(added.nextState, key)
    expect(afterDelete.settings.settlementRules[key]).toBeUndefined()
    const afterTryBuiltIn = deletePaymentChannel(afterDelete, 'cash')
    expect(afterTryBuiltIn.settings.settlementRules.cash).toBeDefined()
  })

  it('supports manual/blank net expected (unconfirmed), implied deduction, change history, and deposit variance', () => {
    const base = makeState()

    // 1. Blank netExpectedAmount -> unconfirmed, NEVER fabricated from default %
    const s1 = applyDailySale(base, {
      amount: 0,
      date: '2026-12-18',
      branch: 'Main Outlet',
      paymentInputs: [
        { channel: 'delivery_app', grossAmount: 500, netExpectedAmount: null, settlementRef: 'GF-1218' },
      ],
    }).nextState

    const line1 = s1.sales[0].paymentLines![0]
    expect(line1.status).toBe('unconfirmed')
    expect(line1.netExpectedConfirmed).toBe(false)
    expect(line1.netExpectedAmount).toBe(0)
    expect(getImpliedDeduction(line1)).toBeNull()

    const posUnconfirmed = computeCashFlowPosition(s1, { today: new Date(2026, 11, 19) })
    expect(posUnconfirmed.unconfirmedReceivablesCount).toBe(1)
    expect(posUnconfirmed.unconfirmedGrossAmount).toBe(500)
    expect(posUnconfirmed.salesUnreceivedInTransit).toBe(0)
    expect(posUnconfirmed.freeAvailableCash).toBe(1200) // only opening 200 + 1000

    // 2. Update expected net to RM 380 before deposit arrives -> implied deduction RM 120 + history recorded
    const s2 = updatePaymentLineExpectedNet(s1, {
      lineId: line1.id,
      newNetExpectedAmount: 380,
      reason: 'Terima penyata GrabFood',
    })
    const line2 = s2.sales[0].paymentLines![0]
    expect(line2.status).toBe('expected')
    expect(line2.netExpectedConfirmed).toBe(true)
    expect(line2.netExpectedAmount).toBe(380)
    expect(getImpliedDeduction(line2)).toBe(120)
    expect(line2.expectedHistory).toHaveLength(1)
    expect(line2.expectedHistory![0]).toMatchObject({
      previousAmount: null,
      newAmount: 380,
      reason: 'Terima penyata GrabFood',
    })

    // 3. Revise expected net again to RM 375 -> history preserves full trail
    const s3 = updatePaymentLineExpectedNet(s2, {
      lineId: line1.id,
      newNetExpectedAmount: 375,
      reason: 'Pelarasan baucar',
    })
    const line3 = s3.sales[0].paymentLines![0]
    expect(line3.expectedHistory).toHaveLength(2)
    expect(line3.expectedHistory![1]).toMatchObject({
      previousAmount: 380,
      newAmount: 375,
    })

    // 4. Actual deposit arrives RM 370 -> variance = -RM 5.00 vs RM 375 expected
    const matched = recordAndMatchDeposit(s3, {
      date: '2026-12-22',
      channel: 'delivery_app',
      branch: 'Main Outlet',
      amountReceived: 370,
      referenceNo: 'GF-PAYOUT-1222',
      matchedPaymentLineIds: [line1.id],
    })
    expect(matched.deposit.varianceAmount).toBe(-5)
    expect(matched.nextState.sales[0].paymentLines![0].status).toBe('needs_review')

    // 5. 1-click Accept & Reconcile Variance resolves alert, updates deposit to matched, and logs history
    const reconciled = acceptVarianceAndReconcile(matched.nextState, line1.id)
    const finalLine = reconciled.sales[0].paymentLines![0]
    expect(finalLine.status).toBe('received')
    expect(finalLine.netExpectedAmount).toBe(370)
    expect(finalLine.varianceAmount).toBe(0)
    expect(finalLine.expectedHistory).toHaveLength(3)
    expect(reconciled.deposits[0].status).toBe('matched')
    expect(reconciled.deposits[0].varianceAmount).toBe(0)
    const alertsAfter = evaluateCashFlowAlerts(reconciled, new Date(2026, 11, 22))
    expect(alertsAfter.some((a) => a.type === 'variance_mismatch')).toBe(false)
  })
})
