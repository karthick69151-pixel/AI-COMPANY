import { useEffect, useState } from 'react'
import { Check, FileWarning, ShieldAlert, X, Edit3 } from 'lucide-react'
import { get, post } from '../api'
import { Button, EmptyState, Field, fmtDate, inputCls, Modal, Panel, SectionTitle, StatusBadge } from '../components/ui'
import { SlidingTabs, StaggerGrid, StaggerItem } from '../components/motion'
import type { Approval } from '../types'

export function Approvals({ refreshKey, notify, onRefresh }: {
  refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void; onRefresh: () => void
}) {
  const [items, setItems] = useState<Approval[]>([])
  const [tab, setTab] = useState<'pending' | 'history'>('pending')
  const [note, setNote] = useState('')
  const [active, setActive] = useState<Approval | null>(null)

  const load = () => get<Approval[]>(`/approvals${tab === 'pending' ? '?status=pending' : ''}`).then(setItems).catch(() => {})
  useEffect(() => { load() }, [refreshKey, tab])

  const decide = async (a: Approval, decision: string) => {
    try {
      await post(`/approvals/${a.id}/decide`, { decision, note })
      notify(`CEO ${decision.replace('_', ' ')} for approval #${a.id}`)
      setActive(null); setNote(''); load(); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const pendingCount = items.filter(a => a.status === 'pending').length

  return (
    <div className="space-y-5">
      <SectionTitle title="CEO Approval Gateway" subtitle="Backend-enforced gate — no AI agent can bypass this queue" icon={ShieldAlert}
        right={
          <SlidingTabs
            layoutId="approvals-tabs"
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'pending', label: 'PENDING', badge: pendingCount },
              { id: 'history', label: 'HISTORY' },
            ]}
          />
        } />

      <Panel className="rounded-xl p-4 border-amber-400/20 bg-amber-500/[0.03] text-xs text-amber-100/80">
        <strong className="text-amber-300">MANDATORY HUMAN AUTHORITY:</strong> Sending emails, spending money, publishing content, deleting files,
        external API calls, business commitments and production modifications are blocked until you explicitly approve them.
        Approval executes only configured, allowlisted side effects; otherwise it records the decision honestly without claiming external execution.
      </Panel>

      {items.length === 0 ? <Panel className="rounded-xl"><EmptyState
        title={tab === 'pending' ? 'No pending approvals' : 'No approval history'}
        detail={tab === 'pending' ? 'Sensitive actions requested by agents or CEO-created sensitive tasks appear here.' : 'Decisions are logged here with full audit trail.'} /></Panel>
        : <StaggerGrid className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {items.map(a => <StaggerItem key={a.id}><Panel spotlight className={`rounded-xl p-4 h-full ${a.status === 'pending' ? 'border-amber-400/35' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileWarning className={`w-4 h-4 ${a.status === 'pending' ? 'text-amber-300' : 'text-slate-400'}`} />
                    <span className="text-sm font-semibold text-slate-100 truncate">{a.action_summary}</span>
                  </div>
                  <div className="text-[10px] font-mono-tech text-slate-500 mt-1">
                    #{a.id} · {a.action_type.toUpperCase()} · {a.sensitivity.toUpperCase()} · {fmtDate(a.created_at)}
                  </div>
                </div>
                <StatusBadge status={a.status} />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-white/[0.02] border border-white/10 px-2.5 py-2"><span className="text-slate-500 block text-[9px] uppercase">Requested By</span><span className="text-slate-200">{a.requested_by_name}</span></div>
                <div className="rounded-lg bg-white/[0.02] border border-white/10 px-2.5 py-2"><span className="text-slate-500 block text-[9px] uppercase">Linked Task</span><span className="text-slate-200 truncate block">{a.task_title || `Task #${a.task_id || '—'}`}</span></div>
              </div>
              <details className="mt-3 rounded-lg border border-white/10 bg-black/30 px-3 py-2">
                <summary className="text-[10px] uppercase tracking-widest text-cyan-300 cursor-pointer font-mono-tech">Full Action Details</summary>
                <pre className="text-[11px] text-slate-300 whitespace-pre-wrap mt-2 font-mono-tech">{JSON.stringify(a.details, null, 2)}</pre>
              </details>
              {a.decision_note && <div className="mt-2 text-xs text-slate-400 border-l-2 border-violet-400/40 pl-2">CEO note: {a.decision_note}</div>}
              {a.execution_result && <div className="mt-2 text-xs text-emerald-300/90 border-l-2 border-emerald-400/40 pl-2">Execution: {a.execution_result}</div>}
              {a.status === 'pending'
                ? <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-white/10">
                    <Button size="sm" variant="emerald" onClick={() => decide(a, 'approved')}><Check className="w-3.5 h-3.5" />Approve</Button>
                    <Button size="sm" variant="danger" onClick={() => { setActive(a); setNote('') }}><X className="w-3.5 h-3.5" />Reject</Button>
                    <Button size="sm" variant="amber" onClick={() => { setActive(a); setNote('') }}><Edit3 className="w-3.5 h-3.5" />Request Modification</Button>
                  </div>
                : <div className="text-[10px] font-mono-tech text-slate-500 mt-3">Decided by {a.decided_by} · {fmtDate(a.decided_at)}</div>}
            </Panel></StaggerItem>)}
          </StaggerGrid>}

      <Modal open={!!active} onClose={() => setActive(null)} title={`CEO DECISION // APPROVAL #${active?.id || ''}`}>
        <div className="space-y-4">
          <p className="text-xs text-slate-400">Action: <span className="text-slate-200">{active?.action_summary}</span> ({active?.action_type})</p>
          <Field label="Reason / Modification Instructions">
            <textarea rows={4} className={inputCls} placeholder="Explain why this is rejected or what must change..." value={note} onChange={e => setNote(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setActive(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => active && decide(active, 'rejected')}>Confirm Reject</Button>
            <Button variant="amber" onClick={() => active && decide(active, 'modification_requested')}>Request Modification</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
