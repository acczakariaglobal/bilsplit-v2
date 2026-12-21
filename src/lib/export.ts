import type { AppState, Bill, BillCategory } from '../types'
import {
  computeCashFlowPosition,
  flattenReceivables,
  getChannelLabel,
  summarizeByChannel,
} from './cashflow'
import {
  PRIORITY_LABEL,
  computeDashboardMetrics,
  formatDateISO,
  formatRM,
  formatShortDate,
  getEffectiveDueDate,
  round2,
  sortBillsForSplit,
} from './engine'

const CATEGORY_LABEL: Record<BillCategory, string> = {
  rent: 'Rent',
  utilities: 'Utilities',
  suppliers: 'Suppliers',
  salaries: 'Salaries',
  other: 'Other',
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value == null ? '' : String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function toCsvRow(cells: Array<string | number | boolean | null | undefined>): string {
  return cells.map(escapeCsvCell).join(',')
}

function getBillPaymentStatus(bill: Bill): 'Paid' | '100% Ready to Pay' | 'Unpaid' {
  if (bill.paid) return 'Paid'
  if (round2(bill.allocatedAmount) >= round2(bill.targetAmount)) return '100% Ready to Pay'
  return 'Unpaid'
}

function formatIsoDateTime(iso?: string): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  return new Date(y || 2026, (m || 1) - 1, 1).toLocaleDateString('en-MY', {
    month: 'long',
    year: 'numeric',
  })
}

function getOrderedBills(bills: Bill[]): Bill[] {
  const unpaid = sortBillsForSplit(bills.filter((b) => !b.paid))
  const paid = sortBillsForSplit(bills.filter((b) => b.paid))
  return [...unpaid, ...paid]
}

/**
 * Generates a comprehensive, Excel-friendly CSV containing:
 * 1. Summary KPIs
 * 2. Monthly Bills & Payment Status
 * 3. Daily Sales & Auto-Split Ledger
 */
