import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Boxes, Briefcase, CheckCircle2, GraduationCap, Play, Plus, RefreshCw, Square, UserPlus, Users,
} from 'lucide-react'
import { get, post } from '../api'
import { Button, Field, inputCls, Panel, SectionTitle, selectCls } from '../components/ui'
import {
  Workplace2Scene, type CameraPreset, type FloorAgentView, type FloorMentorView,
  type FloorTrainingView, type FloorZone,
} from '../components/Workplace2Scene'

interface FloorState {
  company: string
  running: boolean
  zones: { id: FloorZone; name: string; purpose: string }[]
  roster: FloorAgentView[]
  available_employees: { id: number; employee_id: string; name: string; designation: string; status: string; department_code?: string }[]
  seniors: FloorMentorView[]
  jobs: { id: number; title: string; status: string; priority: string; employee_name: string; employee_code: string }[]
  training_sessions: FloorTrainingView[]
  departments: { id: number; code: string; name: string }[]
  stats: { on_floor: number; interns: number; agents: number; trained: number; open_jobs: number; sessions: number }
  note: string
}

type PanelTab = 'assign' | 'training' | 'onboard' | 'roster'

const ZONE_TO_TAB: Record<FloorZone, PanelTab> = {
  gate: 'onboard', training: 'training', intern_desk: 'assign', workstation: 'assign',
}

