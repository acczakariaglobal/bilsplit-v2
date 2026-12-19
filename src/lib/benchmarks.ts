import type { Bill, BillCategory } from '../types'
import { round2 } from './engine'

export type BusinessTypeId = 'fnb' | 'retail' | 'service' | 'ecommerce' | 'micro_profit_first'

export interface CategoryBenchmark {
  category: BillCategory
  label: string
  minPct: number
  maxPct: number
  idealPct: number
  note: string
}

export interface BusinessBenchmarkProfile {
  id: BusinessTypeId
  name: string
  tagline: string
  recommendedBillSplitPct: number
  recommendedBufferPct: number
  bufferBreakdown: string
  goldenRule: string
  categories: CategoryBenchmark[]
}

export const BUSINESS_BENCHMARKS: BusinessBenchmarkProfile[] = [
  {
    id: 'fnb',
    name: 'F&B / Cafe / Restaurant',
    tagline: 'High ingredient & utility load — protect Prime Cost (Stock + Staff <= 60%)',
    recommendedBillSplitPct: 75,
    recommendedBufferPct: 25,
    bufferBreakdown: '10–15% Net Profit · 5–10% Tax & Equipment Reserve',
    goldenRule: 'Keep Prime Cost (Suppliers + Salaries) at or below 55%–60% of sales, and Rent under 10%.',
    categories: [
      { category: 'suppliers', label: 'Suppliers & Stock (COGS)', minPct: 28, maxPct: 35, idealPct: 30, note: 'Raw ingredients & packaging' },
      { category: 'salaries', label: 'Staff Salaries', minPct: 25, maxPct: 30, idealPct: 27, note: 'Baristas, kitchen & floor crew' },
      { category: 'rent', label: 'Rent & Premises', minPct: 6, maxPct: 10, idealPct: 8, note: 'Avoid exceeding 10%–12%' },
      { category: 'utilities', label: 'Utilities (TNB, Water, WiFi)', minPct: 5, maxPct: 7, idealPct: 6, note: 'Chillers, espresso & HVAC' },
      { category: 'other', label: 'Other Operating Bills', minPct: 3, maxPct: 5, idealPct: 4, note: 'POS, maintenance, marketing' },
    ],
  },
  {
    id: 'retail',
    name: 'Retail / Physical Shop',
    tagline: 'Inventory-heavy model with leaner payroll than F&B',
    recommendedBillSplitPct: 75,
    recommendedBufferPct: 25,
    bufferBreakdown: '10–15% Net Profit · 10% Tax & Restock Reserve',
    goldenRule: 'Keep Inventory COGS around 40%–50% and Payroll lean (10%–15%) to absorb markdowns.',
    categories: [
      { category: 'suppliers', label: 'Suppliers & Stock (COGS)', minPct: 40, maxPct: 50, idealPct: 45, note: 'Wholesale stock & inventory' },
      { category: 'salaries', label: 'Staff Salaries', minPct: 10, maxPct: 15, idealPct: 12, note: 'Retail associates & cashier' },
      { category: 'rent', label: 'Rent & Premises', minPct: 5, maxPct: 10, idealPct: 8, note: 'Shop lot or kiosk rental' },
      { category: 'utilities', label: 'Utilities (TNB, Water, WiFi)', minPct: 2, maxPct: 4, idealPct: 3, note: 'Lighting, AC, security' },
      { category: 'other', label: 'Other Operating Bills', minPct: 5, maxPct: 10, idealPct: 7, note: 'POS, marketing, packaging' },
    ],
  },
  {
    id: 'service',
    name: 'Service / Salon / Agency',
    tagline: 'Low inventory cost, higher margin & strong cash buffer potential',
    recommendedBillSplitPct: 65,
    recommendedBufferPct: 35,
    bufferBreakdown: '15–25% Net Profit · 10–15% Tax & Cash Reserve',
    goldenRule: 'Since people are the product, monitor staff utilization and keep overhead under 15%.',
    categories: [
      { category: 'salaries', label: 'Staff Salaries / Crew', minPct: 35, maxPct: 50, idealPct: 40, note: 'Team payroll & commissions' },
      { category: 'suppliers', label: 'Direct Supplies / Subcon', minPct: 0, maxPct: 15, idealPct: 10, note: 'Consumables or client tools' },
      { category: 'rent', label: 'Rent & Premises', minPct: 0, maxPct: 8, idealPct: 6, note: 'Studio, salon, or office' },
      { category: 'utilities', label: 'Utilities & Software', minPct: 1, maxPct: 4, idealPct: 3, note: 'Internet, electricity, SaaS' },
      { category: 'other', label: 'Other Operating Bills', minPct: 5, maxPct: 10, idealPct: 6, note: 'Ads, accounting, admin' },
    ],
  },
  {
    id: 'ecommerce',
    name: 'E-Commerce / Online Store',
    tagline: 'Low rent, higher allocation for stock, fulfillment & performance ads',
    recommendedBillSplitPct: 70,
    recommendedBufferPct: 30,
    bufferBreakdown: '15% Net Profit · 15% Tax & Ad-Scale Buffer',
    goldenRule: 'Keep storage/rent minimal (0%–5%) so you have room for ads, platform fees & restocking.',
    categories: [
      { category: 'suppliers', label: 'Suppliers & Stock (COGS)', minPct: 35, maxPct: 45, idealPct: 40, note: 'Products & packaging' },
      { category: 'other', label: 'Ads, Platform & Ops Bills', minPct: 10, maxPct: 15, idealPct: 14, note: 'Shopee/TikTok fees, ads' },
      { category: 'salaries', label: 'Staff Salaries / Fulfillment', minPct: 8, maxPct: 15, idealPct: 10, note: 'Packing & CS support' },
      { category: 'rent', label: 'Storage / Office Rent', minPct: 0, maxPct: 5, idealPct: 3, note: 'Warehouse or home office' },
      { category: 'utilities', label: 'Utilities & SaaS Tools', minPct: 2, maxPct: 5, idealPct: 3, note: 'Internet, Shopify, tools' },
    ],
  },
  {
    id: 'micro_profit_first',
    name: 'Micro / Solo SME (Profit First)',
    tagline: 'Prioritizes Owner Pay, Tax & Profit first — keeps bills lean at <= 55%',
    recommendedBillSplitPct: 55,
    recommendedBufferPct: 45,
    bufferBreakdown: '30% Owner Pay · 10% Tax · 5% Profit (Profit First)',
    goldenRule: 'Sales - Profit = Expenses. Cap total monthly bills at 55% so you always pay yourself & tax first.',
    categories: [
      { category: 'suppliers', label: 'Suppliers & Materials', minPct: 15, maxPct: 25, idealPct: 20, note: 'Direct job/product costs' },
      { category: 'salaries', label: 'Part-Time / Assistant Pay', minPct: 5, maxPct: 15, idealPct: 12, note: 'Helpers or freelancers' },
      { category: 'rent', label: 'Rent / Co-working', minPct: 5, maxPct: 10, idealPct: 8, note: 'Keep fixed commitment low' },
      { category: 'utilities', label: 'Utilities & Subscriptions', minPct: 3, maxPct: 7, idealPct: 5, note: 'Phone, WiFi, TNB, apps' },
      { category: 'other', label: 'Other Operating Bills', minPct: 5, maxPct: 12, idealPct: 10, note: 'Transport, marketing, misc' },
    ],
  },
]

