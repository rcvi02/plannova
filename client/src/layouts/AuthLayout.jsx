import { Outlet } from 'react-router-dom'
import { Sun, Moon } from 'lucide-react'
import { useDispatch, useSelector } from 'react-redux'
import { setTheme } from '@/features/themeSlice'

export default function AuthLayout() {
  const dispatch = useDispatch()
  const themeMode = useSelector(s => s.theme.mode)

  const isDark = themeMode === 'dark' || (themeMode === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches)

  const toggleTheme = () => {
    dispatch(setTheme(isDark ? 'light' : 'dark'))
  }

  return (
    <div className="min-h-[100dvh] w-full flex relative" style={{ background: 'var(--bg-page)' }}>
      {/* Quick Theme Switcher */}
      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-4 right-4 z-50 p-2.5 rounded-xl border transition-all shadow-md hover:scale-105 active:scale-95 flex items-center gap-2 text-xs font-semibold cursor-pointer"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border)',
          color: 'var(--text-primary)',
        }}
        title={`Switch to ${isDark ? 'light' : 'dark'} mode`}
      >
        {isDark ? <Sun size={17} className="text-amber-400" /> : <Moon size={17} className="text-indigo-500" />}
        <span className="hidden sm:inline">{isDark ? 'Light Mode' : 'Dark Mode'}</span>
      </button>

      <Outlet />
    </div>
  )
}
