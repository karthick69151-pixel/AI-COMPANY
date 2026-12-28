import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle, BadgeCheck, Bot, Building, CalendarDays, CheckCircle2, ClipboardList,
  Clock, Crown, DoorOpen, FileText, KeyRound, LogIn, LogOut, MapPin, Megaphone,
  MessageSquareText, Plus, RefreshCw, Send, ShieldAlert, ShieldCheck, UsersRound,
} from 'lucide-react'
import { del, get, patch, post } from '../api'
import { HQScene3D, type SceneSelection } from '../components/HQScene3D'
import {
  Button, EmptyState, Field, fmtDate, inputCls, MetricCard, Modal, Panel,
  SectionTitle, StatusBadge, selectCls,
} from '../components/ui'

type Section = 'hq' | 'pa' | 'org' | 'hall' | 'security'

const SECTIONS: { id: Section; label: string; icon: any; code: string }[] = [
  { id: 'hq', label: 'HQ Overview', icon: Building, code: 'HQ' },
  { id: 'pa', label: 'PA Desk', icon: MessageSquareText, code: 'PA' },
  { id: 'org', label: 'Org & Managers', icon: UsersRound, code: 'ORG' },
  { id: 'hall', label: 'Meeting Hall', icon: CalendarDays, code: 'HALL' },
  { id: 'security', label: 'Security Desk', icon: ShieldCheck, code: 'SEC' },
]

const PA_PROMPTS = [
  'Give me an executive briefing on company status and pending CEO approvals.',
  'Which meeting rooms are available and what meetings are upcoming?',
  'Summarize open security incidents and access activity today.',
  'Prepare a short CEO agenda for this week based on active tasks.',
]

