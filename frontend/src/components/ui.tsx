import React from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Activity, Building2, Code2, Crown, Headphones, Landmark, Megaphone, Microscope,
  Scale, TrendingUp, Users, Workflow, X, ShieldAlert, CheckCircle2, Clock,
  AlertTriangle, PauseCircle, CircleDot, Zap,
} from 'lucide-react'
import { AnimatedNumber, EASE_OUT_EXPO, SPRING_FLUID, SPRING_SNAPPY, SpotlightCard } from './motion'

export const ICONS: Record<string, React.ComponentType<any>> = {
  Building2, Code2, Crown, Headphones, Landmark, Megaphone, Microscope,
  Scale, TrendingUp, Users, Workflow, Activity,
}

export function DeptIcon({ name, className = 'w-5 h-5' }: { name: string; className?: string }) {
  const Icon = ICONS[name] || Building2
  return <Icon className={className} aria-hidden="true" />
}

export function Panel({
  children,
  className = '',
  glow = false,
  beam = false,
  spotlight = false,
  onClick,
}: {
  children: React.ReactNode
  className?: string
  glow?: boolean
  beam?: boolean
  spotlight?: boolean
  onClick?: () => void
}) {
  if (spotlight || beam) {
    return (
      <SpotlightCard glow={glow} beam={beam} onClick={onClick} className={`rounded-xl ${className}`}>
        {children}
      </SpotlightCard>
    )
  }
  return (
    <div
      onClick={onClick}
      className={`hud-panel rounded-xl ${glow ? 'shadow-[0_0_28px_rgba(34,211,238,0.12)]' : ''} ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
    >
      {children}
    </div>
  )
}

export function SectionTitle({ title, subtitle, icon: Icon, right }: {
  title: string; subtitle?: string; icon?: React.ComponentType<any>; right?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-3 min-w-0">
        {Icon && (
          <div className="p-2 rounded-lg bg-[#d4af6a]/10 border border-[#d4af6a]/25 text-[#d4af6a] shadow-[inset_0_1px_0_rgba(255,248,228,0.1)]">
            <Icon className="w-4 h-4" aria-hidden="true" />
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-xs sm:text-[13px] font-semibold tracking-[0.16em] uppercase text-slate-100 truncate">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-slate-400 truncate mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  )
}

export function Button({ children, onClick, variant = 'ghost', size = 'md', disabled, title, type = 'button', className = '' }: {
  children: React.ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'danger' | 'amber' | 'emerald';
  size?: 'sm' | 'md'; disabled?: boolean; title?: string; type?: 'button' | 'submit'; className?: string
}) {
  const styles = {
    primary: 'btn-shimmer bg-gradient-to-b from-[#e0c182]/22 to-[#b89248]/14 border-[#d4af6a]/55 text-[#f6e8c8] hover:from-[#e8cc92]/30 hover:to-[#c49c52]/20 hover:border-[#edd9b0]/75 shadow-[0_6px_24px_-8px_rgba(212,175,106,0.32),inset_0_1px_0_rgba(255,248,228,0.2)]',
    ghost: 'bg-white/[0.025] border-white/[0.1] text-slate-300 hover:bg-white/[0.06] hover:border-[#d4af6a]/35 hover:text-[#f6e8c8]',
    danger: 'bg-[#d96c75]/12 border-[#d96c75]/40 text-[#f3b5ba] hover:bg-[#d96c75]/20 hover:border-[#d96c75]/65',
    amber: 'bg-[#d4af6a]/12 border-[#d4af6a]/40 text-[#edd9b0] hover:bg-[#d4af6a]/20 hover:border-[#d4af6a]/65',
    emerald: 'btn-shimmer bg-[#5cb891]/12 border-[#5cb891]/40 text-[#b7e4cf] hover:bg-[#5cb891]/20 hover:border-[#5cb891]/65',
  }
  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      whileHover={disabled ? undefined : { scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={SPRING_SNAPPY}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium tracking-wide transition-colors ${styles[variant]} ${
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
      } disabled:opacity-40 disabled:cursor-not-allowed ${className}`}
    >
      {children}
    </motion.button>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string; icon: any; dot?: string }> = {
    completed: { label: 'COMPLETED', cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30', icon: CheckCircle2 },
    approved: { label: 'APPROVED', cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30', icon: CheckCircle2 },
    active: { label: 'ACTIVE', cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30', icon: CircleDot, dot: 'bg-emerald-400' },
    in_progress: { label: 'IN PROGRESS', cls: 'text-cyan-200 bg-cyan-500/10 border-cyan-400/35', icon: Activity, dot: 'bg-cyan-400' },
    running: { label: 'RUNNING', cls: 'text-cyan-200 bg-cyan-500/10 border-cyan-400/35', icon: Activity, dot: 'bg-cyan-400' },
    assigned: { label: 'ASSIGNED', cls: 'text-sky-300 bg-sky-500/10 border-sky-400/30', icon: Zap },
    pending: { label: 'PENDING', cls: 'text-slate-300 bg-white/5 border-white/15', icon: Clock },
    waiting_for_approval: { label: 'AWAITING CEO', cls: 'text-amber-200 bg-amber-500/12 border-amber-400/40', icon: ShieldAlert, dot: 'bg-amber-400' },
    paused: { label: 'PAUSED', cls: 'text-amber-200 bg-amber-500/12 border-amber-400/40', icon: PauseCircle },
    failed: { label: 'FAILED', cls: 'text-rose-300 bg-rose-500/12 border-rose-500/35', icon: AlertTriangle },
    rejected: { label: 'REJECTED', cls: 'text-rose-300 bg-rose-500/12 border-rose-500/35', icon: AlertTriangle },
    modification_requested: { label: 'MODIFY', cls: 'text-violet-200 bg-violet-500/12 border-violet-400/35', icon: Clock },
    planning: { label: 'PLANNING', cls: 'text-violet-200 bg-violet-500/12 border-violet-400/35', icon: CircleDot, dot: 'bg-violet-400' },
  }
  const cfg = map[status] || { label: status?.toUpperCase() || 'UNKNOWN', cls: 'text-slate-300 bg-white/5 border-white/15', icon: CircleDot }
  const Icon = cfg.icon
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-semibold tracking-wider font-mono-tech whitespace-nowrap ${cfg.cls}`}>
      {cfg.dot ? (
        <span className="relative flex h-1.5 w-1.5">
          <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${cfg.dot}`} />
          <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${cfg.dot}`} />
        </span>
      ) : (
        <Icon className="w-3 h-3" aria-hidden="true" />
      )}
      {cfg.label}
    </span>
  )
}

export function MetricCard({ label, value, sub, icon: Icon, accent = 'cyan', onClick }: {
  label: string; value: string | number; sub?: string; icon?: React.ComponentType<any>;
  accent?: 'cyan' | 'amber' | 'emerald' | 'rose' | 'violet'; onClick?: () => void
}) {
  const accents = {
    cyan: { text: 'text-[#f2e2bf]', border: 'border-[#d4af6a]/22 hover:border-[#d4af6a]/50', grad: 'from-[#d4af6a]/[0.07]', spot: 'rgba(212, 175, 106, 0.13)', iconBg: 'bg-[#d4af6a]/10 text-[#d4af6a] border-[#d4af6a]/25' },
    amber: { text: 'text-[#edd9b0]', border: 'border-[#d4af6a]/26 hover:border-[#d4af6a]/55', grad: 'from-[#d4af6a]/[0.09]', spot: 'rgba(212, 175, 106, 0.15)', iconBg: 'bg-[#d4af6a]/12 text-[#edd9b0] border-[#d4af6a]/30' },
    emerald: { text: 'text-[#b7e4cf]', border: 'border-[#5cb891]/24 hover:border-[#5cb891]/50', grad: 'from-[#5cb891]/[0.07]', spot: 'rgba(92, 184, 145, 0.13)', iconBg: 'bg-[#5cb891]/10 text-[#7dd1ad] border-[#5cb891]/25' },
    rose: { text: 'text-[#f3b5ba]', border: 'border-[#d96c75]/24 hover:border-[#d96c75]/50', grad: 'from-[#d96c75]/[0.07]', spot: 'rgba(217, 108, 117, 0.13)', iconBg: 'bg-[#d96c75]/10 text-[#e88e96] border-[#d96c75]/25' },
    violet: { text: 'text-[#d3cbf2]', border: 'border-[#a89cd9]/24 hover:border-[#a89cd9]/50', grad: 'from-[#a89cd9]/[0.07]', spot: 'rgba(168, 156, 217, 0.13)', iconBg: 'bg-[#a89cd9]/10 text-[#c0b6e8] border-[#a89cd9]/25' },
  }
  const a = accents[accent]
  return (
    <SpotlightCard
      onClick={onClick}
      spotColor={a.spot}
      className={`rounded-xl p-4 bg-gradient-to-br ${a.grad} to-transparent transition-colors ${a.border}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] uppercase tracking-[0.18em] text-slate-400 font-semibold leading-snug">{label}</span>
        {Icon && (
          <div className={`p-1.5 rounded-lg border shrink-0 ${a.iconBg}`}>
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        )}
      </div>
      <div className={`text-2xl sm:text-[28px] font-bold mt-2.5 font-mono-tech ${a.text} hud-glow tracking-tight`}>
        <AnimatedNumber value={value} />
      </div>
      {sub && <div className="text-[11px] text-slate-400 mt-1 truncate">{sub}</div>}
    </SpotlightCard>
  )
}

