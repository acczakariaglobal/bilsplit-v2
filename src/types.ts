export type BillPriority = 'urgent' | 'high' | 'medium' | 'low'

export type BillCategory = 'rent' | 'utilities' | 'suppliers' | 'salaries' | 'other'

export interface Bill {
  id: string
  name: string
  category: BillCategory
  targetAmount: number
  allocatedAmount: number
  dueDay: number // 1-31
  priority: BillPriority
  paid: boolean
  paidAt?: string
  createdAt: string
}

export interface SaleAllocation {
  billId: string
  billName: string
  amount: number
  beforeAmount: number
  afterAmount: number
  targetAmount: number
  reachedFull: boolean
}

export interface SaleLog {
  id: string
  date: string // YYYY-MM-DD
  amount: number
  allocationPercent: number
  intendedBillPool: number
  totalAllocatedToBills: number
  surplusToBuffer: number
  netCashBufferAdded: number
  allocations: SaleAllocation[]
  note?: string
  createdAt: string
}

export interface AppSettings {
  billAllocationPercent: number // 0-100
  dueSoonDays: number // e.g., 5
  businessName: string
}

export interface AppState {
  monthKey: string // YYYY-MM
  bills: Bill[]
  sales: SaleLog[]
  settings: AppSettings
}

export type ReminderType = 'overdue' | 'ready' | 'due_soon' | 'behind_pace'

export interface ReminderItem {
  id: string
  billId: string
  billName: string
  priority: BillPriority
  type: ReminderType
  title: string
  detail: string
  dueDateStr: string
  daysUntilDue: number
  allocatedAmount: number
  targetAmount: number
  remainingAmount: number
  fundedPercent: number
  isFullyFunded: boolean
}

export interface SplitSimulation {
  saleAmount: number
  allocationPercent: number
  intendedBillPool: number
  baseBuffer: number
  totalAllocatedToBills: number
  surplusToBuffer: number
  netCashBufferAdded: number
  allocations: SaleAllocation[]
}
