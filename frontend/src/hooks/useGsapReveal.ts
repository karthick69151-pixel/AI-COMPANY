import { useEffect, useRef } from 'react'
import gsap from 'gsap'

/**
 * Runs a scoped GSAP 3D-perspective entrance animation on children matching `selector`.
 * Uses gsap.matchMedia for reduced-motion safety and gsap.context for React 19 cleanup.
 */
export function useGsapReveal<T extends HTMLElement>(selector = '.gsap-reveal', deps: unknown[] = []) {
  const ref = useRef<T>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const ctx = gsap.context(() => {
        const targets = el.querySelectorAll(selector)
        if (!targets.length) return
        gsap.fromTo(
          targets,
          { y: 22, opacity: 0, rotateX: 3.5, transformPerspective: 1100, transformOrigin: '50% 0%' },
          {
            y: 0,
            opacity: 1,
            rotateX: 0,
            duration: 0.78,
            stagger: 0.06,
            ease: 'power3.out',
            clearProps: 'transform',
          },
        )
      }, el)
      return () => ctx.revert()
    })

    return () => mm.revert()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return ref
}
