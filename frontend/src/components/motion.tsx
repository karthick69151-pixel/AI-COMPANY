import React, { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { animate, motion, useInView, useMotionValue, useSpring, useTransform } from 'motion/react'

/* -------------------------------------------------------------------------- */
/*  Shared Motion Design Tokens (motion.dev inspired spring physics)          */
/* -------------------------------------------------------------------------- */

export const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 460, damping: 34, mass: 0.7 }
export const SPRING_FLUID = { type: 'spring' as const, stiffness: 320, damping: 30, mass: 0.85 }
export const SPRING_GENTLE = { type: 'spring' as const, stiffness: 200, damping: 26, mass: 1 }
export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const

/* -------------------------------------------------------------------------- */
/*  PageTransition — smooth GPU enter/exit between console views              */
/* -------------------------------------------------------------------------- */

export function PageTransition({ viewKey, children }: { viewKey: string; children: React.ReactNode }) {
  return (
    <motion.div
      key={viewKey}
      style={{ transformPerspective: 1400 }}
      initial={{ opacity: 0, y: 14, rotateX: 2.5, scale: 0.994 }}
      animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, rotateX: -1.2 }}
      transition={{ duration: 0.32, ease: EASE_OUT_EXPO }}
    >
      {children}
    </motion.div>
  )
}

/* -------------------------------------------------------------------------- */
/*  StaggerGrid & StaggerItem — orchestrated wave entrance                    */
/* -------------------------------------------------------------------------- */

export function StaggerGrid({ children, className = '', delay = 0 }: {
  children: React.ReactNode; className?: string; delay?: number
}) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            delayChildren: delay,
            staggerChildren: 0.045,
          },
        },
      }}
    >
      {children}
    </motion.div>
  )
}

export function StaggerItem({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 14, scale: 0.97 },
        visible: {
          opacity: 1,
          y: 0,
          scale: 1,
          transition: { duration: 0.36, ease: EASE_OUT_EXPO },
        },
      }}
    >
      {children}
    </motion.div>
  )
}

/* -------------------------------------------------------------------------- */
/*  SpotlightCard — 21st.dev mouse-tracking radial light card                 */
/* -------------------------------------------------------------------------- */

/**
 * GSAP pointer-driven 3D tilt with specular sheen (motion/21st.dev inspired).
 * Uses gsap.quickTo for 60fps GPU transforms; disabled under reduced motion.
 */
export function useTilt3D<T extends HTMLElement>(maxDeg = 5) {
  const ref = useRef<T>(null)
  const enabled = typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const qRef = useRef<{ rx: (v: number) => void; ry: (v: number) => void } | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    qRef.current = {
      rx: gsap.quickTo(el, 'rotationX', { duration: 0.45, ease: 'power3.out' }),
      ry: gsap.quickTo(el, 'rotationY', { duration: 0.45, ease: 'power3.out' }),
    }
    gsap.set(el, { transformPerspective: 900, transformStyle: 'preserve-3d' })
    return () => { gsap.killTweensOf(el); qRef.current = null }
  }, [enabled])

  const onPointerMove = (e: React.PointerEvent) => {
    const el = ref.current
    const q = qRef.current
    if (!el || !q) return
    const r = el.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width
    const py = (e.clientY - r.top) / r.height
    q.rx((0.5 - py) * maxDeg * 2)
    q.ry((px - 0.5) * maxDeg * 2)
    el.style.setProperty('--glare-x', `${(px * 100).toFixed(1)}%`)
    el.style.setProperty('--glare-y', `${(py * 100).toFixed(1)}%`)
  }
  const onPointerLeave = () => {
    const el = ref.current
    const q = qRef.current
    if (!q) return
    q.rx(0); q.ry(0)
    el?.style.setProperty('--glare-x', '50%')
    el?.style.setProperty('--glare-y', '50%')
  }
  return { ref, onPointerMove, onPointerLeave }
}

