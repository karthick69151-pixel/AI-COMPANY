import { useEffect, useState } from 'react'
import { CheckCircle2, Cpu, KeyRound, ShieldCheck, AlertCircle } from 'lucide-react'
import { get, patch } from '../api'
import { Button, Field, fmtDate, inputCls, Panel, SectionTitle, StatusBadge } from '../components/ui'
import { StaggerGrid, StaggerItem } from '../components/motion'

export function Providers({ refreshKey, notify, onRefresh }: {
  refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void; onRefresh: () => void
}) {
  const [data, setData] = useState<any>(null)
  const [usage, setUsage] = useState<any[]>([])
  const [models, setModels] = useState<Record<string, string>>({})

  const load = () => {
    get('/providers').then(d => {
      setData(d)
      setModels(Object.fromEntries(d.providers.map((p: any) => [p.provider_id, p.default_model || ''])))
    }).catch(() => {})
    get('/providers/usage').then(setUsage).catch(() => {})
  }
  useEffect(load, [refreshKey])

  const save = async (pid: string) => {
    try {
      await patch(`/providers/${pid}`, { default_model: models[pid] || '', enabled: true })
      notify(`${pid} default model saved`); load(); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  return (
    <div className="space-y-5">
      <SectionTitle title="AI Model Providers" subtitle="Provider-independent adapter architecture · keys read from server environment variables only" icon={Cpu} />
      <Panel className="rounded-xl p-4 border-cyan-400/20 bg-cyan-500/[0.03] flex items-start gap-3 text-xs text-slate-300">
        <ShieldCheck className="w-5 h-5 text-cyan-300 shrink-0" />
        <div>{data?.note || 'API keys never leave the server and are never exposed in frontend code.'}
          <div className="mt-1 text-slate-400">Add keys to <span className="font-mono-tech text-cyan-200">.env</span> then restart the server. For Hugging Face, set <span className="font-mono-tech text-cyan-200">HF_TOKEN</span> (token needs "Make calls to Inference Providers" permission) — models are served via router.huggingface.co/v1. Ollama requires a running local endpoint.</div>
        </div>
      </Panel>

      <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data?.providers?.map((p: any) => <StaggerItem key={p.provider_id}><Panel spotlight className={`rounded-xl p-5 h-full ${p.configured ? 'border-emerald-400/30' : 'border-amber-400/25'}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-white">{p.label}</div>
              <div className="text-[10px] font-mono-tech text-slate-500 mt-0.5">{p.provider_id} · {p.base_url}</div>
            </div>
            <span className={`inline-flex items-center gap-1 text-[10px] font-mono-tech px-2 py-1 rounded border ${p.configured ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/30' : 'text-amber-300 bg-amber-500/10 border-amber-400/30'}`}>
              {p.configured ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
              {p.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
            </span>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-400 font-mono-tech">
            <KeyRound className="w-3.5 h-3.5 text-slate-500" />ENV: {p.env_var} = {data.env_keys_present[p.provider_id] ? 'SET ✓' : 'UNSET'}
          </div>
          <div className="mt-4 flex items-end gap-2">
            <div className="flex-1"><Field label="Default / Fallback Model">
              <input className={inputCls} value={models[p.provider_id] || ''} onChange={e => setModels({ ...models, [p.provider_id]: e.target.value })} placeholder="model-id" />
            </Field></div>
            <Button size="sm" onClick={() => save(p.provider_id)}>Save</Button>
          </div>
        </Panel></StaggerItem>)}
      </StaggerGrid>

      <Panel className="rounded-xl p-5">
        <SectionTitle title="Model Usage & Token Ledger" subtitle="Real calls recorded from configured providers · cost shown only when rate is known" icon={Cpu} />
        {usage.length === 0 ? <div className="text-xs text-slate-500 py-6 text-center">No model calls recorded yet.</div>
          : <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[10px] uppercase tracking-widest text-slate-400 font-mono-tech bg-white/[0.03]">
                  <tr><th className="px-3 py-2.5">Time</th><th className="px-3 py-2.5">Employee</th><th className="px-3 py-2.5">Provider / Model</th><th className="px-3 py-2.5">Tokens</th><th className="px-3 py-2.5">Cost Est.</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Error</th></tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {usage.slice(0, 60).map(u => <tr key={u.id}>
                    <td className="px-3 py-2 font-mono-tech text-[10px] text-slate-500">{fmtDate(u.created_at).slice(5, 19)}</td>
                    <td className="px-3 py-2 text-slate-200">{u.employee_name || '—'}</td>
                    <td className="px-3 py-2 font-mono-tech text-cyan-300">{u.provider_id}/{u.model}</td>
                    <td className="px-3 py-2 font-mono-tech text-slate-300">{u.total_tokens}</td>
                    <td className="px-3 py-2 font-mono-tech text-slate-300">{u.cost_estimate ? `$${u.cost_estimate}` : '—'}</td>
                    <td className="px-3 py-2"><StatusBadge status={u.status === 'success' ? 'completed' : 'failed'} /></td>
                    <td className="px-3 py-2 text-rose-300 max-w-xs truncate" title={u.error}>{u.error || '—'}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
      </Panel>
    </div>
  )
}