export type HealthStatus = 'healthy' | 'over' | 'empty'

export interface CategoryHealthRow {
  benchmark: CategoryBenchmark
  actualTargetRM: number
  actualPctOfRevenue: number
  recommendedMinRM: number
  recommendedMaxRM: number
  recommendedIdealRM: number
  status: HealthStatus
}

export function analyzeBillsAgainstBenchmark(
  bills: Bill[],
  profile: BusinessBenchmarkProfile,
  estimatedMonthlySalesRM: number,
): CategoryHealthRow[] {
  const safeSales = Math.max(0, estimatedMonthlySalesRM)

  const sumByCategory = new Map<BillCategory, number>()
  for (const bill of bills) {
    sumByCategory.set(
      bill.category,
      round2((sumByCategory.get(bill.category) ?? 0) + bill.targetAmount),
    )
  }

  return profile.categories.map((benchmark) => {
    const actualTargetRM = round2(sumByCategory.get(benchmark.category) ?? 0)
    const actualPctOfRevenue =
      safeSales > 0 ? round2((actualTargetRM / safeSales) * 100) : 0
    const recommendedMinRM = round2(safeSales * (benchmark.minPct / 100))
    const recommendedMaxRM = round2(safeSales * (benchmark.maxPct / 100))
    const recommendedIdealRM = round2(safeSales * (benchmark.idealPct / 100))

    let status: HealthStatus = 'healthy'
    if (actualTargetRM === 0) {
      status = 'empty'
    } else if (safeSales > 0 && actualPctOfRevenue > benchmark.maxPct) {
      status = 'over'
    }

    return {
      benchmark,
      actualTargetRM,
      actualPctOfRevenue,
      recommendedMinRM,
      recommendedMaxRM,
      recommendedIdealRM,
      status,
    }
  })
}
