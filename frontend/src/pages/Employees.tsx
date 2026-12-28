import { useEffect, useState } from 'react'
import { Bot, Cpu, Pause, Play, Plus, Search, Settings2, Trash2, UserPlus, Users } from 'lucide-react'
import { del, get, patch, post } from '../api'
import { Button, EmptyState, Field, fmtDate, inputCls, Modal, Panel, SectionTitle, selectCls, StatusBadge } from '../components/ui'
import { SlidingTabs, StaggerGrid, StaggerItem } from '../components/motion'
import type { Department, Employee } from '../types'

export function Employees({ refreshKey, notify, onRefresh }: {
  refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void; onRefresh: () => void
}) {
  const [emps, setEmps] = useState<Employee[]>([])
  const [depts, setDepts] = useState<Department[]>([])
  const [providers, setProviders] = useState<any[]>([])
  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState<number | 0>(0)
  const [statusFilter, setStatusFilter] = useState('')
  const [selected, setSelected] = useState<Employee | null>(null)
  const [detail, setDetail] = useState<Employee | null>(null)
  const [detailTab, setDetailTab] = useState<'profile' | 'model' | 'logs' | 'performance'>('profile')
  const [hireOpen, setHireOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [editPrompt, setEditPrompt] = useState('')
  const [draft, setDraft] = useState<any>({})
  const [bulk, setBulk] = useState({ provider_id: 'openrouter', model: '', employee_ids: [] as number[] })

  const load = () => {
    get<Employee[]>('/employees').then(setEmps).catch(() => {})
    get<Department[]>('/departments').then(setDepts).catch(() => {})
    get('/providers').then(d => setProviders(d.providers)).catch(() => {})
  }
  useEffect(load, [refreshKey])

  useEffect(() => {
    if (detailTab === 'model' && selected) {
      setBulk(b => ({ ...b, provider_id: selected.provider_id || '', model: selected.model || '' }))
    }
  }, [detailTab, selected])

  const openDetail = async (e: Employee, tab: 'profile' | 'model' | 'logs' | 'performance' = 'profile') => {
    setSelected(e); setDetailTab(tab)
    try {
      const full = await get<Employee>(`/employees/${e.id}`)
      setDetail(full); setEditPrompt(full.system_prompt)
    } catch (err: any) { notify(err.message, 'err') }
  }

  const savePrompt = async () => {
    if (!selected) return
    try {
      await patch(`/employees/${selected.id}`, { system_prompt: editPrompt })
      notify('Employee instructions updated'); openDetail(selected, 'profile'); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const saveModel = async () => {
    if (!selected) return
    try {
      await patch(`/employees/${selected.id}`, { provider_id: bulk.provider_id || null, model: bulk.model || null })
      notify('Model assignment updated'); openDetail(selected, 'model'); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const act = async (e: Employee, path: string, msg: string) => {
    try { await post(`/employees/${e.id}/${path}`); notify(msg); load(); onRefresh(); if (detail?.id === e.id) openDetail(e, detailTab) }
    catch (err: any) { notify(err.message, 'err') }
  }

  const remove = async (e: Employee) => {
    if (!window.confirm(`Remove ${e.name} (${e.employee_id})? Active tasks will be marked failed.`)) return
    try { await del(`/employees/${e.id}`); notify(`${e.name} removed`); setSelected(null); setDetail(null); load(); onRefresh() }
    catch (err: any) { notify(err.message, 'err') }
  }

  const create = async () => {
    try {
      await post('/employees', { ...draft, skills: (draft.skills || '').split(',').map((s: string) => s.trim()).filter(Boolean),
        tools: (draft.tools || '').split(',').map((s: string) => s.trim()).filter(Boolean),
        action_permissions: ['read_tasks', 'write_reports', 'request_approvals'] })
      setHireOpen(false); setDraft({}); notify('New AI employee hired'); load(); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const bulkAssign = async () => {
    if (!bulk.model || !bulk.employee_ids.length) { notify('Select a model and at least one employee', 'err'); return }
    try {
      await post('/providers/assign', bulk)
      setBulkOpen(false); notify(`Assigned ${bulk.provider_id}/${bulk.model} to ${bulk.employee_ids.length} employees`); load(); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const filtered = emps.filter(e => {
    if (deptFilter && e.department_id !== deptFilter) return false
    if (statusFilter && e.status !== statusFilter) return false
    if (search && !`${e.name} ${e.designation} ${e.employee_id} ${e.department_name?.name || ''}`.toLowerCase().includes(search.toLowerCase())) return false
    return true
  })

  return (
    <div className="space-y-5">
      <SectionTitle title="AI Employee Roster" subtitle="Profiles, instructions, models, permissions, conversations and performance" icon={Users}
        right={<div className="flex gap-2">
          <Button size="sm" onClick={() => { setBulk({ ...bulk, employee_ids: emps.filter(e => e.status === 'active').map(e => e.id) }); setBulkOpen(true) }}>
            <Cpu className="w-3.5 h-3.5" />Bulk Assign Model
          </Button>
          <Button size="sm" variant="primary" onClick={() => setHireOpen(true)}><UserPlus className="w-3.5 h-3.5" />Hire AI Employee</Button>
        </div>} />

      <Panel className="rounded-xl p-3.5 flex flex-wrap gap-2.5 items-center">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-500" />
          <input className={`${inputCls} pl-9`} placeholder="Search name, ID, role, department..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <select className={`${selectCls} w-auto`} value={deptFilter} onChange={e => setDeptFilter(Number(e.target.value))}>
          <option value={0}>All Departments</option>
          {depts.map(d => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
        </select>
        <select className={`${selectCls} w-auto`} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option><option value="active">Active</option><option value="paused">Paused</option>
        </select>
        <span className="text-[10px] font-mono-tech text-slate-500 ml-auto">{filtered.length} / {emps.length} EMPLOYEES</span>
      </Panel>

      {filtered.length === 0 ? <Panel className="rounded-xl"><EmptyState title="No matching employees" detail="Adjust filters or hire a new AI employee." /></Panel>
        : <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filtered.map(e => (
              <StaggerItem key={e.id}>
                <Panel spotlight className="rounded-xl p-4 hover:border-cyan-400/45 transition-colors h-full" glow={!!e.is_coo}>
                  <div onClick={() => openDetail(e)} className="cursor-pointer">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${e.is_coo ? 'border-amber-400/50 bg-amber-500/10 text-amber-300' : 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300'}`}>
                          <Bot className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-100 truncate">{e.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">{e.designation}</div>
                        </div>
                      </div>
                      <StatusBadge status={e.status} />
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      <span className="text-[10px] font-mono-tech px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-300">{e.employee_id}</span>
                      <span className="text-[10px] font-mono-tech px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-400/20 text-cyan-300">{e.department_name?.code}</span>
                      {e.is_coo === 1 && <span className="text-[10px] font-mono-tech px-2 py-0.5 rounded bg-amber-500/10 border border-amber-400/30 text-amber-300">COO</span>}
                    </div>
                    <div className="mt-3 text-[10px] font-mono-tech truncate">
                      {e.configured ? <span className="text-emerald-300">● {e.provider_id} / {e.model}</span> : <span className="text-amber-300">⚠ NO MODEL CONFIGURED</span>}
                    </div>
                    {e.current_task && <div className="mt-2 text-[10px] text-slate-400 truncate border-t border-white/10 pt-2">Current: {e.current_task.title} <StatusBadge status={e.current_task.status} /></div>}
                    <div className="flex gap-3 mt-2.5 text-[10px] font-mono-tech text-slate-500">
                      <span>RUNS: {e.performance?.tasks ?? 0}</span><span>OK: {e.performance?.successes ?? 0}</span><span>TOKENS: {e.performance?.tokens ?? 0}</span>
                    </div>
                  </div>
                  <div className="flex gap-1.5 mt-3 pt-3 border-t border-white/10">
                    <Button size="sm" onClick={() => openDetail(e, 'profile')}><Settings2 className="w-3 h-3" />Manage</Button>
                    <Button size="sm" onClick={() => openDetail(e, 'model')}><Cpu className="w-3 h-3" />Model</Button>
                    {!e.is_coo && (e.status === 'active'
                      ? <Button size="sm" variant="amber" onClick={() => act(e, 'pause', `${e.name} paused`)}><Pause className="w-3 h-3" /></Button>
                      : <Button size="sm" variant="emerald" onClick={() => act(e, 'activate', `${e.name} activated`)}><Play className="w-3 h-3" /></Button>)}
                    {!e.is_coo && <Button size="sm" variant="danger" onClick={() => remove(e)} title="Remove"><Trash2 className="w-3 h-3" /></Button>}
                  </div>
                </Panel>
              </StaggerItem>
            ))}
          </StaggerGrid>}

      {/* DETAIL DRAWER */}
      <Modal open={!!selected} onClose={() => { setSelected(null); setDetail(null) }} title={`EMPLOYEE DOSSIER // ${selected?.employee_id || ''}`} wide>
        {(detail || selected) && <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
            <div>
              <div className="text-lg font-bold text-white">{(detail || selected)?.name}</div>
              <div className="text-xs text-slate-400">{(detail || selected)?.designation} · {(detail || selected)?.department_name?.name}</div>
            </div>
            <StatusBadge status={(detail || selected)?.status || 'active'} />
          </div>
          <SlidingTabs
            layoutId="employee-detail-tabs"
            active={detailTab}
            onChange={(t) => {
              setDetailTab(t)
              if (selected) get<Employee>(`/employees/${selected.id}`).then(setDetail).catch(() => {})
            }}
            tabs={[
              { id: 'profile', label: 'PROFILE' },
              { id: 'model', label: 'MODEL' },
              { id: 'logs', label: 'LOGS' },
              { id: 'performance', label: 'PERFORMANCE' },
            ]}
          />

          {detailTab === 'profile' && <div className="space-y-4">
            <div className="text-xs text-slate-300 leading-relaxed"><span className="text-slate-500 uppercase tracking-wider text-[10px]">Job Description: </span>{detail?.job_description || selected?.job_description}</div>
            <Field label="System Prompt / Employee Instructions" hint="Sent as the system message to the configured model on every task execution.">
              <textarea rows={10} className={`${inputCls} font-mono-tech text-xs`} value={editPrompt} onChange={e => setEditPrompt(e.target.value)} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div><div className="text-[10px] uppercase text-slate-500 mb-1">Skills</div><div className="flex flex-wrap gap-1">{(detail || selected)?.skills.map((s: string) => <span key={s} className="px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-400/20 text-cyan-200 text-[10px]">{s}</span>)}</div></div>
              <div><div className="text-[10px] uppercase text-slate-500 mb-1">Tools</div><div className="flex flex-wrap gap-1">{(detail || selected)?.tools.map((s: string) => <span key={s} className="px-2 py-0.5 rounded bg-violet-500/10 border border-violet-400/20 text-violet-200 text-[10px]">{s}</span>)}</div></div>
            </div>
            <div className="text-[10px] text-slate-500 font-mono-tech">Action permissions (requests only — all sensitive actions require CEO approval): {(detail || selected)?.action_permissions.join(', ')}</div>
            <div className="flex justify-end"><Button variant="primary" onClick={savePrompt}>Save Instructions</Button></div>
          </div>}

          {detailTab === 'model' && <div className="space-y-4">
            <div className="text-xs text-slate-400">API keys are stored only in server environment variables. Free-tier models may have rate/usage limits; no provider is unlimited.</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Provider">
                <select className={selectCls} value={bulk.provider_id}
                  onChange={e => setBulk({ ...bulk, provider_id: e.target.value, model: '' })}>
                  <option value="">-- None --</option>
                  {providers.map(p => <option key={p.provider_id} value={p.provider_id}>{p.label} {p.configured ? '● CONFIGURED' : '○ NO KEY/ENDPOINT'}</option>)}
                </select>
              </Field>
              <Field label="Model ID"><input className={inputCls} placeholder="e.g. gpt-4o-mini, gemini-2.5-flash, qwen2.5:0.5b" value={bulk.model} onChange={e => setBulk({ ...bulk, model: e.target.value })} /></Field>
            </div>
            <div className="flex justify-end gap-2"><Button onClick={() => { if (selected) { setBulk(b => ({ ...b, provider_id: selected.provider_id || '', model: selected.model || '' })) } }}>Reset</Button><Button variant="primary" onClick={saveModel}>Save Model Assignment</Button></div>
          </div>}

          {detailTab === 'logs' && <div className="space-y-4">
            <SectionTitle title="Conversations & Messages" icon={Bot} />
            {detail?.conversations?.length ? <div className="space-y-2 max-h-64 overflow-y-auto">
              {detail.conversations.map((m: any, i: number) => <div key={i} className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                <div className="text-[10px] font-mono-tech text-cyan-300">{m.from_name || 'COO'} → {m.to_name || 'CEO'} · {fmtDate(m.created_at)}</div>
                <p className="text-xs text-slate-300 whitespace-pre-wrap mt-1.5 max-h-48 overflow-y-auto">{m.content}</p>
              </div>)}
            </div> : <EmptyState title="No conversations yet" detail="Agent outputs and COO messages are recorded here." />}
            <SectionTitle title="Task Logs" icon={Bot} />
            {detail?.task_history?.length ? <div className="space-y-1 max-h-48 overflow-y-auto font-mono-tech text-[11px]">
              {detail.task_history.map((l: any) => <div key={l.id} className={`px-2 py-1 rounded ${l.level === 'error' ? 'text-rose-300' : l.level === 'success' ? 'text-emerald-300' : 'text-slate-400'}`}>[{fmtDate(l.created_at).slice(11)}] {l.message}</div>)}
            </div> : <EmptyState title="No logs" detail="Execution logs appear after real tasks run." />}
          </div>}

          {detailTab === 'performance' && <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              {[['RUNS', detail?.performance?.tasks ?? 0], ['SUCCESS', detail?.performance?.successes ?? 0],
                ['AVG MS', Math.round(detail?.performance?.avg_ms ?? 0)], ['TOKENS', detail?.performance?.tokens ?? 0]].map(([k, v]) =>
                <div key={String(k)} className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <div className="text-lg font-mono-tech text-cyan-200">{v}</div><div className="text-[9px] text-slate-500 tracking-widest">{k}</div>
                </div>)}
            </div>
            <SectionTitle title="Performance History" icon={Cpu} />
            {detail?.performance_history?.length ? <div className="space-y-1 max-h-64 overflow-y-auto">
              {detail.performance_history.map((p: any) => <div key={p.id} className="flex items-center justify-between gap-2 text-xs rounded-lg border border-white/10 px-3 py-2">
                <span className="truncate text-slate-300">{p.task_title || `Task #${p.task_id}`}</span>
                <span className={`font-mono-tech shrink-0 ${p.success ? 'text-emerald-300' : 'text-rose-300'}`}>{p.success ? 'SUCCESS' : 'FAIL'} · {p.tokens_used || 0} tok</span>
              </div>)}
            </div> : <EmptyState title="No performance records" detail="Real executions are recorded here." />}
          </div>}
        </div>}
      </Modal>

      {/* HIRE MODAL */}
      <Modal open={hireOpen} onClose={() => setHireOpen(false)} title="HIRE NEW AI EMPLOYEE" wide>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Full Name"><input className={inputCls} value={draft.name || ''} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="Analyst Nova" /></Field>
          <Field label="Designation"><input className={inputCls} value={draft.designation || ''} onChange={e => setDraft({ ...draft, designation: e.target.value })} placeholder="Market Analyst" /></Field>
          <Field label="Department">
            <select className={selectCls} value={draft.department_id || ''} onChange={e => setDraft({ ...draft, department_id: Number(e.target.value) })}>
              <option value="">Select department</option>{depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Provider (optional)">
            <select className={selectCls} value={draft.provider_id || ''} onChange={e => setDraft({ ...draft, provider_id: e.target.value || null })}>
              <option value="">-- Not configured --</option>{providers.map(p => <option key={p.provider_id} value={p.provider_id}>{p.label}</option>)}
            </select>
          </Field>
          <Field label="Model ID (optional)"><input className={inputCls} value={draft.model || ''} onChange={e => setDraft({ ...draft, model: e.target.value })} placeholder="gpt-4o-mini" /></Field>
          <Field label="Skills (comma separated)"><input className={inputCls} value={draft.skills || ''} onChange={e => setDraft({ ...draft, skills: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Job Description"><textarea rows={2} className={inputCls} value={draft.job_description || ''} onChange={e => setDraft({ ...draft, job_description: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="System Prompt" hint="Defines the employee's role, boundaries and honesty rules."><textarea rows={5} className={`${inputCls} font-mono-tech text-xs`} value={draft.system_prompt || ''} onChange={e => setDraft({ ...draft, system_prompt: e.target.value })} /></Field></div>
        </div>
        <div className="flex justify-end gap-2 mt-5"><Button onClick={() => setHireOpen(false)}>Cancel</Button><Button variant="primary" onClick={create}><Plus className="w-3.5 h-3.5" />Hire Employee</Button></div>
      </Modal>

      {/* BULK MODEL MODAL */}
      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="BULK MODEL ASSIGNMENT" wide>
        <div className="space-y-4">
          <div className="text-xs text-slate-400">Assign one provider + model to selected employees. Tasks fail honestly if the provider is not configured.</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Provider">
              <select className={selectCls} value={bulk.provider_id} onChange={e => setBulk({ ...bulk, provider_id: e.target.value, model: '' })}>
                {providers.map(p => <option key={p.provider_id} value={p.provider_id}>{p.label} {p.configured ? '● READY' : '○ UNCONFIGURED'}</option>)}
              </select>
            </Field>
            <Field label="Model ID"><input className={inputCls} value={bulk.model} onChange={e => setBulk({ ...bulk, model: e.target.value })} placeholder="gpt-4o-mini / gemini-2.5-flash / qwen2.5:0.5b" /></Field>
          </div>
          <Field label={`Employees (${bulk.employee_ids.length} selected)`}>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-white/10 p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {emps.filter(e => e.status !== 'removed').map(e => (
                <label key={e.id} className="flex items-center gap-2 text-xs text-slate-300 px-2 py-1 rounded hover:bg-white/5 cursor-pointer">
                  <input type="checkbox" checked={bulk.employee_ids.includes(e.id)} onChange={ev =>
                    setBulk(b => ({ ...b, employee_ids: ev.target.checked ? [...b.employee_ids, e.id] : b.employee_ids.filter(x => x !== e.id) }))} />
                  <span className="truncate">{e.name} <span className="text-slate-500 font-mono-tech text-[10px]">{e.employee_id}</span></span>
                </label>
              ))}
            </div>
          </Field>
          <div className="flex justify-end gap-2"><Button onClick={() => setBulkOpen(false)}>Cancel</Button><Button variant="primary" onClick={bulkAssign}>Apply Assignment</Button></div>
        </div>
      </Modal>
    </div>
  )
}
