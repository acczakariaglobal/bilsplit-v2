import { X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { Bill, BillCategory, BillPriority } from '../types'

interface BillModalProps {
  initialBill?: Bill | null
  branches: string[]
  defaultBranch: string
  onClose: () => void
  onSave: (data: {
    id?: string
    name: string
    category: BillCategory
    branch: string
    targetAmount: number
    dueDay: number
    priority: BillPriority
  }) => void
}

const CATEGORIES: { value: BillCategory; label: string }[] = [
  { value: 'rent', label: 'Rent & Premises' },
  { value: 'utilities', label: 'Utilities (TNB, Water, WiFi)' },
  { value: 'suppliers', label: 'Suppliers & Stock' },
  { value: 'salaries', label: 'Staff Salaries' },
  { value: 'other', label: 'Other Monthly Bill' },
]

const PRIORITIES: { value: BillPriority; label: string; hint: string }[] = [
  { value: 'urgent', label: 'Urgent', hint: 'Funded 1st' },
  { value: 'high', label: 'High', hint: 'Funded 2nd' },
  { value: 'medium', label: 'Medium', hint: 'Funded 3rd' },
  { value: 'low', label: 'Low', hint: 'Funded 4th' },
]

export function BillModal({
  initialBill,
  branches,
  defaultBranch,
  onClose,
  onSave,
}: BillModalProps) {
  const [name, setName] = useState(initialBill?.name ?? '')
  const [category, setCategory] = useState<BillCategory>(initialBill?.category ?? 'rent')
  const [branch, setBranch] = useState(initialBill?.branch ?? defaultBranch)
  const [targetAmount, setTargetAmount] = useState(
    initialBill ? String(initialBill.targetAmount) : '',
  )
  const [dueDay, setDueDay] = useState(initialBill ? String(initialBill.dueDay) : '25')
  const [priority, setPriority] = useState<BillPriority>(initialBill?.priority ?? 'high')
  const [error, setError] = useState('')

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    const parsedTarget = Number(targetAmount)
    const parsedDueDay = Number(dueDay)

    if (!cleanName) {
      setError('Please enter a bill name.')
      return
    }
    if (!Number.isFinite(parsedTarget) || parsedTarget <= 0) {
      setError('Please enter a valid RM target amount greater than 0.')
      return
    }
    if (!Number.isInteger(parsedDueDay) || parsedDueDay < 1 || parsedDueDay > 31) {
      setError('Due day must be between 1 and 31.')
      return
    }

    onSave({
      id: initialBill?.id,
      name: cleanName,
      category,
      branch,
      targetAmount: Math.round(parsedTarget * 100) / 100,
      dueDay: parsedDueDay,
      priority,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs dark:bg-black/70">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {initialBill ? 'Edit Monthly Bill' : 'Add Monthly Bill'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Bill Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Shop Rent, TNB Electricity, Staff Salaries"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Monthly Target (RM)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm font-semibold text-slate-400 dark:text-slate-500">
                  RM
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  placeholder="2500.00"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-11 text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Due Day of Month
              </label>
              <input
                type="number"
                min="1"
                max="31"
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as BillCategory)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Cawangan (Branch)
              </label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {branches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Auto-Split Priority
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRIORITIES.map((p) => {
                const active = priority === p.value
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setPriority(p.value)}
                    className={`rounded-xl border px-2.5 py-2 text-center transition cursor-pointer ${
                      active
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200 dark:ring-emerald-500'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-semibold">{p.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.hint}</div>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
            >
              {initialBill ? 'Save Changes' : 'Add Bill'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