export function buildPaymentReportCsv(state: AppState, generatedAt: Date = new Date()): string {
  const metrics = computeDashboardMetrics(state)
  const orderedBills = getOrderedBills(state.bills)
  const monthLabel = formatMonthLabel(state.monthKey)

  const lines: string[] = []

  // Section 0: Report Metadata & Summary
  lines.push(toCsvRow(['BILSPLIT PAYMENT & CASH-FLOW REPORT']))
  lines.push(toCsvRow(['Business Name', state.settings.businessName]))
  lines.push(toCsvRow(['Month', monthLabel]))
  lines.push(toCsvRow(['Generated At', generatedAt.toLocaleString('en-MY')]))
  lines.push(toCsvRow(['Default Auto-Split Rule', `${state.settings.billAllocationPercent}% Bills / ${100 - state.settings.billAllocationPercent}% Cash Buffer`]))
  lines.push('')

  lines.push(toCsvRow(['SUMMARY']))
  lines.push(toCsvRow(['Metric', 'Value']))
  lines.push(toCsvRow(['Total Sales Logged (RM)', metrics.totalSales.toFixed(2)]))
  lines.push(toCsvRow(['Total Bill Targets (RM)', metrics.totalBillTargets.toFixed(2)]))
  lines.push(toCsvRow(['Total Bills Funded (RM)', metrics.totalBillsFunded.toFixed(2)]))
  lines.push(toCsvRow(['Remaining to Fund (RM)', metrics.totalBillsRemaining.toFixed(2)]))
  lines.push(toCsvRow(['Net Cash Buffer Kept (RM)', metrics.netCashBuffer.toFixed(2)]))
  lines.push(toCsvRow(['Bills Paid', `${metrics.paidCount} of ${state.bills.length}`]))
  lines.push(toCsvRow(['Bills 100% Ready to Pay', metrics.readyToPayCount]))
  lines.push('')

  // Section 1: Monthly Bills & Payment Status
  lines.push(toCsvRow(['MONTHLY BILLS & PAYMENT STATUS']))
  lines.push(
    toCsvRow([
      'Bill Name',
      'Category',
      'Priority',
      'Due Date',
      'Target (RM)',
      'Funded (RM)',
      'Remaining (RM)',
      'Progress (%)',
      'Payment Status',
      'Paid Date',
    ]),
  )

  for (const bill of orderedBills) {
    const dueDate = getEffectiveDueDate(state.monthKey, bill.dueDay)
    const remaining = Math.max(0, round2(bill.targetAmount - bill.allocatedAmount))
    const pct =
      bill.targetAmount > 0
        ? Math.min(100, Math.round((bill.allocatedAmount / bill.targetAmount) * 100))
        : 100

    lines.push(
      toCsvRow([
        bill.name,
        CATEGORY_LABEL[bill.category],
        PRIORITY_LABEL[bill.priority],
        formatShortDate(dueDate),
        bill.targetAmount.toFixed(2),
        bill.allocatedAmount.toFixed(2),
        remaining.toFixed(2),
        `${pct}%`,
        getBillPaymentStatus(bill),
        bill.paid ? formatIsoDateTime(bill.paidAt) : '-',
      ]),
    )
  }

  lines.push('')

  // Section 2: Daily Sales & Auto-Split Ledger
  lines.push(toCsvRow(['DAILY SALES & AUTO-SPLIT LEDGER']))
  lines.push(
    toCsvRow([
      'Date',
      'Total Sale (RM)',
      'Split (%)',
      'Allocated to Bills (RM)',
      'Rollover Surplus (RM)',
      'Net Cash Buffer (RM)',
      'Bill Breakdown',
      'Note',
    ]),
  )

  for (const sale of state.sales) {
    const breakdown =
      sale.allocations.length > 0
        ? sale.allocations
            .map((a) => `${a.billName}: RM ${a.amount.toFixed(2)}${a.reachedFull ? ' (100%)' : ''}`)
            .join(' | ')
        : 'All bills funded (100% to Cash Buffer)'

    lines.push(
      toCsvRow([
        sale.date,
        sale.amount.toFixed(2),
        `${sale.allocationPercent}%`,
        sale.totalAllocatedToBills.toFixed(2),
        sale.surplusToBuffer.toFixed(2),
        sale.netCashBufferAdded.toFixed(2),
        breakdown,
        sale.note ?? '',
      ]),
    )
  }

  return lines.join('\r\n')
}