export function SpotlightCard({
  children,
  className = '',
  spotColor = 'rgba(212, 175, 106, 0.11)',
  onClick,
  glow = false,
  beam = false,
  tilt = true,
}: {
  children: React.ReactNode
  className?: string
  spotColor?: string
  onClick?: () => void
  glow?: boolean
  beam?: boolean
  tilt?: boolean
}) {
  const { ref, onPointerMove, onPointerLeave } = useTilt3D<HTMLDivElement>(tilt ? 4 : 0)

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`)
    el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`)
  }

  return (
    <motion.div
      ref={ref}
      onPointerMove={(e) => { if (tilt) onPointerMove(e); handleMove(e) }}
      onPointerLeave={() => { if (tilt) onPointerLeave() }}
      onClick={onClick}
      whileHover={onClick ? { y: -2, transition: SPRING_SNAPPY } : undefined}
      whileTap={onClick ? { scale: 0.99, transition: SPRING_SNAPPY } : undefined}
      style={{ '--spot-color': spotColor, '--glare-x': '50%', '--glare-y': '50%' } as React.CSSProperties}
      className={`hud-panel spotlight-surface tilt-3d ${beam ? 'border-beam-ring' : ''} ${
        glow ? 'shadow-[0_18px_48px_-12px_rgba(212,175,106,0.16)]' : ''
      } ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      <div className="spotlight-glow" aria-hidden="true" />
      <div className="glare-sheen" aria-hidden="true" />
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  )
}

/* -------------------------------------------------------------------------- */
/*  AnimatedNumber — smooth counting KPI ticker                               */
/* -------------------------------------------------------------------------- */

export function AnimatedNumber({ value, className = '' }: { value: string | number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })

  // If value is a number (or numeric string with commas), animate smoothly
  const numeric = typeof value === 'number'
    ? value
    : /^-?\d[\d,]*(\.\d+)?$/.test(String(value).trim())
      ? Number(String(value).replace(/,/g, ''))
      : null

  const motionVal = useMotionValue(0)
  const springVal = useSpring(motionVal, { stiffness: 120, damping: 24, mass: 0.8 })
  const display = useTransform(springVal, (latest) => {
    if (numeric === null) return String(value)
    if (Number.isInteger(numeric)) return Math.round(latest).toLocaleString()
    return latest.toLocaleString(undefined, { maximumFractionDigits: 2 })
  })

  useEffect(() => {
    if (numeric === null || !inView) return
    const ctrl = animate(motionVal, numeric, { duration: 0.75, ease: EASE_OUT_EXPO })
    return () => ctrl.stop()
  }, [numeric, inView, motionVal])

  if (numeric === null) {
    return <span ref={ref} className={`tabular-nums-strict ${className}`}>{value}</span>
  }

  return (
    <motion.span ref={ref} className={`tabular-nums-strict ${className}`}>
      {display}
    </motion.span>
  )
}

/* -------------------------------------------------------------------------- */
/*  SlidingTabs — layoutId spring indicator pills (21st.dev style)            */
/* -------------------------------------------------------------------------- */

export function SlidingTabs<T extends string>({
  tabs,
  active,
  onChange,
  layoutId,
  className = '',
}: {
  tabs: { id: T; label: string; badge?: number | string }[]
  active: T
  onChange: (id: T) => void
  layoutId: string
  className?: string
}) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#090a0e]/85 p-1 backdrop-blur-md ${className}`}
      role="tablist"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={`relative px-3.5 py-1.5 rounded-lg text-[11px] font-mono-tech tracking-wide transition-colors ${
              isActive ? 'text-[#f6e8c8]' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-lg bg-[#d4af6a]/14 border border-[#d4af6a]/40 shadow-[inset_0_1px_0_rgba(255,248,228,0.12)]"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {tab.label}
              {tab.badge !== undefined && tab.badge !== 0 && (
                <span className="px-1.5 py-0.2 rounded bg-[#d4af6a]/20 border border-[#d4af6a]/45 text-[#f2dfb7] text-[9px]">
                  {tab.badge}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  AuroraBackdrop — soft ambient energy orbs for hero / auth scenes          */
/* -------------------------------------------------------------------------- */

export function AuroraBackdrop({ subtle = false }: { subtle?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div
        className={`aurora-blob absolute -top-36 -right-24 w-[480px] h-[480px] rounded-full blur-[130px] ${
          subtle ? 'bg-[#d4af6a]/[0.07]' : 'bg-[#d4af6a]/[0.13]'
        }`}
      />
      <div
        className={`aurora-blob absolute -bottom-40 -left-24 w-[460px] h-[460px] rounded-full blur-[140px] ${
          subtle ? 'bg-slate-400/[0.05]' : 'bg-slate-400/[0.09]'
        }`}
        style={{ animationDelay: '-5s' }}
      />
      <div
        className={`aurora-blob absolute top-1/3 left-1/2 -translate-x-1/2 w-[360px] h-[360px] rounded-full blur-[150px] ${
          subtle ? 'bg-[#b08b46]/[0.04]' : 'bg-[#b08b46]/[0.08]'
        }`}
        style={{ animationDelay: '-10s' }}
      />
    </div>
  )
}
