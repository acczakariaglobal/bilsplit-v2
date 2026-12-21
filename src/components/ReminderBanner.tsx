import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  TrendingDown,
} from 'lucide-react'
import { PRIORITY_LABEL } from '../lib/engine'
import type { ReminderItem, ReminderType } from '../types'

interface ReminderBannerProps {
  reminders: ReminderItem[]
  onMarkPaid: (billId: string) => void
  compact?: boolean
}

const STYLE_MAP: Record<
  ReminderType,
  {
    wrapper: string
    badge: string
    badgeText: string
    icon: typeof AlertOctagon
    iconClass: string
  }
> = {
  overdue: {
    wrapper: 'border-rose-300/60 bg-rose-50/60 backdrop-blur-sm dark:border-rose-500/25 dark:bg-rose-950/35',
    badge: 'bg-rose-100/80 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200',
    badgeText: 'Overdue',
    icon: AlertOctagon,
    iconClass: 'text-rose-600 dark:text-rose-400',
  },
  ready: {
    wrapper: 'border-emerald-300/60 bg-emerald-50/60 backdrop-blur-sm dark:border-emerald-500/25 dark:bg-emerald-950/35',
    badge: 'bg-emerald-100/80 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200',
    badgeText: '100% Funded',
    icon: CheckCircle2,
    iconClass: 'text-emerald-600 dark:text-emerald-400',
  },
  due_soon: {
    wrapper: 'border-amber-300/60 bg-amber-50/60 backdrop-blur-sm dark:border-amber-500/25 dark:bg-amber-950/35',
    badge: 'bg-amber-100/80 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200',
    badgeText: 'Due Soon',
    icon: Clock,
    iconClass: 'text-amber-600 dark:text-amber-400',
  },
  behind_pace: {
    wrapper: 'border-orange-300/60 bg-orange-50/60 backdrop-blur-sm dark:border-orange-500/25 dark:bg-orange-950/35',
    badge: 'bg-orange-100/80 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200',
    badgeText: 'Behind Pace',
    icon: TrendingDown,
    iconClass: 'text-orange-600 dark:text-orange-400',
  },
}

export function ReminderBanner({ reminders, onMarkPaid, compact = false }: ReminderBannerProps) {
  if (reminders.length === 0) {
    return (
      <div className="glass-panel-emerald flex items-center gap-3 rounded-xl px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <div>
          <span className="font-semibold">All caught up!</span> No overdue, due-soon, or behind-pace bills right now.
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2.5">
      {reminders.map((item) => {
        const style = STYLE_MAP[item.type]
        const Icon = style.icon
        return (
          <div
            key={item.id}
            className={`flex flex-col gap-2.5 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${style.wrapper}`}
          >
            <div className="flex items-start gap-3">
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconClass}`} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${style.badge}`}>
                    {style.badgeText}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {PRIORITY_LABEL[item.priority]} Priority
                  </span>
                </div>
                <p className={`mt-1 font-semibold text-slate-900 dark:text-slate-100 ${compact ? 'text-sm' : 'text-sm sm:text-base'}`}>
                  {item.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 sm:text-sm">{item.detail}</p>
              </div>
            </div>

            {item.isFullyFunded && (
              <button
                type="button"
                onClick={() => onMarkPaid(item.billId)}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                Mark Paid
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