export function downloadPaymentReportCsv(state: AppState): void {
  const csv = buildPaymentReportCsv(state)
  // Prefix UTF-8 BOM so Microsoft Excel opens cleanly
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `bilsplit-payment-report-${state.monthKey}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function buildCashFlowReportCsv(
  state: AppState,
  filters?: {
    branch?: string
    channel?: string
    dateRangeDays?: number
    startDate?: string
    endDate?: string
  },
  today: Date = new Date(),
): string {
  const branch = filters?.branch ?? 'all'
  const channel = filters?.channel ?? 'all'
  const dateRangeDays = filters?.dateRangeDays ?? 0

  let cutoffStart = '1970-01-01'
  let cutoffEnd = '9999-12-31'
  if (filters?.startDate || filters?.endDate) {
    cutoffStart = filters.startDate || '1970-01-01'
    cutoffEnd = filters.endDate || '9999-12-31'
  } else if (dateRangeDays > 0) {
    const d = new Date(today)
    d.setDate(d.getDate() - dateRangeDays)
    cutoffStart = formatDateISO(d)
  }

  const pos = computeCashFlowPosition(state, { branch, today })
  const receivables = flattenReceivables(state.sales, state.settings.settlementRules, today).filter(
    (r) => {
      if (branch !== 'all' && r.branch !== branch) return false
      if (channel !== 'all' && r.line.channel !== channel) return false
      if (r.saleDate < cutoffStart || r.saleDate > cutoffEnd) return false
      return true
    },
  )
  const summary = summarizeByChannel(receivables, state.settings.settlementRules)
  const deposits = state.deposits.filter((d) => {
    if (branch !== 'all' && d.branch !== branch) return false
    if (channel !== 'all' && d.channel !== channel) return false
    if (d.date < cutoffStart || d.date > cutoffEnd) return false
    return true
  })

  const lines: string[] = []
  lines.push(toCsvRow(['BILSPLIT V2 — LAPORAN PEMANTAUAN CASH FLOW']))
  lines.push(toCsvRow(['Restoran', state.settings.businessName]))
  lines.push(toCsvRow(['Cawangan', branch === 'all' ? 'Semua Cawangan' : branch]))
  lines.push(toCsvRow(['Dijana Pada', today.toLocaleString('en-MY')]))
  lines.push('')

  lines.push(toCsvRow(['KEDUDUKAN TUNAI SEBENAR']))
  lines.push(toCsvRow(['Metrik', 'Jumlah (RM)']))
  lines.push(toCsvRow(['Baki Tunai di Premis', pos.cashOnHandBalance.toFixed(2)]))
  lines.push(toCsvRow(['Baki Bank Semasa', pos.bankBalance.toFixed(2)]))
  lines.push(toCsvRow(['Jumlah Tunai & Bank', pos.totalCashAndBank.toFixed(2)]))
  lines.push(toCsvRow(['Jualan Sudah Masuk Bank', pos.salesReceivedToBank.toFixed(2)]))
  lines.push(toCsvRow(['Tunai Belum Bank-In', pos.cashPendingBankIn.toFixed(2)]))
  lines.push(toCsvRow(['Jualan Dalam Transit (Kad & Delivery)', pos.salesUnreceivedInTransit.toFixed(2)]))
  lines.push(toCsvRow(['Komitmen Sudah Dibayar', pos.commitmentsPaid.toFixed(2)]))
  lines.push(toCsvRow(['Komitmen Diperuntukkan Belum Dibayar', pos.commitmentsAllocatedUnpaid.toFixed(2)]))
  lines.push(toCsvRow(['Komitmen Masih Perlu Diperuntukkan', pos.commitmentsStillNeeded.toFixed(2)]))
  lines.push(toCsvRow(['Baki Bebas Digunakan', pos.freeAvailableCash.toFixed(2)]))
  lines.push('')

  lines.push(toCsvRow(['RINGKASAN SALURAN BAYARAN']))
  lines.push(
    toCsvRow([
      'Saluran',
      'Transaksi',
      'Kasar (RM)',
      'Caj/Komisen (RM)',
      'Refund (RM)',
      'Bersih Dijangka (RM)',
      'Diterima (RM)',
      'Belum Diterima (RM)',
    ]),
  )
  for (const row of summary) {
    lines.push(
      toCsvRow([
        row.label,
        row.transactionCount,
        row.grossAmount.toFixed(2),
        row.feeAmount.toFixed(2),
        row.refundAmount.toFixed(2),
        row.netExpectedAmount.toFixed(2),
        row.receivedAmount.toFixed(2),
        row.pendingAmount.toFixed(2),
      ]),
    )
  }
  lines.push('')

  lines.push(toCsvRow(['JEJAK WANG MASUK']))
  lines.push(
    toCsvRow([
      'Tarikh Transaksi',
      'Cawangan',
      'Saluran',
      'Kasar (RM)',
      'Anggaran Potongan / Caj (RM)',
      'Jenis Potongan',
      'Bersih Dijangka (RM)',
      'Tarikh Deposit Dijangka',
      'Tarikh Deposit Sebenar',
      'Status',
      'Diterima (RM)',
      'Beza (RM)',
      'Rujukan Penyelesaian',
    ]),
  )
  for (const item of receivables) {
    const isUnconfirmed = item.line.netExpectedConfirmed === false
    const implied = isUnconfirmed ? 0 : round2(item.line.grossAmount - item.line.netExpectedAmount)
    lines.push(
      toCsvRow([
        item.saleDate,
        item.branch,
        getChannelLabel(item.line.channel, state.settings.settlementRules),
        item.line.grossAmount.toFixed(2),
        isUnconfirmed ? '-' : implied.toFixed(2),
        isUnconfirmed ? 'Belum disahkan' : item.line.isOfficialFee ? 'Caj rasmi' : 'Anggaran potongan',
        isUnconfirmed ? 'Belum disahkan' : item.line.netExpectedAmount.toFixed(2),
        item.line.expectedSettlementDate,
        item.line.receivedDate ?? '-',
        item.effectiveStatus,
        item.line.receivedAmount.toFixed(2),
        item.line.varianceAmount.toFixed(2),
        item.line.settlementRef ?? '-',
      ]),
    )
  }
  lines.push('')

  lines.push(toCsvRow(['REKOD DEPOSIT & PADANAN BANK']))
  lines.push(
    toCsvRow([
      'Tarikh Deposit',
      'Cawangan',
      'Saluran',
      'No Rujukan',
      'Diterima (RM)',
      'Dijangka Dipadankan (RM)',
      'Beza (RM)',
      'Status',
      'Nota',
    ]),
  )
  for (const d of deposits) {
    lines.push(
      toCsvRow([
        d.date,
        d.branch,
        getChannelLabel(d.channel, state.settings.settlementRules),
        d.referenceNo ?? '-',
        d.amountReceived.toFixed(2),
        d.expectedMatchedAmount.toFixed(2),
        d.varianceAmount.toFixed(2),
        d.status,
        d.note ?? '',
      ]),
    )
  }

  return lines.join('\r\n')
}

export function downloadCashFlowReportCsv(
  state: AppState,
  filters?: {
    branch?: string
    channel?: string
    dateRangeDays?: number
    startDate?: string
    endDate?: string
  },
): void {
  const csv = buildCashFlowReportCsv(state, filters)
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `bilsplit-cashflow-${state.monthKey}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

/**
 * Generates and downloads a formatted PDF payment & cash-flow report.
 * Dynamically imports jsPDF & jspdf-autotable to keep initial page load fast.
 */
export async function downloadPaymentReportPdf(state: AppState): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const metrics = computeDashboardMetrics(state)
  const orderedBills = getOrderedBills(state.bills)
  const monthLabel = formatMonthLabel(state.monthKey)
  const pageWidth = doc.internal.pageSize.getWidth()

  // Branded Emerald Header Banner
  doc.setFillColor(5, 150, 105) // emerald-600
  doc.rect(0, 0, pageWidth, 30, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.text('BilSplit — Payment & Cash-Flow Report', 14, 13)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(`${state.settings.businessName}  •  ${monthLabel}`, 14, 20)

  doc.setFontSize(8.5)
  doc.text(
    `Generated: ${new Date().toLocaleString('en-MY')}  |  Split Rule: ${state.settings.billAllocationPercent}% Bills / ${100 - state.settings.billAllocationPercent}% Buffer`,
    14,
    26,
  )

  // KPI Summary Cards Row
  const cards = [
    { label: 'Total Sales Logged', value: formatRM(metrics.totalSales), sub: `${state.sales.length} daily logs` },
    { label: 'Bills Funded', value: formatRM(metrics.totalBillsFunded), sub: `${metrics.overallBillProgressPct}% of ${formatRM(metrics.totalBillTargets)}` },
    { label: 'Net Cash Buffer', value: formatRM(metrics.netCashBuffer), sub: 'Kept for ops & profit' },
    { label: 'Remaining to Fund', value: formatRM(metrics.totalBillsRemaining), sub: `${metrics.paidCount}/${state.bills.length} paid, ${metrics.readyToPayCount} ready` },
  ]

  const marginX = 14
  const gap = 3
  const cardWidth = (pageWidth - marginX * 2 - gap * 3) / 4
  const cardY = 36

  cards.forEach((card, i) => {
    const x = marginX + i * (cardWidth + gap)
    doc.setFillColor(i === 2 ? 236 : 248, i === 2 ? 253 : 250, i === 2 ? 245 : 252)
    doc.setDrawColor(i === 2 ? 167 : 226, i === 2 ? 243 : 232, i === 2 ? 208 : 240)
    doc.roundedRect(x, cardY, cardWidth, 20, 2, 2, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7)
    doc.setTextColor(100, 116, 139)
    doc.text(card.label.toUpperCase(), x + 3, cardY + 5.5)

    doc.setFontSize(10)
    doc.setTextColor(i === 2 ? 6 : 15, i === 2 ? 78 : 23, i === 2 ? 59 : 42)
    doc.text(card.value, x + 3, cardY + 12)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.8)
    doc.setTextColor(100, 116, 139)
    doc.text(card.sub, x + 3, cardY + 17)
  })

  // Section 1: Monthly Bills & Payment Status
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(15, 23, 42)
  doc.text('1. Monthly Bills & Payment Status', 14, 65)

  autoTable(doc, {
    startY: 68,
    head: [['Bill Name', 'Category', 'Priority', 'Due', 'Target', 'Funded', 'Status', 'Paid Date']],
    body:
      orderedBills.length > 0
        ? orderedBills.map((bill) => {
            const dueDate = getEffectiveDueDate(state.monthKey, bill.dueDay)
            const pct =
              bill.targetAmount > 0
                ? Math.min(100, Math.round((bill.allocatedAmount / bill.targetAmount) * 100))
                : 100
            return [
              bill.name,
              CATEGORY_LABEL[bill.category],
              PRIORITY_LABEL[bill.priority],
              formatShortDate(dueDate),
              formatRM(bill.targetAmount),
              `${formatRM(bill.allocatedAmount)} (${pct}%)`,
              getBillPaymentStatus(bill),
              bill.paid ? formatIsoDateTime(bill.paidAt) : '-',
            ]
          })
        : [['No monthly bills recorded', '-', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    styles: { cellPadding: 2.3 },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 6) {
        const val = String(data.cell.raw)
        if (val === 'Paid') {
          data.cell.styles.textColor = [5, 150, 105]
          data.cell.styles.fontStyle = 'bold'
        } else if (val === '100% Ready to Pay') {
          data.cell.styles.textColor = [4, 120, 87]
          data.cell.styles.fontStyle = 'bold'
        } else {
          data.cell.styles.textColor = [180, 83, 9]
        }
      }
    },
  })

  // Section 2: Daily Sales & Auto-Split Ledger
  const lastTableY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120
  const salesHeaderY = lastTableY + 10

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(15, 23, 42)
  doc.text('2. Daily Sales & Auto-Split Ledger', 14, salesHeaderY)

  autoTable(doc, {
    startY: salesHeaderY + 3,
    head: [['Date', 'Total Sale', 'Split', 'To Bills', 'Cash Buffer', 'Auto-Split Breakdown & Note']],
    body:
      state.sales.length > 0
        ? state.sales.map((sale) => {
            const allocSummary =
              sale.allocations.length > 0
                ? sale.allocations
                    .map(
                      (a) =>
                        `${a.billName} (+${formatRM(a.amount)}${a.reachedFull ? ', 100%' : ''})`,
                    )
                    .join('; ')
                : 'All bills funded -> 100% to Cash Buffer'
            const detail = sale.note ? `${allocSummary}\nNote: ${sale.note}` : allocSummary
            return [
              sale.date,
              formatRM(sale.amount),
              `${sale.allocationPercent}%`,
              formatRM(sale.totalAllocatedToBills),
              formatRM(sale.netCashBufferAdded),
              detail,
            ]
          })
        : [['No daily sales logged yet', '-', '-', '-', '-', '-']],
    theme: 'grid',
    headStyles: { fillColor: [5, 150, 105], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59], valign: 'top' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 21 },
      1: { cellWidth: 24 },
      2: { cellWidth: 12 },
      3: { cellWidth: 24 },
      4: { cellWidth: 24 },
      5: { cellWidth: 'auto' },
    },
    styles: { cellPadding: 2.3 },
  })

  // Footer page numbers
  const totalPages = doc.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    const pageHeight = doc.internal.pageSize.getHeight()
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(148, 163, 184)
    doc.text(
      `BilSplit Payment Report • ${state.settings.businessName}`,
      14,
      pageHeight - 8,
    )
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - 14, pageHeight - 8, { align: 'right' })
  }

  doc.save(`bilsplit-payment-report-${state.monthKey}.pdf`)
}
