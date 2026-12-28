import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Box, Move3d, Pause, Play, RotateCcw } from 'lucide-react'

export type SceneSelection =
  | { kind: 'department'; id: number; code: string; name: string }
  | { kind: 'room'; id: number; code: string; name: string }
  | { kind: 'employee'; id: number; code: string; name: string }

interface DeptInput {
  id: number
  code: string
  name: string
  accent?: string
  employees_active?: number
  employees_total?: number
}
interface RoomInput {
  id: number
  code: string
  name: string
  floor?: string
  wing?: string
  capacity?: number
  status?: string
  room_type?: string
}
interface EmployeeInput {
  id: number
  employee_id?: string
  name?: string
  department_code?: string
  designation?: string
  badge_no?: string
  office?: string
}

interface Props {
  departments?: DeptInput[]
  rooms?: RoomInput[]
  employees?: EmployeeInput[]
  onSelect?: (sel: SceneSelection) => void
  compact?: boolean
  className?: string
}

interface Hovered {
  label: string
  sub: string
  x: number
  y: number
}

function accentColor(hex?: string): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return 0xd4af6a
  return parseInt(hex.slice(1), 16)
}

function labelSprite(text: string, gold = false): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 256, 64)
  ctx.fillStyle = gold ? 'rgba(212,175,106,0.18)' : 'rgba(8,9,13,0.72)'
  ctx.strokeStyle = gold ? 'rgba(237,217,176,0.75)' : 'rgba(212,175,106,0.32)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(8, 10, 240, 44, 8)
  ctx.fill()
  ctx.stroke()
  ctx.font = 'bold 22px ui-monospace, Consolas, monospace'
  ctx.fillStyle = gold ? '#f6e8c8' : '#d4af6a'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text.slice(0, 15), 128, 33)
  const tex = new THREE.CanvasTexture(canvas)
  tex.minFilter = THREE.LinearFilter
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(1.25, 0.31, 1)
  return sprite
}

/**
 * Interactive WebGL 3D holographic headquarters built from real company records.
 * Drag to orbit; hover/click nodes for details. Zero fabricated metrics.
 * Performance-guarded: DPR <= 1.5, paused offscreen/hidden, reduced-motion static.
 */