export function Workplace2({ refreshKey, notify, onRefresh }: {
  refreshKey: number
  notify: (m: string, k?: 'ok' | 'err') => void
  onRefresh?: () => void
}) {
  const [state, setState] = useState<FloorState | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<PanelTab>('assign')
  const [tourSeq, setTourSeq] = useState(0)
  const [preset, setPreset] = useState<{ id: CameraPreset; seq: number }>({ id: 'overview', seq: 0 })

  const [assignEmp, setAssignEmp] = useState<number>(0)
  const [assignTitle, setAssignTitle] = useState('')
  const [assignDesc, setAssignDesc] = useState('')
  const [assignPriority, setAssignPriority] = useState('medium')
  const [busy, setBusy] = useState(false)

  const [mentorId, setMentorId] = useState<number>(0)
  const [traineeIds, setTraineeIds] = useState<number[]>([])
  const [topic, setTopic] = useState('')
  const [agenda, setAgenda] = useState('')

  const [onboardMode, setOnboardMode] = useState<'new' | 'existing'>('new')
  const [newName, setNewName] = useState('')
  const [newDesignation, setNewDesignation] = useState('Junior Frontend Intern')
  const [newDept, setNewDept] = useState<number>(0)
  const [newRole, setNewRole] = useState<'intern' | 'agent'>('intern')
  const [existingEmp, setExistingEmp] = useState<number>(0)

  const load = useCallback(() => {
    setLoading(true)
    get<FloorState>('/workplace2/state')
      .then(s => {
        setState(s)
        setAssignEmp(prev => prev || s.roster[0]?.employee_id || 0)
        setMentorId(prev => prev || s.seniors[0]?.id || 0)
        setNewDept(prev => prev || s.departments.find(d => d.code === 'ITD')?.id || s.departments[0]?.id || 0)
        setExistingEmp(prev => prev || s.available_employees[0]?.id || 0)
      })
      .catch(e => notify(e.message, 'err'))
      .finally(() => setLoading(false))
  }, [notify])

  useEffect(load, [refreshKey, load])

  const activeTraining = useMemo(() =>
    state?.training_sessions.find(s => s.status === 'in_progress') || null, [state])

  const startFloor = async (running: boolean) => {
    setBusy(true)
    try {
      await post('/workplace2/start', { running })
      if (running) setTourSeq(n => n + 1)
      notify(running ? '3D Workplace started — cinematic fly-in engaged' : '3D Workplace paused', 'ok')
      load(); onRefresh?.()
    } catch (e: any) { notify(e.message, 'err') } finally { setBusy(false) }
  }

  const assignJob = async () => {
    if (!assignEmp || assignTitle.trim().length < 3) {
      notify('Select a floor agent and enter a job title (min 3 characters).', 'err'); return
    }
    setBusy(true)
    try {
      const t = await post<any>('/workplace2/assign', {
        employee_id: assignEmp, title: assignTitle.trim(), description: assignDesc.trim(),
        priority: assignPriority,
      })
      notify(`Job #${t.id} assigned to ${t.employee_name || 'agent'}`, 'ok')
      setAssignTitle(''); setAssignDesc('')
      load(); onRefresh?.()
    } catch (e: any) { notify(e.message, 'err') } finally { setBusy(false) }
  }

  const startTraining = async () => {
    if (!mentorId || !traineeIds.length || topic.trim().length < 3) {
      notify('Select a senior mentor, at least one trainee, and a topic.', 'err'); return
    }
    setBusy(true)
    try {
      await post('/workplace2/training', {
        mentor_employee_id: mentorId, attendee_ids: traineeIds,
        topic: topic.trim(), agenda: agenda.trim(), duration_min: 45,
      })
      notify('Senior-led training session started in the 3D training room', 'ok')
      setTopic(''); setAgenda(''); setTraineeIds([])
      load(); onRefresh?.()
    } catch (e: any) { notify(e.message, 'err') } finally { setBusy(false) }
  }

  const completeTraining = async (id: number) => {
    setBusy(true)
    try {
      await post(`/workplace2/training/${id}/complete`, {})
      notify(`Training session #${id} completed — trainees marked trained`, 'ok')
      load(); onRefresh?.()
    } catch (e: any) { notify(e.message, 'err') } finally { setBusy(false) }
  }

  const onboard = async () => {
    setBusy(true)
    try {
      const body = onboardMode === 'new'
        ? { name: newName.trim(), designation: newDesignation.trim(), department_id: newDept, role: newRole }
        : { employee_id: existingEmp, role: newRole }
      if (onboardMode === 'new' && (newName.trim().length < 2 || newDesignation.trim().length < 2)) {
        notify('Enter a name and designation for the new agent.', 'err'); setBusy(false); return
      }
      const res = await post<any>('/workplace2/onboard', body)
      notify(`${res.hired ? 'Hired and admitted' : 'Admitted'} ${res.name} (${res.employee_code}) to the 3D floor`, 'ok')
      setNewName('')
      setTourSeq(n => n + 1)
      load(); onRefresh?.()
    } catch (e: any) { notify(e.message, 'err') } finally { setBusy(false) }
  }

  const selectPreset = (id: CameraPreset) => setPreset(p => ({ id, seq: p.seq + 1 }))

  const tabs: { id: PanelTab; label: string; icon: any; hint: string }[] = [
    { id: 'assign', label: 'Assign Intern Jobs', icon: Briefcase, hint: 'TASKS' },
    { id: 'training', label: 'Senior Training Room', icon: GraduationCap, hint: 'TRAIN' },
    { id: 'onboard', label: 'Allow New Agents', icon: UserPlus, hint: 'ADMIT' },
    { id: 'roster', label: 'Floor Roster & Activity', icon: Users, hint: 'LIVE' },
  ]

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Workplace 2 · Fully 3D Training Floor"
        subtitle="Cinematic 3D campus with intern workstations, senior training pod, onboarding gate and real CEO job assignments"
        icon={Boxes}
        right={
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={load} disabled={loading}><RefreshCw className="w-3.5 h-3.5" />Refresh</Button>
            {state?.running ? (
              <Button size="sm" variant="ghost" onClick={() => startFloor(false)} disabled={busy}>
                <Square className="w-3.5 h-3.5" />Pause Floor
              </Button>
            ) : null}
            <button
              type="button"
              onClick={() => startFloor(true)}
              disabled={busy || state?.running}
              className="flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold tracking-wider uppercase border border-[#d4af6a]/60 bg-gradient-to-r from-[#d4af6a]/25 to-[#d4af6a]/10 text-[#f6e8c8] shadow-[0_0_24px_rgba(212,175,106,0.2)] hover:from-[#d4af6a]/35 disabled:opacity-60 disabled:cursor-default transition-all">
              <Play className="w-3.5 h-3.5" />
              {state?.running ? 'Floor Live' : 'Start 3D Workplace'}
            </button>
          </div>
        }
      />

      {/* 3D VIEWPORT */}
      <Workplace2Scene
        agents={state?.roster || []}
        mentor={state?.seniors.find(s => s.employee_id === 'AIC-0019') || state?.seniors[0] || null}
        running={!!state?.running}
        tourSeq={tourSeq}
        preset={preset}
        activeTraining={activeTraining}
        onZoneSelect={z => setTab(ZONE_TO_TAB[z])}
        onAgentSelect={a => { setAssignEmp(a.employee_id); setTab('assign') }}
      />

      {/* CAMERA CONTROLS + LIVE TELEMETRY */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[9px] font-mono-tech uppercase tracking-widest text-slate-500 mr-1">CAMERA</span>
          {(['overview', 'training', 'interns', 'gate'] as CameraPreset[]).map(p => (
            <button key={p} type="button" onClick={() => selectPreset(p)}
              className={`text-[9px] font-mono-tech uppercase px-2.5 py-1 rounded border transition-colors ${
                preset.id === p ? 'border-[#d4af6a]/60 text-[#f6e8c8] bg-[#d4af6a]/10' : 'border-white/10 text-slate-400 hover:text-white'
              }`}>{p}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono-tech text-slate-400">
          <span>ON FLOOR <b className="text-[#f3e2bf]">{state?.stats.on_floor ?? 0}</b></span>
          <span>INTERNS <b className="text-[#bfe9f8]">{state?.stats.interns ?? 0}</b></span>
          <span>TRAINED <b className="text-[#b7e4cf]">{state?.stats.trained ?? 0}</b></span>
          <span>OPEN JOBS <b className="text-[#edd9b0]">{state?.stats.open_jobs ?? 0}</b></span>
          <span>SESSIONS <b className="text-[#f3e2bf]">{state?.stats.sessions ?? 0}</b></span>
        </div>
      </div>

      {/* ACTION PANELS */}
      <div className="flex flex-wrap gap-2">
        {tabs.map(t => {
          const Icon = t.icon
          return <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs border transition-colors ${
              tab === t.id ? 'border-[#d4af6a]/50 bg-[#d4af6a]/10 text-[#f6e8c8]'
                : 'border-white/10 bg-black/25 text-slate-400 hover:text-slate-100'
            }`}>
            <Icon className="w-3.5 h-3.5" />{t.label}
            <span className="text-[8px] font-mono-tech opacity-60">{t.hint}</span>
          </button>
        })}
      </div>

      {tab === 'assign' && <Panel className="rounded-xl p-4 space-y-4">
        <div>
          <div className="text-xs font-semibold text-[#f3e2bf]">Assign a real job to an intern or agent on the 3D floor</div>
          <p className="text-[10px] text-slate-400 mt-0.5">Creates a real AI task in the company queue and assigns it to the selected floor member. Click an avatar in the 3D scene to select them.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Floor Member">
            <select className={selectCls} value={assignEmp} onChange={e => setAssignEmp(Number(e.target.value))}>
              {!state?.roster.length && <option value={0}>No agents on floor — admit one first</option>}
              {(state?.roster || []).map(a => <option key={a.employee_id} value={a.employee_id}>
                {a.name} · {a.designation} ({a.role.toUpperCase()}, {a.open_tasks} open)
              </option>)}
            </select>
          </Field>
          <Field label="Priority">
            <select className={selectCls} value={assignPriority} onChange={e => setAssignPriority(e.target.value)}>
              {['low', 'medium', 'high', 'critical'].map(p => <option key={p} value={p}>{p.toUpperCase()}</option>)}
            </select>
          </Field>
          <Field label="Job Title">
            <input className={inputCls} placeholder="e.g. Build a responsive pricing section" value={assignTitle}
              onChange={e => setAssignTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field label="Description / Instructions">
            <input className={inputCls} placeholder="Scope, acceptance criteria, references" value={assignDesc}
              onChange={e => setAssignDesc(e.target.value)} maxLength={4000} />
          </Field>
        </div>
        <Button onClick={assignJob} disabled={busy || !state?.roster.length}>
          <Briefcase className="w-3.5 h-3.5" />Assign Job on 3D Floor
        </Button>
      </Panel>}

      {tab === 'training' && <div className="space-y-4">
        {activeTraining && <Panel className="rounded-xl p-4 border-[#5cc6e8]/35 bg-[#0c1d26]/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono-tech uppercase tracking-widest text-[#8ce0f7]">LIVE IN TRAINING ROOM</div>
              <div className="text-sm font-semibold text-white mt-1">{activeTraining.topic}</div>
              <div className="text-[10px] text-slate-400">Mentor: {activeTraining.mentor?.name || 'Senior'} · {activeTraining.attendee_ids.length} trainee(s)</div>
            </div>
            <Button size="sm" onClick={() => completeTraining(activeTraining.id)} disabled={busy}>
              <CheckCircle2 className="w-3.5 h-3.5" />Complete & Certify
            </Button>
          </div>
        </Panel>}
        <Panel className="rounded-xl p-4 space-y-4">
          <div>
            <div className="text-xs font-semibold text-[#f3e2bf]">Senior-led training in the small 3D training pod</div>
            <p className="text-[10px] text-slate-400 mt-0.5">Creates a real meeting and training session; trainees animate around the holo-table and are moved to the intern desk bay upon completion.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Senior Mentor">
              <select className={selectCls} value={mentorId} onChange={e => setMentorId(Number(e.target.value))}>
                {(state?.seniors || []).map(s => <option key={s.id} value={s.id}>{s.name} · {s.designation}</option>)}
              </select>
            </Field>
            <Field label="Training Topic">
              <input className={inputCls} placeholder="e.g. Code review & delivery standards" value={topic}
                onChange={e => setTopic(e.target.value)} maxLength={160} />
            </Field>
            <Field label="Agenda">
              <input className={inputCls} placeholder="What the senior will cover" value={agenda}
                onChange={e => setAgenda(e.target.value)} maxLength={4000} />
            </Field>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-slate-500 font-mono-tech mb-2">Trainees on Floor ({traineeIds.length} selected)</div>
            <div className="flex flex-wrap gap-2">
              {(state?.roster || []).map(a => {
                const on = traineeIds.includes(a.employee_id)
                return <button key={a.employee_id} type="button"
                  onClick={() => setTraineeIds(ids => on ? ids.filter(i => i !== a.employee_id) : [...ids, a.employee_id])}
                  className={`text-[10px] px-2.5 py-1.5 rounded border transition-colors ${
                    on ? 'border-[#5cc6e8]/60 bg-[#5cc6e8]/15 text-[#d8f5ff]' : 'border-white/10 bg-black/25 text-slate-400 hover:text-white'
                  }`}>
                  {on ? '✓ ' : '+ '}{a.name} <span className="opacity-60">({a.role})</span>
                </button>
              })}
              {!state?.roster.length && <span className="text-[10px] text-slate-500">Admit agents first to train them.</span>}
            </div>
          </div>
          <Button onClick={startTraining} disabled={busy || !state?.roster.length}>
            <GraduationCap className="w-3.5 h-3.5" />Start Senior Training
          </Button>
        </Panel>
      </div>}

      {tab === 'onboard' && <Panel className="rounded-xl p-4 space-y-4">
        <div>
          <div className="text-xs font-semibold text-[#f3e2bf]">Allow new agents into Workplace 2</div>
          <p className="text-[10px] text-slate-400 mt-0.5">Hire a brand-new intern/agent with real DB credentials and no sensitive permissions, or admit an existing employee. New arrivals walk through the 3D onboarding gate.</p>
        </div>
        <div className="flex gap-2">
          {(['new', 'existing'] as const).map(m => <button key={m} type="button" onClick={() => setOnboardMode(m)}
            className={`text-[10px] font-mono-tech uppercase px-3 py-1.5 rounded border ${
              onboardMode === m ? 'border-[#d4af6a]/60 text-[#f6e8c8] bg-[#d4af6a]/10' : 'border-white/10 text-slate-400'
            }`}>{m === 'new' ? 'Hire & Admit New' : 'Admit Existing'}</button>)}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Floor Role">
            <select className={selectCls} value={newRole} onChange={e => setNewRole(e.target.value as 'intern' | 'agent')}>
              <option value="intern">Intern (training room → desk bay)</option>
              <option value="agent">Agent (workstation)</option>
            </select>
          </Field>
          {onboardMode === 'new' ? <>
            <Field label="Name">
              <input className={inputCls} placeholder="e.g. Intern Nova" value={newName} onChange={e => setNewName(e.target.value)} />
            </Field>
            <Field label="Designation">
              <input className={inputCls} placeholder="e.g. Junior Frontend Intern" value={newDesignation} onChange={e => setNewDesignation(e.target.value)} />
            </Field>
            <Field label="Department">
              <select className={selectCls} value={newDept} onChange={e => setNewDept(Number(e.target.value))}>
                {(state?.departments || []).map(d => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}
              </select>
            </Field>
          </> : <Field label="Existing Employee">
            <select className={selectCls} value={existingEmp} onChange={e => setExistingEmp(Number(e.target.value))}>
              {!state?.available_employees.length && <option value={0}>All active employees are already on the floor</option>}
              {(state?.available_employees || []).map(e => <option key={e.id} value={e.id}>
                {e.name} · {e.designation} ({e.employee_id})
              </option>)}
            </select>
          </Field>}
        </div>
        <Button onClick={onboard} disabled={busy || (onboardMode === 'existing' && !existingEmp)}>
          <Plus className="w-3.5 h-3.5" />Admit to 3D Floor
        </Button>
      </Panel>}

      {tab === 'roster' && <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="rounded-xl p-4 space-y-3">
          <div className="text-[10px] uppercase tracking-widest text-[#d4af6a] font-bold">Floor Roster</div>
          {(state?.roster || []).length ? state!.roster.map(a => (
            <div key={a.employee_id} className="rounded border border-white/5 bg-black/20 p-3 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">{a.name} <span className="text-slate-500 font-mono-tech text-[9px]">{a.code}</span></span>
                <span className={`text-[9px] font-mono-tech uppercase px-2 py-0.5 rounded border ${
                  a.role === 'senior' ? 'border-[#d4af6a]/40 text-[#f3e2bf]' : a.role === 'intern' ? 'border-[#5cc6e8]/40 text-[#bfe9f8]' : 'border-[#5cb891]/40 text-[#b7e4cf]'
                }`}>{a.role} · {a.trained ? 'TRAINED' : 'IN TRAINING'}</span>
              </div>
              <div className="text-slate-400 text-[10px] mt-0.5">{a.designation} · {a.zone.replace('_', ' ')}</div>
              <div className="text-[10px] text-slate-300 mt-1">{a.current_task ? `Working: ${a.current_task.title} (${a.current_task.status})` : 'No active job assigned'}</div>
            </div>
          )) : <div className="text-[11px] text-slate-500">No agents on the floor yet. Use “Allow New Agents” to admit or hire interns.</div>}
        </Panel>
        <Panel className="rounded-xl p-4 space-y-3">
          <div className="text-[10px] uppercase tracking-widest text-[#d4af6a] font-bold">Floor Jobs & Training Sessions</div>
          <div className="space-y-1.5">
            {(state?.jobs || []).slice(0, 12).map(j => (
              <div key={j.id} className="rounded border border-white/5 bg-black/20 px-2.5 py-2 text-[10px] text-slate-300 truncate">
                <span className="font-mono-tech text-[#d4af6a]">#{j.id}</span> {j.title} · <span className="text-slate-400">{j.employee_name}</span> · <span className="text-[#b7e4cf]">{j.status}</span>
              </div>
            ))}
            {!state?.jobs.length && <div className="text-[11px] text-slate-500">No floor jobs yet.</div>}
          </div>
          <div className="text-[10px] uppercase tracking-widest text-[#5cc6e8] font-bold pt-2">Training History</div>
          <div className="space-y-1.5">
            {(state?.training_sessions || []).map(s => (
              <div key={s.id} className="rounded border border-white/5 bg-black/20 px-2.5 py-2 text-[10px] text-slate-300">
                <span className="text-[#bfe9f8]">{s.topic}</span> · {s.mentor?.name || 'Senior'} · {s.status} · {s.attendee_ids.length} trainee(s)
              </div>
            ))}
            {!state?.training_sessions.length && <div className="text-[11px] text-slate-500">No training sessions yet.</div>}
          </div>
        </Panel>
      </div>}

      {state?.note && <p className="text-[10px] text-slate-500 leading-relaxed">{state.note}</p>}
    </div>
  )
}
