import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import {
  Activity, ArrowDown, ArrowUp, Briefcase, Building2, Check, CheckCircle2, ChevronDown, ChevronUp,
  Compass, Cpu, GraduationCap, Layers, Maximize2, Minimize2, MousePointer2, Orbit, Pause, Play,
  RefreshCw, Send, ShieldCheck, Sparkles, Users, Wrench, X, XCircle,
} from 'lucide-react'
import { get, post } from '../api'
import type { TowerFloor, TowerOverview, TowerPerson } from '../components/CompanyTower3D'

const CompanyTower3D = lazy(() => import('../components/CompanyTower3D').then(m => ({ default: m.CompanyTower3D })))

interface Props {
  refreshKey: number
  notify: (m: string, k?: 'ok' | 'err') => void
  onRefresh: () => void
  onNavigate: (id: string) => void
}

const SEGMENTS = 13
const EASE_EXPO = [0.16, 1, 0.3, 1] as const

function statusBadge(status: string): { label: string; cls: string; dot: string } {
  switch (status) {
    case 'in_progress':
      return { label: 'Working', cls: 'text-amber-200 bg-amber-500/10 border-amber-400/30', dot: 'bg-amber-400 animate-pulse' }
    case 'assigned':
      return { label: 'Assigned', cls: 'text-sky-200 bg-sky-500/10 border-sky-400/30', dot: 'bg-sky-400' }
    case 'completed':
      return { label: 'Done', cls: 'text-emerald-200 bg-emerald-500/10 border-emerald-400/30', dot: 'bg-emerald-400' }
    case 'waiting_for_approval':
      return { label: 'Approval', cls: 'text-orange-200 bg-orange-500/10 border-orange-400/30', dot: 'bg-orange-400' }
    case 'failed':
      return { label: 'Failed', cls: 'text-rose-200 bg-rose-500/10 border-rose-400/30', dot: 'bg-rose-400' }
    default:
      return { label: status.replace(/_/g, ' '), cls: 'text-slate-300 bg-white/5 border-white/10', dot: 'bg-slate-400' }
  }
}

