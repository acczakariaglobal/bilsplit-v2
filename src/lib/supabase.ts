import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { AppState, Bill, BillCategory, BillPriority, SaleAllocation, SaleLog } from '../types'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null

const WORKSPACE_STORAGE_KEY = 'bilsplit_workspace_id_v1'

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
    .from('bilsplit_workspaces')
    .select('*')
    .eq('id', workspaceId)
    .maybeSingle()

  if (wsErr) throw wsErr
  if (!ws) return null

  const [{ data: billsData, error: billsErr }, { data: salesData, error: salesErr }] =
    await Promise.all([
      supabase
        .from('bilsplit_bills')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true }),
      supabase
        .from('bilsplit_sales')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false }),
    ])

  if (billsErr) throw billsErr
  if (salesErr) throw salesErr

  const bills: Bill[] = (billsData ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    category: (row.category as BillCategory) || 'other',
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
    amount: Number(row.amount ?? 0),
    allocationPercent: Number(row.allocation_percent ?? 60),
    intendedBillPool: Number(row.intended_bill_pool ?? 0),
    totalAllocatedToBills: Number(row.total_allocated_to_bills ?? 0),
    surplusToBuffer: Number(row.surplus_to_buffer ?? 0),
    netCashBufferAdded: Number(row.net_cash_buffer_added ?? 0),
    allocations: Array.isArray(row.allocations) ? (row.allocations as SaleAllocation[]) : [],
    note: row.note ? String(row.note) : undefined,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  }))

  return {
    monthKey: String(ws.month_key),
    bills,
    sales,
    settings: {
      businessName: String(ws.business_name ?? 'My Business'),
      billAllocationPercent: Number(ws.bill_allocation_percent ?? 60),
      dueSoonDays: Number(ws.due_soon_days ?? 5),
    },
  }
}

export async function pushCloudState(workspaceId: string, state: AppState): Promise<void> {
  if (!supabase) return

  // 1. Upsert workspace settings
  const { error: wsErr } = await supabase.from('bilsplit_workspaces').upsert({
    id: workspaceId,
    month_key: state.monthKey,
    business_name: state.settings.businessName,
    bill_allocation_percent: state.settings.billAllocationPercent,
    due_soon_days: state.settings.dueSoonDays,
    updated_at: new Date().toISOString(),
  })
  if (wsErr) throw wsErr

  // 2. Sync bills: upsert current bills & delete removed ones
  const currentBillIds = state.bills.map((b) => b.id)
  if (state.bills.length > 0) {
    const { error: billsUpsertErr } = await supabase.from('bilsplit_bills').upsert(
      state.bills.map((b) => ({
        id: b.id,
        workspace_id: workspaceId,
        name: b.name,
        category: b.category,
        target_amount: b.targetAmount,
        allocated_amount: b.allocatedAmount,
        due_day: b.dueDay,
        priority: b.priority,
        paid: b.paid,
        paid_at: b.paidAt ?? null,
        created_at: b.createdAt,
      })),
    )
    if (billsUpsertErr) throw billsUpsertErr
  }

  const { data: existingBills } = await supabase
    .from('bilsplit_bills')
    .select('id')
    .eq('workspace_id', workspaceId)

  const staleBillIds = (existingBills ?? [])
    .map((r) => String(r.id))
    .filter((id) => !currentBillIds.includes(id))

  if (staleBillIds.length > 0) {
    await supabase
      .from('bilsplit_bills')
      .delete()
      .eq('workspace_id', workspaceId)
      .in('id', staleBillIds)
  }

  // 3. Sync sales: upsert current sales & delete removed ones
  const currentSaleIds = state.sales.map((s) => s.id)
  if (state.sales.length > 0) {
    const { error: salesUpsertErr } = await supabase.from('bilsplit_sales').upsert(
      state.sales.map((s) => ({
        id: s.id,
        workspace_id: workspaceId,
        sale_date: s.date,
        amount: s.amount,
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
    if (salesUpsertErr) throw salesUpsertErr
  }

  const { data: existingSales } = await supabase
    .from('bilsplit_sales')
    .select('id')
    .eq('workspace_id', workspaceId)

  const staleSaleIds = (existingSales ?? [])
    .map((r) => String(r.id))
    .filter((id) => !currentSaleIds.includes(id))

  if (staleSaleIds.length > 0) {
    await supabase
      .from('bilsplit_sales')
      .delete()
      .eq('workspace_id', workspaceId)
      .in('id', staleSaleIds)
  }
}
