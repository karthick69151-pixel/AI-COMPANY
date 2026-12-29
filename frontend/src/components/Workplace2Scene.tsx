import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Box, Move3d, RotateCcw, Sparkles } from 'lucide-react'

export type FloorZone = 'gate' | 'training' | 'intern_desk' | 'workstation'
export type FloorRole = 'intern' | 'agent' | 'senior'

export interface FloorAgentView {
  employee_id: number
  code: string
  name: string
  designation: string
  role: FloorRole
  zone: FloorZone
  desk_slot: number
  trained: number
  open_tasks: number
  completed_tasks: number
  current_task?: { id: number; title: string; status: string } | null
  department_code?: string
}

export interface FloorMentorView {
  id: number
  employee_id: string
  name: string
  designation: string
}

export interface FloorTrainingView {
  id: number
  topic: string
  status: string
  mentor?: { name: string } | null
  attendee_ids: number[]
}

export type CameraPreset = 'overview' | 'training' | 'interns' | 'gate'

interface Props {
  agents: FloorAgentView[]
  mentor?: FloorMentorView | null
  running: boolean
  tourSeq: number
  preset: { id: CameraPreset; seq: number }
  activeTraining?: FloorTrainingView | null
  onZoneSelect: (zone: FloorZone) => void
  onAgentSelect: (agent: FloorAgentView) => void
  className?: string
}

interface Hovered {
  label: string
  sub: string
  x: number
  y: number
}

const GOLD = 0xd4af6a
const GOLD_LIGHT = 0xf3e2bf
const CYAN = 0x5cc6e8
const EMERALD = 0x5cb891

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { pos: [12.5, 9.6, 13.4], target: [0, 1.1, -0.4] },
  training: { pos: [-8.8, 6.4, 5.4], target: [-4.1, 1.0, -1.6] },
  interns: { pos: [9.4, 6.2, 6.2], target: [3.4, 0.9, -1.2] },
  gate: { pos: [0.6, 5.2, 12.4], target: [0, 1.3, 4.3] },
}