function fmtTime(ts?: string): string {
  if (!ts) return ''
  const d = new Date(ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z')
  return Number.isNaN(d.getTime()) ? ts.slice(11, 16) : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function Company3D({ refreshKey, notify, onRefresh, onNavigate }: Props) {
  const [data, setData] = useState<TowerOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [activeLevel, setActiveLevel] = useState(0)
  const [orbitMode, setOrbitMode] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const [touring, setTouring] = useState(false)
  const [mobileExpanded, setMobileExpanded] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 640 : true))
  const [panelTab, setPanelTab] = useState<'overview' | 'people' | 'rooms'>('overview')
  const [composerOpen, setComposerOpen] = useState(false)
  const [dirTitle, setDirTitle] = useState('')
  const [dirInstructions, setDirInstructions] = useState('')
  const [dirPriority, setDirPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium')
  const [dirEmployee, setDirEmployee] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)
  const [decidingId, setDecidingId] = useState<number | null>(null)
  const [selectedPerson, setSelectedPerson] = useState<{ person: TowerPerson; floorKey: string; floorTitle: string } | null>(null)
  const [personJobTitle, setPersonJobTitle] = useState('')

  const trackRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef(0)
  const stRef = useRef<ScrollTrigger | null>(null)
  const lenisRef = useRef<Lenis | null>(null)
  const tourTweenRef = useRef<gsap.core.Tween | null>(null)
  const tourProxyRef = useRef({ y: 0 })
  const activeLevelRef = useRef(0)
  useEffect(() => { activeLevelRef.current = activeLevel }, [activeLevel])

  const progressMv = useMotionValue(0)
  const smoothBar = useSpring(progressMv, { stiffness: 190, damping: 28, mass: 0.4 })

  const floors = useMemo(() => data?.floors ?? [], [data])
  const activeFloor: TowerFloor | undefined = useMemo(
    () => floors.find(f => f.level === activeLevel) || floors[0],
    [floors, activeLevel],
  )
  const perFloorVh = typeof window !== 'undefined' && window.innerWidth < 768 ? 78 : 96
  const trackHeightVh = (floors.length || 14) * perFloorVh + 55

  const stopTour = useCallback(() => {
    if (tourTweenRef.current) {
      tourTweenRef.current.kill()
      tourTweenRef.current = null
    }
    setTouring(false)
  }, [])

  // Scoped Lenis + GSAP ScrollTrigger wiring (cleanly destroyed on unmount)
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let lenis: Lenis | null = null
    let tick: ((time: number) => void) | null = null

    if (!reduced) {
      lenis = new Lenis({
        duration: 1.05,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        touchMultiplier: 1.35,
      })
      lenisRef.current = lenis
      lenis.on('scroll', ScrollTrigger.update)
      tick = (time: number) => { lenis?.raf(time * 1000) }
      gsap.ticker.add(tick)
      gsap.ticker.lagSmoothing(0)
    }

    let st: ScrollTrigger | null = null
    if (trackRef.current) {
      st = ScrollTrigger.create({
        trigger: trackRef.current,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          progressRef.current = self.progress
          progressMv.set(self.progress)
        },
      })
      stRef.current = st
    }

    const t = window.setTimeout(() => ScrollTrigger.refresh(), 150)

    return () => {
      window.clearTimeout(t)
      if (tourTweenRef.current) { tourTweenRef.current.kill(); tourTweenRef.current = null }
      if (st) st.kill()
      stRef.current = null
      if (tick) gsap.ticker.remove(tick)
      if (lenis) lenis.destroy()
      lenisRef.current = null
    }
  }, [progressMv])

  const scrollToY = useCallback((y: number, duration = 1.35) => {
    const target = Math.max(0, y)
    const lenis = lenisRef.current
    if (lenis) {
      lenis.scrollTo(target, { duration, easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)) })
    } else {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' })
    }
  }, [])

  const jumpToLevel = useCallback((level: number, duration = 1.35) => {
    stopTour()
    const clamped = Math.max(0, Math.min(13, level))
    const st = stRef.current
    let y: number
    if (st) {
      y = st.start + (st.end - st.start) * (clamped / SEGMENTS)
    } else if (trackRef.current) {
      const rect = trackRef.current.getBoundingClientRect()
      const top = rect.top + window.scrollY
      y = top + (trackRef.current.offsetHeight - window.innerHeight) * (clamped / SEGMENTS)
    } else {
      y = 0
    }
    scrollToY(y, duration)
  }, [scrollToY, stopTour])

  const startOrStopTour = useCallback(() => {
    if (tourTweenRef.current) { stopTour(); return }
    const st = stRef.current
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!st || reduced) {
      // Reduced motion: step floor-by-floor instead of continuous tween
      jumpToLevel(activeLevelRef.current >= 13 ? 0 : activeLevelRef.current + 1)
      return
    }
    let p = st.progress
    if (p > 0.97) {
      p = 0
      lenisRef.current?.scrollTo(st.start, { immediate: true })
      window.scrollTo(0, st.start)
    }
    const startY = st.start + (st.end - st.start) * p
    const endY = st.end
    const dur = Math.max(8, 78 * (1 - p))
    tourProxyRef.current.y = startY
    setOrbitMode(false)
    setTouring(true)
    tourTweenRef.current = gsap.to(tourProxyRef.current, {
      y: endY,
      duration: dur,
      ease: 'none',
      onUpdate: () => {
        const y = tourProxyRef.current.y
        if (lenisRef.current) lenisRef.current.scrollTo(y, { immediate: true })
        else window.scrollTo(0, y)
      },
      onComplete: () => { tourTweenRef.current = null; setTouring(false) },
    })
  }, [jumpToLevel, stopTour])

  // Manual user gestures pause the automated Fly Tour
  useEffect(() => {
    const interrupt = () => { if (tourTweenRef.current) stopTour() }
    window.addEventListener('wheel', interrupt, { passive: true })
    window.addEventListener('touchstart', interrupt, { passive: true })
    return () => {
      window.removeEventListener('wheel', interrupt)
      window.removeEventListener('touchstart', interrupt)
    }
  }, [stopTour])

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const d = await get<TowerOverview>('/tower3d/overview')
      setData(d)
      setLoadErr(null)
      requestAnimationFrame(() => ScrollTrigger.refresh())
    } catch (e: any) {
      setLoadErr(e?.message || 'Failed to load tower data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // Live refresh from SSE refreshKey + gentle 20s polling while visible
  const refreshKeyTimer = useRef<number | null>(null)
  useEffect(() => {
    if (!refreshKey) return
    if (refreshKeyTimer.current) window.clearTimeout(refreshKeyTimer.current)
    refreshKeyTimer.current = window.setTimeout(() => { load(true) }, 500)
    return () => { if (refreshKeyTimer.current) window.clearTimeout(refreshKeyTimer.current) }
  }, [refreshKey, load])

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) load(true)
    }, 20000)
    return () => window.clearInterval(id)
  }, [load])

  // Keyboard flight navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedPerson) setSelectedPerson(null)
        else if (composerOpen) setComposerOpen(false)
        else if (immersive) setImmersive(false)
        else if (orbitMode) setOrbitMode(false)
        return
      }
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (selectedPerson) return
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); jumpToLevel(activeLevelRef.current + 1) }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); jumpToLevel(activeLevelRef.current - 1) }
      else if (e.key === 'Home') { e.preventDefault(); jumpToLevel(0) }
      else if (e.key === 'End') { e.preventDefault(); jumpToLevel(13) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [composerOpen, immersive, jumpToLevel, orbitMode, selectedPerson])

  const handleDirective = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFloor || submitting) return
    if (dirTitle.trim().length < 3) { notify('Job title needs at least 3 characters', 'err'); return }
    setSubmitting(true)
    try {
      const body: Record<string, unknown> = {
        title: dirTitle.trim(),
        instructions: dirInstructions.trim(),
        priority: dirPriority,
      }
      if (dirEmployee) body.employee_id = Number(dirEmployee)
      const created = await post(`/tower3d/floors/${activeFloor.key}/directive`, body)
      notify(`Task #${created.id} dispatched${created.assignee_name ? ` to ${created.assignee_name}` : ''} on ${activeFloor.label}`)
      setDirTitle('')
      setDirInstructions('')
      setDirEmployee('')
      setComposerOpen(false)
      await load(true)
      onRefresh()
    } catch (e: any) {
      notify(e?.message || 'Failed to dispatch directive', 'err')
    } finally {
      setSubmitting(false)
    }
  }

  const decide = async (id: number, decision: 'approved' | 'rejected') => {
    if (decidingId) return
    setDecidingId(id)
    try {
      await post(`/approvals/${id}/decide`, { decision, note: decision === 'approved' ? 'Approved from 3D Sky Summit' : 'Rejected from 3D Sky Summit' })
      notify(`Approval #${id} ${decision}`)
      await load(true)
      onRefresh()
    } catch (e: any) {
      notify(e?.message || 'Approval action failed', 'err')
    } finally {
      setDecidingId(null)
    }
  }

  const assignToPerson = async () => {
    if (!selectedPerson || personJobTitle.trim().length < 3) return
    setSubmitting(true)
    try {
      const created = await post(`/tower3d/floors/${selectedPerson.floorKey}/directive`, {
        title: personJobTitle.trim(),
        employee_id: selectedPerson.person.id,
        priority: 'medium',
      })
      notify(`Assigned job #${created.id} to ${selectedPerson.person.name}`)
      setPersonJobTitle('')
      setSelectedPerson(null)
      await load(true)
      onRefresh()
    } catch (e: any) {
      notify(e?.message || 'Could not assign job', 'err')
    } finally {
      setSubmitting(false)
    }
  }

  const onActiveLevelChange = useCallback((level: number) => {
    setActiveLevel(level)
  }, [])

  const handlePersonClick = useCallback((personId: number) => {
    // Find which floor hosts this person's avatar right now
    const current = floorsRefFind(floors, activeLevelRef.current)
    let found: { person: TowerPerson; floorKey: string; floorTitle: string } | null = null
    if (current) {
      const p = current.people.find(pp => pp.id === personId)
      if (p) found = { person: p, floorKey: current.key, floorTitle: current.title }
    }
    if (!found) {
      for (const f of floors) {
        const p = f.people.find(pp => pp.id === personId)
        if (p) {
          found = { person: p, floorKey: p.presence === 'training_floor' ? 'floor-2' : f.key, floorTitle: f.title }
          break
        }
      }
    }
    if (found) setSelectedPerson(found)
  }, [floors])

  const accent = activeFloor?.accent || '#d4af6a'
  const paused = !!data?.company.paused

  // KPI tiles per floor kind
  const kpiTiles = useMemo(() => {
    if (!activeFloor) return []
    const s = activeFloor.stats
    if (activeFloor.kind === 'training_deck') {
      return [
        { label: 'On Floor', value: s.headcount ?? 0 },
        { label: 'Interns', value: s.interns ?? 0 },
        { label: 'Training Live', value: s.training_active ?? 0, highlight: (s.training_active ?? 0) > 0 },
        { label: 'Trained', value: s.trained ?? 0 },
      ]
    }
    if (activeFloor.kind === 'roof') {
      return [
        { label: 'Staff Active', value: s.active ?? 0 },
        { label: 'Approvals', value: s.approvals_pending ?? 0, highlight: (s.approvals_pending ?? 0) > 0 },
        { label: 'Open Jobs', value: s.open_tasks ?? 0 },
        { label: 'Completed', value: s.completed ?? 0 },
      ]
    }
    if (activeFloor.kind === 'plaza') {
      const c = data?.company
      return [
        { label: 'AI Employees', value: c?.employees_total ?? 0 },
        { label: 'Departments', value: c?.departments ?? 0 },
        { label: 'Running Tasks', value: c?.tasks_running ?? 0, highlight: (c?.tasks_running ?? 0) > 0 },
        { label: 'Approvals', value: c?.approvals_pending ?? 0 },
      ]
    }
    return [
      { label: 'Headcount', value: s.headcount ?? 0 },
      { label: 'Open Jobs', value: s.open_tasks ?? 0 },
      { label: 'Working Now', value: s.in_progress ?? 0, highlight: (s.in_progress ?? 0) > 0 },
      { label: 'Completed', value: s.completed ?? 0 },
    ]
  }, [activeFloor, data])

  const floorRail = useMemo(() => [...floors].reverse(), [floors])

  return (
    <div className="relative bg-[#05080f] text-slate-100 overflow-x-clip">
      {/* SCROLL FLIGHT TRACK — sticky 3D stage inside a tall track */}
      <div ref={trackRef} className="relative w-full" style={{ height: `${trackHeightVh}vh` }}>
        <div className={`${immersive ? 'fixed inset-0 z-50 h-screen w-screen' : 'sticky top-14 h-[calc(100vh-3.5rem)] w-full'} overflow-hidden bg-[#05080f]`}>
          {/* 3D WebGL Canvas (transparent clear lets the global Vanta FOG backdrop glow through) */}
          <div className="absolute inset-0">
            {floors.length > 0 && (
              <Suspense fallback={null}>
                <CompanyTower3D
                  floors={floors}
                  progressRef={progressRef}
                  orbitMode={orbitMode}
                  onActiveLevelChange={onActiveLevelChange}
                  onJumpToLevel={(lvl) => jumpToLevel(lvl)}
                  onPersonClick={handlePersonClick}
                />
              </Suspense>
            )}
          </div>

          {/* Contrast vignettes (non-interactive) */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#04070d]/90 via-[#04070d]/45 to-transparent z-10" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#04070d]/85 via-[#04070d]/30 to-transparent z-10" />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-full sm:w-[480px] bg-gradient-to-r from-[#04070d]/70 via-[#04070d]/25 to-transparent z-10 hidden sm:block" />

          {/* GPU progress bar (Motion scaleX driven by ScrollTrigger MotionValue) */}
          <div className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] z-30 bg-white/[0.04]">
            <motion.div className="h-full w-full origin-left" style={{ scaleX: smoothBar, background: `linear-gradient(90deg, #d4af6a, ${accent})` }} />
          </div>

          {/* TOP HUD BAR */}
          <div className="absolute top-0 inset-x-0 z-20 px-3 sm:px-5 pt-3 sm:pt-4 flex items-start justify-between gap-3 pointer-events-none">
            <div className="min-w-0 pointer-events-auto">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d4af6a]/40 bg-[#0a0f1b]/85 backdrop-blur-xl px-2.5 py-1 text-[10px] font-mono-tech tracking-[0.2em] text-[#edd9b0]">
                  <Sparkles className="w-3 h-3 text-[#d4af6a]" /> ATLAS 3D TOWER
                </span>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-mono-tech backdrop-blur-xl ${paused ? 'border-rose-500/40 bg-rose-500/15 text-rose-200' : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-rose-400' : 'bg-emerald-400 animate-pulse'}`} />
                  {paused ? 'HALTED' : 'LIVE COMPANY'}
                </span>
                {data?.company.demo_mode && (
                  <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-mono-tech text-amber-200">DEMO</span>
                )}
              </div>
              <div className="mt-2 hidden lg:flex items-center gap-1.5 text-[9px] font-mono-tech text-slate-500">
                {['Three.js', 'GSAP ScrollTrigger', 'Lenis', 'Motion', 'Vanta'].map(tech => (
                  <span key={tech} className="rounded border border-white/[0.07] bg-[#090d17]/70 px-1.5 py-0.5 text-slate-400">{tech}</span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 pointer-events-auto max-w-[62vw] sm:max-w-none">
              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={startOrStopTour}
                title="Automated cinematic fly-through of all floors (scroll to pause)"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-[11px] font-semibold backdrop-blur-xl transition-colors ${
                  touring
                    ? 'border-amber-400/60 bg-amber-400/20 text-[#f6e8c8]'
                    : 'border-[#d4af6a]/45 bg-[#0c1220]/88 text-[#f6e8c8] hover:bg-[#d4af6a]/15'
                }`}
              >
                {touring ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-[#d4af6a]" />}
                <span className="hidden sm:inline">{touring ? 'Pause Tour' : 'Fly Tour'}</span>
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={() => { stopTour(); setOrbitMode(o => !o) }}
                title="Toggle free 3D orbit inspection"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-[11px] font-medium backdrop-blur-xl transition-colors ${
                  orbitMode ? 'border-sky-400/50 bg-sky-500/20 text-sky-100' : 'border-white/10 bg-[#0c1220]/85 text-slate-300 hover:text-white'
                }`}
              >
                {orbitMode ? <MousePointer2 className="w-3.5 h-3.5" /> : <Orbit className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{orbitMode ? 'Resume Flight' : 'Free Orbit'}</span>
              </motion.button>
              <button
                onClick={() => load(false)}
                title="Refresh live floor data"
                aria-label="Refresh live floor data"
                className="rounded-xl border border-white/10 bg-[#0c1220]/85 backdrop-blur-xl p-2 text-slate-300 hover:text-[#edd9b0] transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                onClick={() => setImmersive(v => !v)}
                title={immersive ? 'Exit full-screen (Esc)' : 'Full-screen 3D tower'}
                aria-label={immersive ? 'Exit full-screen mode' : 'Enter full-screen mode'}
                className="rounded-xl border border-white/10 bg-[#0c1220]/85 backdrop-blur-xl p-2 text-slate-300 hover:text-[#edd9b0] transition-colors"
              >
                {immersive ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* RIGHT ROUTE RAIL (scroll-world route rail — Sky Summit top, Plaza bottom) */}
          <div className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 flex-col items-end gap-0.5 rounded-2xl border border-white/[0.08] bg-[#080c16]/78 backdrop-blur-2xl px-2 py-3 shadow-2xl">
            <div className="text-[8px] font-mono-tech tracking-[0.22em] text-slate-500 mb-1.5 px-1">FLOORS</div>
            {floorRail.map(f => {
              const active = f.level === activeLevel
              return (
                <button
                  key={f.key}
                  onClick={() => jumpToLevel(f.level)}
                  className="group relative flex items-center justify-end gap-2.5 px-1.5 py-[4px] rounded-lg text-right w-full hover:bg-white/[0.04] transition-colors"
                  title={`${f.label} · ${f.title}`}
                >
                  <span className={`text-[10px] font-mono-tech transition-opacity ${active ? 'opacity-100 text-[#f6e8c8]' : 'opacity-0 group-hover:opacity-90 text-slate-300'} whitespace-nowrap`}>
                    {f.kind === 'plaza' ? 'PLAZA' : f.kind === 'roof' ? 'SKY' : `F${String(f.floor_number).padStart(2, '0')}`}
                    {active && <span className="ml-1.5 text-slate-400 font-sans">{(f.department?.code || (f.kind === 'training_deck' ? 'TRN' : 'HQ'))}</span>}
                  </span>
                  <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                    {active && (
                      <motion.span
                        layoutId="tower-rail-halo"
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        className="absolute inset-0 rounded-full border"
                        style={{ borderColor: f.accent, boxShadow: `0 0 12px ${f.accent}66` }}
                      />
                    )}
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: f.accent, opacity: active ? 1 : 0.55 }} />
                  </span>
                </button>
              )
            })}
          </div>

          {/* MOBILE FLOOR STEPPER (bottom-right thumb controls) */}
          <div className="md:hidden absolute right-3 bottom-4 z-20 flex flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-[#080c16]/88 backdrop-blur-xl p-1.5">
            <button
              onClick={() => jumpToLevel(Math.min(13, activeLevel + 1))}
              aria-label="Fly to next floor up"
              className="h-10 w-10 rounded-xl bg-white/5 flex items-center justify-center text-[#edd9b0] active:bg-[#d4af6a]/20"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <div className="text-[10px] font-mono-tech text-[#f6e8c8] py-0.5">
              {activeFloor?.kind === 'plaza' ? 'GND' : activeFloor?.kind === 'roof' ? 'SKY' : `F${String(activeFloor?.floor_number ?? 0).padStart(2, '0')}`}
            </div>
            <button
              onClick={() => jumpToLevel(Math.max(0, activeLevel - 1))}
              aria-label="Fly to previous floor down"
              className="h-10 w-10 rounded-xl bg-white/5 flex items-center justify-center text-[#edd9b0] active:bg-[#d4af6a]/20"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>

          {/* LEFT FLOOR DOSSIER */}
          {activeFloor && (
            <div className="absolute left-3 right-16 sm:right-auto sm:left-5 bottom-4 sm:bottom-5 z-20 sm:w-[392px] pointer-events-none">
              <motion.div
                layout
                transition={{ type: 'spring', stiffness: 340, damping: 32 }}
                className="pointer-events-auto rounded-2xl border border-white/[0.1] bg-[#080c15]/88 backdrop-blur-2xl shadow-[0_24px_80px_rgba(0,0,0,0.55)] overflow-hidden"
                style={{ borderTop: `2px solid ${accent}` }}
              >
                {/* Dossier header (always visible, tap to collapse/expand on small screens) */}
                <div className="p-3.5 sm:p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-mono-tech font-semibold tracking-wider text-[#05080f]"
                          style={{ background: accent }}
                        >
                          {activeFloor.kind === 'plaza' ? 'GROUND PLAZA' : activeFloor.kind === 'roof' ? 'ROOFTOP' : activeFloor.label.toUpperCase()}
                        </span>
                        <span className="text-[10px] font-mono-tech text-slate-400 truncate">{activeFloor.wing}</span>
                      </div>
                      <AnimatePresence mode="wait">
                        <motion.h1
                          key={activeFloor.key}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.22, ease: EASE_EXPO }}
                          className="mt-1.5 font-display text-lg sm:text-xl font-bold tracking-tight text-white leading-tight"
                        >
                          {activeFloor.title}
                        </motion.h1>
                      </AnimatePresence>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => jumpToLevel(Math.max(0, activeLevel - 1))}
                        disabled={activeLevel === 0}
                        aria-label="Previous floor down"
                        className="hidden sm:flex h-8 w-8 rounded-lg border border-white/[0.08] bg-white/[0.03] items-center justify-center text-slate-300 hover:text-[#edd9b0] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => jumpToLevel(Math.min(13, activeLevel + 1))}
                        disabled={activeLevel === 13}
                        aria-label="Next floor up"
                        className="hidden sm:flex h-8 w-8 rounded-lg border border-white/[0.08] bg-white/[0.03] items-center justify-center text-slate-300 hover:text-[#edd9b0] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setMobileExpanded(v => !v)}
                        aria-label={mobileExpanded ? 'Collapse floor details' : 'Expand floor details'}
                        className={`${mobileExpanded ? '' : 'bg-[#d4af6a]/15 border-[#d4af6a]/40 text-[#edd9b0]'} h-8 w-8 rounded-lg border border-white/10 bg-white/[0.03] flex items-center justify-center text-slate-200`}
                      >
                        {mobileExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* KPI grid */}
                  <div className="mt-3 grid grid-cols-4 gap-1.5 sm:gap-2">
                    {kpiTiles.map(k => (
                      <div key={k.label} className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-2 py-2 text-center">
                        <div className={`font-mono-tech text-base sm:text-lg font-bold tabular-nums ${k.highlight ? 'text-amber-300' : 'text-[#f6e8c8]'}`}>{k.value}</div>
                        <div className="text-[9px] text-slate-400 leading-tight mt-0.5">{k.label}</div>
                      </div>
                    ))}
                  </div>

                  {/* Segmented tabs (desktop always, mobile when expanded) */}
                  <div className={`${mobileExpanded ? 'flex' : 'hidden'} mt-3 rounded-xl bg-white/[0.03] border border-white/[0.06] p-1 gap-1`}>
                    {([
                      { id: 'overview', label: 'Live Work' },
                      { id: 'people', label: `People (${activeFloor.people.length})` },
                      { id: 'rooms', label: `Rooms (${activeFloor.rooms.length})` },
                    ] as const).map(t => {
                      const on = panelTab === t.id
                      return (
                        <button
                          key={t.id}
                          onClick={() => setPanelTab(t.id)}
                          className={`relative flex-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${on ? 'text-[#f6e8c8]' : 'text-slate-400 hover:text-slate-200'}`}
                        >
                          {on && <motion.span layoutId="tower-dossier-tab" transition={{ type: 'spring', stiffness: 420, damping: 34 }} className="absolute inset-0 rounded-lg bg-[#d4af6a]/15 border border-[#d4af6a]/35" />}
                          <span className="relative z-10">{t.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Expandable body (shown on desktop always or mobile when expanded) */}
                <div className={`${mobileExpanded ? 'block' : 'hidden'} px-3.5 sm:px-4 pb-3.5 sm:pb-4`}>
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${activeFloor.key}-${panelTab}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2, ease: EASE_EXPO }}
                    >
                      {panelTab === 'overview' && (
                        <div className="space-y-2.5 max-h-[32vh] sm:max-h-[34vh] overflow-y-auto pr-0.5">
                          <p className="text-[11px] text-slate-300/90 leading-relaxed">{activeFloor.description}</p>

                          {/* Floor 2 active training sessions */}
                          {activeFloor.kind === 'training_deck' && (
                            <div className="space-y-1.5">
                              {activeFloor.training_sessions.slice(0, 2).map(s => (
                                <div key={s.id} className="rounded-xl border border-sky-400/25 bg-sky-500/[0.07] p-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono-tech text-sky-200">
                                      <GraduationCap className="w-3.5 h-3.5" />
                                      {s.status === 'in_progress' ? 'SENIOR TRAINING LIVE' : s.status.toUpperCase()}
                                    </span>
                                    <span className="text-[10px] text-slate-400">{s.attendee_count} trainees</span>
                                  </div>
                                  <div className="mt-1 text-xs font-medium text-white">{s.topic}</div>
                                  <div className="text-[10px] text-slate-400 mt-0.5">Mentor: {s.mentor_name} ({s.mentor_code})</div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Rooftop pending approvals */}
                          {activeFloor.kind === 'roof' && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-mono-tech tracking-wider text-[#d4af6a] flex items-center gap-1.5">
                                <ShieldCheck className="w-3.5 h-3.5" /> CEO APPROVAL QUEUE ({data?.approvals.length ?? 0})
                              </div>
                              {(data?.approvals.length ?? 0) === 0 && (
                                <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-2.5 text-[11px] text-emerald-200/90 flex items-center gap-2">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> No pending CEO approvals — all clear.
                                </div>
                              )}
                              {data?.approvals.slice(0, 4).map(a => (
                                <div key={a.id} className="rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-2.5">
                                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tech text-amber-200">
                                    <span>#{a.id} · {a.action_type}</span>
                                    <span className="text-slate-400">{fmtTime(a.created_at)}</span>
                                  </div>
                                  <div className="mt-1 text-[11px] text-slate-100 leading-snug">{a.action_summary}</div>
                                  <div className="mt-2 flex items-center gap-2">
                                    <button
                                      disabled={decidingId === a.id}
                                      onClick={() => decide(a.id, 'approved')}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
                                    >
                                      <Check className="w-3 h-3" /> Approve
                                    </button>
                                    <button
                                      disabled={decidingId === a.id}
                                      onClick={() => decide(a.id, 'rejected')}
                                      className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 border border-rose-400/35 px-2.5 py-1 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/25 disabled:opacity-50"
                                    >
                                      <XCircle className="w-3 h-3" /> Reject
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Real live tasks on this floor */}
                          {activeFloor.tasks.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-mono-tech tracking-wider text-slate-400 flex items-center gap-1.5">
                                <Briefcase className="w-3 h-3 text-[#d4af6a]" /> LIVE WORK ON THIS FLOOR
                              </div>
                              {activeFloor.tasks.slice(0, 3).map(t => {
                                const st = statusBadge(t.status)
                                return (
                                  <div key={t.id} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-2.5">
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="text-[11px] font-medium text-slate-100 leading-snug line-clamp-2">#{t.id} {t.title}</span>
                                      <span className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] font-mono-tech ${st.cls}`}>
                                        <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} /> {st.label}
                                      </span>
                                    </div>
                                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                                      <span className="truncate">{t.assignee_name || 'Unassigned'}</span>
                                      <span className="font-mono-tech">{t.progress}%</span>
                                    </div>
                                    <div className="mt-1 h-1 rounded-full bg-white/[0.06] overflow-hidden">
                                      <div className="h-full rounded-full origin-left" style={{ transform: `scaleX(${Math.max(0, Math.min(100, t.progress)) / 100})`, background: accent, width: '100%' }} />
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}

                          {/* Skills on this floor */}
                          {activeFloor.skills.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {activeFloor.skills.slice(0, 6).map(s => (
                                <span key={s.name} className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-slate-300">
                                  <Wrench className="w-2.5 h-2.5 text-slate-500" /> {s.name} <span className="text-slate-500">×{s.count}</span>
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Activity ticker on plaza & roof */}
                          {(activeFloor.kind === 'plaza' || activeFloor.kind === 'roof') && (data?.activity.length ?? 0) > 0 && (
                            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-2 space-y-1">
                              <div className="text-[9px] font-mono-tech tracking-wider text-slate-500 flex items-center gap-1"><Activity className="w-3 h-3" /> RECENT COMPANY ACTIVITY</div>
                              {data!.activity.slice(0, 2).map(ev => (
                                <div key={ev.id} className="text-[10px] text-slate-300 truncate"><span className="text-[#d4af6a] font-mono-tech mr-1.5">{fmtTime(ev.created_at)}</span>{ev.title}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {panelTab === 'people' && (
                        <div className="max-h-[30vh] sm:max-h-[32vh] overflow-y-auto space-y-1.5 pr-0.5">
                          {activeFloor.people.length === 0 && (
                            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs text-slate-400 text-center">
                              {activeFloor.kind === 'training_deck' ? 'No interns or agents admitted yet. Admit them on Workplace 2.' : 'No personnel stationed on this deck.'}
                            </div>
                          )}
                          {activeFloor.people.map(p => {
                            const st = statusBadge(p.current_task?.status || '')
                            return (
                              <button
                                key={p.id}
                                onClick={() => setSelectedPerson({ person: p, floorKey: activeFloor.key, floorTitle: activeFloor.title })}
                                className="w-full flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] hover:bg-white/[0.06] px-2.5 py-2 text-left transition-colors"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-medium text-slate-100 truncate">{p.name}</span>
                                    <span className="text-[9px] font-mono-tech text-slate-500">{p.code}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">{p.current_task ? `Now: ${p.current_task.title}` : p.designation}</div>
                                </div>
                                <span className={`shrink-0 h-2 w-2 rounded-full ${p.current_task ? st.dot : 'bg-emerald-400/60'}`} />
                              </button>
                            )
                          })}
                        </div>
                      )}

                      {panelTab === 'rooms' && (
                        <div className="max-h-[30vh] sm:max-h-[32vh] overflow-y-auto space-y-1.5 pr-0.5">
                          {activeFloor.rooms.length === 0 && activeFloor.meetings.length === 0 && (
                            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs text-slate-400 text-center">
                              Open-plan workstations — no enclosed rooms registered on this level.
                            </div>
                          )}
                          {activeFloor.rooms.map(r => (
                            <div key={r.id} className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-slate-100">{r.name}</span>
                                <span className="text-[9px] font-mono-tech text-[#d4af6a]">{r.code}</span>
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-400">{r.capacity} seats · {r.room_type.replace(/_/g, ' ')} · <span className="text-emerald-300/80">{r.status}</span></div>
                            </div>
                          ))}
                          {activeFloor.meetings.map(m => (
                            <div key={m.id} className="rounded-xl border border-sky-400/20 bg-sky-500/[0.06] p-2 text-[11px] text-sky-100">
                              {m.status === 'in_progress' ? 'In meeting: ' : 'Scheduled: '}{m.title} ({m.room_code})
                            </div>
                          ))}
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>

                  {/* Action row */}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {activeFloor.kind !== 'plaza' && activeFloor.kind !== 'roof' && (
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        onClick={() => setComposerOpen(v => !v)}
                        disabled={paused}
                        title={paused ? 'Emergency pause is active — resume to dispatch jobs' : `Dispatch a real job on ${activeFloor.label}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d4af6a] to-[#b88d44] px-3 py-2 text-[11px] font-bold text-[#0b0d12] shadow-lg shadow-[#d4af6a]/15 hover:brightness-110 disabled:opacity-40"
                      >
                        <Send className="w-3.5 h-3.5" /> Assign Job
                      </motion.button>
                    )}
                    {activeFloor.kind === 'training_deck' && (
                      <button
                        onClick={() => onNavigate('workplace2')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-3 py-2 text-[11px] font-medium text-sky-100 hover:bg-sky-500/20"
                      >
                        <GraduationCap className="w-3.5 h-3.5" /> Workplace 2 Controls
                      </button>
                    )}
                    {activeFloor.kind === 'plaza' && (
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        onClick={() => jumpToLevel(1, 2.0)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d4af6a] to-[#b88d44] px-3 py-2 text-[11px] font-bold text-[#0b0d12]"
                      >
                        <Building2 className="w-3.5 h-3.5" /> Fly Into Floor 1
                      </motion.button>
                    )}
                    {activeFloor.kind === 'roof' && (
                      <button
                        onClick={() => onNavigate('approvals')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-[11px] font-medium text-slate-200 hover:bg-white/10"
                      >
                        All Approvals
                      </button>
                    )}
                    <span className="hidden sm:inline-flex items-center gap-1 ml-auto text-[9px] font-mono-tech text-slate-500">
                      <Compass className="w-3 h-3" /> {activeLevel + 1}/14
                    </span>
                  </div>

                  {/* Inline CEO Directive Composer */}
                  <AnimatePresence initial={false}>
                    {composerOpen && activeFloor.kind !== 'plaza' && activeFloor.kind !== 'roof' && (
                      <motion.form
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.25, ease: EASE_EXPO }}
                        onSubmit={handleDirective}
                        className="overflow-hidden"
                      >
                        <div className="mt-3 pt-3 border-t border-white/[0.08] space-y-2">
                          <div className="text-[10px] font-mono-tech text-[#d4af6a] tracking-wider">CEO DIRECTIVE → {activeFloor.label.toUpperCase()}</div>
                          <input
                            value={dirTitle}
                            onChange={e => setDirTitle(e.target.value)}
                            placeholder="Job title (e.g. Build customer onboarding checklist)"
                            minLength={3}
                            maxLength={200}
                            required
                            className="w-full rounded-xl border border-white/10 bg-[#05080f]/90 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#d4af6a]/60"
                          />
                          <textarea
                            value={dirInstructions}
                            onChange={e => setDirInstructions(e.target.value)}
                            placeholder="Instructions / deliverable expectations (optional)"
                            rows={2}
                            maxLength={12000}
                            className="w-full rounded-xl border border-white/10 bg-[#05080f]/90 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#d4af6a]/60 resize-none"
                          />
                          <div className="flex items-center gap-2">
                            <select
                              value={dirEmployee}
                              onChange={e => setDirEmployee(e.target.value)}
                              aria-label="Assignee on this floor"
                              className="flex-1 min-w-0 rounded-xl border border-white/10 bg-[#05080f] px-2 py-2 text-[11px] text-slate-200 focus:outline-none focus:border-[#d4af6a]/60"
                            >
                              <option value="">Auto-route on this floor</option>
                              {activeFloor.people.map(p => (
                                <option key={p.id} value={p.id}>{p.name} · {p.code}</option>
                              ))}
                            </select>
                            <select
                              value={dirPriority}
                              onChange={e => setDirPriority(e.target.value as typeof dirPriority)}
                              aria-label="Priority"
                              className="rounded-xl border border-white/10 bg-[#05080f] px-2 py-2 text-[11px] text-slate-200 focus:outline-none focus:border-[#d4af6a]/60"
                            >
                              <option value="low">Low</option>
                              <option value="medium">Medium</option>
                              <option value="high">High</option>
                              <option value="critical">Critical</option>
                            </select>
                            <button
                              type="submit"
                              disabled={submitting}
                              className="rounded-xl bg-[#d4af6a] px-3 py-2 text-[11px] font-bold text-black hover:bg-[#e6c783] disabled:opacity-50"
                            >
                              {submitting ? 'Sending…' : 'Dispatch'}
                            </button>
                          </div>
                        </div>
                      </motion.form>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </div>
          )}

          {/* CENTER SCROLL HINT (desktop, non-intrusive) */}
          <div className="pointer-events-none hidden xl:flex absolute bottom-5 left-1/2 -translate-x-1/2 z-10 flex-col items-center gap-1 text-center">
            <div className="rounded-full border border-[#d4af6a]/25 bg-[#080c15]/75 backdrop-blur-xl px-3.5 py-1.5 text-[10px] font-mono-tech tracking-[0.18em] text-[#edd9b0]">
              {orbitMode ? 'ORBIT MODE · DRAG TO INSPECT' : 'SCROLL TO FLY THROUGH YOUR COMPANY'}
            </div>
            <motion.div animate={{ y: [0, 4, 0] }} transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }} className="text-[#d4af6a]">
              <ChevronDown className="w-4 h-4" />
            </motion.div>
          </div>

          {/* Loading / error overlays */}
          {(loading && floors.length === 0) && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#05080f]">
              <div className="h-12 w-12 rounded-2xl border border-[#d4af6a]/40 bg-[#d4af6a]/10 flex items-center justify-center mb-4">
                <Building2 className="w-6 h-6 text-[#d4af6a] animate-pulse" />
              </div>
              <div className="text-sm font-display font-semibold text-[#f6e8c8] tracking-wide">Constructing Atlas Global 3D Tower…</div>
              <div className="text-xs text-slate-500 mt-1 font-mono-tech">Loading live departments, rooms, people and tasks</div>
            </div>
          )}
          {loadErr && floors.length === 0 && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#05080f] p-6 text-center">
              <div className="text-sm font-semibold text-rose-200">{loadErr}</div>
              <button onClick={() => load()} className="mt-4 rounded-xl bg-[#d4af6a] px-4 py-2 text-xs font-bold text-black">Retry</button>
            </div>
          )}
        </div>
      </div>

      {/* OUTRO DIRECTORY SECTION (after the flight completes at Sky Summit) */}
      <div className="relative z-10 border-t border-white/[0.07] bg-[#060910] px-4 sm:px-8 py-12">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <div className="text-[10px] font-mono-tech tracking-[0.25em] text-[#d4af6a]">ATLAS GLOBAL TECHNOLOGIES · ARCHITECTURAL DIRECTORY</div>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-white">Every floor. Every team. Live in 3D.</h2>
              <p className="mt-1 text-xs text-slate-400">Click any floor below to fly directly back to it in the 3D skyscraper.</p>
            </div>
            <button
              onClick={() => { window.scrollTo({ top: 0 }); jumpToLevel(0, 2.2) }}
              className="inline-flex items-center gap-2 rounded-xl border border-[#d4af6a]/40 bg-[#d4af6a]/10 px-4 py-2.5 text-xs font-semibold text-[#edd9b0] hover:bg-[#d4af6a]/20"
            >
              <Layers className="w-4 h-4" /> Back to Ground Plaza
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {floors.map(f => (
              <motion.button
                key={f.key}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => { jumpToLevel(f.level, 2.0) }}
                className="group text-left rounded-2xl border border-white/[0.08] bg-[#0a101b] hover:border-[#d4af6a]/40 p-4 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono-tech px-2 py-0.5 rounded-md text-[#05080f] font-bold" style={{ background: f.accent }}>{f.label}</span>
                  <span className="text-[10px] font-mono-tech text-slate-500">{f.department?.code || (f.kind === 'training_deck' ? 'TRAINING' : f.kind.toUpperCase())}</span>
                </div>
                <div className="mt-2 text-sm font-semibold text-white group-hover:text-[#edd9b0]">{f.title}</div>
                <div className="mt-1 text-[11px] text-slate-400 line-clamp-2">{f.description}</div>
                <div className="mt-3 flex items-center gap-4 text-[10px] font-mono-tech text-slate-400">
                  <span className="inline-flex items-center gap-1"><Users className="w-3 h-3" /> {f.stats.headcount ?? 0}</span>
                  <span className="inline-flex items-center gap-1"><Briefcase className="w-3 h-3" /> {f.stats.open_tasks ?? f.stats.training_active ?? 0}</span>
                  <span className="ml-auto text-[#d4af6a] opacity-0 group-hover:opacity-100 transition-opacity">Fly there →</span>
                </div>
              </motion.button>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-2 text-[10px] font-mono-tech text-slate-500">
            <Cpu className="w-3.5 h-3.5 text-[#d4af6a]" />
            <span>Powered by Three.js real-time WebGL · GSAP ScrollTrigger scrub · Lenis smooth scroll · Motion physics UI · Vanta ambient fog · Real SQLite company data (zero mock agents).</span>
          </div>
        </div>
      </div>

      {/* PERSON DETAIL & DIRECT ASSIGN MODAL */}
      <AnimatePresence>
        {selectedPerson && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            onClick={() => setSelectedPerson(null)}
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedPerson.person.name} profile`}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-[#d4af6a]/30 bg-[#0b101b] p-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[10px] font-mono-tech text-[#d4af6a] tracking-wider">{selectedPerson.person.code} · {selectedPerson.floorTitle.toUpperCase()}</div>
                  <h3 className="mt-1 font-display text-xl font-bold text-white">{selectedPerson.person.name}</h3>
                  <div className="text-xs text-slate-300 mt-0.5">{selectedPerson.person.designation} {selectedPerson.person.job_level ? `· ${selectedPerson.person.job_level}` : ''}</div>
                </div>
                <button onClick={() => setSelectedPerson(null)} aria-label="Close profile" className="rounded-lg p-1.5 text-slate-400 hover:text-white hover:bg-white/5">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5">
                  <div className="text-slate-500 text-[10px]">AI Model</div>
                  <div className="text-slate-200 mt-0.5 font-mono-tech text-[10px] truncate">{selectedPerson.person.provider_id || '—'} · {selectedPerson.person.model || '—'}</div>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5">
                  <div className="text-slate-500 text-[10px]">Status / Location</div>
                  <div className="text-emerald-200 mt-0.5 capitalize">{selectedPerson.person.status}{selectedPerson.person.zone ? ` · ${selectedPerson.person.zone}` : ''}</div>
                </div>
              </div>

              {selectedPerson.person.current_task && (
                <div className="mt-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] p-3">
                  <div className="text-[10px] font-mono-tech text-amber-200">CURRENT ASSIGNMENT #{selectedPerson.person.current_task.id}</div>
                  <div className="mt-1 text-xs text-white">{selectedPerson.person.current_task.title}</div>
                  <div className="mt-1 text-[10px] text-slate-400">Status: {selectedPerson.person.current_task.status.replace(/_/g, ' ')} · {selectedPerson.person.current_task.progress}%</div>
                </div>
              )}

              {selectedPerson.person.skills.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {selectedPerson.person.skills.map(s => (
                    <span key={s} className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-slate-300">{s}</span>
                  ))}
                </div>
              )}

              {selectedPerson.floorKey !== 'plaza' && selectedPerson.floorKey !== 'roof' && (
                <div className="mt-4 pt-3 border-t border-white/[0.08] space-y-2">
                  <label className="block text-[10px] font-mono-tech text-[#d4af6a]">DIRECT JOB ASSIGNMENT</label>
                  <div className="flex gap-2">
                    <input
                      value={personJobTitle}
                      onChange={e => setPersonJobTitle(e.target.value)}
                      placeholder={`Job title for ${selectedPerson.person.name.split(' ')[0]}`}
                      minLength={3}
                      maxLength={200}
                      className="flex-1 rounded-xl border border-white/10 bg-[#060910] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#d4af6a]/60"
                    />
                    <button
                      onClick={assignToPerson}
                      disabled={submitting || personJobTitle.trim().length < 3 || paused}
                      className="rounded-xl bg-[#d4af6a] px-3 py-2 text-xs font-bold text-black hover:bg-[#e6c783] disabled:opacity-40"
                    >
                      {submitting ? '…' : 'Assign'}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function floorsRefFind(floors: TowerFloor[], level: number): TowerFloor | undefined {
  return floors.find(f => f.level === level)
}
