import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import {
  Activity, BarChart3, Bot, Boxes, Building, Building2, CirclePause, Cpu, DollarSign,
  FolderKanban, LayoutDashboard, ListTodo, LogOut, Menu, MessageSquareText, Radio, Search, ShieldAlert,
  Sparkles, Workflow, X, Zap,
} from 'lucide-react'
import { get, post } from './api'
import { useEvents } from './hooks/useEvents'
import { useLenis } from './hooks/useLenis'
import { PageTransition, SPRING_SNAPPY } from './components/motion'
import { CommandPalette, type PaletteCommand } from './components/CommandPalette'
import { VantaBackground } from './components/VantaBackground'
import { ChatWidget } from './components/ChatWidget'
import { Auth } from './pages/Auth'
import { Dashboard } from './pages/Dashboard'
import { Departments } from './pages/Departments'
import { Employees } from './pages/Employees'
import { Tasks } from './pages/Tasks'
import { Approvals } from './pages/Approvals'
import { Orchestration } from './pages/Orchestration'
import { Providers } from './pages/Providers'
import { Finance } from './pages/Finance'
import { Analytics } from './pages/Analytics'
import { Workplace } from './pages/Workplace'
import { Projects } from './pages/Projects'
import { Delivery } from './pages/Delivery'
import { Workplace2 } from './pages/Workplace2'
import { Company3D } from './pages/Company3D'

// Meaningful SSE events that should trigger a UI refresh (`queue_tick` is intentionally excluded).
const REFRESH_EVENTS = new Set([
  'task_updated', 'approval_requested', 'approval_decided', 'workflow_started',
  'workflow_updated', 'system_pause', 'employee_updated', 'workplace_updated',
  'announcement_created', 'finance_updated', 'demo_changed', 'providers_updated',
])

function Clock() {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="hidden md:block font-mono-tech text-xs text-slate-400">{now.toLocaleTimeString()}</span>
}

const NAV = [
  { id: 'dashboard', label: 'Command Center', icon: LayoutDashboard, code: '01' },
  { id: 'departments', label: 'Departments', icon: Building2, code: '02' },
  { id: 'employees', label: 'AI Employees', icon: Bot, code: '03' },
  { id: 'tasks', label: 'Tasks', icon: ListTodo, code: '04' },
  { id: 'approvals', label: 'Approvals', icon: ShieldAlert, code: '05' },
  { id: 'orchestration', label: 'Orchestration', icon: Sparkles, code: '06' },
  { id: 'providers', label: 'Providers & Models', icon: Cpu, code: '07' },
  { id: 'finance', label: 'Finance', icon: DollarSign, code: '08' },
  { id: 'analytics', label: 'Analytics & Audit', icon: BarChart3, code: '09' },
  { id: 'workplace', label: 'Company Workplace', icon: Building, code: '10' },
  { id: 'pa', label: 'PA Desk', icon: MessageSquareText, code: '11' },
  { id: 'projects', label: 'Project Deliverables', icon: FolderKanban, code: '12' },
  { id: 'delivery', label: 'Delivery Governance', icon: Workflow, code: '13' },
  { id: 'workplace2', label: 'Workplace 2 · 3D', icon: Boxes, code: '14' },
  { id: 'hq3d', label: '3D Company HQ', icon: Building2, code: '15' },
]

