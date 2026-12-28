import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Command, CornerDownLeft, Search, X, type LucideIcon } from 'lucide-react'
import { SPRING_SNAPPY } from './motion'

export interface PaletteCommand {
  id: string
  label: string
  hint?: string
  group: 'Navigation' | 'Executive Actions'
  icon: LucideIcon
  keywords?: string
  run: () => void
}

interface Props {
  open: boolean
  onClose: () => void
  commands: PaletteCommand[]
}

/**
 * CEO quick-command palette (Ctrl/Cmd+K). Keyboard-first, accessible, and
 * backed strictly by real console navigation / CEO actions.
 */
export function CommandPalette({ open, onClose, commands }: Props) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    const t = window.setTimeout(() => inputRef.current?.focus(), 40)
    return () => window.clearTimeout(t)
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter(c =>
      `${c.label} ${c.hint || ''} ${c.keywords || ''} ${c.group}`.toLowerCase().includes(q),
    )
  }, [commands, query])

  useEffect(() => { setActive(0) }, [query])

  const choose = (cmd?: PaletteCommand) => {
    if (!cmd) return
    onClose()
    cmd.run()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive(i => (i + 1) % Math.max(filtered.length, 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(i => (i - 1 + Math.max(filtered.length, 1)) % Math.max(filtered.length, 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(filtered[active])
    }
  }

  const groups: Array<PaletteCommand['group']> = ['Executive Actions', 'Navigation']

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
        >
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" aria-hidden="true" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="CEO command palette"
            initial={{ opacity: 0, y: -16, scale: 0.97, rotateX: 4 }}
            animate={{ opacity: 1, y: 0, scale: 1, rotateX: 0 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={SPRING_SNAPPY}
            style={{ transformPerspective: 1200 }}
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-[#d4af6a]/35 bg-[#0a0b10]/96 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.9)] backdrop-blur-2xl"
            onKeyDown={onKeyDown}
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
              <Search className="w-4 h-4 text-[#d4af6a] shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Jump to a view or run a CEO action..."
                aria-label="Search commands"
                className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 outline-none"
              />
              <button onClick={onClose} aria-label="Close command palette" className="text-slate-500 hover:text-white p-1 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[52vh] overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 font-mono-tech">
                  NO MATCHING COMMANDS
                </div>
              ) : groups.map(group => {
                const items = filtered.filter(c => c.group === group)
                if (!items.length) return null
                return (
                  <div key={group} className="mb-2">
                    <div className="px-3 py-1.5 text-[9px] font-mono-tech tracking-[0.24em] text-slate-500 uppercase">
                      {group}
                    </div>
                    {items.map(cmd => {
                      const Icon = cmd.icon
                      const idx = filtered.indexOf(cmd)
                      const isActive = idx === active
                      return (
                        <button
                          key={cmd.id}
                          type="button"
                          onMouseEnter={() => setActive(idx)}
                          onClick={() => choose(cmd)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                            isActive ? 'bg-[#d4af6a]/14 text-[#f6e8c8] border border-[#d4af6a]/30'
                              : 'text-slate-300 border border-transparent hover:bg-white/[0.04]'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#d4af6a]' : 'text-slate-500'}`} aria-hidden="true" />
                          <span className="flex-1 text-xs font-medium truncate">{cmd.label}</span>
                          {cmd.hint && <span className="text-[10px] font-mono-tech text-slate-500 shrink-0">{cmd.hint}</span>}
                          {isActive && <CornerDownLeft className="w-3.5 h-3.5 text-[#d4af6a]/70 shrink-0" aria-hidden="true" />}
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </div>

            <div className="px-4 py-2.5 border-t border-white/[0.08] flex items-center justify-between text-[9px] font-mono-tech text-slate-500 tracking-wider">
              <span className="inline-flex items-center gap-1.5">
                <Command className="w-3 h-3" /> CTRL / ⌘ + K TO TOGGLE
              </span>
              <span>↑↓ NAVIGATE · ENTER RUN · ESC CLOSE</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
