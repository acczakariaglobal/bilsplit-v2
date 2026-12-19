import { describe, expect, it } from 'vitest'
import type { AppState } from '../types'
import { DEFAULT_SETTLEMENT_RULES } from './cashflow'
import { applyDailySale } from './engine'
import { buildPaymentReportCsv, escapeCsvCell } from './export'

describe('Payment Report Export (CSV)', () => {
  it('escapes commas, quotes, and newlines properly', () => {
    expect(escapeCsvCell('Kopi & Co, Sdn Bhd')).toBe('"Kopi & Co, Sdn Bhd"')
    expect(escapeCsvCell('Said "Paid"')).toBe('"Said ""Paid"""')
    expect(escapeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"')
    expect(escapeCsvCell('Simple')).toBe('Simple')
  })

  it('builds a structured CSV with summary, bills payment status, and sales split ledger', () => {
    const baseState: AppState = {
      monthKey: '2026-12',
      settings: {
        businessName: 'Kopi, Tea & Co.',
        billAllocationPercent: 60,
        dueSoonDays: 5,
        branches: ['Main Outlet'],
        defaultBranch: 'Main Outlet',
        openingCashOnHand: 0,
        openingBankBalance: 0,
        settlementRules: { ...DEFAULT_SETTLEMENT_RULES },
      },
      bills: [
        {
          id: 'b1',
          name: 'Shop Rent',
          category: 'rent',
          targetAmount: 1000,
          allocatedAmount: 0,
          dueDay: 10,
          priority: 'urgent',
          paid: false,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'b2',
          name: 'TNB Electricity',
          category: 'utilities',
          targetAmount: 500,
          allocatedAmount: 500,
          dueDay: 15,
          priority: 'high',
          paid: true,
          paidAt: '2026-12-12T10:00:00.000Z',
          createdAt: '2026-12-01T00:01:00.000Z',
        },
      ],
      sales: [],
      deposits: [],
    }

    const { nextState } = applyDailySale(baseState, {
      amount: 1000,
      date: '2026-12-15',
      note: 'Counter, GrabFood "promo"',
    })

    const csv = buildPaymentReportCsv(nextState, new Date(2026, 11, 15, 16, 0, 0))

    expect(csv).toContain('BILSPLIT PAYMENT & CASH-FLOW REPORT')
    expect(csv).toContain('"Kopi, Tea & Co."')
    expect(csv).toContain('MONTHLY BILLS & PAYMENT STATUS')
    expect(csv).toContain('Shop Rent,Rent,Urgent,10 Dec,1000.00,600.00,400.00,60%,Unpaid,-')
    expect(csv).toContain('TNB Electricity,Utilities,High,15 Dec,500.00,500.00,0.00,100%,Paid,')
    expect(csv).toContain('DAILY SALES & AUTO-SPLIT LEDGER')
    expect(csv).toContain('2026-12-15,1000.00,60%,600.00,0.00,400.00,Shop Rent: RM 600.00,"Counter, GrabFood ""promo"""')
  })
})