export default function App() {
  useLenis()
  const [user, setUser] = useState<any>(null)
  const [tab, setTab] = useState(() => {
    const h = window.location.hash.replace('#', '')
    return NAV.some(n => n.id === h) ? h : 'dashboard'
  })
  const [deptId, setDeptId] = useState<number | undefined>(undefined)
  const [refreshKey, setRefreshKey] = useState(0)
  const [sidebar, setSidebar] = useState(false)
  const [pending, setPending] = useState(0)
  const [paused, setPaused] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [toasts, setToasts] = useState<{ id: number; text: string; kind: string }[]>([])
  const lastRefresh = useRef(0)
  const toastTimers = useRef<number[]>([])
  useEffect(() => () => toastTimers.current.forEach(clearTimeout), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const notify = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts(t => [...t.slice(-3), { id, text, kind }])
    const timer = window.setTimeout(() => {
      setToasts(t => t.filter(x => x.id !== id))
      toastTimers.current = toastTimers.current.filter(x => x !== timer)
    }, 4500)
    toastTimers.current.push(timer)
  }, [])

  const refresh = useCallback(() => setRefreshKey(k => k + 1), [])

  const throttledRefresh = useCallback(() => {
    const now = Date.now()
    if (now - lastRefresh.current > 400) { lastRefresh.current = now; refresh() }
  }, [refresh])

  useEvents((ev) => {
    if (REFRESH_EVENTS.has(ev.type)) throttledRefresh()
    if (ev.type === 'approval_requested') notify(`New CEO approval required: ${ev.data?.action_type || ''}`, 'err')
    if (ev.type === 'system_pause') { setPaused(!!ev.data?.paused); notify(ev.data?.paused ? 'EMERGENCY PAUSE ACTIVE' : 'Operations resumed') }
  }, () => { setUser(null) }, !!user)

  useEffect(() => {
    const handler = (e: Event) => { setTab((e as CustomEvent).detail); setSidebar(false) }
    window.addEventListener('aic:navigate', handler)
    return () => window.removeEventListener('aic:navigate', handler)
  }, [])

  useEffect(() => {
    if (!user) return
    const poll = () => get('/dashboard/overview').then((d: any) => {
      setPending(d.approvals?.pending || 0); setPaused(!!d.company?.emergency_pause)
    }).catch(() => {})
    poll()
    const t = setInterval(poll, 6000)
    return () => clearInterval(t)
  }, [user])

  // Keep the approval badge / pause banner in sync after meaningful SSE events
  // without resetting the 6s poll interval on every refreshKey tick.
  useEffect(() => {
    if (!user || !refreshKey) return
    get('/dashboard/overview').then((d: any) => {
      setPending(d.approvals?.pending || 0); setPaused(!!d.company?.emergency_pause)
    }).catch(() => {})
  }, [user, refreshKey])

  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.replace('#', '')
      if (NAV.some(n => n.id === h)) setTab(h)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = (id: string, idNum?: number) => {
    setTab(id); if (idNum !== undefined) setDeptId(idNum); else setDeptId(undefined); setSidebar(false)
    try { window.history.replaceState(null, '', '#' + id) } catch { /* ignore */ }
  }

  const logout = async () => {
    try { await post('/auth/logout') } catch { /* ignore */ }
    setUser(null)
  }

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const actions: PaletteCommand[] = [
      {
        id: 'act-pause',
        label: paused ? 'Resume Operations' : 'Emergency Pause',
        hint: paused ? 'UNHALT AI' : 'HALT ALL AI',
        group: 'Executive Actions',
        icon: paused ? Zap : CirclePause,
        keywords: 'stop halt resume emergency execution',
        run: async () => {
          try {
            await post(paused ? '/system/resume' : '/system/emergency-pause')
            refresh(); notify(paused ? 'Resumed' : 'EMERGENCY PAUSE')
          } catch (e: any) { notify(e.message, 'err') }
        },
      },
      {
        id: 'act-approvals',
        label: 'Review CEO Approvals',
        hint: pending ? `${pending} PENDING` : 'ALL CLEAR',
        group: 'Executive Actions',
        icon: ShieldAlert,
        keywords: 'pending decisions authorise approve reject',
        run: () => navigate('approvals'),
      },
      {
        id: 'act-coo',
        label: 'Brief the AI COO',
        hint: 'DISPATCH',
        group: 'Executive Actions',
        icon: Sparkles,
        keywords: 'instruction workflow orchestrate delegate',
        run: () => navigate('orchestration'),
      },
      {
        id: 'act-pa',
        label: 'Ask PA Evelyn',
        hint: 'PA DESK',
        group: 'Executive Actions',
        icon: MessageSquareText,
        keywords: 'assistant briefing calendar gate',
        run: () => navigate('pa'),
      },
      {
        id: 'act-delivery',
        label: 'Delivery Governance & Status Report',
        hint: 'MNC GATES',
        group: 'Executive Actions',
        icon: Workflow,
        keywords: 'sow charter sdlc qa release escalation sla status report',
        run: () => navigate('delivery'),
      },
      {
        id: 'act-w2',
        label: 'Start 3D Workplace (Interns & Training)',
        hint: '3D FLOOR',
        group: 'Executive Actions',
        icon: Boxes,
        keywords: 'workplace2 3d interns training senior fly-in agents',
        run: () => navigate('workplace2'),
      },
    ]
    const views: PaletteCommand[] = NAV.map(n => ({
      id: `nav-${n.id}`,
      label: n.label,
      hint: n.code,
      group: 'Navigation',
      icon: n.icon,
      keywords: `${n.label} ${n.code} view open`,
      run: () => navigate(n.id),
    }))
    return [...actions, ...views]
  }, [paused, pending, refresh, notify])

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <VantaBackground />
        <div className="relative z-10">
          <Auth onAuthenticated={(u) => { setUser(u); refresh() }} />
        </div>
      </MotionConfig>
    )
  }

  return (
    <MotionConfig reducedMotion="user">
      <VantaBackground className="opacity-35" />
      <div className="min-h-screen flex relative z-10">
        {/* SIDEBAR BACKDROP (mobile) */}
        <AnimatePresence>
          {sidebar && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-30 bg-black/70 backdrop-blur-xs lg:hidden"
              onClick={() => setSidebar(false)}
            />
          )}
        </AnimatePresence>

        {/* SIDEBAR */}
        <aside className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 shrink-0 border-r border-white/[0.06] bg-[#08090d]/92 backdrop-blur-2xl flex flex-col transition-transform duration-300 ease-out ${sidebar ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
          <div className="p-5 border-b border-white/[0.06]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#d4af6a]/20 to-[#9e7b3e]/10 border border-[#d4af6a]/40 flex items-center justify-center text-[#edd9b0] shadow-[0_0_24px_rgba(212,175,106,0.16)]">
                  <Radio className="w-4 h-4 animate-pulse-ring" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-[9px] font-mono-tech tracking-[0.28em] text-[#d4af6a]">GLOBAL DELIVERY OS</div>
                  <div className="text-sm font-display font-semibold tracking-wider text-white hud-glow">ATLAS GLOBAL</div>
                </div>
              </div>
              <button className="lg:hidden text-slate-400 hover:text-white p-1" onClick={() => setSidebar(false)} aria-label="Close sidebar">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-1">
            {NAV.map(n => {
              const Icon = n.icon
              const active = tab === n.id
              return (
                <button
                  key={n.id}
                  onClick={() => navigate(n.id)}
                  className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-xs transition-colors ${
                    active ? 'text-[#f6e8c8]' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="sidebar-active-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#d4af6a]/14 via-[#d4af6a]/08 to-transparent border border-[#d4af6a]/32 shadow-[inset_0_1px_0_rgba(255,248,228,0.08)]"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className={`relative z-10 w-4 h-4 transition-colors ${active ? 'text-[#d4af6a]' : 'text-slate-500'}`} aria-hidden="true" />
                  <span className="relative z-10 flex-1 font-medium tracking-wide">{n.label}</span>
                  {n.id === 'approvals' && pending > 0 && (
                    <span className="relative z-10 px-1.5 py-0.5 rounded-md bg-[#d4af6a]/20 border border-[#d4af6a]/45 text-[#edd9b0] text-[10px] font-mono-tech">
                      {pending}
                    </span>
                  )}
                  <span className="relative z-10 text-[9px] font-mono-tech text-slate-600">{n.code}</span>
                </button>
              )
            })}
          </nav>

          <div className="p-3 border-t border-white/[0.06] space-y-2">
            <motion.button
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.97 }}
              transition={SPRING_SNAPPY}
              onClick={async () => {
                try { await post(paused ? '/system/resume' : '/system/emergency-pause'); refresh(); notify(paused ? 'Resumed' : 'EMERGENCY PAUSE') }
                catch (e: any) { notify(e.message, 'err') }
              }}
              className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-[11px] font-mono-tech tracking-wider transition-colors ${
                paused
                  ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
              }`}
            >
              {paused ? <Zap className="w-3.5 h-3.5" aria-hidden="true" /> : <CirclePause className="w-3.5 h-3.5" aria-hidden="true" />}
              {paused ? 'RESUME OPERATIONS' : 'EMERGENCY PAUSE'}
            </motion.button>
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.025] border border-white/[0.08]">
              <div className="min-w-0">
                <div className="text-[10px] font-mono-tech text-[#edd9b0] truncate">CEO // {user.username}</div>
                <div className="text-[9px] text-slate-500 tracking-wider">EXECUTIVE AUTHORITY</div>
              </div>
              <button onClick={logout} title="Sign out" aria-label="Sign out" className="text-slate-500 hover:text-[#f3b5ba] p-1 transition-colors">
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* MAIN */}
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="sticky top-0 z-20 h-14 border-b border-white/[0.06] bg-[#08090d]/82 backdrop-blur-2xl flex items-center justify-between px-4 sm:px-6 gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button className="lg:hidden text-[#d4af6a] p-1 rounded-lg hover:bg-white/5" onClick={() => setSidebar(true)} aria-label="Open menu">
                <Menu className="w-5 h-5" />
              </button>
              <div className="text-[10px] font-mono-tech tracking-[0.24em] text-slate-400 uppercase truncate">
                {NAV.find(n => n.id === tab)?.label || 'COMMAND'} <span className="text-[#d4af6a]/70">— EXECUTIVE SESSION</span>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className={`hidden sm:inline-flex items-center gap-1.5 text-[10px] font-mono-tech px-2.5 py-1 rounded-full border ${
                paused
                  ? 'border-rose-500/40 text-rose-300 bg-rose-500/10'
                  : 'border-emerald-400/30 text-emerald-300 bg-emerald-500/10'
              }`}>
                <span className="relative flex h-1.5 w-1.5">
                  <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${paused ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                  <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${paused ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                </span>
                <Activity className="w-3 h-3" aria-hidden="true" />
                {paused ? 'HALTED' : 'LIVE'}
              </span>
              <Clock />
              <button
                onClick={() => setPaletteOpen(true)}
                title="Command palette (Ctrl/Cmd+K)"
                aria-label="Open command palette"
                className="inline-flex items-center gap-1.5 text-slate-400 hover:text-[#edd9b0] px-2 py-1.5 rounded-lg hover:bg-white/5 transition-colors"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline text-[9px] font-mono-tech border border-white/10 rounded px-1">⌘K</span>
              </button>
              <motion.button
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => navigate('approvals')}
                className="relative text-slate-400 hover:text-amber-300 p-1.5 rounded-lg hover:bg-white/5 transition-colors"
                title="Approvals"
                aria-label="Open approvals"
              >
                <ShieldAlert className="w-4 h-4" />
                {pending > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-amber-500 text-[9px] font-bold text-black flex items-center justify-center shadow-[0_0_10px_rgba(245,158,11,0.7)]">
                    {pending}
                  </span>
                )}
              </motion.button>
            </div>
          </header>

          <AnimatePresence>
            {paused && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden bg-rose-500/15 border-b border-rose-500/40"
              >
                <div className="px-4 py-2 text-center text-xs font-mono-tech text-rose-200 tracking-wider">
                  EMERGENCY PAUSE ACTIVE — ALL AI EXECUTION HALTED BY CEO
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <main className={tab === 'hq3d' ? 'flex-1 p-0 max-w-none w-full' : 'flex-1 p-4 sm:p-6 max-w-[1680px] w-full mx-auto'}>
            {tab !== 'hq3d' && (
              <AnimatePresence mode="wait">
                <PageTransition viewKey={tab}>
                  {tab === 'dashboard' && <Dashboard onNavigate={navigate} notify={notify} refreshKey={refreshKey} />}
                  {tab === 'departments' && <Departments initialId={deptId} refreshKey={refreshKey} notify={notify} />}
                  {tab === 'employees' && <Employees refreshKey={refreshKey} notify={notify} onRefresh={refresh} />}
                  {tab === 'tasks' && <Tasks refreshKey={refreshKey} notify={notify} onRefresh={refresh} />}
                  {tab === 'approvals' && <Approvals refreshKey={refreshKey} notify={notify} onRefresh={refresh} />}
                  {tab === 'orchestration' && <Orchestration refreshKey={refreshKey} notify={notify} onRefresh={refresh} />}
                  {tab === 'providers' && <Providers refreshKey={refreshKey} notify={notify} onRefresh={refresh} />}
                  {tab === 'finance' && <Finance refreshKey={refreshKey} notify={notify} onRefresh={refresh} />}
                  {tab === 'analytics' && <Analytics refreshKey={refreshKey} />}
                  {(tab === 'workplace' || tab === 'pa') && (
                    <Workplace initialSection={tab === 'pa' ? 'pa' : 'hq'} refreshKey={refreshKey} notify={notify} onRefresh={refresh} />
                  )}
                  {tab === 'projects' && <Projects refreshKey={refreshKey} notify={notify} />}
                  {tab === 'delivery' && <Delivery refreshKey={refreshKey} notify={notify} />}
                  {tab === 'workplace2' && <Workplace2 refreshKey={refreshKey} notify={notify} onRefresh={refresh} />}
                </PageTransition>
              </AnimatePresence>
            )}
            {tab === 'hq3d' && (
              <Company3D refreshKey={refreshKey} notify={notify} onRefresh={refresh} onNavigate={navigate} />
            )}
          </main>
        </div>

        {/* TOASTS */}
        <div className="fixed bottom-20 right-4 z-50 space-y-2 max-w-[min(92vw,24rem)] pointer-events-none">
          <AnimatePresence>
            {toasts.map(t => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 20, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 40, scale: 0.94 }}
                transition={SPRING_SNAPPY}
                className={`pointer-events-auto hud-panel rounded-xl px-4 py-3 text-xs shadow-2xl border-l-2 ${
                  t.kind === 'err'
                    ? 'border-[#d96c75]/50 border-l-[#d96c75] text-[#f6d0d3]'
                    : 'border-[#d4af6a]/45 border-l-[#d4af6a] text-[#f5e6c8]'
                }`}
              >
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={paletteCommands} />
      <ChatWidget notify={notify} />
    </MotionConfig>
  )
}