function sprite(text: string, opts?: { color?: string; bg?: string; border?: string; width?: number; height?: number }): THREE.Sprite {
  const w = opts?.width ?? 320
  const h = opts?.height ?? 80
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = opts?.bg ?? 'rgba(9,11,16,0.82)'
  ctx.strokeStyle = opts?.border ?? 'rgba(212,175,106,0.6)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(6, 8, w - 12, h - 16, 10)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = opts?.color ?? '#f3e2bf'
  ctx.font = `bold ${Math.round(h * 0.32)}px ui-monospace, Consolas, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text.slice(0, 22), w / 2, h / 2)
  const tex = new THREE.CanvasTexture(canvas)
  tex.minFilter = THREE.LinearFilter
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })
  const s = new THREE.Sprite(mat)
  s.scale.set(w / 160, h / 160, 1)
  return s
}

function addBox(parent: THREE.Object3D, w: number, h: number, d: number,
               color: number, x: number, y: number, z: number,
               opts?: { emissive?: number; emissiveIntensity?: number; opacity?: number; metalness?: number; roughness?: number }): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    metalness: opts?.metalness ?? 0.55,
    roughness: opts?.roughness ?? 0.35,
    transparent: opts?.opacity !== undefined,
    opacity: opts?.opacity ?? 1,
  })
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

function addEdges(mesh: THREE.Mesh, color: number, opacity = 0.45) {
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
  )
  mesh.add(edges)
}

function makeAvatar(name: string, role: FloorRole): {
  group: THREE.Group
  leftLeg: THREE.Mesh
  rightLeg: THREE.Mesh
  leftArm: THREE.Mesh
  rightArm: THREE.Mesh
  ring: THREE.Mesh
} {
  const color = role === 'senior' ? GOLD : role === 'intern' ? CYAN : EMERALD
  const group = new THREE.Group()
  const bodyColor = role === 'senior' ? 0x3b3020 : role === 'intern' ? 0x182c38 : 0x173028

  const leftLeg = addBox(group, 0.11, 0.46, 0.12, 0x20232c, -0.11, 0.28, 0)
  const rightLeg = addBox(group, 0.11, 0.46, 0.12, 0x20232c, 0.11, 0.28, 0)
  const torso = addBox(group, 0.42, 0.56, 0.26, bodyColor, 0, 0.79, 0,
    { emissive: color, emissiveIntensity: 0.14, metalness: 0.65 })
  addEdges(torso, color, 0.55)
  const leftArm = addBox(group, 0.1, 0.44, 0.11, 0x2a2e38, -0.28, 0.76, 0)
  const rightArm = addBox(group, 0.1, 0.44, 0.11, 0x2a2e38, 0.28, 0.76, 0)
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xd7dbe4, metalness: 0.6, roughness: 0.25 }),
  )
  head.position.set(0, 1.25, 0)
  group.add(head)
  addBox(group, 0.24, 0.075, 0.06, color, 0, 1.26, 0.15,
    { emissive: color, emissiveIntensity: 1.3, metalness: 0.2, roughness: 0.15 })
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.018, 6, 28),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72 }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.03
  group.add(ring)

  const tag = sprite(name.length > 14 ? name.slice(0, 13) + '…' : name, {
    color: role === 'senior' ? '#f6e8c8' : role === 'intern' ? '#bfe9f8' : '#b7e4cf',
    border: role === 'senior' ? 'rgba(212,175,106,0.7)' : 'rgba(92,198,232,0.45)',
    width: 220, height: 58,
  })
  tag.position.set(0, 1.75, 0)
  tag.scale.set(0.82, 0.22, 1)
  group.add(tag)
  return { group, leftLeg, rightLeg, leftArm, rightArm, ring }
}

interface AvatarAnim {
  group: THREE.Group
  leftLeg: THREE.Mesh
  rightLeg: THREE.Mesh
  leftArm: THREE.Mesh
  rightArm: THREE.Mesh
  ring: THREE.Mesh
  from: THREE.Vector3
  target: THREE.Vector3
  phase: number
  role: FloorRole
  zone: FloorZone
  employee?: FloorAgentView
  label: string
  sub: string
  trainee: boolean
}

export function Workplace2Scene({
  agents, mentor, running, tourSeq, preset, activeTraining, onZoneSelect, onAgentSelect, className = '',
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<Hovered | null>(null)
  const [fallback, setFallback] = useState(false)
  const hostWidthRef = useRef(800)
  const onZoneRef = useRef(onZoneSelect)
  const onAgentRef = useRef(onAgentSelect)
  const presetTargetRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; seq: number } | null>(null)
  const replayRef = useRef<() => void>(() => {})

  useEffect(() => { onZoneRef.current = onZoneSelect }, [onZoneSelect])
  useEffect(() => { onAgentRef.current = onAgentSelect }, [onAgentSelect])

  const sceneKey = useMemo(() => JSON.stringify([
    running, tourSeq,
    agents.map(a => [a.employee_id, a.name, a.designation, a.role, a.zone, a.desk_slot, a.trained, a.open_tasks, a.current_task?.id]),
    mentor?.id ?? 0,
    activeTraining?.id ?? 0, activeTraining?.topic ?? '', activeTraining?.status ?? '',
  ]), [agents, mentor, running, tourSeq, activeTraining])

  useEffect(() => {
    presetTargetRef.current = {
      pos: new THREE.Vector3(...CAMERA_PRESETS[preset.id].pos),
      target: new THREE.Vector3(...CAMERA_PRESETS[preset.id].target),
      seq: preset.seq,
    }
  }, [preset])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' })
    } catch {
      setFallback(true)
      return
    }
    if (!renderer.getContext()) { setFallback(true); return }
    const w = Math.max(host.clientWidth, 320)
    const h = Math.max(host.clientHeight, 380)
    hostWidthRef.current = w
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setSize(w, h, false)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    renderer.domElement.setAttribute('aria-label', 'Fully 3D Atlas Global training floor and intern workplace')
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x08090e)
    scene.fog = new THREE.FogExp2(0x08090e, 0.022)

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 120)
    camera.position.set(...CAMERA_PRESETS.overview.pos)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(...CAMERA_PRESETS.overview.target)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.enablePan = false
    controls.enableZoom = false // never hijack Lenis page scroll
    controls.minPolarAngle = 0.38
    controls.maxPolarAngle = 1.38
    controls.autoRotate = false
    controls.autoRotateSpeed = 0.32
    controls.update()

    const hemi = new THREE.HemisphereLight(0xf3e2bf, 0x141824, 0.65)
    scene.add(hemi)
    const ambient = new THREE.AmbientLight(0xd4af6a, 0.4)
    scene.add(ambient)
    const keyLight = new THREE.PointLight(0xf3e2bf, 1.35, 36)
    keyLight.position.set(6, 10, 7)
    scene.add(keyLight)
    const trainingLight = new THREE.PointLight(0x5cc6e8, 0.9, 18)
    trainingLight.position.set(-4.1, 5.2, -1.8)
    scene.add(trainingLight)
    const bayLight = new THREE.PointLight(0x5cb891, 0.7, 18)
    bayLight.position.set(3.8, 5.2, -1.5)
    scene.add(bayLight)

    const interactive: THREE.Object3D[] = []
    const animatedRings: { obj: THREE.Object3D; speed: number }[] = []
    const pulses: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; phase: number; speed: number }[] = []
    const monitors: THREE.MeshStandardMaterial[] = []

    /* ---------------- Architectural shell ---------------- */
    const base = addBox(scene, 15.6, 0.36, 11.4, 0x11131b, 0, -0.18, 0, { metalness: 0.7, roughness: 0.3 })
    addEdges(base, GOLD, 0.45)
    const grid = new THREE.GridHelper(15.2, 20, 0x6d5730, 0x252016)
    grid.position.y = 0.012
    ;(grid.material as THREE.Material).transparent = true
    ;(grid.material as THREE.Material).opacity = 0.28
    scene.add(grid)

    // Glass walls (back + sides) with metal mullions
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x88a4c8, transparent: true, opacity: 0.09, metalness: 0.2, roughness: 0.1 })
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(15.2, 4.6, 0.06), glassMat)
    backWall.position.set(0, 2.3, -5.55)
    scene.add(backWall)
    ;[-7.6, 7.6].forEach(x => {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.6, 11), glassMat)
      side.position.set(x, 2.3, 0)
      scene.add(side)
      addBox(scene, 0.14, 4.7, 0.14, 0x3a3324, x, 2.35, -5.55)
      addBox(scene, 0.14, 4.7, 0.14, 0x3a3324, x, 2.35, 5.55)
    })
    addBox(scene, 15.4, 0.14, 0.14, 0x4a3c26, 0, 4.65, -5.55)
    for (let x = -6; x <= 6; x += 3) {
      addBox(scene, 0.08, 4.6, 0.08, 0x3a3324, x, 2.3, -5.55)
    }
    // Ceiling light rails
    ;[-3.4, 0, 3.4].forEach(x => {
      addBox(scene, 0.12, 0.06, 9.6, GOLD_LIGHT, x, 4.5, 0,
        { emissive: GOLD, emissiveIntensity: 0.9, metalness: 0.2, roughness: 0.2 })
    })
    const banner = sprite('ATLAS GLOBAL  //  WORKPLACE 2', {
      color: '#f6e8c8', bg: 'rgba(12,10,7,0.9)', border: 'rgba(212,175,106,0.8)', width: 620, height: 90,
    })
    banner.position.set(0, 3.85, -5.42)
    banner.scale.set(3.6, 0.52, 1)
    scene.add(banner)

    /* ---------------- Zone 1: Onboarding Gate ---------------- */
    const gatePad = addBox(scene, 3.4, 0.05, 2.0, 0x11242c, 0, 0.04, 4.3,
      { emissive: CYAN, emissiveIntensity: 0.16 })
    addEdges(gatePad, CYAN, 0.75)
    gatePad.userData = { kind: 'zone', zone: 'gate', label: 'ONBOARDING GATE', sub: 'Admit existing or new AI agents' }
    interactive.push(gatePad)
    const gateRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.028, 8, 48),
      new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.7 }),
    )
    gateRing.rotation.x = -Math.PI / 2
    gateRing.position.set(0, 0.09, 4.3)
    scene.add(gateRing)
    animatedRings.push({ obj: gateRing, speed: 0.6 })
    ;[-1.65, 1.65].forEach(x => addBox(scene, 0.2, 3.1, 0.25, 0x3a3324, x, 1.55, 5.3, { emissive: CYAN, emissiveIntensity: 0.12 }))
    addBox(scene, 3.6, 0.22, 0.25, GOLD, 0, 3.15, 5.3, { emissive: GOLD, emissiveIntensity: 0.3 })
    const doorL = addBox(scene, 1.45, 2.85, 0.08, 0x223d4a, -0.76, 1.45, 5.3, { opacity: 0.72, emissive: CYAN, emissiveIntensity: 0.12 })
    const doorR = addBox(scene, 1.45, 2.85, 0.08, 0x223d4a, 0.76, 1.45, 5.3, { opacity: 0.72, emissive: CYAN, emissiveIntensity: 0.12 })
    doorL.userData = doorR.userData = { kind: 'zone', zone: 'gate', label: 'ONBOARDING GATE', sub: 'Click to admit new agents' }
    interactive.push(doorL, doorR)
    const gateTag = sprite('ONBOARDING GATE', { color: '#bfe9f8', border: 'rgba(92,198,232,0.6)' })
    gateTag.position.set(0, 3.55, 5.3)
    scene.add(gateTag)

    /* ---------------- Zone 2: Senior Training Room ---------------- */
    const trainPad = addBox(scene, 5.6, 0.05, 4.9, 0x102430, -4.1, 0.04, -1.7,
      { emissive: CYAN, emissiveIntensity: 0.12 })
    addEdges(trainPad, CYAN, 0.6)
    trainPad.userData = { kind: 'zone', zone: 'training', label: 'SENIOR TRAINING ROOM', sub: 'Senior mentor trains interns' }
    interactive.push(trainPad)
    // Glass partition (right + front partial, open on camera side)
    const partition = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.6, 4.9), new THREE.MeshStandardMaterial({
      color: 0x8cc4d8, transparent: true, opacity: 0.13, metalness: 0.3, roughness: 0.1,
    }))
    partition.position.set(-1.3, 1.3, -1.7)
    scene.add(partition)
    addBox(scene, 0.1, 2.7, 0.1, 0x4a3c26, -1.3, 1.35, -4.15)
    addBox(scene, 0.1, 2.7, 0.1, 0x4a3c26, -1.3, 1.35, 0.75)
    addBox(scene, 5.6, 0.08, 0.08, GOLD, -4.1, 2.65, -4.15, { emissive: GOLD, emissiveIntensity: 0.25 })
    // Holo training table
    const table = new THREE.Mesh(
      new THREE.CylinderGeometry(1.02, 1.02, 0.1, 24),
      new THREE.MeshStandardMaterial({ color: 0x1b2833, emissive: CYAN, emissiveIntensity: 0.22, metalness: 0.7, roughness: 0.25 }),
    )
    table.position.set(-4.1, 0.82, -1.7)
    table.userData = { kind: 'zone', zone: 'training', label: 'HOLO TRAINING TABLE', sub: 'Click to start a senior-led session' }
    interactive.push(table)
    scene.add(table)
    addBox(scene, 0.22, 0.78, 0.22, 0x2e2b25, -4.1, 0.39, -1.7)
    const tableRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.22, 0.02, 6, 48),
      new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.75 }),
    )
    tableRing.rotation.x = -Math.PI / 2
    tableRing.position.set(-4.1, 1.12, -1.7)
    scene.add(tableRing)
    animatedRings.push({ obj: tableRing, speed: -0.9 })
    // Whiteboard on back wall
    addBox(scene, 3.2, 1.45, 0.07, 0x0c1a22, -4.1, 2.35, -5.35, { emissive: CYAN, emissiveIntensity: 0.16 })
    const boardTag = sprite(activeTraining?.status === 'in_progress' ? `TRAINING: ${activeTraining.topic}` : 'SENIOR TRAINING', {
      color: '#c9f0ff', bg: 'rgba(8,20,28,0.9)', border: 'rgba(92,198,232,0.65)', width: 460, height: 80,
    })
    boardTag.position.set(-4.1, 2.35, -5.28)
    boardTag.scale.set(2.4, 0.42, 1)
    scene.add(boardTag)
    const trainTag = sprite('TRAINING ROOM', { color: '#bfe9f8', border: 'rgba(92,198,232,0.6)' })
    trainTag.position.set(-4.1, 3.05, -1.7)
    scene.add(trainTag)
    // Stools around table
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      const sx = -4.1 + Math.cos(a) * 1.55
      const sz = -1.7 + Math.sin(a) * 1.55
      const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 10),
        new THREE.MeshStandardMaterial({ color: 0x2b303c, metalness: 0.5, roughness: 0.4 }))
      stool.position.set(sx, 0.46, sz)
      scene.add(stool)
    }

    /* ---------------- Zone 3: Intern Desk Bay ---------------- */
    const internPad = addBox(scene, 5.9, 0.05, 5.4, 0x231d12, 3.5, 0.04, -1.3,
      { emissive: GOLD, emissiveIntensity: 0.11 })
    addEdges(internPad, GOLD, 0.6)
    internPad.userData = { kind: 'zone', zone: 'intern_desk', label: 'INTERN DESK BAY', sub: 'CEO-assigned supervised workstations' }
    interactive.push(internPad)
    const internSlots: THREE.Vector3[] = []
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 3; col++) {
        const dx = 1.55 + col * 1.95
        const dz = -2.7 + row * 2.6
        addBox(scene, 1.45, 0.08, 0.72, 0x2c2a26, dx, 0.76, dz, { metalness: 0.6 })
        ;[[-0.62, -0.28], [0.62, -0.28], [-0.62, 0.28], [0.62, 0.28]].forEach(([ox, oz]) =>
          addBox(scene, 0.06, 0.74, 0.06, 0x4a3c26, dx + ox, 0.38, dz + oz))
        const screenMat = new THREE.MeshStandardMaterial({
          color: 0x152c36, emissive: CYAN, emissiveIntensity: 0.55, metalness: 0.2, roughness: 0.2,
        })
        monitors.push(screenMat)
        const screen = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.44, 0.05), screenMat)
        screen.position.set(dx, 1.12, dz - 0.18)
        screen.userData = { kind: 'zone', zone: 'intern_desk', label: 'INTERN WORKSTATION', sub: 'Assign a job to this desk' }
        interactive.push(screen)
        scene.add(screen)
        addBox(scene, 0.08, 0.22, 0.08, 0x3a3324, dx, 0.88, dz - 0.18)
        // Chair
        addBox(scene, 0.42, 0.07, 0.42, 0x20242e, dx, 0.46, dz + 0.66)
        addBox(scene, 0.42, 0.44, 0.06, 0x20242e, dx, 0.7, dz + 0.84)
        internSlots.push(new THREE.Vector3(dx, 0, dz + 0.62))
      }
    }
    const internTag = sprite('INTERN DESK BAY', { color: '#f6e8c8', border: 'rgba(212,175,106,0.6)' })
    internTag.position.set(3.5, 2.55, -1.3)
    scene.add(internTag)

    /* ---------------- Zone 4: Agent Workstations ---------------- */
    const agentPad = addBox(scene, 5.9, 0.05, 2.5, 0x11241c, 3.5, 0.04, -4.05,
      { emissive: EMERALD, emissiveIntensity: 0.11 })
    addEdges(agentPad, EMERALD, 0.55)
    agentPad.userData = { kind: 'zone', zone: 'workstation', label: 'AGENT WORKSTATIONS', sub: 'Operational desks for admitted agents' }
    interactive.push(agentPad)
    const agentSlots: THREE.Vector3[] = []
    for (let i = 0; i < 3; i++) {
      const dx = 1.55 + i * 1.95
      const dz = -4.2
      addBox(scene, 1.5, 0.08, 0.7, 0x242b28, dx, 0.76, dz, { metalness: 0.6 })
      const sm = new THREE.MeshStandardMaterial({ color: 0x142b22, emissive: EMERALD, emissiveIntensity: 0.5, metalness: 0.2, roughness: 0.2 })
      monitors.push(sm)
      const sc = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.05), sm)
      sc.position.set(dx, 1.14, dz - 0.18)
      scene.add(sc)
      addBox(scene, 0.42, 0.07, 0.42, 0x1e2622, dx, 0.46, dz + 0.66)
      agentSlots.push(new THREE.Vector3(dx, 0, dz + 0.62))
    }
    const agentTag = sprite('AGENT WORKSTATIONS', { color: '#b7e4cf', border: 'rgba(92,184,145,0.6)' })
    agentTag.position.set(3.5, 2.25, -4.05)
    scene.add(agentTag)

    /* ---------------- Avatars driven by real floor roster ---------------- */
    const avatarAnims: AvatarAnim[] = []
    const traineeIds = new Set(activeTraining?.status === 'in_progress' ? activeTraining.attendee_ids : [])
    const placed = agents.slice(0, 12)
    placed.forEach((a, i) => {
      const av = makeAvatar(a.name, a.role)
      let target: THREE.Vector3
      if (activeTraining?.status === 'in_progress' && traineeIds.has(a.employee_id)) {
        const idx = [...traineeIds].indexOf(a.employee_id)
        const angle = (idx / Math.max(traineeIds.size, 1)) * Math.PI * 2 + 0.6
        target = new THREE.Vector3(-4.1 + Math.cos(angle) * 1.55, 0, -1.7 + Math.sin(angle) * 1.55)
      } else if (a.zone === 'intern_desk') {
        target = internSlots[(a.desk_slot - 1 + i) % internSlots.length].clone()
      } else if (a.zone === 'workstation') {
        target = agentSlots[(a.desk_slot - 1 + i) % agentSlots.length].clone()
      } else if (a.zone === 'training') {
        const angle = (i / 5) * Math.PI * 2
        target = new THREE.Vector3(-4.1 + Math.cos(angle) * 1.55, 0, -1.7 + Math.sin(angle) * 1.55)
      } else {
        target = new THREE.Vector3(-0.8 + (i % 3) * 0.8, 0, 3.9)
      }
      const from = running ? new THREE.Vector3(0, 0, 5.0) : target.clone()
      av.group.position.copy(from)
      av.group.userData = {
        kind: 'agent', agent: a,
        label: a.name,
        sub: `${a.designation} · ${a.open_tasks ? `${a.open_tasks} open job(s)` : a.trained ? 'Trained' : 'Awaiting assignment'}`,
      }
      interactive.push(av.group)
      scene.add(av.group)
      avatarAnims.push({
        ...av, from, target, phase: i * 0.7, role: a.role, zone: a.zone, employee: a,
        label: a.name,
        sub: `${a.designation} · ${a.open_tasks ? `${a.open_tasks} open job(s)` : 'No active job'}`,
        trainee: traineeIds.has(a.employee_id),
      })
    })

    // Senior mentor always present in the training room
    if (mentor) {
      const mv = makeAvatar(mentor.name, 'senior')
      const target = new THREE.Vector3(-4.1, 0, -3.05)
      mv.group.position.copy(running ? new THREE.Vector3(-4.1, 0, 1.4) : target)
      mv.group.userData = { kind: 'mentor', label: mentor.name, sub: `Senior Mentor · ${mentor.designation}` }
      interactive.push(mv.group)
      scene.add(mv.group)
      avatarAnims.push({
        ...mv, from: new THREE.Vector3(-4.1, 0, 1.4), target, phase: 0.2,
        role: 'senior', zone: 'training', label: mentor.name,
        sub: `Senior Mentor · ${mentor.designation}`, trainee: false,
      })
      // Knowledge beams from mentor to trainees during active training
      if (activeTraining?.status === 'in_progress') {
        avatarAnims.filter(a => a.trainee).forEach((a, k) => {
          const from = new THREE.Vector3(-4.1, 1.4, -3.05)
          const to = a.target.clone().setY(1.35)
          const beam = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([from, to]),
            new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.42 }),
          )
          scene.add(beam)
          const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6),
            new THREE.MeshBasicMaterial({ color: GOLD_LIGHT }))
          pulses.push({ mesh: pulse, from, to, phase: k * 0.25, speed: 0.42 })
          scene.add(pulse)
        })
      }
    }

    /* ---------------- Ambient dust + scanning beam ---------------- */
    const dustCount = 110
    const dustPos = new Float32Array(dustCount * 3)
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 15
      dustPos[i * 3 + 1] = Math.random() * 4.6
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 11
    }
    const dustGeo = new THREE.BufferGeometry()
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
    const dust = new THREE.Points(dustGeo,
      new THREE.PointsMaterial({ color: GOLD, size: 0.035, transparent: true, opacity: 0.45, depthWrite: false }))
    scene.add(dust)
    const scan = new THREE.Mesh(
      new THREE.BoxGeometry(14.8, 0.02, 0.05),
      new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.4 }),
    )
    scan.position.y = 0.06
    scene.add(scan)

    /* ---------------- Raycast interaction ---------------- */
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0
    const pick = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      return raycaster.intersectObjects(interactive, true)[0]
    }
    const onMove = (ev: PointerEvent) => {
      const hit = pick(ev)
      if (hit) {
        let obj: THREE.Object3D | null = hit.object
        while (obj && !obj.userData?.kind) obj = obj.parent
        const d = obj?.userData
        if (d?.kind) {
          setHovered({ label: d.label || '', sub: d.sub || '',
            x: ev.clientX - host.getBoundingClientRect().left,
            y: ev.clientY - host.getBoundingClientRect().top })
          renderer.domElement.style.cursor = 'pointer'
          return
        }
      }
      setHovered(null)
      renderer.domElement.style.cursor = 'grab'
    }
    const onDown = (ev: PointerEvent) => { downX = ev.clientX; downY = ev.clientY }
    const onClick = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return
      const hit = pick(ev)
      if (!hit) return
      let obj: THREE.Object3D | null = hit.object
      while (obj && !obj.userData?.kind) obj = obj.parent
      const d = obj?.userData
      if (!d?.kind) return
      if (d.kind === 'agent' && d.agent) onAgentRef.current?.(d.agent as FloorAgentView)
      else if (d.zone) onZoneRef.current?.(d.zone as FloorZone)
    }
    const onLeave = () => setHovered(null)
    renderer.domElement.addEventListener('pointermove', onMove)
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onClick)
    renderer.domElement.addEventListener('pointerleave', onLeave)

    /* ---------------- Cinematic Start sequence & camera presets ---------------- */
    let tourStart = running && !reduced ? performance.now() : -1
    const TOUR_MS = 4200
    replayRef.current = () => { tourStart = performance.now(); controls.enabled = false }
    if (tourStart > 0) controls.enabled = false
    let appliedPresetSeq = -1
    let presetLerp = 0
    const startPos = new THREE.Vector3(19, 16, 21)
    const midPos = new THREE.Vector3(8.5, 7.2, 10.5)
    const endPos = new THREE.Vector3(...CAMERA_PRESETS.overview.pos)
    let visible = true
    let raf = 0
    const clockStart = performance.now()

    const renderFrame = () => {
      const t = (performance.now() - clockStart) / 1000
      const tourProgress = tourStart > 0 ? Math.min((performance.now() - tourStart) / TOUR_MS, 1) : 1
      // Ease-in-out cubic for cinematic fly-in
      const ease = tourProgress < 0.5 ? 4 * tourProgress ** 3 : 1 - (-2 * tourProgress + 2) ** 3 / 2
      if (tourProgress < 1) {
        if (ease < 0.5) camera.position.lerpVectors(startPos, midPos, ease * 2)
        else camera.position.lerpVectors(midPos, endPos, (ease - 0.5) * 2)
        controls.target.set(0, 1.1, -0.4)
        camera.lookAt(controls.target)
      } else {
        if (!controls.enabled) { controls.enabled = true; controls.autoRotate = !reduced }
        const pt = presetTargetRef.current
        if (pt && pt.seq !== appliedPresetSeq) {
          appliedPresetSeq = pt.seq
          presetLerp = 1
        }
        if (presetLerp > 0) {
          camera.position.lerp(pt!.pos, 0.07)
          controls.target.lerp(pt!.target, 0.07)
          presetLerp -= 0.008
          if (presetLerp <= 0) presetLerp = 0
        }
        controls.update()
      }

      // Sliding doors open on Start
      const doorOpen = running ? Math.min(tourProgress * 1.4, 1) : 0
      doorL.position.x = -0.76 - doorOpen * 0.95
      doorR.position.x = 0.76 + doorOpen * 0.95
      const power = running ? 0.6 + doorOpen * 0.7 : 0.4
      keyLight.intensity = 0.85 + power * 0.65
      trainingLight.intensity = 0.5 + power * 0.55
      bayLight.intensity = 0.4 + power * 0.45
      scan.position.z = Math.sin(t * 0.35) * 5.1
      dust.rotation.y = t * 0.01
      animatedRings.forEach(r => { r.obj.rotation.z += r.speed * 0.01 })
      pulses.forEach(p => {
        const u = (t * p.speed + p.phase) % 1
        p.mesh.position.lerpVectors(p.from, p.to, u)
      })
      monitors.forEach((m, i) => {
        m.emissiveIntensity = running ? 0.42 + Math.sin(t * 2.4 + i) * 0.16 : 0.18
      })

      avatarAnims.forEach((a, i) => {
        const walkT = running ? Math.min(Math.max((tourProgress - 0.12 - i * 0.025) / 0.55, 0), 1) : 1
        const easeWalk = walkT * walkT * (3 - 2 * walkT)
        a.group.position.lerpVectors(a.from, a.target, easeWalk)
        const walking = easeWalk > 0.01 && easeWalk < 0.99 && !reduced
        const bob = walking ? Math.abs(Math.sin(t * 9 + a.phase)) * 0.09
          : !reduced ? Math.sin(t * 1.8 + a.phase) * 0.025 : 0
        a.group.position.y = bob
        const swing = walking ? Math.sin(t * 9 + a.phase) * 0.55 : 0
        a.leftLeg.rotation.x = swing
        a.rightLeg.rotation.x = -swing
        a.leftArm.rotation.x = -swing * 0.7
        if (a.role === 'senior' && activeTraining?.status === 'in_progress') {
          a.rightArm.rotation.x = -0.8 + Math.sin(t * 2.6) * 0.35
        } else {
          a.rightArm.rotation.x = swing * 0.7
        }
        a.ring.rotation.z += 0.01
      })

      renderer.render(scene, camera)
      if (!reduced && visible && !document.hidden) raf = requestAnimationFrame(renderFrame)
    }
    if (reduced) renderFrame()
    else raf = requestAnimationFrame(renderFrame)

    const ro = new ResizeObserver(() => {
      const nw = Math.max(host.clientWidth, 320)
      const nh = Math.max(host.clientHeight, 380)
      hostWidthRef.current = nw
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh, false)
      if (reduced) renderer.render(scene, camera)
    })
    ro.observe(host)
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
      io.disconnect(); ro.disconnect()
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
  }, [sceneKey])

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-[#d4af6a]/25 bg-[#08090e] ${className}`}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_30%,rgba(212,175,106,0.07),transparent_65%)]" aria-hidden="true" />
      {!fallback && <div ref={hostRef} className="relative w-full h-[430px] sm:h-[500px] xl:h-[580px]" />}
      {fallback && (
        <div className="w-full h-[430px] flex flex-col items-center justify-center gap-3 p-6 text-center">
          <Box className="w-10 h-10 text-[#d4af6a]" />
          <div className="text-xs font-mono-tech tracking-widest text-[#edd9b0]">3D WORKPLACE · WEBGL UNAVAILABLE</div>
          <div className="flex flex-wrap justify-center gap-2">
            {(['gate', 'training', 'intern_desk', 'workstation'] as FloorZone[]).map(z => (
              <button key={z} type="button" onClick={() => onZoneSelect(z)}
                className="text-[10px] font-mono-tech px-3 py-1.5 rounded border border-[#d4af6a]/40 text-slate-200">
                {z.replace('_', ' ').toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-lg border border-[#d4af6a]/25 bg-black/55 backdrop-blur-md px-2.5 py-1.5 text-[9px] font-mono-tech tracking-[0.18em] text-[#d4af6a]">
        <Move3d className="w-3.5 h-3.5" aria-hidden="true" />
        FULLY 3D · DRAG TO ORBIT · CLICK ZONES / AGENTS
      </div>
      <div className="absolute top-3 right-3 flex items-center gap-1.5">
        <button type="button" onClick={() => replayRef.current()}
          title="Replay 3D fly-in" aria-label="Replay 3D fly-in"
          className="flex items-center gap-1 text-[9px] font-mono-tech px-2.5 py-1.5 rounded-lg border border-[#d4af6a]/35 bg-black/60 text-[#edd9b0] hover:bg-[#d4af6a]/15 backdrop-blur-md transition-colors">
          <Sparkles className="w-3 h-3" /> FLY-IN
        </button>
        <button type="button" onClick={() => { replayRef.current() }}
          title="Replay camera tour" aria-label="Replay camera tour"
          className="p-1.5 rounded-lg border border-white/15 bg-black/60 text-slate-300 hover:text-[#edd9b0] backdrop-blur-md">
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {hovered && (
        <div className="pointer-events-none absolute z-20 max-w-[240px] px-3 py-2 rounded-lg border border-[#d4af6a]/50 bg-[#0b0c12]/95 backdrop-blur-md shadow-[0_10px_30px_rgba(0,0,0,0.75)]"
          style={{ left: Math.max(8, Math.min(hovered.x + 14, hostWidthRef.current - 250)), top: Math.max(8, hovered.y - 46) }}>
          <div className="text-[11px] font-semibold text-[#f6e8c8] truncate">{hovered.label}</div>
          {hovered.sub && <div className="text-[9px] font-mono-tech text-slate-400 truncate">{hovered.sub}</div>}
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[9px] font-mono-tech text-slate-400">
        <span>{agents.length} ON FLOOR · {mentor ? `SENIOR MENTOR: ${mentor.name.toUpperCase()}` : 'NO SENIOR ASSIGNED'}</span>
        <span className="text-[#d4af6a]/80">{running ? 'FLOOR LIVE · REAL DB RECORDS' : 'STANDBY · PRESS START'}</span>
      </div>
    </div>
  )
}
