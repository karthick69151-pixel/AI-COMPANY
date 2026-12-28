import { useEffect, useState } from 'react'
import { Download, GitBranch, RefreshCw, ShieldCheck, Workflow } from 'lucide-react'
import { get } from '../api'
import { Button, MetricCard, Panel, SectionTitle } from '../components/ui'

interface Stage { code: string; name: string; owner: string; gate: string; artifacts: string }
interface Escalation { level: string; owner: string; response_target: string; scope: string }
interface DeliveryModel {
  company: string
  operating_model: string
  stages: Stage[]
  escalation: Escalation[]
  principles: string[]
  approval_types: string[]
  delivery_root: string
  note: string
}
interface StatusReport {
  company: string
  generated_at: string
  organization: { active_employees: number; departments: number }
  tasks: Record<string, number>
  approvals: Record<string, number>
  pending_ceo_approvals: number
  open_work: { id: number; title: string; status: string; progress: number }[]
  recent_completed: { id: number; title: string; completed_at: string | null }[]
  disclosure: string
}

export function Delivery({ refreshKey, notify }: { refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void }) {
  const [model, setModel] = useState<DeliveryModel | null>(null)
  const [report, setReport] = useState<StatusReport | null>(null)
  const [loading, setLoading] = useState(false)

  const load = () => {
    setLoading(true)
    Promise.all([get<DeliveryModel>('/delivery/model'), get<StatusReport>('/delivery/status-report')])
      .then(([m, r]) => { setModel(m); setReport(r) })
      .catch(e => notify(e.message, 'err'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [refreshKey])

  const downloadReport = () => {
    if (!report || !model) return
    const lines = [
      `# ${report.company} — Delivery Status Report`,
      `Generated (UTC): ${report.generated_at}`,
      '',
      `Active employees: ${report.organization.active_employees} · Departments: ${report.organization.departments}`,
      '',
      '## Task Pipeline',
      ...Object.entries(report.tasks).map(([k, v]) => `- ${k}: ${v}`),
      '',
      `## Pending CEO Approvals: ${report.pending_ceo_approvals}`,
      '',
      '## Delivery Stages',
      ...model.stages.map(s => `- ${s.code} ${s.name} (${s.owner}): ${s.gate}`),
      '',
      '## Escalation Matrix',
      ...model.escalation.map(e => `- ${e.level} ${e.owner} — ${e.response_target}: ${e.scope}`),
      '',
      report.disclosure,
    ]
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/markdown;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'Atlas-Global-Status-Report.md'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Delivery Governance"
        subtitle="MNC engagement lifecycle, stage gates, escalation matrix and grounded status reporting"
        icon={Workflow}
        right={<Button size="sm" onClick={load} disabled={loading}><RefreshCw className="w-3.5 h-3.5" />Refresh</Button>}
      />

      <div className="rounded-lg border border-cyan-400/20 bg-cyan-500/[0.04] p-3 text-[11px] text-slate-300">
        <span className="text-cyan-300 font-semibold">{model?.company || 'Atlas Global Technologies'}</span> — {model?.operating_model || 'MNC-style multi-department delivery'}. Local project files are deliverables, not live deployments; publishing/production changes require CEO approval.
      </div>

      {report && <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard label="Active Employees" value={report.organization.active_employees} sub="Verified roster" icon={ShieldCheck} accent="cyan" />
        <MetricCard label="Departments" value={report.organization.departments} sub="Full HQ structure" icon={GitBranch} accent="emerald" />
        <MetricCard label="Completed Tasks" value={report.tasks['completed'] || 0} sub="From task queue" icon={Workflow} accent="cyan" />
        <MetricCard label="Pending CEO Approvals" value={report.pending_ceo_approvals} sub="Mandatory gate" icon={ShieldCheck} accent="amber" />
      </div>}

      {model && <Panel className="rounded-xl p-4 space-y-3">
        <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold">Stage-Gate Delivery Lifecycle</div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {model.stages.map(s => <div key={s.code} className="rounded-lg border border-white/10 bg-black/20 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono-tech font-bold text-cyan-300">{s.code}</span>
              <span className="text-[9px] uppercase tracking-wider text-slate-500">GATE</span>
            </div>
            <div className="text-xs font-semibold text-white leading-snug">{s.name}</div>
            <div className="text-[10px] text-slate-400"><span className="text-slate-500">Owner:</span> {s.owner}</div>
            <div className="text-[10px] text-slate-300 leading-relaxed">{s.gate}</div>
            <div className="text-[9px] font-mono-tech text-cyan-300/70 break-words">{s.artifacts}</div>
          </div>)}
        </div>
      </Panel>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {model && <Panel className="rounded-xl p-4 space-y-3">
          <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold">Escalation Matrix</div>
          <div className="space-y-2">
            {model.escalation.map(e => <div key={e.level} className="rounded border border-white/5 bg-black/20 p-3 text-[11px]">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono-tech font-bold text-cyan-300">{e.level} · {e.owner}</span>
                <span className="text-slate-400">{e.response_target}</span>
              </div>
              <div className="text-slate-300">{e.scope}</div>
            </div>)}
          </div>
          <p className="text-[10px] text-slate-500">Response targets are operating guidelines, not verified historical attainment metrics.</p>
        </Panel>}

        {model && <Panel className="rounded-xl p-4 space-y-3">
          <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold">Operating Principles & CEO Approval Gate</div>
          <ul className="space-y-2 text-[11px] text-slate-300">
            {model.principles.map(p => <li key={p} className="leading-relaxed">• {p}</li>)}
          </ul>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {model.approval_types.map(a => <span key={a} className="text-[9px] font-mono-tech rounded border border-amber-400/25 bg-amber-500/[0.06] text-amber-200 px-2 py-1">{a}</span>)}
          </div>
        </Panel>}
      </div>

      {report && <Panel className="rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold">Grounded Status Report</div>
            <div className="text-[10px] text-slate-500 mt-0.5">Generated {report.generated_at} UTC · from verified database records</div>
          </div>
          <Button size="sm" onClick={downloadReport}><Download className="w-3.5 h-3.5" />Download .md</Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
          <div className="rounded border border-white/5 bg-black/20 p-3">
            <div className="text-slate-400 mb-1.5">Open Work</div>
            {report.open_work.length ? report.open_work.map(w => <div key={w.id} className="text-slate-200 truncate">#{w.id} {w.title} · {w.status} ({w.progress}%)</div>)
              : <div className="text-slate-500">None</div>}
          </div>
          <div className="rounded border border-white/5 bg-black/20 p-3">
            <div className="text-slate-400 mb-1.5">Recently Completed</div>
            {report.recent_completed.length ? report.recent_completed.slice(0, 8).map(w => <div key={w.id} className="text-slate-200 truncate">#{w.id} {w.title}</div>)
              : <div className="text-slate-500">None</div>}
          </div>
        </div>
        <p className="text-[10px] text-slate-400 leading-relaxed">{report.disclosure}</p>
      </Panel>}
    </div>
  )
}