export function ProgressBar({ value, color = 'cyan' }: { value: number; color?: 'cyan' | 'emerald' | 'amber' | 'rose' }) {
  const colors = {
    cyan: 'bg-gradient-to-r from-[#b08b46] to-[#edd9b0] text-[#d4af6a]',
    emerald: 'bg-gradient-to-r from-[#3f8f6d] to-[#7dd1ad] text-[#5cb891]',
    amber: 'bg-gradient-to-r from-[#a67f3d] to-[#f0d9a8] text-[#d4af6a]',
    rose: 'bg-gradient-to-r from-[#b34d56] to-[#e8939a] text-[#d96c75]',
  }
  const pct = Math.min(100, Math.max(0, value)) / 100
  return (
    <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
      <motion.div
        className={`h-full origin-left rounded-full ${colors[color]} shadow-[0_0_12px_currentColor]`}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: pct }}
        transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
      />
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide }: {
  open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onMouseDown={onClose}
        >
          <motion.div
            onMouseDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={SPRING_FLUID}
            className={`hud-panel rounded-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} max-h-[90vh] flex flex-col shadow-[0_24px_80px_rgba(0,0,0,0.7)]`}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-cyan-400/15">
              <h3 className="text-xs font-bold tracking-[0.2em] uppercase text-cyan-200">{title}</h3>
              <motion.button
                whileHover={{ rotate: 90 }}
                whileTap={{ scale: 0.88 }}
                transition={SPRING_SNAPPY}
                onClick={onClose}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>
            <div className="p-5 overflow-y-auto">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-slate-500">{hint}</span>}
    </label>
  )
}

