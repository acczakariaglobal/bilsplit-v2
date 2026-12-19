import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type {
  AppState,
  Bill,
  BillCategory,
  BillPriority,
  DepositRecord,
  PaymentChannel,
  SaleAllocation,
  SaleLog,
  SalePaymentLine,
  SettlementRule,
} from '../types'
import { DEFAULT_SETTLEMENT_RULES } from './cashflow'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null

const WORKSPACE_STORAGE_KEY = 'bilsplit_v2_workspace_id_v1'

export function getWorkspaceId(): string {
  try {
    const existing = localStorage.getItem(WORKSPACE_STORAGE_KEY)
    if (existing && existing.trim()) return existing.trim()
  } catch {
    // ignore
  }
  return 'default'
}

export function setWorkspaceId(id: string): string {
  const clean = id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '') || 'default'
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, clean)
  } catch {
    // ignore
  }
  return clean
}

export async function fetchCloudState(workspaceId: string): Promise<AppState | null> {
  if (!supabase) return null

  const { data: ws, error: wsErr } = await supabase
    .from('bilsplit_v2_workspaces')
    .select('*')
    .eq('id', workspaceId)
    .maybeSingle()

  if (wsErr) throw wsErr
  if (!ws) return null

  const [
    { data: billsData, error: billsErr },
    { data: salesData, error: salesErr },
    { data: depositsData, error: depositsErr },
  ] = await Promise.all([
    supabase
      .from('bilsplit_v2_bills')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: true }),
    supabase
      .from('bilsplit_v2_sales')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false }),
    supabase
      .from('bilsplit_v2_deposits')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false }),
  ])

  if (billsErr) throw billsErr
  if (salesErr) throw salesErr
  if (depositsErr) throw depositsErr

  const bills: Bill[] = (billsData ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    category: (row.category as BillCategory) || 'other',
    branch: row.branch ? String(row.branch) : undefined,
    targetAmount: Number(row.target_amount ?? 0),
    allocatedAmount: Number(row.allocated_amount ?? 0),
    dueDay: Number(row.due_day ?? 1),
    priority: (row.priority as BillPriority) || 'medium',
    paid: Boolean(row.paid),
    paidAt: row.paid_at ? String(row.paid_at) : undefined,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  }))

  const sales: SaleLog[] = (salesData ?? []).map((row) => ({
    id: String(row.id),
    date: String(row.sale_date),
    branch: row.branch ? String(row.branch) : 'Main Outlet',
    amount: Number(row.amount ?? 0),
    grossAmount: Number(row.gross_amount ?? row.amount ?? 0),
    totalFees: Number(row.total_fees ?? 0),
    totalRefunds: Number(row.total_refunds ?? 0),
    paymentLines: Array.isArray(row.payment_lines) ? (row.payment_lines as SalePaymentLine[]) : [],
    allocationPercent: Number(row.allocation_percent ?? 60),
    intendedBillPool: Number(row.intended_bill_pool ?? 0),
    totalAllocatedToBills: Number(row.total_allocated_to_bills ?? 0),
    surplusToBuffer: Number(row.surplus_to_buffer ?? 0),
    netCashBufferAdded: Number(row.net_cash_buffer_added ?? 0),
    allocations: Array.isArray(row.allocations) ? (row.allocations as SaleAllocation[]) : [],
    note: row.note ? String(row.note) : undefined,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  }))

  const deposits: DepositRecord[] = (depositsData ?? []).map((row) => ({
    id: String(row.id),
    date: String(row.deposit_date),
    channel: (row.channel as PaymentChannel) || 'cash',
    branch: row.branch ? String(row.branch) : 'Main Outlet',
    amountReceived: Number(row.amount_received ?? 0),
    referenceNo: row.reference_no ? String(row.reference_no) : undefined,
    matchedSaleIds: Array.isArray(row.matched_sale_ids) ? (row.matched_sale_ids as string[]) : [],
    matchedPaymentLineIds: Array.isArray(row.matched_payment_line_ids)
      ? (row.matched_payment_line_ids as string[])
      : [],
    expectedMatchedAmount: Number(row.expected_matched_amount ?? 0),
    varianceAmount: Number(row.variance_amount ?? 0),
    status: (row.status as DepositRecord['status']) || 'unmatched',
    note: row.note ? String(row.note) : undefined,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  }))

  const rawBranches = Array.isArray(ws.branches) ? (ws.branches as string[]) : ['Main Outlet']
  const rawRules =
    ws.settlement_rules && typeof ws.settlement_rules === 'object'
      ? (ws.settlement_rules as Partial<Record<PaymentChannel, SettlementRule>>)
      : {}

  return {
    monthKey: String(ws.month_key),
    bills,
    sales,
    deposits,
    settings: {
      businessName: String(ws.business_name ?? 'My Restaurant'),
      billAllocationPercent: Number(ws.bill_allocation_percent ?? 60),
      dueSoonDays: Number(ws.due_soon_days ?? 5),
      branches: rawBranches.length > 0 ? rawBranches : ['Main Outlet'],
      defaultBranch: String(ws.default_branch ?? rawBranches[0] ?? 'Main Outlet'),
      openingCashOnHand: Number(ws.opening_cash_on_hand ?? 0),
      openingBankBalance: Number(ws.opening_bank_balance ?? 0),
      settlementRules: {
        ...DEFAULT_SETTLEMENT_RULES,
        ...rawRules,
      },
    },
  }
}

