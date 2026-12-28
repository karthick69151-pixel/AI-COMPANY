import { useEffect, useRef, useState } from 'react'
import { Bot, MessageSquareText, Send, X, Minus, Sparkles } from 'lucide-react'
import { post } from '../api'

type Msg = { role: 'user' | 'assistant'; text: string; meta?: string }

const QUICK = [
  'Give me an executive briefing.',
  'What needs my approval now?',
  'Summarize open tasks and risks.',
  'Which meetings are coming up?',
]

export function ChatWidget({ notify }: { notify: (m: string, k?: 'ok' | 'err') => void }) {
  const [open, setOpen] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState('')
  const [msgs, setMsgs] = useState<Msg[]>([
    { role: 'assistant', text: "Hello CEO. I'm PA Evelyn, your executive assistant. Ask me for a briefing, approvals, schedule, tasks, or security status ? I answer from verified company records." }
  ])
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open && !minimized) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [msgs, open, minimized, busy])

  const send = async (text?: string) => {
    const message = (text ?? input).trim()
    if (!message || busy) return
    setInput('')
    setMsgs(m => [...m, { role: 'user', text: message }])
    setBusy(true)
    try {
      const res = await post('/workplace/pa/ask', { message, create_task: false })
      const meta = [res.provider, res.model].filter(Boolean).join('/') + (res.tokens ? ` ? ${res.tokens} tokens` : '')
      const extra = res.approval_ids?.length ? `\n\n[Approval required: #${res.approval_ids.join(', #')}. Nothing was executed.]` : ''
      setMsgs(m => [...m, { role: 'assistant', text: (res.response || 'No response.') + extra, meta }])
    } catch (e: any) {
      const msg = e?.message || 'Chatbot unavailable.'
      setMsgs(m => [...m, { role: 'assistant', text: `I couldn't complete that request: ${msg}` }])
      notify(msg, 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-[60] flex flex-col items-end gap-3 pointer-events-none">
      {open && (
        <div className={`pointer-events-auto w-[min(92vw,380px)] ${minimized ? '' : 'h-[min(72vh,560px)]'} hud-panel rounded-2xl border border-[#d4af6a]/25 shadow-[0_24px_80px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden bg-[#0b0c10]/95 backdrop-blur-xl`}>
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.08] bg-gradient-to-r from-[#d4af6a]/10 to-transparent">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#d4af6a]/15 border border-[#d4af6a]/35 flex items-center justify-center text-[#edd9b0]">
                <Bot className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 tracking-wide">PA Evelyn</div>
                <div className="text-[9px] font-mono-tech text-emerald-300 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> LIVE AI ? CEO ONLY
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setMinimized(v => !v)} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5" aria-label={minimized ? 'Expand chat' : 'Minimize chat'} title={minimized ? 'Expand' : 'Minimize'}>
                <Minus className="w-4 h-4" />
              </button>
              <button onClick={() => setOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5" aria-label="Close chat" title="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!minimized && (
            <>
              <div ref={listRef} className="flex-1 overflow-y-auto p-3 space-y-3">
                {msgs.map((m, i) => (
                  <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-[#d4af6a]/18 border border-[#d4af6a]/30 text-[#f6e8c8] rounded-br-md'
                        : 'bg-white/[0.04] border border-white/[0.08] text-slate-200 rounded-bl-md'
                    }`}>
                      {m.text}
                      {m.meta && <div className="mt-1.5 text-[9px] font-mono-tech text-slate-500">{m.meta}</div>}
                    </div>
                  </div>
                ))}
                {busy && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl rounded-bl-md px-3.5 py-2.5 bg-white/[0.04] border border-white/[0.08] text-slate-400 text-[12px]">
                      <span className="inline-flex items-center gap-2"><Sparkles className="w-3.5 h-3.5 text-[#d4af6a] animate-pulse" />PA Evelyn is thinking...</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="px-3 pb-2 flex flex-wrap gap-1.5">
                {QUICK.map(q => (
                  <button key={q} onClick={() => send(q)} disabled={busy}
                    className="text-[9px] px-2 py-1 rounded-md border border-white/[0.09] bg-white/[0.02] text-slate-400 hover:text-[#edd9b0] hover:border-[#d4af6a]/35 transition-colors disabled:opacity-50">
                    {q}
                  </button>
                ))}
              </div>

              <div className="p-3 border-t border-white/[0.08] bg-black/20">
                <div className="flex items-end gap-2">
                  <textarea
                    rows={1}
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
                    placeholder="Ask PA Evelyn..."
                    className="flex-1 resize-none rounded-xl bg-white/[0.04] border border-white/[0.1] px-3 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#d4af6a]/50 min-h-[40px] max-h-28"
                  />
                  <button onClick={() => send()} disabled={busy || !input.trim()}
                    className="shrink-0 w-10 h-10 rounded-xl bg-[#d4af6a]/18 border border-[#d4af6a]/40 text-[#edd9b0] flex items-center justify-center hover:bg-[#d4af6a]/28 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    aria-label="Send message" title="Send">
                    <Send className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-2 text-[9px] text-slate-500 font-mono-tech">Grounded in verified records ? sensitive actions require CEO approval</div>
              </div>
            </>
          )}
        </div>
      )}

      <button
        onClick={() => { setOpen(v => !v); setMinimized(false) }}
        className="pointer-events-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-[#d4af6a]/25 to-[#9e7b3e]/20 border border-[#d4af6a]/50 text-[#edd9b0] shadow-[0_12px_40px_rgba(0,0,0,0.5),0_0_0_1px_rgba(212,175,106,0.15)] hover:scale-[1.03] active:scale-[0.98] transition-transform flex items-center justify-center relative"
        aria-label={open ? 'Close chatbot' : 'Open chatbot'}
        title="Chat with PA Evelyn (mobile & desktop)"
      >
        {open ? <X className="w-5 h-5" /> : <MessageSquareText className="w-5 h-5" />}
        {!open && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0b0c10]" />}
      </button>
    </div>
  )
}
