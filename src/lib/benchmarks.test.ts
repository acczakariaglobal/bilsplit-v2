import { describe, expect, it } from 'vitest'
import type { Bill } from '../types'
import { BUSINESS_BENCHMARKS, analyzeBillsAgainstBenchmark } from './benchmarks'

describe('Healthy Allocation Benchmarks', () => {
  it('every business profile adds up cleanly to 100% (bills + buffer)', () => {
    for (const profile of BUSINESS_BENCHMARKS) {
      expect(profile.recommendedBillSplitPct + profile.recommendedBufferPct).toBe(100)
      const idealSum = profile.categories.reduce((sum, c) => sum + c.idealPct, 0)
      expect(idealSum).toBe(profile.recommendedBillSplitPct)
    }
  })

  it('flags categories that exceed healthy benchmark ranges', () => {
    const fnb = BUSINESS_BENCHMARKS.find((p) => p.id === 'fnb')!
    const bills: Bill[] = [
      {
        id: 'b1',
        name: 'Shop Rent',
        category: 'rent',
        targetAmount: 3000, // 15% of 20,000 -> over F&B 10% max!
        allocatedAmount: 0,
        dueDay: 1,
        priority: 'urgent',
        paid: false,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'b2',
        name: 'TNB',
        category: 'utilities',
        targetAmount: 1000, // 5% of 20,000 -> healthy (5% - 7%)
        allocatedAmount: 0,
        dueDay: 10,
        priority: 'high',
        paid: false,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]

    const rows = analyzeBillsAgainstBenchmark(bills, fnb, 20000)
    const rentRow = rows.find((r) => r.benchmark.category === 'rent')!
    const utilRow = rows.find((r) => r.benchmark.category === 'utilities')!

    expect(rentRow.actualPctOfRevenue).toBe(15)
    expect(rentRow.status).toBe('over')
    expect(utilRow.actualPctOfRevenue).toBe(5)
    expect(utilRow.status).toBe('healthy')
  })
})
