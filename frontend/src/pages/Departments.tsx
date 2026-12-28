import { useEffect, useState } from 'react'
import { Building2, Pause, Play, Users } from 'lucide-react'
import { get, patch } from '../api'
import { Button, DeptIcon, EmptyState, fmtDate, Panel, ProgressBar, SectionTitle, StatusBadge } from '../components/ui'
import { StaggerGrid, StaggerItem } from '../components/motion'
import type { Department, Employee, Task } from '../types'

export function Departments({ initialId, refreshKey, notify }: {
  initialId?: number; refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void
}) {
  const [depts, setDepts] = useState<Department[]>([])
  const [selected, setSelected] = useState<number | null>(initialId ?? null)
  const [employees, setEmployees] = useState<Employee[]>([])
  const [tasks, setTasks] = useState<Task[]>([])

  const load = () => get<Department[]>('/departments').then(d => {
    setDepts(d)
    if (selected && d.some(x => x.id === selected)) {
      setSelected(selected)
    } else if (!selected && d.length) setSelected(initialId || d[1]?.id || d[0].id)
  }).catch(() => {})
  useEffect(() => { load() }, [refreshKey])

  useEffect(() => {
    if (!selected) return
    get<Employee[]>('/employees').then(e => setEmployees(e.filter(x => x.department_id === selected && x.status !== 'removed'))).catch(() => {})
    get<Task[]>('/tasks').then(t => setTasks(t.filter(x => x.department_id === selected).slice(0, 12))).catch(() => {})
  }, [selected, refreshKey])

  const d = depts.find(x => x.id === selected)
  const toggle = async () => {
    if (!d) return
    try {
      await patch(`/departments/${d.id}/status`, { status: d.status === 'active' ? 'paused' : 'active' })
      notify(`${d.name} ${d.status === 'active' ? 'paused' : 'activated'}`); load()
    } catch (e: any) { notify(e.message, 'err') }
  }

  return (
    <div className="space-y-5">
      <SectionTitle title="Department Command" subtitle="Independent workspaces with employees, tasks, reports and activity history" icon={Building2} />
      <StaggerGrid className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {depts.map(x => (
          <StaggerItem key={x.id}>
            <Panel
              spotlight
              glow={selected === x.id}
              onClick={() => setSelected(x.id)}
              className={`rounded-xl p-3.5 text-left transition-colors h-full ${selected === x.id ? 'border-cyan-400/70' : 'hover:border-cyan-400/35'}`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-lg border" style={{ color: x.accent, borderColor: `${x.accent}44`, background: `${x.accent}14` }}>
                  <DeptIcon name={x.icon} className="w-4 h-4" />
                </div>
                <span className="text-[10px] font-mono-tech text-slate-500">{x.code}</span>
              </div>
              <div className="text-xs font-semibold text-slate-100 mt-3 truncate">{x.name}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{x.employees?.length ?? 0} employees · {x.task_stats?.total ?? 0} tasks</div>
              <div className="mt-2.5"><ProgressBar value={x.performance || 0} /></div>
            </Panel>
          </StaggerItem>
        ))}
      </StaggerGrid>

      {d && <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="xl:col-span-2 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-xl border" style={{ color: d.accent, borderColor: `${d.accent}55`, background: `${d.accent}14` }}>
                <DeptIcon name={d.icon} className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-white">{d.name}</h2>
                  <StatusBadge status={d.status} />
                </div>
                <p className="text-xs text-slate-400 mt-0.5">{d.description}</p>
              </div>
            </div>
            <Button variant={d.status === 'active' ? 'amber' : 'emerald'} onClick={toggle}>
              {d.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {d.status === 'active' ? 'Pause Dept' : 'Activate Dept'}
            </Button>
          </div>

          <SectionTitle title="Department Employees" icon={Users} />
          {employees.length === 0 ? <EmptyState title="No employees" detail="Hire AI employees for this department." />
            : <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {employees.map(e => <div key={e.id} className="rounded-lg border border-white/10 bg-white/[0.02] p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">{e.name} <span className="text-slate-500 font-mono-tech text-[10px]">{e.employee_id}</span></div>
                    <div className="text-[10px] text-slate-400 truncate">{e.designation}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <StatusBadge status={e.status} />
                    <div className="text-[9px] font-mono-tech text-slate-500 mt-1">{e.configured ? `${e.provider_id}/${e.model}` : 'NO MODEL'}</div>
                  </div>
                </div>)}
              </div>}

          <SectionTitle title="Recent Tasks & Reports" icon={Building2} />
          {tasks.length === 0 ? <EmptyState title="No tasks yet" detail="Assign tasks from the Tasks workspace." />
            : <div className="space-y-2">
                {tasks.map(t => <div key={t.id} className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-200 truncate">#{t.id} {t.title}</span>
                    <StatusBadge status={t.status} />
                  </div>
                  {t.result_text && <p className="text-[11px] text-slate-400 mt-2 whitespace-pre-wrap line-clamp-4 border-l-2 border-cyan-400/30 pl-2">{t.result_text}</p>}
                  {t.error_text && <p className="text-[11px] text-rose-300 mt-1.5">{t.error_text}</p>}
                  <div className="text-[10px] font-mono-tech text-slate-600 mt-1.5">{fmtDate(t.created_at)} · {t.employee_name || 'Unassigned'}</div>
                </div>)}
              </div>}
        </Panel>

        <Panel className="rounded-xl p-5">
          <SectionTitle title="Department Activity" subtitle="Scoped event history" icon={Building2} />
          {!d.activity?.length ? <EmptyState title="No activity yet" detail="Events for this department appear here." />
            : <div className="space-y-2 max-h-[600px] overflow-y-auto">
                {d.activity.map((a: any) => <div key={a.id} className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                  <div className="text-xs text-slate-200">{a.title}</div>
                  <div className="text-[10px] font-mono-tech text-slate-500 mt-1">{fmtDate(a.created_at)} · {a.actor}</div>
                </div>)}
              </div>}
          <div className="mt-5 pt-4 border-t border-white/10 space-y-2 text-xs">
            <div className="flex justify-between"><span className="text-slate-400">Total tasks</span><span className="font-mono-tech text-slate-200">{d.task_stats?.total ?? 0}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Completed</span><span className="font-mono-tech text-emerald-300">{d.task_stats?.completed ?? 0}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Active</span><span className="font-mono-tech text-cyan-300">{d.task_stats?.active ?? 0}</span></div>
          </div>
        </Panel>
      </div>}
    </div>
  )
}
