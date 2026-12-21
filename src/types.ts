export type BillPriority = 'urgent' | 'high' | 'medium' | 'low'

export type BillCategory = 'rent' | 'utilities' | 'suppliers' | 'salaries' | 'other'

export type BuiltInPaymentChannel = 'cash' | 'duitnow_qr' | 'card' | 'delivery_app'

export type PaymentChannel = string

export type ReceivableStatus = 'unconfirmed' | 'expected' | 'received' | 'overdue' | 'needs_review'

export interface NetExpectedHistoryEntry {
  previousAmount: number | null
  newAmount: number | null
  changedAt: string
  reason?: string
}

export interface SettlementRule {
  channel: PaymentChannel
  label: string
  days: number // 0 = instant, 1 = next day, 2 = T+2
  useBusinessDays: boolean
  defaultFeePercent: number
  isCustom?: boolean
}

export interface SalePaymentLine {
  id: string
  channel: PaymentChannel
  grossAmount: number
  feeAmount: number
  refundAmount: number
  netExpectedAmount: number
  netExpectedConfirmed?: boolean // false = belum disahkan (dibiarkan kosong, tidak direka)
  isOfficialFee?: boolean // false/undefined = anggaran potongan tersirat (gross - netExpected)
  expectedSettlementDate: string // YYYY-MM-DD
  status: ReceivableStatus
  receivedAmount: number
  receivedDate?: string
  depositId?: string
  settlementRef?: string
  varianceAmount: number
  reviewNote?: string
  expectedHistory?: NetExpectedHistoryEntry[]
}

export interface DepositRecord {
  id: string
  date: string // YYYY-MM-DD
  channel: PaymentChannel
  branch: string
  amountReceived: number
  referenceNo?: string
  matchedSaleIds: string[]
  matchedPaymentLineIds: string[]
  expectedMatchedAmount: number
  varianceAmount: number
  status: 'matched' | 'variance' | 'unmatched'
  note?: string
  createdAt: string
}

export interface Bill {
  id: string
  name: string
  category: BillCategory
  branch?: string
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
  branch?: string
  amount: number // Net expected sales amount used for bill auto-split
  grossAmount?: number
  totalFees?: number
  totalRefunds?: number
  paymentLines?: SalePaymentLine[]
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
  branches: string[]
  defaultBranch: string
  openingCashOnHand: number
  openingBankBalance: number
  settlementRules: Record<PaymentChannel, SettlementRule>
}

export interface AppState {
  monthKey: string // YYYY-MM
  bills: Bill[]
  sales: SaleLog[]
  deposits: DepositRecord[]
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

export type CashFlowAlertType =
  | 'overdue_deposit'
  | 'variance_mismatch'
  | 'unmatched_deposit'
  | 'insufficient_projected_cash'

export interface CashFlowAlert {
  id: string
  type: CashFlowAlertType
  severity: 'critical' | 'warning'
  title: string
  detail: string
  amount?: number
  date?: string
  lineId?: string
}
