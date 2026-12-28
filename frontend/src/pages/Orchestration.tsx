import { useEffect, useState } from 'react'
import { ArrowDown, BrainCircuit, FileText, Send, Sparkles, Workflow } from 'lucide-react'
import { get, post } from '../api'
import { Button, EmptyState, Field, fmtDate, inputCls, Panel, SectionTitle, StatusBadge } from '../components/ui'
import type { Workflow as WF } from '../types'

const EXAMPLE = 'Research the Indian EV market and prepare a business report covering market opportunities, entry costs and go-to-market considerations.'

export function Orchestration({ refreshKey, notify, onRefresh }: {
  refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void; onRefresh: () => void
}) {
  const [workflows, setWorkflows] = useState<WF[]>([])
  const [selected, setSelected] = useState<WF | null>(null)
  const [instruction, setInstruction] = useState('')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => get<WF[]>('/workflows').then(list => {
    setWorkflows(list)
    if (selected && list.some(w => w.id === selected.id)) setSelected(list.find(w => w.id === selected.id)!)
    else if (list.length) setSelected(list[0])
  }).catch(() => {})
  useEffect(() => { load() }, [refreshKey])

  const launch = async () => {
    if (instruction.trim().length < 5) return
    setBusy(true)
    try {
      const wf = await post<WF>('/workflows', { instruction: instruction.trim(), title: title.trim() })
      setInstruction(''); setTitle(''); setSelected(wf)
      notify('COO decomposition started with configured model'); load(); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
    finally { setBusy(false) }
  }

  const synthesize = async () => {
    if (!selected) return
    try {
      const wf = await post<WF>(`/workflows/${selected.id}/synthesize`)
      setSelected(wf); notify('COO final report generated'); load()
    } catch (e: any) { notify(e.message, 'err') }
  }

  return (
    <div className="space-y-5">
      <SectionTitle title="Multi-Agent Orchestration" subtitle="CEO instruction → COO decomposition → department task DAG → consolidated report" icon={Workflow} />
      <Panel className="rounded-xl p-5" glow beam spotlight>
        <div className="flex items-center gap-2 text-[10px] font-mono-tech tracking-widest text-cyan-300 mb-3">
          <BrainCircuit className="w-4 h-4" /> DIRECTIVE TO COO ATLAS
        </div>
        <Field label="CEO Instruction">
          <textarea rows={3} className={inputCls} placeholder={EXAMPLE} value={instruction} onChange={e => setInstruction(e.target.value)} />
        </Field>
        <div className="flex flex-col sm:flex-row gap-2 mt-3">
          <input className={`${inputCls} flex-1`} placeholder="Optional workflow title" value={title} onChange={e => setTitle(e.target.value)} />
          <Button size="sm" onClick={() => setInstruction(EXAMPLE)}>Use Example</Button>
          <Button variant="primary" onClick={launch} disabled={busy}><Send className="w-3.5 h-3.5" />{busy ? 'COO Planning...' : 'Launch Workflow'}</Button>
        </div>
        <p className="text-[10px] text-slate-500 mt-2">Requires an active COO with a configured AI model in Providers/Employees. The COO generates the task plan via a real model call — no hardcoded workflows.</p>
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="rounded-xl p-4">
          <SectionTitle title="Workflows" icon={Workflow} />
          {workflows.length === 0 ? <EmptyState title="No workflows yet" detail="Dispatch an instruction to the COO above." />
            : <div className="space-y-2 max-h-[620px] overflow-y-auto">
                {workflows.map(w => <button key={w.id} onClick={() => setSelected(w)}
                  className={`w-full text-left rounded-lg border p-3 transition ${selected?.id === w.id ? 'border-cyan-400/60 bg-cyan-400/[0.06]' : 'border-white/10 bg-white/[0.02] hover:border-cyan-400/30'}`}>
                  <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-100 truncate">#{w.id} {w.title}</span><StatusBadge status={w.status} /></div>
                  <div className="text-[10px] text-slate-500 mt-1 line-clamp-2">{w.ceo_instruction}</div>
                  <div className="text-[10px] font-mono-tech text-slate-600 mt-1.5">{w.plan?.length || 0} steps · {fmtDate(w.created_at)}</div>
                </button>)}
              </div>}
        </Panel>

        <Panel className="xl:col-span-2 rounded-xl p-5">
          {!selected ? <EmptyState title="Select a workflow" detail="Workflow plan, task DAG and final CEO report appear here." />
            : <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><h3 className="text-base font-bold text-white">{selected.title}</h3>
                    <p className="text-xs text-slate-400 mt-1">{selected.ceo_instruction}</p></div>
                  <StatusBadge status={selected.status} />
                </div>

                <div>
                  <SectionTitle title="COO Task Dependency Graph" icon={Sparkles} />
                  <div className="space-y-2">
                    {selected.tasks.map((t: any, i: number) => (
                      <div key={t.id}>
                        <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-slate-100">STEP {i + 1} · {t.title}</div>
                            <StatusBadge status={t.status} />
                          </div>
                          <div className="text-[10px] font-mono-tech text-slate-500 mt-1">Task #{t.id} · {t.workflow_step}
                            {selected.plan?.[i]?.employee_name ? ` · ${selected.plan[i].employee_name} (${selected.plan[i].department_code})` : ''}
                            {selected.plan?.[i]?.depends_on?.length ? ` · depends on steps ${selected.plan[i].depends_on.map((d: number) => d + 1).join(', ')}` : ''}
                          </div>
                          {t.result_text && <div className="mt-2 text-[11px] text-slate-400 whitespace-pre-wrap border-l-2 border-cyan-400/30 pl-2 max-h-32 overflow-y-auto">{t.result_text}</div>}
                        </div>
                        {i < selected.tasks.length - 1 && <div className="flex justify-center py-1 text-cyan-500/40"><ArrowDown className="w-3.5 h-3.5" /></div>}
                      </div>
                    ))}
                  </div>
                </div>

                {selected.final_report ? <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/[0.04] p-4">
                  <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold mb-2 flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" />COO Final Report to CEO</div>
                  <pre className="text-xs text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">{selected.final_report}</pre>
                </div> : <div className="flex justify-end">
                  <Button variant="primary" onClick={synthesize}><FileText className="w-3.5 h-3.5" />Synthesise Final Report via COO</Button>
                </div>}
                {selected.error_text && <div className="text-xs text-rose-300">{selected.error_text}</div>}
              </div>}
        </Panel>
      </div>
    </div>
  )
}