export function HQScene3D({ departments = [], rooms = [], employees = [], onSelect, compact = false, className = '' }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<Hovered | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [fallback, setFallback] = useState(false)
  const [spinning, setSpinning] = useState(true)
  const resetRef = useRef<() => void>(() => {})
  const spinRef = useRef(true)
  const onSelectRef = useRef(onSelect)
  const hostWidthRef = useRef(600)
  const dataRef = useRef({ departments, rooms, employees })

  // Stable identity key: prevents WebGL teardown on every parent re-render (e.g. 1s clock tick).
  const dataKey = useMemo(() => JSON.stringify([
    departments.map(d => [d.id, d.code, d.name, d.accent, d.employees_active]),
    rooms.map(r => [r.id, r.code, r.name, r.floor, r.capacity, r.status, r.room_type]),
    employees.map(e => [e.id, e.employee_id, e.name, e.department_code, e.designation, e.badge_no]),
  ]), [departments, rooms, employees])

  useEffect(() => { spinRef.current = spinning }, [spinning])
  useEffect(() => { onSelectRef.current = onSelect }, [onSelect])
  useEffect(() => { dataRef.current = { departments, rooms, employees } }, [departments, rooms, employees])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) setSpinning(false)

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    } catch {
      setFallback(true)
      return
    }
    if (!renderer.getContext()) { setFallback(true); return }

    const w = Math.max(host.clientWidth, 320)
    const h = Math.max(host.clientHeight, compact ? 260 : 320)
    hostWidthRef.current = w
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setSize(w, h, false)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D company headquarters map')
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2(0x070709, 0.028)

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100)
    camera.position.set(10.5, 8.2, 12.5)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(0, 0.9, 0)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.enablePan = false
    controls.enableZoom = false // never hijack Lenis page scrolling
    controls.autoRotate = !reduced
    controls.autoRotateSpeed = 0.55
    controls.minPolarAngle = 0.35
    controls.maxPolarAngle = 1.42
    controls.update()
    resetRef.current = () => {
      camera.position.set(10.5, 8.2, 12.5)
      controls.target.set(0, 0.9, 0)
      controls.update()
    }

    scene.add(new THREE.AmbientLight(0xd4af6a, 0.85))
    const key = new THREE.PointLight(0xf3e2bf, 1.6, 40)
    key.position.set(7, 11, 8)
    scene.add(key)
    const rim = new THREE.PointLight(0x5cb891, 0.7, 30)
    rim.position.set(-9, 4, -7)
    scene.add(rim)

    const interactive: THREE.Object3D[] = []
    const pulses: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; phase: number; speed: number }[] = []
    const animated: { obj: THREE.Object3D; speed: number; baseY?: number }[] = []

    /* ---- Floating architectural floor stack (3D HQ) ---- */
    const floors = [
      { y: -0.45, w: 9.6, d: 7.4, opacity: 0.34 },
      { y: 0.25, w: 8.8, d: 6.8, opacity: 0.44 },
      { y: 0.95, w: 7.8, d: 6.0, opacity: 0.56 },
    ]
    floors.forEach((f, idx) => {
      const geo = new THREE.BoxGeometry(f.w, 0.09, f.d)
      const mat = new THREE.MeshStandardMaterial({
        color: 0x13151c, metalness: 0.55, roughness: 0.35,
        transparent: true, opacity: 0.86,
      })
      const slab = new THREE.Mesh(geo, mat)
      slab.position.y = f.y
      scene.add(slab)
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0xd4af6a, transparent: true, opacity: f.opacity + idx * 0.1 }),
      )
      edges.position.y = f.y
      scene.add(edges)
    })

    const grid = new THREE.GridHelper(9.4, 14, 0x6d5730, 0x2e2618)
    grid.position.y = -0.395
    ;(grid.material as THREE.Material).transparent = true
    ;(grid.material as THREE.Material).opacity = 0.3
    scene.add(grid)

    // Corner vertical struts
    ;[[-4.6, -3.5], [4.6, -3.5], [-4.6, 3.5], [4.6, 3.5]].forEach(([x, z]) => {
      const strut = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, -0.45, z), new THREE.Vector3(x, 1.0, z)]),
        new THREE.LineBasicMaterial({ color: 0xd4af6a, transparent: true, opacity: 0.2 }),
      )
      scene.add(strut)
    })

    /* ---- Central AI COO / CEO core ---- */
    const coreGroup = new THREE.Group()
    coreGroup.position.set(0, 2.15, 0)
    const coreWire = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.52, 1),
      new THREE.MeshBasicMaterial({ color: 0xedd9b0, wireframe: true, transparent: true, opacity: 0.85 }),
    )
    coreGroup.add(coreWire)
    const coreInner = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.3, 1),
      new THREE.MeshStandardMaterial({ color: 0xd4af6a, emissive: 0x8d6a2e, emissiveIntensity: 0.9, metalness: 0.8, roughness: 0.2 }),
    )
    coreGroup.add(coreInner)
    ;[0, 1, 2].forEach((i) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.85 + i * 0.18, 0.008, 6, 64),
        new THREE.MeshBasicMaterial({ color: i === 1 ? 0x5cb891 : 0xd4af6a, transparent: true, opacity: 0.45 - i * 0.08 }),
      )
      ring.rotation.set(1.1 + i * 0.35, i * 0.6, 0.2 * i)
      coreGroup.add(ring)
      animated.push({ obj: ring, speed: (i % 2 ? -1 : 1) * (0.18 + i * 0.06) })
    })
    coreGroup.userData = { kind: 'department', id: 0, code: 'EXEC', name: 'CEO / AI COO Core' }
    interactive.push(coreWire, coreInner)
    scene.add(coreGroup)
    animated.push({ obj: coreGroup, speed: 0.22, baseY: 2.15 })

    const coreBeam = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(0, 2.15, 0)]),
      new THREE.LineBasicMaterial({ color: 0xedd9b0, transparent: true, opacity: 0.5 }),
    )
    scene.add(coreBeam)

    /* ---- Department energy nodes + employee swarm ---- */
    const { departments, rooms, employees } = dataRef.current
    const employeeNodes = employees.filter(e => e.department_code && e.name)
    const deptList = departments.length ? departments : []
    const corePos = new THREE.Vector3(0, 2.15, 0)

    deptList.forEach((d, i) => {
      const angle = (i / Math.max(deptList.length, 1)) * Math.PI * 2 - Math.PI / 2
      const radius = 3.35
      const x = Math.cos(angle) * radius
      const z = Math.sin(angle) * radius * 0.78
      const y = 1.32
      const col = accentColor(d.accent)

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 0),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.25 }),
      )
      crystal.position.set(x, y, z)
      crystal.userData = {
        kind: 'department', id: d.id, code: d.code, name: d.name,
        label: `${d.code} · ${d.name}`,
        sub: `${d.employees_active ?? d.employees_total ?? '?'} active agents`,
      }
      interactive.push(crystal)
      scene.add(crystal)
      animated.push({ obj: crystal, speed: 0.4 + i * 0.03, baseY: y })

      const pad = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.012, 6, 32),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6 }),
      )
      pad.rotation.x = -Math.PI / 2
      pad.position.set(x, 1.015, z)
      scene.add(pad)

      const stem = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 1.02, z), new THREE.Vector3(x, y, z)]),
        new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.35 }),
      )
      scene.add(stem)

      const link = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([corePos, new THREE.Vector3(x, y, z)]),
        new THREE.LineBasicMaterial({ color: 0xd4af6a, transparent: true, opacity: 0.16 }),
      )
      scene.add(link)
      if (pulses.length < 11) {
        const pulse = new THREE.Mesh(
          new THREE.SphereGeometry(0.035, 6, 6),
          new THREE.MeshBasicMaterial({ color: col }),
        )
        pulses.push({ mesh: pulse, from: corePos.clone(), to: new THREE.Vector3(x, y, z), phase: i * 0.17, speed: 0.22 + (i % 3) * 0.05 })
        scene.add(pulse)
      }

      // Real employee dots (no invented people), capped for 4GB RAM devices
      const members = employeeNodes.filter(e => e.department_code === d.code).slice(0, 10)
      members.forEach((emp, j) => {
        const a = (j / Math.max(members.length, 1)) * Math.PI * 2 + angle
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.052, 6, 6),
          new THREE.MeshBasicMaterial({ color: 0xf1dfba, transparent: true, opacity: 0.8 }),
        )
        dot.position.set(x + Math.cos(a) * 0.48, 1.06 + (j % 3) * 0.09, z + Math.sin(a) * 0.48)
        dot.userData = {
          kind: 'employee', id: emp.id, code: emp.employee_id || '', name: emp.name || '',
          label: emp.name || emp.employee_id || '',
          sub: [emp.designation, emp.badge_no].filter(Boolean).join(' · '),
        }
        interactive.push(dot)
        scene.add(dot)
      })
    })

    /* ---- Real rooms placed on the HQ floor slabs ---- */
    rooms.forEach((r, i) => {
      const floorNum = parseInt((r.floor || '').replace(/\D+/g, ''), 10)
      const level = floorNum >= 10 ? 2 : floorNum <= 2 ? 0 : 1
      const slab = floors[level]
      const isHall = r.room_type === 'meeting_hall' || r.code === 'HALL-01'
      const cols = Math.min(rooms.length, 6)
      const col = i % cols
      const row = Math.floor(i / cols)
      const x = -slab.w / 2 + 1.15 + col * ((slab.w - 2.3) / Math.max(cols - 1, 1))
      const z = -slab.d / 2 + 1.1 + row * 1.25
      const y = slab.y + 0.09
      const size = isHall ? 0.62 : 0.34
      const colHex = isHall ? 0xedd9b0 : r.status === 'maintenance' ? 0xd96c75 : 0x5cb891

      const box = new THREE.Mesh(
        new THREE.BoxGeometry(size, isHall ? 0.22 : 0.13, size * 0.8),
        new THREE.MeshStandardMaterial({
          color: colHex, emissive: colHex, emissiveIntensity: isHall ? 0.35 : 0.12,
          metalness: 0.5, roughness: 0.35, transparent: true, opacity: 0.78,
        }),
      )
      box.position.set(x, y + (isHall ? 0.11 : 0.065), z)
      box.userData = {
        kind: 'room', id: r.id, code: r.code, name: r.name,
        label: `${r.code} · ${r.name}`,
        sub: `${r.floor || 'HQ'} · ${r.capacity ?? '?'} seats · ${r.status || 'available'}`,
      }
      interactive.push(box)
      scene.add(box)

      if (isHall) {
        const beacon = new THREE.Mesh(
          new THREE.TorusGeometry(0.55, 0.014, 6, 40),
          new THREE.MeshBasicMaterial({ color: 0xedd9b0, transparent: true, opacity: 0.7 }),
        )
        beacon.rotation.x = -Math.PI / 2
        beacon.position.set(x, y + 0.02, z)
        scene.add(beacon)
        animated.push({ obj: beacon, speed: 0.6, baseY: y + 0.02 })
      }
      if (isHall || !compact) {
        const sprite = labelSprite(r.code, isHall)
        sprite.position.set(x, y + (isHall ? 0.55 : 0.34), z)
        sprite.scale.set(isHall ? 1.15 : 0.78, isHall ? 0.29 : 0.2, 1)
        scene.add(sprite)
      }
    })

    /* ---- Ambient gold dust ---- */
    const dustCount = compact ? 90 : 160
    const dustPos = new Float32Array(dustCount * 3)
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 18
      dustPos[i * 3 + 1] = Math.random() * 7 - 1
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 16
    }
    const dustGeo = new THREE.BufferGeometry()
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
    const dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: 0xd4af6a, size: 0.035, transparent: true, opacity: 0.48, depthWrite: false }),
    )
    scene.add(dust)

    /* ---- Raycast interaction ---- */
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0
    const pick = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      return raycaster.intersectObjects(interactive, false)[0]
    }
    const onMove = (ev: PointerEvent) => {
      const hit = pick(ev)
      if (hit) {
        const d = hit.object.userData
        setHovered({ label: d.label || d.name || d.code, sub: d.sub || '', x: ev.clientX - host.getBoundingClientRect().left, y: ev.clientY - host.getBoundingClientRect().top })
        renderer.domElement.style.cursor = 'pointer'
      } else {
        setHovered(null)
        renderer.domElement.style.cursor = 'grab'
      }
    }
    const onDown = (ev: PointerEvent) => { downX = ev.clientX; downY = ev.clientY }
    const onClick = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 5) return // dragged, not clicked
      const hit = pick(ev)
      if (!hit) return
      const d = hit.object.userData
      if (!d?.kind) return
      setSelected(`${d.kind}:${d.code}`)
      onSelectRef.current?.({ kind: d.kind, id: d.id, code: d.code, name: d.name })
    }
    const onLeave = () => setHovered(null)
    renderer.domElement.addEventListener('pointermove', onMove)
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onClick)
    renderer.domElement.addEventListener('pointerleave', onLeave)

    /* ---- Resize + visibility guards ---- */
    const ro = new ResizeObserver(() => {
      const nw = Math.max(host.clientWidth, 320)
      const nh = Math.max(host.clientHeight, compact ? 260 : 320)
      hostWidthRef.current = nw
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh, false)
      if (reduced) renderer.render(scene, camera)
    })
    ro.observe(host)

    let visible = true
    let raf = 0
    const start = performance.now()
    const renderFrame = () => {
      const t = (performance.now() - start) / 1000
      controls.autoRotate = spinRef.current && !reduced
      controls.update()
      animated.forEach(a => {
        if (a.speed) a.obj.rotation.y += a.speed * 0.012
        if (a.baseY !== undefined) a.obj.position.y = a.baseY + Math.sin(t * 1.2 + a.baseY) * 0.06
      })
      pulses.forEach(p => {
        const u = (t * p.speed + p.phase) % 1
        p.mesh.position.lerpVectors(p.from, p.to, u)
      })
      dust.rotation.y = t * 0.012
      renderer.render(scene, camera)
      if (!reduced && visible && !document.hidden) raf = requestAnimationFrame(renderFrame)
    }
    if (reduced) renderFrame()
    else raf = requestAnimationFrame(renderFrame)

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible && !raf && !document.hidden && !reduced) raf = requestAnimationFrame(renderFrame)
      else if (!visible && raf) { cancelAnimationFrame(raf); raf = 0 }
    }, { threshold: 0.05 })
    io.observe(host)
    const onVisibility = () => {
      if (!document.hidden && visible && !raf && !reduced) raf = requestAnimationFrame(renderFrame)
      else if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0 }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onClick)
      renderer.domElement.removeEventListener('pointerleave', onLeave)
      controls.dispose()
      scene.traverse(obj => {
        const mesh = obj as THREE.Mesh
        mesh.geometry?.dispose?.()
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
        mats.forEach(m => {
          const sm = m as THREE.SpriteMaterial
          sm.map?.dispose?.()
          m.dispose()
        })
      })
      renderer.dispose()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
    }
  }, [dataKey, compact])

  return (
    <div className={`relative overflow-hidden rounded-xl border border-[#d4af6a]/22 bg-gradient-to-b from-[#101118]/85 via-[#0a0b10]/90 to-[#070709] ${className}`}>
      <div className="holo-grid-floor pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_50%_45%,rgba(212,175,106,0.09),transparent_70%)]" aria-hidden="true" />

      {!fallback && <div ref={hostRef} className={`relative w-full ${compact ? 'h-[270px]' : 'h-[340px]'}`} />}

      {fallback && (
        <div className={`relative w-full ${compact ? 'h-[270px]' : 'h-[340px]'} flex flex-col items-center justify-center gap-2 p-4`}>
          <Box className="w-8 h-8 text-[#d4af6a]" />
          <div className="text-[11px] font-mono-tech tracking-widest text-[#edd9b0]">3D HQ VIEW · WEBGL UNAVAILABLE</div>
          <div className="flex flex-wrap justify-center gap-1.5 mt-1">
            {departments.slice(0, 11).map(d => (
              <span key={d.id} className="text-[9px] font-mono-tech px-2 py-0.5 rounded border border-[#d4af6a]/30 text-slate-300">{d.code}</span>
            ))}
          </div>
        </div>
      )}

      {/* HUD chrome */}
      <div className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-2 text-[9px] font-mono-tech tracking-[0.2em] text-[#d4af6a]/85">
        <Move3d className="w-3 h-3" aria-hidden="true" />
        HOLOGRAPHIC HQ · DRAG TO ORBIT
      </div>
      <div className="absolute top-2 right-2 flex items-center gap-1">
        <button type="button" onClick={() => setSpinning(s => !s)} title={spinning ? 'Pause rotation' : 'Resume rotation'}
          aria-label={spinning ? 'Pause 3D rotation' : 'Resume 3D rotation'}
          className="p-1.5 rounded-lg border border-white/10 bg-black/45 text-slate-300 hover:text-[#edd9b0] hover:border-[#d4af6a]/40 backdrop-blur-md transition-colors">
          {spinning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        </button>
        <button type="button" onClick={() => resetRef.current()} title="Reset camera" aria-label="Reset 3D view"
          className="p-1.5 rounded-lg border border-white/10 bg-black/45 text-slate-300 hover:text-[#edd9b0] hover:border-[#d4af6a]/40 backdrop-blur-md transition-colors">
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {/* Hover readout */}
      {hovered && (
        <div
          className="pointer-events-none absolute z-20 max-w-[220px] px-2.5 py-1.5 rounded-lg border border-[#d4af6a]/45 bg-[#0b0c12]/95 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.75)]"
          style={{
            left: Math.max(8, Math.min(hovered.x + 14, hostWidthRef.current - 230)),
            top: Math.max(8, hovered.y - 42),
          }}
        >
          <div className="text-[11px] font-semibold text-[#f6e8c8] truncate">{hovered.label}</div>
          {hovered.sub && <div className="text-[9px] font-mono-tech text-slate-400 truncate">{hovered.sub}</div>}
        </div>
      )}

      {/* Bottom telemetry */}
      <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[9px] font-mono-tech text-slate-500">
        <span>{departments.length} DEPTS · {rooms.length} ROOMS · {employees.length} NODES</span>
        <span className="text-[#d4af6a]/70">{selected ? `SELECTED ${selected}` : 'LIVE 3D DIGITAL TWIN'}</span>
      </div>
    </div>
  )
}
