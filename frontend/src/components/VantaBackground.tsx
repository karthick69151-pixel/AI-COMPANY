import { useEffect, useRef } from 'react'
import * as THREE from 'three'
// @ts-expect-error vanta has no bundled TypeScript declarations
import FOG from 'vanta/dist/vanta.fog.min'

/**
 * Luxury obsidian & champagne-gold ambient WebGL backdrop powered by Vanta.js + Three.js.
 * Gracefully skips initialization under `prefers-reduced-motion: reduce`.
 */
export function VantaBackground({ className = '' }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Mobile / low-memory devices: keep the luxury CSS gradient backdrop, skip WebGL fog
    // so the 3D HQ scene and chat stay smooth on phones and 4GB RAM machines.
    if (window.innerWidth < 768 || (navigator.hardwareConcurrency || 8) <= 2) return

    let effect: { destroy: () => void; resize?: () => void } | null = null
    try {
      effect = FOG({
        el,
        THREE,
        mouseControls: true,
        touchControls: true,
        gyroControls: false,
        minHeight: 200,
        minWidth: 200,
        highlightColor: 0xd4af6a, // champagne gold
        midtoneColor: 0x3b3122,   // warm bronze shadow
        lowlightColor: 0x0b0c10,  // deep velvet charcoal
        baseColor: 0x070709,      // obsidian canvas
        blurFactor: 0.72,
        speed: 0.65,
        zoom: 0.85,
      })
    } catch {
      // Fall back cleanly to CSS gradient backdrop if WebGL is unavailable
    }

    // Vanta's internal resize runs once on the next frame; observe the host so
    // sidebar/layout changes never leave a stretched low-resolution canvas.
    let ro: ResizeObserver | null = null
    if (effect?.resize && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        try { effect?.resize?.() } catch { /* ignore */ }
      })
      ro.observe(el)
    }

    return () => {
      ro?.disconnect()
      try {
        effect?.destroy()
      } catch {
        /* ignore cleanup errors */
      }
    }
  }, [])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 opacity-60 ${className}`}
    />
  )
}
