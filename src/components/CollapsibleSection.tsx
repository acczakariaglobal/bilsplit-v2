import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

interface CollapsibleSectionProps {
  title: string
  subtitle?: string
  icon?: ReactNode
  badge?: ReactNode
  actions?: ReactNode
  defaultOpen?: boolean
  open?: boolean
  onToggle?: () => void
  maxHeightClass?: string
  children: ReactNode
}

export function CollapsibleSection({
  title,
  subtitle,
  icon,
  badge,
  actions,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  maxHeightClass = 'max-h-[420px]',
  children,
}: CollapsibleSectionProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const [canScroll, setCanScroll] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen

  useEffect(() => {
    if (!isOpen) return
    const el = scrollRef.current
    if (!el) return
    const check = () => {
      setCanScroll(el.scrollHeight > el.clientHeight + 8)
    }
    check()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null
    observer?.observe(el)
    return () => observer?.disconnect()
  }, [isOpen, children])

  const handleToggle = () => {
    if (onToggle) {
      onToggle()
    } else {
      setInternalOpen((v) => !v)
    }
  }

  const scrollByStep = (direction: 'up' | 'down') => {
    const el = scrollRef.current
    if (!el) return
    const delta = Math.max(180, Math.round(el.clientHeight * 0.7))
    el.scrollBy({
      top: direction === 'down' ? delta : -delta,
      behavior: 'smooth',
    })
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      <div
        role="button"
        tabIndex={0}
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleToggle()
          }
        }}
        aria-expanded={isOpen}
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40 sm:px-5 cursor-pointer select-none"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
              isOpen ? 'rotate-180 text-emerald-600 dark:text-emerald-400' : ''
            }`}
          />
          {icon && <span className="shrink-0">{icon}</span>}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100 sm:text-base">
                {title}
              </h3>
              {badge}
            </div>
            {subtitle && !isOpen && (
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
          {isOpen && canScroll && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => scrollByStep('up')}
                className="rounded-md p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
                title="Skrol ke atas"
                aria-label="Skrol ke atas"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => scrollByStep('down')}
                className="rounded-md p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
                title="Skrol ke bawah"
                aria-label="Skrol ke bawah"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {isOpen && (
        <div
          ref={scrollRef}
          className={`thin-scroll ${maxHeightClass} overflow-y-auto border-t border-slate-100 px-4 py-4 dark:border-slate-800 sm:px-5`}
        >
          {children}
        </div>
      )}
    </section>
  )
}