export const inputCls = 'w-full rounded-lg px-3 py-2 text-sm placeholder:text-slate-600'
export const selectCls = 'w-full rounded-lg px-3 py-2 text-sm'

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="text-center py-10 px-4">
      <div className="text-cyan-400/40 text-lg font-mono-tech mb-2 tracking-widest">[ STANDBY ]</div>
      <div className="text-sm font-medium text-slate-300">{title}</div>
      <div className="text-xs text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">{detail}</div>
    </div>
  )
}

export function MiniBars({ data, label }: { data: { label: string; value: number; color?: string }[]; label?: string }) {
  const max = Math.max(1, ...data.map(d => d.value))
  return (
    <div className="space-y-2.5">
      {label && <div className="text-[10px] uppercase tracking-widest text-slate-400">{label}</div>}
      {data.map((d, i) => (
        <div key={i} className="flex items-center gap-2.5 text-xs">
          <span className="w-24 truncate text-slate-400 font-mono-tech">{d.label}</span>
          <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
            <motion.div
              className={`h-full origin-left rounded-full ${d.color || 'bg-gradient-to-r from-cyan-500 to-sky-300'}`}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: Math.max(0.02, d.value / max) }}
              transition={{ duration: 0.6, delay: i * 0.05, ease: EASE_OUT_EXPO }}
            />
          </div>
          <span className="w-12 text-right font-mono-tech text-slate-200">{d.value.toLocaleString()}</span>
        </div>
      ))}
    </div>
  )
}

export function RadialGauge({ value, label }: { value: number; label: string }) {
  const r = 52
  const c = 2 * Math.PI * r
  const pct = Math.min(100, Math.max(0, value))
  const targetOffset = c - (c * pct) / 100
  return (
    <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 128 128">
        <defs>
          <linearGradient id="hudGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#edd9b0" />
            <stop offset="100%" stopColor="#9e7b3e" />
          </linearGradient>
        </defs>
        <circle cx="64" cy="64" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="7" />
        <motion.circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke="url(#hudGaugeGrad)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={{ duration: 0.95, ease: EASE_OUT_EXPO }}
          className="drop-shadow-[0_0_12px_rgba(212,175,106,0.45)]"
        />
      </svg>
      <div className="absolute text-center">
        <div className="text-2xl font-semibold font-mono-tech text-[#f2e2bf] hud-glow">
          <AnimatedNumber value={Math.round(pct)} />%
        </div>
        <div className="text-[9px] uppercase tracking-widest text-slate-400 mt-0.5">{label}</div>
      </div>
    </div>
  )
}

export function fmtDate(v?: string | null) {
  if (!v) return '—'
  return v.replace('T', ' ').slice(0, 19)
}
