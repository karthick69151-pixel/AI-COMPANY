import { useEffect, useState } from 'react'
import { ArrowRightLeft, CheckCircle2, Download, Eye, FileCode2, FolderKanban, ListTodo, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react'
import { del, get, patch, post } from '../api'
import { Button, EmptyState, Field, fmtDate, inputCls, Modal, Panel, ProgressBar, SectionTitle, selectCls, StatusBadge } from '../components/ui'
import { SlidingTabs } from '../components/motion'
import type { Department, Employee, Task } from '../types'

const STATUSES = ['', 'pending', 'assigned', 'in_progress', 'waiting_for_approval', 'completed', 'failed']
const SENSITIVE = ['', 'send_email', 'spend_money', 'publish_content', 'delete_file', 'external_api', 'business_commitment', 'modify_production']

export function Tasks({ refreshKey, notify, onRefresh }: {
  refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void; onRefresh: () => void
}) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [depts, setDepts] = useState<Department[]>([])
  const [emps, setEmps] = useState<Employee[]>([])
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<Task | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [transferDept, setTransferDept] = useState(0)
  const [draft, setDraft] = useState<any>({ priority: 'medium', sensitivity: 'internal', max_retries: 2, depends_on: [], attachments: [] })
  const [projectFile, setProjectFile] = useState<{path:string;text:string|null;bytes:number} | null>(null)
  const [projectFileLoading, setProjectFileLoading] = useState(false)

  const load = () => {
    get<Task[]>('/tasks').then(setTasks).catch(() => {})
    get<Department[]>('/departments').then(setDepts).catch(() => {})
    get<Employee[]>('/employees').then(setEmps).catch(() => {})
  }
  useEffect(load, [refreshKey])

  const open = async (t: Task) => {
    setSelected(t)
    setProjectFile(null)
    try { setSelected(await get<Task>(`/tasks/${t.id}`)) } catch { /* keep summary */ }
  }

  const openProjectFile = async (project: string, path: string) => {
    setProjectFileLoading(true)
    try {
      const f = await get<{path:string;text:string|null;bytes:number}>(`/tasks/projects/${encodeURIComponent(project)}/file?path=${encodeURIComponent(path)}`)
      setProjectFile(f)
    } catch (e: any) { notify(e.message, 'err') }
    finally { setProjectFileLoading(false) }
  }

  const downloadProjectFile = (_project: string, path: string, text: string | null) => {
    const blob = new Blob([text ?? 'Binary/preview unavailable'], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = path.split('/').pop() || 'file.txt'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const create = async () => {
    try {
      let action_payload: any = null
      if (draft.action_payload_text) {
        try { action_payload = JSON.parse(draft.action_payload_text) }
        catch { notify('Action payload is not valid JSON', 'err'); return }
      }
      const { action_payload_text, ...rest } = draft
      const body = { ...rest, action_payload, depends_on: typeof rest.depends_on === 'string'
        ? String(rest.depends_on).split(',').map((n: string) => Number(n.trim())).filter(Boolean) : (rest.depends_on || []),
        attachments: typeof rest.attachments === 'string'
          ? String(rest.attachments).split(',').map((s: string) => s.trim()).filter(Boolean) : (rest.attachments || []) }
      await post('/tasks', body)
      setCreateOpen(false); setDraft({ priority: 'medium', sensitivity: 'internal', max_retries: 2, depends_on: [], attachments: [] })
      notify('Task created'); load(); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const act = async (t: Task, path: string, msg: string) => {
    try { await post(`/tasks/${t.id}/${path}`); notify(msg); load(); onRefresh(); if (selected?.id === t.id) open(t) }
    catch (e: any) { notify(e.message, 'err') }
  }

  const transfer = async () => {
    if (!selected || !transferDept) return
    try {
      await post(`/tasks/${selected.id}/transfer`, { department_id: transferDept })
      notify('Task transferred'); setTransferOpen(false); load(); onRefresh(); open(selected)
    } catch (e: any) { notify(e.message, 'err') }
  }

  const setStatus = async (t: Task, status: string) => {
    try { await patch(`/tasks/${t.id}`, { status }); notify(`Status → ${status}`); load(); onRefresh(); open(t) }
    catch (e: any) { notify(e.message, 'err') }
  }

  const remove = async (t: Task) => {
    if (!window.confirm(`Delete task #${t.id}: ${t.title}?`)) return
    try { await del(`/tasks/${t.id}`); notify('Task deleted'); setSelected(null); load(); onRefresh() }
    catch (e: any) { notify(e.message, 'err') }
  }

  const visible = filter ? tasks.filter(t => t.status === filter) : tasks

  return (
    <div className="space-y-5">
      <SectionTitle title="Task Management" subtitle="Create, assign, transfer, retry and review AI work with full logs" icon={ListTodo}
        right={<Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}><Plus className="w-3.5 h-3.5" />New Task</Button>} />

      <SlidingTabs
        layoutId="tasks-status-filter"
        active={filter}
        onChange={setFilter}
        tabs={STATUSES.map(s => ({
          id: s,
          label: s ? s.replace(/_/g, ' ').toUpperCase() : `ALL (${tasks.length})`,
        }))}
      />

      <Panel className="rounded-xl overflow-hidden">
        {visible.length === 0 ? <EmptyState title="No tasks in this view" detail="Create a task or change the status filter." />
          : <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.03] text-[10px] uppercase tracking-widest text-slate-400 font-mono-tech">
                  <tr><th className="px-4 py-3">ID / Title</th><th className="px-3 py-3">Department</th><th className="px-3 py-3">Assignee</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Priority</th><th className="px-3 py-3">Progress</th><th className="px-3 py-3">Created</th><th className="px-3 py-3"></th></tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {visible.map(t => <tr key={t.id} className="hover:bg-cyan-400/[0.03] cursor-pointer" onClick={() => open(t)}>
                    <td className="px-4 py-3"><div className="text-slate-100 font-medium max-w-xs truncate">#{t.id} {t.title}</div>
                      {t.approval_required === 1 && <span className="text-[9px] text-amber-300 font-mono-tech">CEO APPROVAL REQUIRED</span>}</td>
                    <td className="px-3 py-3 text-slate-400 font-mono-tech">{t.department_code || '—'}</td>
                    <td className="px-3 py-3 text-slate-300">{t.employee_name || 'Unassigned'}</td>
                    <td className="px-3 py-3"><StatusBadge status={t.status} /></td>
                    <td className="px-3 py-3 text-slate-300 uppercase text-[10px] font-mono-tech">{t.priority}</td>
                    <td className="px-3 py-3 w-28"><ProgressBar value={t.progress} color={t.status === 'failed' ? 'rose' : t.status === 'waiting_for_approval' ? 'amber' : 'cyan'} /></td>
                    <td className="px-3 py-3 text-[10px] font-mono-tech text-slate-500">{fmtDate(t.created_at).slice(0, 16)}</td>
                    <td className="px-3 py-3 text-right"><button onClick={e => { e.stopPropagation(); remove(t) }} className="text-slate-600 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button></td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
      </Panel>

      {/* TASK DETAIL */}
      <Modal open={!!selected} onClose={() => setSelected(null)} title={`TASK DOSSIER // #${selected?.id || ''}`} wide>
        {selected && <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="text-base font-bold text-white">{selected.title}</h3>
              <div className="text-[11px] font-mono-tech text-slate-500 mt-1">{selected.department_name} · {selected.employee_name || 'Unassigned'} · {selected.priority} · Created {fmtDate(selected.created_at)}</div></div>
            <StatusBadge status={selected.status} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {selected.status !== 'completed' && selected.status !== 'waiting_for_approval' && <>
              <Button size="sm" onClick={() => setStatus(selected, 'pending')}>Set Pending</Button>
              <Button size="sm" onClick={() => setStatus(selected, 'assigned')}>Assign / Queue</Button>
            </>}
            <Button size="sm" variant="primary" onClick={() => { setTransferDept(selected.department_id || 0); setTransferOpen(true) }}><ArrowRightLeft className="w-3.5 h-3.5" />Transfer</Button>
            {(selected.status === 'failed' || selected.status === 'waiting_for_approval') &&
              <Button size="sm" variant="amber" onClick={() => act(selected, 'retry', 'Task queued for retry')}><RefreshCw className="w-3.5 h-3.5" />Retry</Button>}
            {selected.approvals?.filter((a: any) => a.status === 'pending').map((a: any) =>
              <Button key={a.id} size="sm" variant="amber" onClick={() => window.dispatchEvent(new CustomEvent('aic:navigate', { detail: 'approvals' }))}>
                <ShieldAlert className="w-3.5 h-3.5" />Decision Required #{a.id}
              </Button>)}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-white/10 p-3"><div className="text-[10px] uppercase text-slate-500 mb-1">Description</div><p className="text-slate-300 whitespace-pre-wrap">{selected.description || '—'}</p></div>
            <div className="rounded-lg border border-white/10 p-3"><div className="text-[10px] uppercase text-slate-500 mb-1">Instructions</div><p className="text-slate-300 whitespace-pre-wrap">{selected.instructions || '—'}</p></div>
          </div>
          {((selected.depends_on?.length || 0) > 0 || (selected.attachments?.length || 0) > 0 || selected.deadline) &&
            <div className="text-[11px] font-mono-tech text-slate-400 flex flex-wrap gap-4">
              {(selected.depends_on?.length || 0) > 0 && <span>DEPENDS ON: {(selected.depends_on || []).map(i => `#${i}`).join(', ')}</span>}
              {(selected.attachments?.length || 0) > 0 && <span>ATTACHMENTS: {(selected.attachments || []).join(', ')}</span>}
              {selected.deadline && <span>DEADLINE: {fmtDate(selected.deadline)}</span>}
            </div>}
          {selected.project && <div className="rounded-lg border border-cyan-400/25 bg-cyan-500/[0.04] p-4">
            <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold mb-2 flex items-center gap-1.5"><FolderKanban className="w-3.5 h-3.5" />Real Deliverable Project (local workspace)</div>
            <div className="text-xs text-slate-300 mb-3">Project: <span className="font-mono-tech text-cyan-200">{selected.project.name}</span> ? {selected.project.file_count} file(s) ? saved under <span className="font-mono-tech">data/projects/</span></div>
            <div className="max-h-48 overflow-y-auto space-y-1 mb-3">
              {selected.project.files.map(f => <div key={f.path} className="flex items-center justify-between gap-2 rounded border border-white/5 px-2 py-1.5 text-[11px]">
                <div className="min-w-0 flex items-center gap-2 text-slate-300"><FileCode2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" /><span className="truncate font-mono-tech">{f.path}</span><span className="text-slate-500 shrink-0">{f.bytes}b</span></div>
                <button className="text-cyan-300 hover:text-cyan-100 inline-flex items-center gap-1 shrink-0" onClick={() => openProjectFile(selected.project!.name, f.path)}><Eye className="w-3.5 h-3.5" />View</button>
              </div>)}
            </div>
            {projectFileLoading && <div className="text-[11px] text-slate-400">Loading file...</div>}
            {projectFile && <div className="rounded border border-white/10 bg-black/20">
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10">
                <div className="text-[11px] font-mono-tech text-slate-300 truncate">{projectFile.path} ? {projectFile.bytes}b</div>
                <button className="text-[11px] text-cyan-300 hover:text-cyan-100 inline-flex items-center gap-1" onClick={() => downloadProjectFile(selected.project!.name, projectFile.path, projectFile.text)}><Download className="w-3.5 h-3.5" />Download</button>
              </div>
              <pre className="text-[11px] text-slate-200 whitespace-pre-wrap font-mono-tech leading-relaxed p-3 max-h-72 overflow-auto">{projectFile.text ?? 'Binary/preview unavailable. File is saved in data/projects.'}</pre>
            </div>}
          </div>}
          {selected.result_text && <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/[0.04] p-4">
            <div className="text-[10px] uppercase tracking-widest text-emerald-300 font-bold mb-2 flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" />Completed Result</div>
            <pre className="text-xs text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">{selected.result_text}</pre>
          </div>}
          {selected.error_text && <div className="rounded-lg border border-rose-500/35 bg-rose-500/[0.05] p-3 text-xs text-rose-300 whitespace-pre-wrap">{selected.error_text}</div>}
          <SectionTitle title="Execution Logs" icon={ListTodo} />
          <div className="space-y-1 max-h-56 overflow-y-auto font-mono-tech text-[11px]">
            {selected.logs?.map(l => <div key={l.id} className={`px-2.5 py-1.5 rounded border border-white/5 ${l.level === 'error' ? 'text-rose-300 bg-rose-500/5' : l.level === 'success' ? 'text-emerald-300 bg-emerald-500/5' : 'text-slate-400'}`}>
              [{fmtDate(l.created_at).slice(11, 19)}] {l.message}
            </div>)}
          </div>
          {(selected.messages?.length || 0) > 0 && <>
            <SectionTitle title="Agent Communications" icon={ListTodo} />
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {(selected.messages || []).map((m: any, i: number) => <div key={i} className="rounded-lg border border-white/10 p-3 text-xs text-slate-300 whitespace-pre-wrap">{m.content}</div>)}
            </div>
          </>}
        </div>}
      </Modal>

      {/* CREATE TASK */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="CREATE CEO TASK" wide>
        <div className="rounded-lg border border-cyan-400/20 bg-cyan-500/[0.04] p-3 text-[11px] text-slate-300 mb-4">
          <span className="text-cyan-300 font-semibold">MNC delivery mode:</span> for build requests (website/app/code), the assigned AI team should return real deliverable files. Files are saved locally under <span className="font-mono-tech">data/projects/</span> and shown in Task Dossier. Deployment/publishing still needs CEO approval.
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><Field label="Title"><input className={inputCls} value={draft.title || ''} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="Build a company website landing page" /></Field></div>
          <Field label="Department"><select className={selectCls} value={draft.department_id || ''} onChange={e => setDraft({ ...draft, department_id: Number(e.target.value) || null })}>
            <option value="">-- Infer from employee --</option>{depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select></Field>
          <Field label="Assign to AI Employee"><select className={selectCls} value={draft.assigned_employee_id || ''} onChange={e => setDraft({ ...draft, assigned_employee_id: Number(e.target.value) || null })}>
            <option value="">-- Unassigned --</option>{emps.filter(e => e.status === 'active').map(e => <option key={e.id} value={e.id}>{e.name} ({e.employee_id})</option>)}
          </select></Field>
          <Field label="Priority"><select className={selectCls} value={draft.priority} onChange={e => setDraft({ ...draft, priority: e.target.value })}>
            {['low', 'medium', 'high', 'critical'].map(p => <option key={p}>{p}</option>)}
          </select></Field>
          <Field label="Sensitivity"><select className={selectCls} value={draft.sensitivity} onChange={e => setDraft({ ...draft, sensitivity: e.target.value })}>
            <option value="internal">Internal (no approval)</option><option value="sensitive">Sensitive (CEO approval)</option><option value="critical">Critical (CEO approval)</option>
          </select></Field>
          <Field label="Sensitive Action Type" hint="If set, an approval request is created immediately before any side effect.">
            <select className={selectCls} value={draft.action_type || ''} onChange={e => setDraft({ ...draft, action_type: e.target.value || null })}>
              {SENSITIVE.map(s => <option key={s} value={s}>{s || '-- None --'}</option>)}
            </select>
          </Field>
          <Field label="Deadline (ISO datetime)"><input className={inputCls} placeholder="2026-12-31T17:00:00Z" value={draft.deadline || ''} onChange={e => setDraft({ ...draft, deadline: e.target.value || null })} /></Field>
          <div className="sm:col-span-2"><Field label="Description"><textarea rows={2} className={inputCls} value={draft.description || ''} onChange={e => setDraft({ ...draft, description: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="Instructions"><textarea rows={4} className={inputCls} value={draft.instructions || ''} onChange={e => setDraft({ ...draft, instructions: e.target.value })} /></Field></div>
          <Field label="Action Payload (JSON)" hint="Required for send_email / spend_money / external_api etc."><textarea rows={3} className={`${inputCls} font-mono-tech text-xs`} value={draft.action_payload_text || ''} onChange={e => setDraft({ ...draft, action_payload_text: e.target.value })} placeholder='{"to":"...","subject":"...","body":"..."}' /></Field>
          <div className="space-y-3">
            <Field label="Depends On (task IDs, comma separated)"><input className={inputCls} value={draft.depends_on || ''} onChange={e => setDraft({ ...draft, depends_on: e.target.value })} /></Field>
            <Field label="Attachments / References (comma separated)"><input className={inputCls} value={draft.attachments || ''} onChange={e => setDraft({ ...draft, attachments: e.target.value })} /></Field>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
          <Button variant="primary" onClick={create}>Create Task</Button>
        </div>
      </Modal>

      {/* TRANSFER */}
      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title="TRANSFER TASK TO DEPARTMENT">
        <div className="space-y-4">
          <Field label="Target Department">
            <select className={selectCls} value={transferDept} onChange={e => setTransferDept(Number(e.target.value))}>
              {depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <p className="text-xs text-slate-400">The task will be reassigned to the target department's head (or first active employee).</p>
          <div className="flex justify-end gap-2"><Button onClick={() => setTransferOpen(false)}>Cancel</Button><Button variant="primary" onClick={transfer}>Confirm Transfer</Button></div>
        </div>
      </Modal>
    </div>
  )
}