function localInputDt(offsetHours = 24) {
  const d = new Date(Date.now() + offsetHours * 3600 * 1000)
  d.setMinutes(0, 0, 0)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function Workplace({ initialSection = 'hq', refreshKey, notify, onRefresh }: {
  initialSection?: Section
  refreshKey: number
  notify: (m: string, k?: 'ok' | 'err') => void
  onRefresh?: () => void
}) {
  const [section, setSection] = useState<Section>(initialSection)
  const [loading, setLoading] = useState(true)
  const [ov, setOv] = useState<any>(null)
  const [org, setOrg] = useState<any>(null)
  const [rooms, setRooms] = useState<any[]>([])
  const [bookings, setBookings] = useState<any[]>([])
  const [meetings, setMeetings] = useState<any[]>([])
  const [access, setAccess] = useState<any[]>([])
  const [incidents, setIncidents] = useState<any[]>([])
  const [announcements, setAnnouncements] = useState<any[]>([])

  // Modals & forms
  const [annOpen, setAnnOpen] = useState(false)
  const [annForm, setAnnForm] = useState({ title: '', body: '', pinned: false })
  const [bookingOpen, setBookingOpen] = useState(false)
  const [bookingForm, setBookingForm] = useState({ room_id: 0, title: '', start_at: localInputDt(24), end_at: localInputDt(25) })
  const [meetingOpen, setMeetingOpen] = useState(false)
  const [meetingForm, setMeetingForm] = useState({ title: '', room_id: 0, host_employee_id: '', scheduled_at: localInputDt(24), duration_min: 60, agenda: '', attendee_ids: [] as number[] })
  const [concludeId, setConcludeId] = useState<number | null>(null)
  const [concludeForm, setConcludeForm] = useState({ minutes: '', decisions: '', action_items: '' })
  const [incidentOpen, setIncidentOpen] = useState(false)
  const [incidentForm, setIncidentForm] = useState({ title: '', description: '', severity: 'medium' })
  const [checkIn, setCheckIn] = useState({ person_type: 'visitor', person_name: '', badge_no: '', employee_id: '', host_employee_id: '', gate: 'Main Reception', purpose: '' })
  const [checkOutId, setCheckOutId] = useState('')
  const [paMsg, setPaMsg] = useState('')
  const [paCreateTask, setPaCreateTask] = useState(false)
  const [paResult, setPaResult] = useState<any>(null)
  const [paBusy, setPaBusy] = useState(false)
  const [orgSearch, setOrgSearch] = useState('')
  const [orgDept, setOrgDept] = useState('')

  useEffect(() => { setSection(initialSection) }, [initialSection])

  const load = useCallback(() => {
    Promise.all([
      get('/workplace/overview'), get('/workplace/org'), get('/workplace/rooms'),
      get('/workplace/bookings'), get('/workplace/meetings'), get('/workplace/access'),
      get('/workplace/incidents'), get('/workplace/announcements'),
    ]).then(([o, og, rm, bk, mt, ac, inc, an]) => {
      setOv(o); setOrg(og); setRooms(rm); setBookings(bk); setMeetings(mt)
      setAccess(ac); setIncidents(inc); setAnnouncements(an)
      setBookingForm(f => ({ ...f, room_id: f.room_id || rm[0]?.id || 0 }))
      setMeetingForm(f => ({ ...f, room_id: f.room_id || rm[0]?.id || 0 }))
    }).catch((e: any) => notify(e.message, 'err')).finally(() => setLoading(false))
  }, [notify])

  useEffect(load, [refreshKey, load])

  const act = async (fn: () => Promise<any>, ok: string) => {
    try { const r = await fn(); notify(ok); load(); onRefresh?.(); return r }
    catch (e: any) { notify(e.message, 'err'); return null }
  }

  const askPA = async (text?: string) => {
    const message = (text ?? paMsg).trim()
    if (message.length < 3) return
    setPaBusy(true); setPaResult(null)
    try {
      const res = await post('/workplace/pa/ask', { message, create_task: paCreateTask })
      setPaResult(res); setPaMsg('')
      notify(`PA Evelyn replied via ${res.provider}`)
      load(); onRefresh?.()
    } catch (e: any) { notify(e.message, 'err') }
    finally { setPaBusy(false) }
  }

  if (loading || !ov || !org) {
    return <div className="p-16 text-center text-xs font-mono-tech tracking-[0.25em] text-[#d4af6a] animate-pulse">
      SYNCHRONISING COMPANY WORKPLACE...
    </div>
  }

  const activeAccess = access.filter((a: any) => a.status === 'checked_in')
  const allEmployees: any[] = org.employees || []
  const deptCodes = Array.from(new Set(allEmployees.map((e: any) => e.department_code).filter(Boolean))).sort()

  const renderNode = (node: any, depth = 0): any => {
    const q = orgSearch.trim().toLowerCase()
    const matches = !q || `${node.name} ${node.designation} ${node.employee_id} ${node.department_name || ''} ${node.badge_no || ''}`.toLowerCase().includes(q)
    const deptOk = !orgDept || node.department_code === orgDept
    const selfShow = matches && (depth === 0 || deptOk || !orgDept)
    const kids = (node.direct_reports || [])
      .filter((c: any) => !orgDept || c.department_code === orgDept || depth < 2)
      .map((c: any) => renderNode(c, depth + 1)).filter(Boolean)
    if (!selfShow && kids.length === 0) return null
    return (
      <div key={node.id} className={depth > 0 ? 'ml-4 sm:ml-7 pl-3 sm:pl-4 border-l border-[#d4af6a]/20 mt-2.5' : 'mt-2.5'}>
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] hover:border-[#d4af6a]/35 transition-colors p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`p-1.5 rounded-lg border shrink-0 ${depth === 0 ? 'border-[#d4af6a]/40 bg-[#d4af6a]/15 text-[#edd9b0]' : 'border-white/10 bg-white/5 text-slate-300'}`}>
              {depth === 0 ? <Crown className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-100">{node.name}</span>
                <span className="text-[10px] font-mono-tech text-[#d4af6a]/80">{node.employee_id}</span>
                <span className="text-[9px] font-mono-tech px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-slate-400">{node.job_level}</span>
              </div>
              <div className="text-[11px] text-slate-400 truncate">{node.designation} {node.department_name ? `· ${node.department_name}` : ''}</div>
            </div>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-mono-tech text-slate-500">
            {node.badge_no && <span className="inline-flex items-center gap-1"><BadgeCheck className="w-3 h-3" />{node.badge_no}</span>}
            {node.office && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{node.office}</span>}
            {node.report_count > 0 && <span className="text-[#edd9b0]">{node.report_count} reports</span>}
          </div>
        </div>
        {kids}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* SECTION NAV */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-xl border border-white/[0.08] bg-white/[0.02]">
        {SECTIONS.map(s => {
          const Icon = s.icon
          const active = section === s.id
          return (
            <button key={s.id} onClick={() => setSection(s.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-colors ${
                active ? 'bg-[#d4af6a]/15 border border-[#d4af6a]/45 text-[#f6e8c8]' : 'border border-transparent text-slate-400 hover:text-slate-100 hover:bg-white/5'
              }`}>
              <Icon className="w-3.5 h-3.5" />
              <span className="font-medium">{s.label}</span>
              <span className="text-[9px] font-mono-tech opacity-60">{s.code}</span>
            </button>
          )
        })}
        <button onClick={load} title="Refresh workplace data" className="ml-auto p-2 rounded-lg text-slate-500 hover:text-[#edd9b0] hover:bg-white/5">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ================= HQ OVERVIEW ================= */}
      {section === 'hq' && (
        <div className="space-y-4">
          <Panel className="rounded-2xl p-5 sm:p-6" spotlight>
            <SectionTitle title="Atlas Global Headquarters" subtitle="Floor 12 Executive Suite · Full department wings · Security & Reception" icon={Building}
              right={<Button size="sm" variant="primary" onClick={() => setSection('pa')}><MessageSquareText className="w-3.5 h-3.5" />Ask PA</Button>} />
            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              <MetricCard label="Employees" value={ov.employees?.active ?? 0} sub={`${ov.employees?.total ?? 0} total · ${ov.departments} departments`} icon={UsersRound} />
              <MetricCard label="Rooms" value={ov.rooms?.available ?? 0} sub={`${ov.rooms?.total ?? 0} workplace spaces available`} icon={DoorOpen} accent="emerald" onClick={() => setSection('hall')} />
              <MetricCard label="Upcoming Meetings" value={ov.upcoming_meetings?.length ?? 0} sub="Scheduled in Meeting Hall" icon={CalendarDays} accent="amber" onClick={() => setSection('hall')} />
              <MetricCard label="Pending CEO Approvals" value={ov.pending_approvals ?? 0} sub="Mandatory approval gate" icon={ShieldAlert} accent="rose" />
              <MetricCard label="Open Incidents" value={ov.open_incidents ?? 0} sub="Security desk queue" icon={AlertTriangle} accent="rose" onClick={() => setSection('security')} />
              <MetricCard label="Access Today" value={ov.access_events_today ?? 0} sub="Badge & visitor check-ins" icon={KeyRound} accent="violet" onClick={() => setSection('security')} />
            </div>
          </Panel>

          <Panel className="rounded-xl p-5" spotlight>
            <SectionTitle title="3D Holographic Headquarters" subtitle="Live digital twin · drag to orbit, click a room or department node" icon={Building}
              right={<span className="text-[9px] font-mono-tech px-2 py-1 rounded border border-[#d4af6a]/35 bg-[#d4af6a]/10 text-[#edd9b0]">WEBGL · THREE.JS</span>} />
            <HQScene3D
              departments={deptCodes.map((code, idx) => ({
                id: idx + 1,
                code,
                name: allEmployees.find((e: any) => e.department_code === code)?.department_name || code,
                employees_active: allEmployees.filter((e: any) => e.department_code === code).length,
                accent: ['#d4af6a', '#5cb891', '#94a3b8', '#a89cd9', '#d96c75'][idx % 5],
              }))}
              rooms={rooms}
              employees={allEmployees}
              onSelect={(sel: SceneSelection) => {
                if (sel.kind === 'room') setSection('hall')
                else if (sel.kind === 'department') setSection('org')
                else setSection('security')
              }}
            />
          </Panel>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Panel className="rounded-xl p-5">
              <SectionTitle title="Company Directory & Floors" subtitle="Department wings and headcount" icon={MapPin} />
              <div className="space-y-2">
                {(ov.floors || []).map((f: any, i: number) => (
                  <div key={f.code} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-white/[0.06] bg-white/[0.02] text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-tech text-[10px] text-[#d4af6a]">F{12 - i}</span>
                      <span className="font-mono-tech text-[10px] text-slate-500">{f.code}</span>
                      <span className="text-slate-200 truncate">{f.name}</span>
                    </div>
                    <span className="font-mono-tech text-slate-400 shrink-0">{f.employees} staff</span>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel className="rounded-xl p-5">
              <SectionTitle title="Company Notices" subtitle="Official announcements to all employees" icon={Megaphone}
                right={<Button size="sm" onClick={() => setAnnOpen(true)}><Plus className="w-3.5 h-3.5" />Post Notice</Button>} />
              <div className="space-y-2.5">
                {announcements.map(a => (
                  <div key={a.id} className={`p-3 rounded-lg border ${a.pinned ? 'border-[#d4af6a]/35 bg-[#d4af6a]/[0.06]' : 'border-white/[0.07] bg-white/[0.02]'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-100">{a.pinned && <span className="text-[#d4af6a] mr-1">★</span>}{a.title}</div>
                      <button onClick={() => act(() => del(`/workplace/announcements/${a.id}`), 'Notice removed')} className="text-slate-600 hover:text-rose-300 text-[10px]">remove</button>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{a.body}</p>
                    <div className="text-[9px] font-mono-tech text-slate-500 mt-1.5">{a.created_by} · {fmtDate(a.created_at)}</div>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          <Panel className="rounded-xl p-5">
            <SectionTitle title="Today's Schedule" subtitle="Upcoming meetings across the workplace" icon={CalendarDays}
              right={<Button size="sm" onClick={() => setSection('hall')}>Open Meeting Hall</Button>} />
            {(ov.upcoming_meetings || []).length === 0 ? <EmptyState title="No upcoming meetings" detail="Schedule a session in the Meeting Hall." />
              : <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {ov.upcoming_meetings.map((m: any) => (
                    <div key={m.id} className="p-3 rounded-lg border border-white/[0.08] bg-white/[0.02]">
                      <div className="text-xs font-semibold text-slate-100 truncate">{m.title}</div>
                      <div className="text-[10px] font-mono-tech text-[#d4af6a] mt-1">{fmtDate(m.scheduled_at)} · {m.duration_min} min</div>
                      <div className="text-[10px] text-slate-500 mt-1">{m.room_name || 'Room TBD'} {m.floor ? `· ${m.floor}` : ''}</div>
                    </div>
                  ))}
                </div>}
          </Panel>
        </div>
      )}

      {/* ================= PA DESK ================= */}
      {section === 'pa' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Panel className="xl:col-span-2 rounded-xl p-5" spotlight>
            <SectionTitle title="Executive Personal Assistant" subtitle="PA Evelyn · real AI grounded in verified company records" icon={MessageSquareText}
              right={<span className="text-[10px] font-mono-tech px-2 py-1 rounded-md border border-emerald-400/30 bg-emerald-500/10 text-emerald-300">LIVE AI · CEO ONLY</span>} />
            <div className="flex items-center gap-3 p-3 rounded-xl border border-[#d4af6a]/25 bg-[#d4af6a]/[0.06] mb-4">
              <div className="w-9 h-9 rounded-lg border border-[#d4af6a]/40 bg-[#d4af6a]/15 flex items-center justify-center text-[#edd9b0]"><Crown className="w-4 h-4" /></div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-100">{ov.pa?.name || 'PA Evelyn'} <span className="font-mono-tech text-[10px] text-[#d4af6a] ml-1">{ov.pa?.employee_id}</span></div>
                <div className="text-[11px] text-slate-400 truncate">{ov.pa?.designation} · Calendar, briefings, dispatch & notices</div>
              </div>
              <span className="hidden sm:inline text-[10px] font-mono-tech text-slate-500">Floor 12 · Executive Suite</span>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-3">
              {PA_PROMPTS.map((p, i) => (
                <button key={i} onClick={() => setPaMsg(p)} className="text-[10px] px-2.5 py-1.5 rounded-lg border border-white/[0.09] bg-white/[0.02] text-slate-400 hover:text-[#edd9b0] hover:border-[#d4af6a]/40 transition-colors text-left">
                  {p}
                </button>
              ))}
            </div>

            <textarea rows={4} value={paMsg} onChange={e => setPaMsg(e.target.value)}
              placeholder='CEO → PA Evelyn: "Brief me on pending approvals and open rooms for tomorrow..."'
              className={`${inputCls} resize-y`} />
            <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
              <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer">
                <input type="checkbox" checked={paCreateTask} onChange={e => setPaCreateTask(e.target.checked)} className="accent-[#d4af6a]" />
                Also create & auto-route a company task from this request
              </label>
              <Button variant="primary" onClick={() => askPA()} disabled={paBusy || paMsg.trim().length < 3}>
                <Send className="w-3.5 h-3.5" />{paBusy ? 'PA is working...' : 'Send to PA'}
              </Button>
            </div>

            {paResult && (
              <div className="mt-4 p-4 rounded-xl border border-[#d4af6a]/30 bg-[#d4af6a]/[0.04]">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tech text-[#d4af6a] mb-2">
                  <span>PA EVELYN · VERIFIED RESPONSE</span>
                  <span>{paResult.provider}/{paResult.model} · {paResult.tokens} tokens</span>
                </div>
                <div className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">{paResult.response}</div>
                {paResult.approval_ids?.length > 0 && (
                  <div className="mt-3 p-2.5 rounded-lg border border-amber-400/40 bg-amber-500/10 text-[11px] text-amber-200">
                    Sensitive action requested — CEO approval #{paResult.approval_ids.join(', #')} queued. Nothing was executed.
                  </div>
                )}
                {paResult.task && (
                  <div className="mt-3 text-[10px] font-mono-tech text-emerald-300">
                    Created task #{paResult.task.id} · status: {paResult.task.status}
                  </div>
                )}
              </div>
            )}
          </Panel>

          <div className="space-y-4">
            <Panel className="rounded-xl p-5">
              <SectionTitle title="PA Responsibilities" subtitle="Executive support operations" icon={ClipboardList} />
              <ul className="space-y-2 text-xs text-slate-400">
                {['CEO calendar & weekly planning', 'Executive briefings from live DB records', 'Meeting & room coordination', 'Request screening and task dispatch', 'Company notices & follow-ups', 'CEO approval gate compliance'].map(x => (
                  <li key={x} className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-[#d4af6a] shrink-0" />{x}</li>
                ))}
              </ul>
              <div className="mt-4 pt-3 border-t border-white/[0.07] text-[10px] text-slate-500 leading-relaxed">
                PA Evelyn uses a real configured model and only reads verified platform data. External emails, spending, publishing and production changes always require explicit CEO approval.
              </div>
            </Panel>

            <Panel className="rounded-xl p-5">
              <SectionTitle title="Executive Schedule" subtitle="Managed with PA" icon={CalendarDays} />
              <div className="space-y-2">
                {(ov.upcoming_meetings || []).map((m: any) => (
                  <div key={m.id} className="text-[11px] p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.06]">
                    <div className="font-medium text-slate-200 truncate">{m.title}</div>
                    <div className="text-[10px] font-mono-tech text-slate-500 mt-0.5">{fmtDate(m.scheduled_at)} · {m.room_name || 'TBD'}</div>
                  </div>
                ))}
                {!(ov.upcoming_meetings || []).length && <EmptyState title="Clear calendar" detail="No meetings scheduled." />}
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* ================= ORG & MANAGERS ================= */}
      {section === 'org' && (
        <Panel className="rounded-xl p-5">
          <SectionTitle title="Reporting Hierarchy & Managers" subtitle={`CEO → COO, PA, department heads and ${allEmployees.length} employees`} icon={UsersRound}
            right={
              <div className="flex flex-wrap gap-2">
                <input value={orgSearch} onChange={e => setOrgSearch(e.target.value)} placeholder="Search name, role, badge..." className={`${inputCls} !py-1.5 w-48`} />
                <select value={orgDept} onChange={e => setOrgDept(e.target.value)} className={`${selectCls} !py-1.5 w-36`}>
                  <option value="">All departments</option>
                  {deptCodes.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            } />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
            <div className="p-3 rounded-lg border border-[#d4af6a]/30 bg-[#d4af6a]/[0.06]">
              <div className="text-[10px] font-mono-tech text-[#d4af6a]">ROOT AUTHORITY</div>
              <div className="text-sm font-semibold text-white mt-0.5">CEO</div>
            </div>
            <div className="p-3 rounded-lg border border-white/[0.08] bg-white/[0.02]">
              <div className="text-[10px] font-mono-tech text-slate-500">MANAGERS</div>
              <div className="text-sm font-semibold text-slate-100 mt-0.5">{(org.managers || []).length}</div>
            </div>
            <div className="p-3 rounded-lg border border-white/[0.08] bg-white/[0.02]">
              <div className="text-[10px] font-mono-tech text-slate-500">DEPARTMENTS</div>
              <div className="text-sm font-semibold text-slate-100 mt-0.5">{deptCodes.length}</div>
            </div>
            <div className="p-3 rounded-lg border border-white/[0.08] bg-white/[0.02]">
              <div className="text-[10px] font-mono-tech text-slate-500">DIRECT CEO REPORTS</div>
              <div className="text-sm font-semibold text-slate-100 mt-0.5">{org.ceo?.direct_reports?.length || 0}</div>
            </div>
          </div>
          <div className="rounded-xl border border-[#d4af6a]/25 bg-[#d4af6a]/[0.04] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#f6e8c8]"><Crown className="w-4 h-4 text-[#d4af6a]" />CEO — Chief Executive Officer</div>
            <div className="text-[10px] text-slate-500 font-mono-tech mt-0.5">Final authority · All sensitive approvals</div>
            {(org.ceo?.direct_reports || []).map((r: any) => renderNode(r, 1))}
          </div>
        </Panel>
      )}

      {/* ================= MEETING HALL ================= */}
      {section === 'hall' && (
        <div className="space-y-4">
          <Panel className="rounded-xl p-5">
            <SectionTitle title="Rooms & Meeting Hall" subtitle="Headquarters spaces, capacities and live availability" icon={DoorOpen}
              right={<div className="flex gap-2">
                <Button size="sm" onClick={() => setBookingOpen(true)}><Plus className="w-3.5 h-3.5" />Book Room</Button>
                <Button size="sm" variant="primary" onClick={() => setMeetingOpen(true)}><CalendarDays className="w-3.5 h-3.5" />Schedule Meeting</Button>
              </div>} />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {rooms.map(r => (
                <div key={r.id} className={`p-3.5 rounded-xl border transition-colors ${r.room_type === 'meeting_hall' ? 'border-[#d4af6a]/45 bg-[#d4af6a]/[0.06]' : 'border-white/[0.08] bg-white/[0.02]'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono-tech text-[10px] text-[#d4af6a]">{r.code}</div>
                      <div className="text-xs font-semibold text-slate-100 truncate mt-0.5">{r.name}</div>
                    </div>
                    <StatusBadge status={r.status === 'available' ? 'active' : r.status === 'maintenance' ? 'paused' : 'rejected'} />
                  </div>
                  <div className="text-[10px] text-slate-500 mt-2">{r.floor} {r.wing ? `· ${r.wing}` : ''}</div>
                  <div className="flex items-center gap-3 text-[10px] font-mono-tech text-slate-400 mt-1.5">
                    <span><UsersRound className="w-3 h-3 inline mr-1" />{r.capacity} seats</span>
                    <span>{r.active_bookings || 0} bookings</span>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {(r.amenities || []).slice(0, 3).map((a: string) => <span key={a} className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-slate-400">{a}</span>)}
                  </div>
                  <div className="flex gap-1.5 mt-3">
                    <button onClick={() => act(() => patch(`/workplace/rooms/${r.id}`, { status: r.status === 'available' ? 'maintenance' : 'available' }), `${r.name} updated`)}
                      className="text-[10px] px-2 py-1 rounded border border-white/10 text-slate-400 hover:text-[#edd9b0]">
                      {r.status === 'available' ? 'Maintenance' : 'Set Available'}
                    </button>
                    <button onClick={() => { setBookingForm(f => ({ ...f, room_id: r.id })); setBookingOpen(true) }}
                      className="text-[10px] px-2 py-1 rounded border border-[#d4af6a]/30 text-[#edd9b0] hover:bg-[#d4af6a]/10">Book</button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Panel className="rounded-xl p-5">
              <SectionTitle title="Meetings" subtitle="Conclude a meeting to convert action items into auto-routed tasks" icon={CalendarDays} />
              <div className="space-y-2.5">
                {meetings.map(m => (
                  <div key={m.id} className="p-3 rounded-lg border border-white/[0.08] bg-white/[0.02]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-100">{m.title}</div>
                      <StatusBadge status={m.status} />
                    </div>
                    <div className="text-[10px] font-mono-tech text-[#d4af6a] mt-1">{fmtDate(m.scheduled_at)} · {m.duration_min} min · {m.room_name || 'TBD'}</div>
                    {m.agenda && <div className="text-[11px] text-slate-400 mt-1">Agenda: {m.agenda}</div>}
                    {m.minutes && <div className="text-[11px] text-slate-300 mt-1.5">Minutes: {m.minutes}</div>}
                    {(m.decisions || []).length > 0 && <div className="text-[10px] text-emerald-300 mt-1">Decisions: {m.decisions.join(' · ')}</div>}
                    {(m.action_items || []).length > 0 && <div className="text-[10px] text-slate-400 mt-1">Action items: {m.action_items.join(' · ')}</div>}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {m.status === 'scheduled' && <button onClick={() => act(() => patch(`/workplace/meetings/${m.id}`, { status: 'in_progress' }), 'Meeting started')} className="text-[10px] px-2 py-1 rounded border border-cyan-400/30 text-cyan-200">Start</button>}
                      {m.status !== 'completed' && m.status !== 'cancelled' && (
                        <button onClick={() => { setConcludeId(m.id); setConcludeForm({ minutes: '', decisions: '', action_items: '' }) }}
                          className="text-[10px] px-2 py-1 rounded border border-[#d4af6a]/40 text-[#edd9b0]">Conclude &amp; Dispatch</button>
                      )}
                      {m.status === 'scheduled' && <button onClick={() => act(() => patch(`/workplace/meetings/${m.id}`, { status: 'cancelled' }), 'Meeting cancelled')} className="text-[10px] px-2 py-1 rounded border border-white/10 text-slate-500">Cancel</button>}
                    </div>
                  </div>
                ))}
                {meetings.length === 0 && <EmptyState title="No meetings yet" detail="Schedule the first session in the Jarvis Meeting Hall." />}
              </div>
            </Panel>

            <Panel className="rounded-xl p-5">
              <SectionTitle title="Room Bookings" subtitle="Conflict-checked reservations" icon={Clock} />
              <div className="space-y-2">
                {bookings.map(b => (
                  <div key={b.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-white/[0.07] bg-white/[0.02] text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200 truncate">{b.title}</div>
                      <div className="text-[10px] font-mono-tech text-slate-500">{b.room_name} · {fmtDate(b.start_at)} → {b.start_at.slice(11, 16)}–{b.end_at.slice(11, 16)}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={b.status === 'confirmed' ? 'active' : 'cancelled'} />
                      {b.status === 'confirmed' && <button onClick={() => act(() => del(`/workplace/bookings/${b.id}`), 'Booking cancelled')} className="text-[10px] text-slate-500 hover:text-rose-300">cancel</button>}
                    </div>
                  </div>
                ))}
                {bookings.length === 0 && <EmptyState title="No bookings" detail="Reserve a room from the directory above." />}
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* ================= SECURITY DESK ================= */}
      {section === 'security' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Panel className="rounded-xl p-5">
              <SectionTitle title="Security & Access Desk" subtitle="Floor 1 · Badge, visitor and incident control" icon={ShieldCheck}
                right={<Button size="sm" variant="danger" onClick={() => setIncidentOpen(true)}><AlertTriangle className="w-3.5 h-3.5" />Report Incident</Button>} />
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[11px] font-mono-tech text-slate-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  {activeAccess.length} currently checked in · {incidents.filter((i: any) => i.status !== 'resolved').length} open incidents
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Field label="Person Type">
                    <select className={selectCls} value={checkIn.person_type} onChange={e => setCheckIn({ ...checkIn, person_type: e.target.value })}>
                      <option value="visitor">Visitor</option>
                      <option value="employee">Employee</option>
                    </select>
                  </Field>
                  {checkIn.person_type === 'employee' ? (
                    <Field label="Employee / Badge">
                      <select className={selectCls} value={checkIn.employee_id} onChange={e => setCheckIn({ ...checkIn, employee_id: e.target.value })}>
                        <option value="">Select employee...</option>
                        {allEmployees.map(e => <option key={e.id} value={e.id}>{e.name} · {e.badge_no || e.employee_id}</option>)}
                      </select>
                    </Field>
                  ) : (
                    <Field label="Visitor Name">
                      <input className={inputCls} value={checkIn.person_name} onChange={e => setCheckIn({ ...checkIn, person_name: e.target.value })} placeholder="Full name" />
                    </Field>
                  )}
                  <Field label="Host Employee">
                    <select className={selectCls} value={checkIn.host_employee_id} onChange={e => setCheckIn({ ...checkIn, host_employee_id: e.target.value })}>
                      <option value="">No host / employee entry</option>
                      {allEmployees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Gate / Entrance">
                    <input className={inputCls} value={checkIn.gate} onChange={e => setCheckIn({ ...checkIn, gate: e.target.value })} />
                  </Field>
                  <Field label="Purpose">
                    <input className={inputCls} value={checkIn.purpose} onChange={e => setCheckIn({ ...checkIn, purpose: e.target.value })} placeholder="Meeting, delivery, interview..." />
                  </Field>
                  {checkIn.person_type === 'visitor' && (
                    <Field label="Badge No (optional)">
                      <input className={inputCls} value={checkIn.badge_no} onChange={e => setCheckIn({ ...checkIn, badge_no: e.target.value })} placeholder="VISITOR-..." />
                    </Field>
                  )}
                </div>
                <Button variant="emerald" onClick={async () => {
                  if (checkIn.person_type === 'visitor' && !checkIn.person_name.trim()) { notify('Enter visitor name', 'err'); return }
                  if (checkIn.person_type === 'employee' && !checkIn.employee_id) { notify('Select an employee', 'err'); return }
                  const r = await act(() => post('/workplace/access/check-in', {
                    ...checkIn,
                    employee_id: checkIn.employee_id ? Number(checkIn.employee_id) : null,
                    host_employee_id: checkIn.host_employee_id ? Number(checkIn.host_employee_id) : null,
                  }), `Checked in: ${checkIn.person_type === 'employee' ? 'employee' : checkIn.person_name}`)
                  if (r) setCheckIn({ ...checkIn, person_name: '', badge_no: '', employee_id: '', purpose: '' })
                }}><LogIn className="w-3.5 h-3.5" />Check In</Button>
              </div>

              <div className="mt-5 pt-4 border-t border-white/[0.08]">
                <SectionTitle title="Check Out" subtitle="Close an active badge or visitor pass" icon={LogOut} />
                <div className="flex gap-2">
                  <select className={selectCls} value={checkOutId} onChange={e => setCheckOutId(e.target.value)}>
                    <option value="">Select active check-in...</option>
                    {activeAccess.map(a => <option key={a.id} value={a.id}>#{a.id} {a.person_name} · {a.gate} · {fmtDate(a.created_at)}</option>)}
                  </select>
                  <Button onClick={async () => {
                    if (!checkOutId) return
                    const r = await act(() => post('/workplace/access/check-out', { log_id: Number(checkOutId) }), 'Checked out')
                    if (r) setCheckOutId('')
                  }}><LogOut className="w-3.5 h-3.5" />Check Out</Button>
                </div>
              </div>
            </Panel>

            <Panel className="rounded-xl p-5">
              <SectionTitle title="Security Incidents" subtitle="Logged, investigated and resolved under CEO authority" icon={ShieldAlert} />
              <div className="space-y-2.5">
                {incidents.map(i => (
                  <div key={i.id} className="p-3 rounded-lg border border-white/[0.08] bg-white/[0.02]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-100">{i.title}</div>
                      <span className={`text-[9px] font-mono-tech uppercase px-1.5 py-0.5 rounded border ${
                        i.severity === 'critical' || i.severity === 'high' ? 'border-rose-500/40 text-rose-300 bg-rose-500/10' : 'border-amber-400/35 text-amber-200 bg-amber-500/10'
                      }`}>{i.severity}</span>
                    </div>
                    {i.description && <p className="text-[11px] text-slate-400 mt-1">{i.description}</p>}
                    {i.resolution && <p className="text-[11px] text-emerald-300 mt-1">Resolution: {i.resolution}</p>}
                    <div className="flex items-center justify-between gap-2 mt-2 text-[10px] font-mono-tech text-slate-500">
                      <span>{i.status.toUpperCase()} · {fmtDate(i.created_at)}</span>
                      {i.status !== 'resolved' && (
                        <button onClick={() => act(() => patch(`/workplace/incidents/${i.id}`, { status: 'resolved', resolution: 'Reviewed and closed by CEO.' }), 'Incident resolved')}
                          className="text-emerald-300 hover:underline">Resolve</button>
                      )}
                    </div>
                  </div>
                ))}
                {incidents.length === 0 && <EmptyState title="No incidents" detail="Security desk is clear." />}
              </div>
            </Panel>
          </div>

          <Panel className="rounded-xl p-5">
            <SectionTitle title="Access Log" subtitle="Badge & visitor movements (most recent first)" icon={FileText} />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[10px] font-mono-tech uppercase tracking-wider text-slate-500 border-b border-white/[0.08]">
                    <th className="py-2 pr-3">Person</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Badge</th>
                    <th className="py-2 pr-3">Gate / Host</th><th className="py-2 pr-3">Purpose</th><th className="py-2 pr-3">Status</th><th className="py-2">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {access.slice(0, 40).map(a => (
                    <tr key={a.id} className="border-b border-white/[0.04] text-slate-300">
                      <td className="py-2 pr-3 font-medium">{a.person_name}</td>
                      <td className="py-2 pr-3 text-[10px] font-mono-tech text-slate-500">{a.person_type}</td>
                      <td className="py-2 pr-3 font-mono-tech text-[10px] text-[#d4af6a]/80">{a.badge_no || '—'}</td>
                      <td className="py-2 pr-3 text-[11px] text-slate-400">{a.gate}{a.host_name ? ` · host ${a.host_name}` : ''}</td>
                      <td className="py-2 pr-3 text-[11px] text-slate-400">{a.purpose || '—'}</td>
                      <td className="py-2 pr-3"><StatusBadge status={a.status === 'checked_in' ? 'active' : a.status === 'denied' ? 'rejected' : 'completed'} /></td>
                      <td className="py-2 font-mono-tech text-[10px] text-slate-500">{fmtDate(a.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {access.length === 0 && <EmptyState title="Access log empty" detail="No check-ins recorded yet." />}
            </div>
          </Panel>
        </div>
      )}

      {/* ================= MODALS ================= */}
      <Modal open={annOpen} onClose={() => setAnnOpen(false)} title="Post Company Notice">
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={annForm.title} onChange={e => setAnnForm({ ...annForm, title: e.target.value })} /></Field>
          <Field label="Body"><textarea rows={4} className={inputCls} value={annForm.body} onChange={e => setAnnForm({ ...annForm, body: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={annForm.pinned} onChange={e => setAnnForm({ ...annForm, pinned: e.target.checked })} className="accent-[#d4af6a]" />Pin notice</label>
          <Button variant="primary" onClick={async () => {
            const r = await act(() => post('/workplace/announcements', annForm), 'Notice published')
            if (r) { setAnnForm({ title: '', body: '', pinned: false }); setAnnOpen(false) }
          }}><Megaphone className="w-3.5 h-3.5" />Publish Notice</Button>
        </div>
      </Modal>

      <Modal open={bookingOpen} onClose={() => setBookingOpen(false)} title="Reserve a Room">
        <div className="space-y-3">
          <Field label="Room">
            <select className={selectCls} value={bookingForm.room_id} onChange={e => setBookingForm({ ...bookingForm, room_id: Number(e.target.value) })}>
              {rooms.filter(r => r.status === 'available').map(r => <option key={r.id} value={r.id}>{r.name} ({r.capacity} seats)</option>)}
            </select>
          </Field>
          <Field label="Booking Title"><input className={inputCls} value={bookingForm.title} onChange={e => setBookingForm({ ...bookingForm, title: e.target.value })} placeholder="Team Standup" /></Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Start"><input type="datetime-local" className={inputCls} value={bookingForm.start_at} onChange={e => setBookingForm({ ...bookingForm, start_at: e.target.value })} /></Field>
            <Field label="End"><input type="datetime-local" className={inputCls} value={bookingForm.end_at} onChange={e => setBookingForm({ ...bookingForm, end_at: e.target.value })} /></Field>
          </div>
          <Button variant="primary" onClick={async () => {
            const r = await act(() => post('/workplace/bookings', bookingForm), 'Room booked')
            if (r) { setBookingForm(f => ({ ...f, title: '' })); setBookingOpen(false) }
          }}><DoorOpen className="w-3.5 h-3.5" />Confirm Booking</Button>
        </div>
      </Modal>

      <Modal open={meetingOpen} onClose={() => setMeetingOpen(false)} title="Schedule a Meeting" wide>
        <div className="space-y-3">
          <Field label="Meeting Title"><input className={inputCls} value={meetingForm.title} onChange={e => setMeetingForm({ ...meetingForm, title: e.target.value })} placeholder="Executive Leadership Briefing" /></Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Field label="Room">
              <select className={selectCls} value={meetingForm.room_id} onChange={e => setMeetingForm({ ...meetingForm, room_id: Number(e.target.value) })}>
                {rooms.filter(r => r.status === 'available').map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
            <Field label="Host">
              <select className={selectCls} value={meetingForm.host_employee_id} onChange={e => setMeetingForm({ ...meetingForm, host_employee_id: e.target.value })}>
                <option value="">No assigned host</option>
                {allEmployees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </Field>
            <Field label="Scheduled At"><input type="datetime-local" className={inputCls} value={meetingForm.scheduled_at} onChange={e => setMeetingForm({ ...meetingForm, scheduled_at: e.target.value })} /></Field>
            <Field label="Duration (minutes)"><input type="number" min={15} max={480} className={inputCls} value={meetingForm.duration_min} onChange={e => setMeetingForm({ ...meetingForm, duration_min: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Attendees">
            <select multiple className={`${selectCls} h-28`} value={meetingForm.attendee_ids.map(String)} onChange={e => setMeetingForm({ ...meetingForm, attendee_ids: Array.from(e.target.selectedOptions).map(o => Number(o.value)) })}>
              {allEmployees.map(e => <option key={e.id} value={e.id}>{e.name} · {e.designation}</option>)}
            </select>
          </Field>
          <Field label="Agenda"><textarea rows={3} className={inputCls} value={meetingForm.agenda} onChange={e => setMeetingForm({ ...meetingForm, agenda: e.target.value })} /></Field>
          <Button variant="primary" onClick={async () => {
            const r = await act(() => post('/workplace/meetings', {
              ...meetingForm,
              host_employee_id: meetingForm.host_employee_id ? Number(meetingForm.host_employee_id) : null,
            }), 'Meeting scheduled and room booked')
            if (r) { setMeetingForm(f => ({ ...f, title: '', agenda: '', attendee_ids: [] })); setMeetingOpen(false) }
          }}><CalendarDays className="w-3.5 h-3.5" />Schedule Meeting</Button>
        </div>
      </Modal>

      <Modal open={concludeId !== null} onClose={() => setConcludeId(null)} title="Conclude Meeting & Dispatch Actions" wide>
        <div className="space-y-3">
          <p className="text-[11px] text-slate-400">Every action item creates a real company task and is auto-routed to the best-fit AI employee.</p>
          <Field label="Minutes"><textarea rows={3} className={inputCls} value={concludeForm.minutes} onChange={e => setConcludeForm({ ...concludeForm, minutes: e.target.value })} /></Field>
          <Field label="Decisions (one per line)"><textarea rows={2} className={inputCls} value={concludeForm.decisions} onChange={e => setConcludeForm({ ...concludeForm, decisions: e.target.value })} /></Field>
          <Field label="Action Items (one per line)" hint="Each line becomes a company task">
            <textarea rows={4} className={inputCls} value={concludeForm.action_items} onChange={e => setConcludeForm({ ...concludeForm, action_items: e.target.value })} placeholder={'Draft Q3 sales outreach plan\nReview privacy policy update'} />
          </Field>
          <Button variant="primary" onClick={async () => {
            if (concludeId === null) return
            const lines = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean)
            const res = await act(() => post(`/workplace/meetings/${concludeId}/complete`, {
              minutes: concludeForm.minutes,
              decisions: lines(concludeForm.decisions),
              action_items: lines(concludeForm.action_items),
            }), 'Meeting concluded')
            if (res) {
              notify(`${(res.created_task_ids || []).length} action item(s) dispatched as auto-routed tasks`)
              setConcludeId(null)
            }
          }}><Send className="w-3.5 h-3.5" />Conclude &amp; Dispatch</Button>
        </div>
      </Modal>

      <Modal open={incidentOpen} onClose={() => setIncidentOpen(false)} title="Report Security Incident">
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={incidentForm.title} onChange={e => setIncidentForm({ ...incidentForm, title: e.target.value })} /></Field>
          <Field label="Description"><textarea rows={3} className={inputCls} value={incidentForm.description} onChange={e => setIncidentForm({ ...incidentForm, description: e.target.value })} /></Field>
          <Field label="Severity">
            <select className={selectCls} value={incidentForm.severity} onChange={e => setIncidentForm({ ...incidentForm, severity: e.target.value })}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option>
            </select>
          </Field>
          <Button variant="danger" onClick={async () => {
            const r = await act(() => post('/workplace/incidents', incidentForm), 'Incident reported')
            if (r) { setIncidentForm({ title: '', description: '', severity: 'medium' }); setIncidentOpen(false) }
          }}><ShieldAlert className="w-3.5 h-3.5" />Log Incident</Button>
        </div>
      </Modal>
    </div>
  )
}
