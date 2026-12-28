import { useEffect, useState } from 'react'
import { DollarSign, Plus, Trash2 } from 'lucide-react'
import { del, get, post } from '../api'
import { Button, EmptyState, Field, fmtDate, inputCls, MetricCard, Panel, ProgressBar, SectionTitle, selectCls } from '../components/ui'
import { StaggerGrid, StaggerItem } from '../components/motion'

export function Finance({ refreshKey, notify, onRefresh }: {
  refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void; onRefresh: () => void
}) {
  const [data, setData] = useState<any>(null)
  const [draft, setDraft] = useState({ kind: 'expense', category: 'General', description: '', amount: '', currency: 'USD', reference: '' })

  const load = () => get('/finance').then(setData).catch(() => {})
  useEffect(() => { load() }, [refreshKey])

  const add = async () => {
    try {
      await post('/finance', { ...draft, amount: Number(draft.amount) })
      setDraft({ kind: 'expense', category: 'General', description: '', amount: '', currency: 'USD', reference: '' })
      notify('Finance entry recorded'); load(); onRefresh()
    } catch (e: any) { notify(e.message, 'err') }
  }

  const remove = async (id: number) => {
    if (!window.confirm('Delete this finance entry?')) return
    try { await del(`/finance/${id}`); notify('Entry deleted'); load(); onRefresh() }
    catch (e: any) { notify(e.message, 'err') }
  }

  const max = Math.max(1, data?.totals?.revenue || 0, data?.totals?.expenses || 0)

  return (
    <div className="space-y-5">
      <SectionTitle title="Finance Ledger" subtitle="Manual or connected figures only — the platform never fabricates revenue or expenses" icon={DollarSign} />
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StaggerItem><MetricCard label="Total Revenue" value={data?.totals?.revenue || 0} icon={DollarSign} accent="emerald" /></StaggerItem>
        <StaggerItem><MetricCard label="Total Expenses" value={data?.totals?.expenses || 0} icon={DollarSign} accent="rose" /></StaggerItem>
        <StaggerItem><MetricCard label="Net Position" value={data?.totals?.net || 0} icon={DollarSign} accent="cyan" /></StaggerItem>
      </StaggerGrid>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="rounded-xl p-5">
          <SectionTitle title="Record Entry" icon={Plus} />
          <div className="space-y-3">
            <Field label="Type"><select className={selectCls} value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value })}>
              <option value="revenue">Revenue</option><option value="expense">Expense</option>
            </select></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Amount"><input className={inputCls} type="number" min="0.01" step="0.01" value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} /></Field>
              <Field label="Currency"><input className={inputCls} value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })} /></Field>
            </div>
            <Field label="Category"><input className={inputCls} value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} /></Field>
            <Field label="Description"><input className={inputCls} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></Field>
            <Field label="Reference"><input className={inputCls} placeholder="Invoice / approval ID" value={draft.reference} onChange={e => setDraft({ ...draft, reference: e.target.value })} /></Field>
            <Button variant="primary" onClick={add} className="w-full">Record Entry</Button>
          </div>
        </Panel>

        <Panel className="xl:col-span-2 rounded-xl p-5">
          <SectionTitle title="Ledger" subtitle={`${data?.entries?.length || 0} entries`} icon={DollarSign} />
          {!data?.entries?.length ? <EmptyState title="Ledger is empty" detail="Add manual revenue/expense entries, or load the clearly labelled demo dataset from the Command Center." />
            : <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] uppercase tracking-widest text-slate-400 font-mono-tech bg-white/[0.03]">
                    <tr><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5">Category</th><th className="px-3 py-2.5">Description</th><th className="px-3 py-2.5">Amount</th><th className="px-3 py-2.5">Source</th><th></th></tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {data.entries.map((e: any) => <tr key={e.id}>
                      <td className="px-3 py-2 font-mono-tech text-[10px] text-slate-500">{fmtDate(e.recorded_at).slice(0, 10)}</td>
                      <td className={`px-3 py-2 uppercase text-[10px] font-semibold ${e.kind === 'revenue' ? 'text-emerald-300' : 'text-rose-300'}`}>{e.kind}</td>
                      <td className="px-3 py-2 text-slate-300">{e.category}</td>
                      <td className="px-3 py-2 text-slate-400 max-w-xs truncate" title={e.description}>{e.description}</td>
                      <td className="px-3 py-2 font-mono-tech text-slate-100">{e.currency} {Number(e.amount).toLocaleString()}</td>
                      <td className="px-3 py-2"><span className={`text-[9px] font-mono-tech px-1.5 py-0.5 rounded border ${e.source === 'demo' ? 'text-violet-300 border-violet-400/30 bg-violet-500/10' : 'text-slate-400 border-white/10'}`}>{e.source.toUpperCase()}</span></td>
                      <td className="px-3 py-2"><button onClick={() => remove(e.id)} className="text-slate-600 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button></td>
                    </tr>)}
                  </tbody>
                </table>
              </div>}
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {([['Revenue', data?.totals?.revenue || 0, 'emerald'], ['Expenses', data?.totals?.expenses || 0, 'rose']] as const).map(([label, val, color]) =>
              <div key={label}>
                <div className="flex justify-between text-xs mb-1.5"><span className="text-slate-400">{label}</span><span className="font-mono-tech text-slate-200">{Number(val).toLocaleString()}</span></div>
                <ProgressBar value={max > 0 ? (Number(val) / max) * 100 : 0} color={color} />
              </div>)}
          </div>
        </Panel>
      </div>
    </div>
  )
}
