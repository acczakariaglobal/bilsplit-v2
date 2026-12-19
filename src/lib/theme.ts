export type ThemePreference = 'light' | 'dark' | 'system'

const THEME_STORAGE_KEY = 'bilsplit_theme_v1'

export function loadThemePreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  } catch {
    // ignore
  }
  return 'system'
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref)
  } catch {
    // ignore
  }
}

export function resolveIsDark(pref: ThemePreference): boolean {
  if (pref === 'dark') return true
  if (pref === 'light') return false
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return false
}

export function applyThemeToDocument(pref: ThemePreference): boolean {
  const isDark = resolveIsDark(pref)
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', isDark)
  }
  return isDark
}
