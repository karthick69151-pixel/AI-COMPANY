import { useEffect, useState } from 'react'
import { Download, Eye, FileCode2, FolderKanban, RefreshCw } from 'lucide-react'
import { get } from '../api'
import { Button, EmptyState, fmtDate, Panel, SectionTitle } from '../components/ui'
import type { ProjectSummary } from '../types'

export function Projects({ refreshKey, notify }: { refreshKey: number; notify: (m: string, k?: 'ok' | 'err') => void }) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [openFile, setOpenFile] = useState<{ project: string; path: string; text: string | null; bytes: number } | null>(null)

  const load = () => {
    setLoading(true)
    get<ProjectSummary[]>('/tasks/projects').then(setProjects).catch(e => notify(e.message, 'err')).finally(() => setLoading(false))
  }
  useEffect(load, [refreshKey])

  const view = async (project: string, path: string) => {
    try {
      const f = await get<{ path: string; text: string | null; bytes: number }>(
        `/tasks/projects/${encodeURIComponent(project)}/file?path=${encodeURIComponent(path)}`)
      setOpenFile({ project, ...f })
    } catch (e: any) { notify(e.message, 'err') }
  }

  const download = (path: string, text: string | null) => {
    const blob = new Blob([text ?? 'Binary/preview unavailable'], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = path.split('/').pop() || 'file.txt'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="space-y-5">
      <SectionTitle title="Project Deliverables" subtitle="Real local files produced by AI build tasks — review, verify and hand off" icon={FolderKanban}
        right={<Button size="sm" onClick={load} disabled={loading}><RefreshCw className="w-3.5 h-3.5" />Refresh</Button>} />

      <div className="rounded-lg border border-cyan-400/20 bg-cyan-500/[0.04] p-3 text-[11px] text-slate-300">
        Build tasks generate real files under <span className="font-mono-tech text-cyan-200">data/projects/</span>. Files shown here are local deliverables, not live deployments. Publishing, domains and production changes still require CEO approval.
      </div>

      {projects.length === 0 ? <Panel><EmptyState title="No deliverable projects yet" detail="Ask the COO or create a build task such as 'Build a company website' to produce real files." /></Panel>
        : <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {projects.map(p => <Panel key={p.name} className="rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{p.title}</div>
                  <div className="text-[10px] font-mono-tech text-cyan-300/80 truncate mt-0.5">{p.name}</div>
                  <div className="text-[10px] text-slate-500 mt-1">{p.file_count} file(s){p.task_id ? ` · Task #${p.task_id}` : ''}{p.updated_at ? ` · ${fmtDate(p.updated_at).slice(0, 16)}` : ''}</div>
                </div>
                <FolderKanban className="w-4 h-4 text-cyan-300 shrink-0" aria-hidden="true" />
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1">
                {p.files.map(f => <div key={f.path} className="flex items-center justify-between gap-2 rounded border border-white/5 px-2 py-1.5 text-[11px]">
                  <div className="min-w-0 flex items-center gap-2 text-slate-300"><FileCode2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" /><span className="truncate font-mono-tech">{f.path}</span><span className="text-slate-500 shrink-0">{f.bytes}b</span></div>
                  <button className="text-cyan-300 hover:text-cyan-100 inline-flex items-center gap-1 shrink-0" onClick={() => view(p.name, f.path)}><Eye className="w-3.5 h-3.5" />View</button>
                </div>)}
              </div>
            </Panel>)}
          </div>}

      {openFile && <Panel className="rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-mono-tech text-cyan-200 truncate">{openFile.project} / {openFile.path} · {openFile.bytes}b</div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" onClick={() => download(openFile.path, openFile.text)}><Download className="w-3.5 h-3.5" />Download</Button>
            <Button size="sm" onClick={() => setOpenFile(null)}>Close</Button>
          </div>
        </div>
        <pre className="text-[11px] text-slate-200 whitespace-pre-wrap font-mono-tech leading-relaxed p-3 rounded bg-black/25 border border-white/10 max-h-96 overflow-auto">{openFile.text ?? 'Binary/preview unavailable.'}</pre>
      </Panel>}
    </div>
  )
}
