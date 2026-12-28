import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import {
  Activity, AlertTriangle, Bot, Building, CheckCircle2, CirclePause, Cpu, DollarSign,
  Megaphone, MessageSquareText, Plus, Radio, Send, ShieldAlert, Sparkles, TrendingUp, Users, Zap,
} from 'lucide-react'
import { del, get, post } from '../api'
import { Button, DeptIcon, EmptyState, Field, fmtDate, inputCls, MetricCard, MiniBars, Modal, Panel, ProgressBar, RadialGauge, SectionTitle, StatusBadge } from '../components/ui'
import { AuroraBackdrop, EASE_OUT_EXPO, StaggerGrid, StaggerItem } from '../components/motion'
import { HQScene3D, type SceneSelection } from '../components/HQScene3D'
import { useGsapReveal } from '../hooks/useGsapReveal'
import type { Overview } from '../types'

export function Dashboard({ onNavigate, notify, refreshKey }: {
  onNavigate: (tab: string, id?: number) => void; notify: (m: string, k?: 'ok' | 'err') => void; refreshKey: number
}) {
  const [data, setData] = useState<Overview | null>(null)
  const [perf, setPerf] = useState<any>(null)
  const [scene, setScene] = useState<{ departments: any[]; rooms: any[]; employees: any[] }>({ departments: [], rooms: [], employees: [] })
  const [pauseOpen, setPauseOpen] = useState(false)
  const [annOpen, setAnnOpen] = useState(false)
  const [ann, setAnn] = useState({ title: '', body: '', pinned: false })
  const [instruction, setInstruction] = useState('')
  const [launching, setLaunching] = useState(false)
  const revealRef = useGsapReveal<HTMLDivElement>('.gsap-reveal', [!!data])

  const load = () => {
    get<Overview>('/dashboard/overview').then(setData).catch(() => {})
    get('/analytics/summary').then(setPerf).catch(() => {})
    Promise.all([
      get('/workplace/rooms').catch(() => []),
      get('/workplace/org').catch(() => null),
    ]).then(([rooms, org]) => {
      setScene(prev => ({
        departments: prev.departments,
        rooms: Array.isArray(rooms) ? rooms : [],
        employees: org?.employees || [],
      }))
    })
  }
  useEffect(load, [refreshKey])

  useEffect(() => {
    if (data?.departments?.length) {
      setScene(prev => ({ ...prev, departments: data.departments }))
    }
  }, [data])

  const onSceneSelect = (sel: SceneSelection) => {
    if (sel.kind === 'department' && sel.id) onNavigate('departments', sel.id)
    else if (sel.kind === 'room') onNavigate('workplace')
    else onNavigate('employees')
  }

  const togglePause = async () => {
    try {
      await post(data?.company.emergency_pause ? '/system/resume' : '/system/emergency-pause')
      notify(data?.company.emergency_pause ? 'Operations resumed' : 'EMERGENCY PAUSE activated')
      load()
    } catch (e: any) { notify(e.message, 'err') }
    setPauseOpen(false)
  }

  const createAnn = async () => {
    try {
      await post('/announcements', ann)
      setAnn({ title: '', body: '', pinned: false }); setAnnOpen(false); notify('Announcement published'); load()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const briefCOO = async () => {
    if (instruction.trim().length < 5) return
    setLaunching(true)
    try {
      await post('/workflows', { instruction: instruction.trim() })
      setInstruction(''); notify('COO received your instruction and is building the task plan'); load()
      onNavigate('orchestration')
    } catch (e: any) { notify(e.message, 'err') }
    finally { setLaunching(false) }
  }

  if (!data) {
    return (
      <div className="p-16 text-center space-y-3">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-400/10">
          <Radio className="w-5 h-5 text-cyan-300 animate-pulse" />
        </div>
        <div className="text-xs text-cyan-300 font-mono-tech tracking-[0.25em] animate-pulse">
          SYNCHRONISING COMMAND DATA...
        </div>
      </div>
    )
  }

  const c = data.company
  return (
    <div ref={revealRef} className="space-y-5">
      {/* HERO COMMAND DECK */}
      <Panel className="gsap-reveal rounded-2xl p-5 sm:p-7 overflow-hidden" glow beam spotlight>
        <AuroraBackdrop subtle />
        <div className="hud-scan absolute inset-x-0 top-0 h-20 pointer-events-none opacity-30" aria-hidden="true" />
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 relative items-center">
          <div className="xl:col-span-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-mono-tech tracking-[0.28em] text-[#d4af6a] uppercase">
              <Radio className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
              EXECUTIVE ENTERPRISE ORCHESTRATION — CEO AUTHORITY
            </div>
            <h1 className="text-2xl sm:text-4xl font-display font-semibold tracking-tight text-white mt-2.5">
              {c.name}{' '}
              <span className="text-gold-gradient font-normal">
                Command Center
              </span>
            </h1>
            <p className="text-xs sm:text-[13px] text-slate-400 mt-2.5 max-w-2xl leading-relaxed">
              {c.ai_ready
                ? `${c.configured_providers.length} provider(s) connected. ${data.employees.configured_models} of ${data.employees.total} AI employees have a configured model.`
                : 'No AI model provider configured yet. Company structure is ready; assign models before agents can perform AI work.'}
            </p>
            <div className="flex flex-wrap gap-2 mt-3.5">
              {c.emergency_pause && <StatusBadge status="paused" />}
              {c.demo_mode && (
                <span className="text-[10px] font-mono-tech px-2.5 py-0.5 rounded-md border border-violet-400/40 bg-violet-500/10 text-violet-200">
                  DEMO DATA ACTIVE
                </span>
              )}
              <span className={`inline-flex items-center gap-1.5 text-[10px] font-mono-tech px-2.5 py-0.5 rounded-md border ${
                c.ai_ready
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/40 bg-amber-500/10 text-amber-200'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${c.ai_ready ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                {c.ai_ready ? 'AI PROVIDERS ONLINE' : 'AI PROVIDERS OFFLINE'}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!c.ai_ready && (
              <Button variant="amber" onClick={() => onNavigate('providers')}>
                <Cpu className="w-4 h-4" />Configure Models
              </Button>
            )}
            <Button variant="amber" onClick={() => onNavigate('workplace')}>
              <Building className="w-4 h-4" />Company Workplace
            </Button>
            <Button variant="ghost" onClick={() => onNavigate('pa')}>
              <MessageSquareText className="w-4 h-4" />Ask PA
            </Button>
            <Button variant="primary" onClick={() => onNavigate('orchestration')}>
              <Sparkles className="w-4 h-4" />Brief COO
            </Button>
            <Button variant={c.emergency_pause ? 'emerald' : 'danger'} onClick={() => setPauseOpen(true)}>
              {c.emergency_pause ? <Zap className="w-4 h-4" /> : <CirclePause className="w-4 h-4" />}
              {c.emergency_pause ? 'Resume Operations' : 'Emergency Pause'}
            </Button>
          </div>
        </div>

          {/* Quick COO instruction */}
          <div className="mt-6 pt-4 border-t border-white/[0.08] flex flex-col sm:flex-row gap-2.5 relative">
            <input
              className={`${inputCls} flex-1 py-2.5`}
              placeholder='CEO → COO: "Research the Indian EV market and prepare a business report..."'
              value={instruction}
              onChange={e => setInstruction(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && briefCOO()}
            />
            <Button variant="primary" onClick={briefCOO} disabled={launching} className="py-2.5 px-5">
              <Send className="w-3.5 h-3.5" />{launching ? 'Planning...' : 'Dispatch to COO'}
            </Button>
          </div>
          </div>

          {/* LIVE 3D HOLOGRAPHIC COMPANY HQ */}
          <div className="xl:col-span-2">
            <HQScene3D
              departments={scene.departments}
              rooms={scene.rooms}
              employees={scene.employees}
              onSelect={onSceneSelect}
              compact
            />
            <div className="text-[9px] font-mono-tech tracking-[0.18em] text-slate-500 mt-2 text-center">
              CLICK A DEPARTMENT, ROOM OR AGENT NODE TO OPEN ITS VIEW
            </div>
          </div>
        </div>
      </Panel>

      {/* KPI ROW */}
      <StaggerGrid className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <StaggerItem>
          <MetricCard label="AI Employees" value={data.employees.total} sub={`${data.employees.configured_models} model-configured`} icon={Bot} onClick={() => onNavigate('employees')} />
        </StaggerItem>
        <StaggerItem>
          <MetricCard label="Active Agents" value={data.employees.active} sub={`${data.employees.paused} paused`} icon={Users} accent="emerald" onClick={() => onNavigate('employees')} />
        </StaggerItem>
        <StaggerItem>
          <MetricCard label="Pending Approvals" value={data.approvals.pending} sub="CEO decision required" icon={ShieldAlert} accent="amber" onClick={() => onNavigate('approvals')} />
        </StaggerItem>
        <StaggerItem>
          <MetricCard label="Completed Tasks" value={data.tasks.completed} sub={`${data.tasks.failed} failed · ${data.tasks.in_progress} running`} icon={CheckCircle2} accent="cyan" onClick={() => onNavigate('tasks')} />
        </StaggerItem>
        <StaggerItem>
          <MetricCard label="Net Position" value={data.finance.net} sub={`Rev ${data.finance.revenue.toLocaleString()} / Exp ${data.finance.expenses.toLocaleString()}`} icon={DollarSign} accent="emerald" onClick={() => onNavigate('finance')} />
        </StaggerItem>
        <StaggerItem>
          <MetricCard label="Tokens Used" value={data.usage.tokens} sub={`${data.usage.calls} real model calls`} icon={Cpu} accent="violet" onClick={() => onNavigate('analytics')} />
        </StaggerItem>
      </StaggerGrid>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Department performance */}
        <Panel className="xl:col-span-2 rounded-xl p-5">
          <SectionTitle title="Department Performance" subtitle="Click a department to open its command view" icon={TrendingUp}
            right={<Button size="sm" onClick={() => onNavigate('departments')}>All Departments</Button>} />
          <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 gap-3" delay={0.1}>
            {data.departments.map(d => (
              <StaggerItem key={d.id}>
                <Panel
                  spotlight
                  onClick={() => onNavigate('departments', d.id)}
                  className="text-left rounded-xl p-3.5 border-white/10 hover:border-cyan-400/45 transition-colors h-full"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 rounded-lg border shrink-0" style={{ color: d.accent, borderColor: `${d.accent}44`, background: `${d.accent}14` }}>
                        <DeptIcon name={d.icon} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">{d.name}</div>
                        <div className="text-[10px] font-mono-tech text-slate-500">{d.code} · {d.employees_active}/{d.employees_total} agents</div>
                      </div>
                    </div>
                    <span className="text-xs font-mono-tech font-bold shrink-0" style={{ color: d.accent }}>{d.performance}%</span>
                  </div>
                  <div className="mt-3"><ProgressBar value={d.performance || 0} /></div>
                  <div className="flex gap-3 mt-2 text-[10px] text-slate-500 font-mono-tech">
                    <span>{d.tasks_total} tasks</span><span>{d.tasks_completed} done</span><span>{d.tasks_in_progress} active</span>
                  </div>
                </Panel>
              </StaggerItem>
            ))}
          </StaggerGrid>
        </Panel>

        {/* Task progress + analytics */}
        <div className="space-y-4">
          <Panel className="rounded-xl p-5" spotlight>
            <SectionTitle title="Task Progress" subtitle="Live execution telemetry" icon={Activity} />
            <div className="flex items-center gap-5">
              <RadialGauge value={data.tasks.completion_rate} label="COMPLETION" />
              <div className="flex-1 space-y-2.5">
                <div className="flex justify-between text-xs"><span className="text-slate-400">Pending / Assigned</span><span className="font-mono-tech text-slate-200">{data.tasks.pending}</span></div>
                <div className="flex justify-between text-xs"><span className="text-slate-400">In Progress</span><span className="font-mono-tech text-cyan-300">{data.tasks.in_progress}</span></div>
                <div className="flex justify-between text-xs"><span className="text-slate-400">Awaiting CEO</span><span className="font-mono-tech text-amber-300">{data.tasks.waiting_for_approval}</span></div>
                <div className="flex justify-between text-xs"><span className="text-slate-400">Completed</span><span className="font-mono-tech text-emerald-300">{data.tasks.completed}</span></div>
                <div className="flex justify-between text-xs"><span className="text-slate-400">Failed</span><span className="font-mono-tech text-rose-300">{data.tasks.failed}</span></div>
              </div>
            </div>
          </Panel>

          <Panel className="rounded-xl p-5" spotlight>
            <SectionTitle title="Agent Performance" subtitle="Runs by employee (real executions)" icon={Cpu} />
            {perf?.employees?.some((e: any) => e.runs > 0)
              ? <MiniBars data={perf.employees.filter((e: any) => e.runs > 0).slice(0, 6).map((e: any) => ({
                  label: e.name, value: e.runs, color: e.success_rate === 100 ? 'bg-gradient-to-r from-emerald-500 to-teal-300' : 'bg-gradient-to-r from-cyan-500 to-sky-300',
                }))} />
              : <EmptyState title="No executions yet" detail="Agent performance appears here after real model-backed tasks run." />}
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Announcements */}
        <Panel className="rounded-xl p-5">
          <SectionTitle title="CEO Announcements" subtitle="Directives broadcast to all departments" icon={Megaphone}
            right={<Button size="sm" variant="primary" onClick={() => setAnnOpen(true)}><Plus className="w-3.5 h-3.5" />New</Button>} />
          {data.announcements.length === 0
            ? <EmptyState title="No announcements" detail="Publish a directive to align all AI departments." />
            : <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {data.announcements.map(a => (
                  <div key={a.id} className="rounded-xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.04] transition-colors p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {a.pinned === 1 && <span className="text-[9px] font-mono-tech px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-400/30">PINNED</span>}
                        <span className="text-xs font-semibold text-slate-100">{a.title}</span>
                      </div>
                      <button title="Delete" aria-label="Delete announcement" onClick={async () => { await del(`/announcements/${a.id}`); notify('Announcement removed'); load() }}
                        className="text-slate-600 hover:text-rose-400 text-xs transition-colors">✕</button>
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5 whitespace-pre-wrap leading-relaxed">{a.body}</p>
                    <div className="text-[10px] font-mono-tech text-slate-600 mt-2">{fmtDate(a.created_at)} · {a.created_by}</div>
                  </div>
                ))}
              </div>}
        </Panel>

        {/* Live activity */}
        <Panel className="rounded-xl p-5">
          <SectionTitle title="Company Activity Timeline" subtitle="Real-time event stream" icon={Radio}
            right={<Button size="sm" onClick={() => onNavigate('analytics')}>Full Feed</Button>} />
          {data.activity.length === 0 ? <EmptyState title="Quiet" detail="Company events will stream here." />
            : <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {data.activity.slice(0, 18).map((a, idx) => {
                  const color = a.severity === 'critical' || a.severity === 'error' ? 'border-rose-500/50 bg-rose-500/[0.05]'
                    : a.severity === 'warn' ? 'border-amber-400/40 bg-amber-500/[0.05]'
                    : a.severity === 'success' ? 'border-emerald-400/35 bg-emerald-500/[0.04]' : 'border-cyan-400/25 bg-cyan-500/[0.025]'
                  return (
                    <motion.div
                      key={a.id}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.25, delay: Math.min(idx * 0.025, 0.35), ease: EASE_OUT_EXPO }}
                      className={`rounded-lg border-l-2 px-3 py-2 transition-colors hover:bg-white/[0.04] ${color}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-200 truncate">{a.title}</span>
                        <span className="text-[10px] font-mono-tech text-slate-500 shrink-0">{fmtDate(a.created_at).slice(11, 19)}</span>
                      </div>
                      <div className="text-[10px] font-mono-tech text-slate-500 mt-0.5">{a.event_type} · {a.actor}</div>
                    </motion.div>
                  )
                })}
              </div>}
        </Panel>
      </div>

      {/* Demo controls */}
      <Panel className="rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <div className="text-xs font-semibold text-slate-200">Development / Demo Mode</div>
            <div className="text-[11px] text-slate-500">Optional synthetic dataset, clearly labelled DEMO DATA. Never calls an AI model. Revenue/expenses are otherwise manual or connected only.</div>
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          {c.demo_mode
            ? <Button size="sm" variant="danger" onClick={async () => { await post('/demo/purge'); notify('Demo data purged'); load() }}>Purge Demo Data</Button>
            : <Button size="sm" onClick={async () => { await post('/demo/load'); notify('Labelled demo dataset loaded'); load() }}>Load Demo Data</Button>}
        </div>
      </Panel>

      <Modal open={pauseOpen} onClose={() => setPauseOpen(false)} title="Emergency Pause Control">
        <p className="text-sm text-slate-300 leading-relaxed">
          {c.emergency_pause
            ? 'Resume all AI task execution and background workers?'
            : 'This immediately halts all AI task execution across every department. No agent can start new work while paused. You retain full authority to resume at any time.'}
        </p>
        <div className="flex justify-end gap-2 mt-6">
          <Button onClick={() => setPauseOpen(false)}>Cancel</Button>
          <Button variant={c.emergency_pause ? 'emerald' : 'danger'} onClick={togglePause}>
            {c.emergency_pause ? 'Resume Operations' : 'ACTIVATE EMERGENCY PAUSE'}
          </Button>
        </div>
      </Modal>

      <Modal open={annOpen} onClose={() => setAnnOpen(false)} title="Issue CEO Announcement">
        <div className="space-y-4">
          <Field label="Title"><input className={inputCls} value={ann.title} onChange={e => setAnn({ ...ann, title: e.target.value })} /></Field>
          <Field label="Directive"><textarea rows={4} className={inputCls} value={ann.body} onChange={e => setAnn({ ...ann, body: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={ann.pinned} onChange={e => setAnn({ ...ann, pinned: e.target.checked })} /> Pin to top
          </label>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setAnnOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={createAnn}>Publish Directive</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
