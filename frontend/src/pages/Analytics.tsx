import { useEffect, useState } from 'react'
import { Activity, BarChart3, FileText, ShieldCheck, ShieldAlert, Monitor } from 'lucide-react'
import { get, post } from '../api'
import { Button, EmptyState, MetricCard, MiniBars, Panel, SectionTitle, StatusBadge, fmtDate } from '../components/ui'
import { SlidingTabs, StaggerGrid, StaggerItem } from '../components/motion'

export function Analytics({ refreshKey }: { refreshKey: number }) {
  const [summary, setSummary] = useState<any>(null)
  const [reports, setReports] = useState<any>(null)
  const [activity, setActivity] = useState<any[]>([])
  const [audit, setAudit] = useState<any[]>([])
  const [sessions, setSessions] = useState<any[]>([])
  const [integrity, setIntegrity] = useState<any>(null)
  const [notice, setNotice] = useState('')
  const [tab, setTab] = useState<'performance' | 'reports' | 'activity' | 'audit' | 'security'>('performance')

  const loadSessions = () => get('/auth/sessions').then(d => setSessions(d.sessions || [])).catch(() => {})
  useEffect(() => {
    get('/analytics/summary').then(setSummary).catch(() => {})
    get('/analytics/reports').then(setReports).catch(() => {})
    get('/analytics/activity').then(setActivity).catch(() => {})
    get('/analytics/audit').then(setAudit).catch(() => {})
    loadSessions()
    get('/analytics/audit/verify').then(setIntegrity).catch(() => {})
  }, [refreshKey])

  const revokeOthers = async () => {
    try {
      const r = await post('/auth/revoke-sessions')
      setNotice(`Revoked ${r.revoked} other active session(s).`)
      loadSessions()
    } catch (e: any) { setNotice(e.message) }
  }

  return (
    <div className="space-y-5">
      <SectionTitle title="Analytics, Reports & Audit" subtitle="Real execution metrics, completed work products and complete CEO audit trail" icon={BarChart3}
        right={
          <SlidingTabs
            layoutId="analytics-tabs"
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'performance', label: 'PERFORMANCE' },
              { id: 'reports', label: 'REPORTS' },
              { id: 'activity', label: 'ACTIVITY' },
              { id: 'audit', label: 'AUDIT' },
              { id: 'security', label: 'SECURITY' },
            ]}
          />
        } />

      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StaggerItem><MetricCard label="Total Tokens" value={summary?.totals?.tokens || 0} icon={Activity} accent="cyan" /></StaggerItem>
        <StaggerItem><MetricCard label="Model Calls" value={summary?.totals?.calls || 0} icon={BarChart3} accent="violet" /></StaggerItem>
        <StaggerItem><MetricCard label="Est. Cost (USD)" value={summary?.totals?.cost || 0} icon={ShieldCheck} accent="emerald" /></StaggerItem>
      </StaggerGrid>

      {tab === 'performance' && <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel className="rounded-xl p-5">
          <SectionTitle title="Agent Runs & Success Rate" icon={BarChart3} />
          {summary?.employees?.some((e: any) => e.runs > 0)
            ? <MiniBars data={summary.employees.filter((e: any) => e.runs > 0).map((e: any) => ({
                label: e.name, value: e.runs, color: e.success_rate >= 80 ? 'bg-emerald-400' : 'bg-amber-400' }))} />
            : <EmptyState title="No executions yet" detail="Configure a real model and run tasks to see analytics." />}
        </Panel>
        <Panel className="rounded-xl p-5">
          <SectionTitle title="Approval Outcomes" icon={ShieldCheck} />
          {summary?.approvals?.length ? <MiniBars data={summary.approvals.map((a: any) => ({
            label: a.status.replace('_', ' '), value: a.count,
            color: a.status === 'approved' ? 'bg-emerald-400' : a.status === 'pending' ? 'bg-amber-400' : 'bg-rose-400' }))} />
            : <EmptyState title="No approvals yet" detail="CEO approval decisions appear here." />}
          <div className="mt-6"><SectionTitle title="Daily Token Usage" icon={Activity} />
            {summary?.usage_daily?.length ? <MiniBars data={summary.usage_daily.slice(0, 10).map((d: any) => ({ label: d.day, value: d.tokens }))} />
              : <div className="text-xs text-slate-500">No token usage recorded.</div>}
          </div>
        </Panel>
      </div>}

      {tab === 'reports' && <Panel className="rounded-xl p-5">
        <SectionTitle title="Completed Task Results & Final Reports" icon={FileText} />
        {!reports?.completed_tasks?.length && !reports?.final_reports?.length
          ? <EmptyState title="No completed results" detail="Completed AI task outputs and COO final reports are archived here." />
          : <div className="space-y-4 max-h-[680px] overflow-y-auto">
              {reports.final_reports.map((w: any) => <div key={`w${w.id}`} className="rounded-xl border border-cyan-400/30 bg-cyan-500/[0.04] p-4">
                <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-cyan-200">COO FINAL REPORT // {w.title}</span><StatusBadge status={w.status} /></div>
                <pre className="text-xs text-slate-200 whitespace-pre-wrap mt-2 font-sans">{w.final_report}</pre>
              </div>)}
              {reports.completed_tasks.map((t: any) => <div key={`t${t.id}`} className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-100">#{t.id} {t.title}</span><span className="text-[10px] font-mono-tech text-slate-500">{t.department} · {t.employee_name}</span></div>
                <pre className="text-xs text-slate-400 whitespace-pre-wrap mt-2 font-sans max-h-48 overflow-y-auto">{t.result_text}</pre>
              </div>)}
            </div>}
      </Panel>}

      {tab === 'activity' && <Panel className="rounded-xl p-5">
        <SectionTitle title="Company Activity Stream" icon={Activity} />
        <div className="space-y-1 max-h-[650px] overflow-y-auto font-mono-tech text-[11px]">
          {activity.map(a => <div key={a.id} className={`flex gap-3 px-3 py-1.5 rounded border-l-2 ${a.severity === 'error' || a.severity === 'critical' ? 'border-rose-500/60 text-rose-300' : a.severity === 'warn' ? 'border-amber-400/60 text-amber-200' : a.severity === 'success' ? 'border-emerald-400/50 text-emerald-300' : 'border-cyan-400/30 text-slate-400'}`}>
            <span className="text-slate-600 shrink-0">{fmtDate(a.created_at)}</span><span>{a.event_type}</span><span className="text-slate-200 truncate">{a.title}</span><span className="text-slate-600 shrink-0 ml-auto">{a.actor}</span>
          </div>)}
        </div>
      </Panel>}

      {tab === 'audit' && <Panel className="rounded-xl p-5">
        <SectionTitle title="Security Audit Log" subtitle="Immutable record of CEO actions and system events" icon={ShieldCheck} />
        <div className="overflow-x-auto max-h-[650px]">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-widest text-slate-400 font-mono-tech bg-white/[0.03]">
              <tr><th className="px-3 py-2">Time</th><th className="px-3 py-2">Actor</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Entity</th><th className="px-3 py-2">IP</th><th className="px-3 py-2">Details</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {audit.map(a => <tr key={a.id}>
                <td className="px-3 py-2 font-mono-tech text-[10px] text-slate-500">{fmtDate(a.created_at)}</td>
                <td className="px-3 py-2 text-slate-200">{a.actor}</td>
                <td className="px-3 py-2 font-mono-tech text-cyan-300">{a.action}</td>
                <td className="px-3 py-2 text-slate-400">{a.entity_type} #{a.entity_id || '—'}</td>
                <td className="px-3 py-2 font-mono-tech text-slate-500">{a.ip_address}</td>
                <td className="px-3 py-2 text-slate-500 max-w-xs truncate">{a.details_json}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </Panel>}

      {tab === 'security' && <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel className="rounded-xl p-5">
          <SectionTitle title="Active CEO Sessions" subtitle="Sign out any other device or browser" icon={Monitor}
            right={<Button variant="ghost" onClick={revokeOthers} disabled={sessions.filter((s: any) => !s.current).length === 0}>
              <ShieldAlert className="w-3.5 h-3.5" />Revoke Other Sessions
            </Button>} />
          {notice && <div className="text-[11px] font-mono-tech text-[#e8d09f] mb-3">{notice}</div>}
          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {sessions.length === 0 ? <EmptyState title="No active sessions" detail="Session list is unavailable." />
              : sessions.map((s: any) => <div key={s.id}
                className={`rounded-lg border px-3 py-2.5 flex items-center justify-between gap-3 ${s.current ? 'border-[#d4af6a]/40 bg-[#d4af6a]/[0.06]' : 'border-white/10 bg-white/[0.02]'}`}>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                    {s.current ? 'THIS SESSION' : `SESSION #${s.id}`}
                    {s.current && <StatusBadge status="active" />}
                  </div>
                  <div className="text-[10px] font-mono-tech text-slate-500 mt-1 truncate">
                    IP {s.ip_address || '—'} · LAST SEEN {fmtDate(s.last_seen_at)} · EXPIRES {fmtDate(s.expires_at)}
                  </div>
                </div>
              </div>)}
          </div>
        </Panel>
        <Panel className="rounded-xl p-5">
          <SectionTitle title="Security Events" subtitle="Authentication, CSRF and session revocation audits" icon={ShieldCheck}
            right={integrity && <StatusBadge status={integrity.ok ? 'completed' : 'failed'} />} />
          {integrity && <div className={`mb-3 rounded-lg border px-3 py-2 text-[10px] font-mono-tech ${
            integrity.ok ? 'border-emerald-400/30 bg-emerald-500/[0.06] text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/[0.06] text-rose-300'}`}>
            AUDIT CHAIN {integrity.ok ? 'VERIFIED' : `TAMPER DETECTED AT #${integrity.broken_at}`} ·
            {' '}{integrity.checked} HMAC-CHAINED ENTRIES{integrity.legacy ? ` · ${integrity.legacy} LEGACY` : ''}
          </div>}
          {(() => {
            const events = audit.filter(a => /login|csrf|revoke|setup|approval/.test(a.action || ''))
            return events.length === 0 ? <EmptyState title="No security events yet" detail="Sign-ins, blocked cross-origin requests and session revocations appear here." />
              : <div className="space-y-1 max-h-[460px] overflow-y-auto font-mono-tech text-[11px]">
                {events.slice(0, 80).map(a => <div key={a.id}
                  className={`flex gap-3 px-3 py-1.5 rounded border-l-2 ${/blocked|lockout|throttled/.test(a.action) ? 'border-rose-500/60 text-rose-300' : 'border-emerald-400/40 text-slate-400'}`}>
                  <span className="text-slate-600 shrink-0">{fmtDate(a.created_at)}</span>
                  <span className="text-slate-200 shrink-0">{a.action}</span>
                  <span className="truncate">{a.actor} · {a.ip_address || '—'}</span>
                </div>)}
              </div>
          })()}
        </Panel>
      </div>}
    </div>
  )
}