export async function pushCloudState(workspaceId: string, state: AppState): Promise<void> {
  if (!supabase) return

  // 1. Upsert workspace settings
  const { error: wsErr } = await supabase.from('bilsplit_v2_workspaces').upsert({
    id: workspaceId,
    month_key: state.monthKey,
    business_name: state.settings.businessName,
    bill_allocation_percent: state.settings.billAllocationPercent,
    due_soon_days: state.settings.dueSoonDays,
    branches: state.settings.branches,
    default_branch: state.settings.defaultBranch,
    opening_cash_on_hand: state.settings.openingCashOnHand,
    opening_bank_balance: state.settings.openingBankBalance,
    settlement_rules: state.settings.settlementRules,
    updated_at: new Date().toISOString(),
  })
  if (wsErr) throw wsErr

  // 2. Sync bills
  const currentBillIds = state.bills.map((b) => b.id)
  if (state.bills.length > 0) {
    const { error: billsErr } = await supabase.from('bilsplit_v2_bills').upsert(
      state.bills.map((b) => ({
        id: b.id,
        workspace_id: workspaceId,
        name: b.name,
        category: b.category,
        branch: b.branch ?? null,
        target_amount: b.targetAmount,
        allocated_amount: b.allocatedAmount,
        due_day: b.dueDay,
        priority: b.priority,
        paid: b.paid,
        paid_at: b.paidAt ?? null,
        created_at: b.createdAt,
      })),
    )
    if (billsErr) throw billsErr
  }
  const { data: existingBills } = await supabase
    .from('bilsplit_v2_bills')
    .select('id')
    .eq('workspace_id', workspaceId)
  const staleBillIds = (existingBills ?? [])
    .map((r) => String(r.id))
    .filter((id) => !currentBillIds.includes(id))
  if (staleBillIds.length > 0) {
    await supabase
      .from('bilsplit_v2_bills')
      .delete()
      .eq('workspace_id', workspaceId)
      .in('id', staleBillIds)
  }

  // 3. Sync sales
  const currentSaleIds = state.sales.map((s) => s.id)
  if (state.sales.length > 0) {
    const { error: salesErr } = await supabase.from('bilsplit_v2_sales').upsert(
      state.sales.map((s) => ({
        id: s.id,
        workspace_id: workspaceId,
        sale_date: s.date,
        branch: s.branch || state.settings.defaultBranch,
        amount: s.amount,
        gross_amount: s.grossAmount ?? s.amount,
        total_fees: s.totalFees ?? 0,
        total_refunds: s.totalRefunds ?? 0,
        payment_lines: s.paymentLines ?? [],
        allocation_percent: s.allocationPercent,
        intended_bill_pool: s.intendedBillPool,
        total_allocated_to_bills: s.totalAllocatedToBills,
        surplus_to_buffer: s.surplusToBuffer,
        net_cash_buffer_added: s.netCashBufferAdded,
        allocations: s.allocations,
        note: s.note ?? null,
        created_at: s.createdAt,
      })),
    )
    if (salesErr) throw salesErr
  }
  const { data: existingSales } = await supabase
    .from('bilsplit_v2_sales')
    .select('id')
    .eq('workspace_id', workspaceId)
  const staleSaleIds = (existingSales ?? [])
    .map((r) => String(r.id))
    .filter((id) => !currentSaleIds.includes(id))
  if (staleSaleIds.length > 0) {
    await supabase
      .from('bilsplit_v2_sales')
      .delete()
      .eq('workspace_id', workspaceId)
      .in('id', staleSaleIds)
  }

  // 4. Sync deposits
  const currentDepositIds = state.deposits.map((d) => d.id)
  if (state.deposits.length > 0) {
    const { error: depErr } = await supabase.from('bilsplit_v2_deposits').upsert(
      state.deposits.map((d) => ({
        id: d.id,
        workspace_id: workspaceId,
        deposit_date: d.date,
        channel: d.channel,
        branch: d.branch,
        amount_received: d.amountReceived,
        reference_no: d.referenceNo ?? null,
        matched_sale_ids: d.matchedSaleIds,
        matched_payment_line_ids: d.matchedPaymentLineIds,
        expected_matched_amount: d.expectedMatchedAmount,
        variance_amount: d.varianceAmount,
        status: d.status,
        note: d.note ?? null,
        created_at: d.createdAt,
      })),
    )
    if (depErr) throw depErr
  }
  const { data: existingDeposits } = await supabase
    .from('bilsplit_v2_deposits')
    .select('id')
    .eq('workspace_id', workspaceId)
  const staleDepositIds = (existingDeposits ?? [])
    .map((r) => String(r.id))
    .filter((id) => !currentDepositIds.includes(id))
  if (staleDepositIds.length > 0) {
    await supabase
      .from('bilsplit_v2_deposits')
      .delete()
      .eq('workspace_id', workspaceId)
      .in('id', staleDepositIds)
  }
}
