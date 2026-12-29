import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Building2, RotateCcw } from 'lucide-react'

/* -------------------------------------------------------------------------- */
/*  Shared Types (mirrors /api/tower3d/overview)                               */
/* -------------------------------------------------------------------------- */

export interface TowerTask {
  id: number
  title: string
  status: string
  priority: string
  progress: number
  assignee_name?: string | null
  assignee_code?: string | null
  updated_at?: string
}

export interface TowerPerson {
  id: number
  code: string
  name: string
  designation: string
  job_level: string
  status: string
  office: string
  badge_no?: string | null
  provider_id?: string | null
  model?: string | null
  department_id?: number | null
  skills: string[]
  is_coo: boolean
  presence?: string
  floor_number?: number
  floor_role?: string
  zone?: string
  trained?: number
  home_dept_code?: string
  current_task?: { id: number; title: string; status: string; progress: number } | null
}

export interface TowerRoom {
  id: number
  code: string
  name: string
  floor: string
  wing?: string
  room_type: string
  capacity: number
  status: string
  amenities: string[]
}

export interface TowerMeeting {
  id: number
  title: string
  status: string
  room_name?: string
  room_code?: string
  scheduled_at?: string
  duration_min?: number
  attendee_count?: number
}

export interface TowerTraining {
  id: number
  topic: string
  status: string
  created_at?: string
  mentor_name: string
  mentor_code: string
  mentor_id: number
  attendee_count: number
}

export interface TowerFloor {
  key: string
  level: number
  floor_number: number
  label: string
  title: string
  wing: string
  accent: string
  kind: 'plaza' | 'department' | 'training_deck' | 'roof'
  icon: string
  description: string
  department: {
    id: number | null
    code: string
    name: string
    description: string
    icon?: string | null
    accent?: string | null
    head?: { id: number; code: string; name: string; designation: string } | null
  } | null
  office: string
  stats: Record<string, number>
  skills: { name: string; count: number }[]
  job_levels: Record<string, number>
  rooms: TowerRoom[]
  meetings: TowerMeeting[]
  people: TowerPerson[]
  mentor_ids?: number[]
  tasks: TowerTask[]
  training_sessions: TowerTraining[]
}

export interface TowerApproval {
  id: number
  action_type: string
  action_summary: string
  sensitivity: string
  created_at: string
  requester_name?: string | null
}

export interface TowerActivity {
  id: number
  event_type: string
  title: string
  severity: string
  actor: string
  created_at: string
}

export interface TowerOverview {
  company: {
    name: string
    tagline: string
    paused: boolean
    demo_mode: boolean
    employees_total: number
    employees_active: number
    departments: number
    tasks_open: number
    tasks_running: number
    tasks_completed: number
    approvals_pending: number
    rooms_total: number
    rooms_available: number
    floor_agents: number
    training_active: number
  }
  floors: TowerFloor[]
  approvals: TowerApproval[]
  activity: TowerActivity[]
}

interface Props {
  floors: TowerFloor[]
  progressRef: { current: number }
  orbitMode: boolean
  onActiveLevelChange?: (level: number, floorKey: string) => void
  onJumpToLevel?: (level: number) => void
  onPersonClick?: (personId: number) => void
}

/* -------------------------------------------------------------------------- */
/*  Constants & Math (scroll-world continuous-take model)                      */
/* -------------------------------------------------------------------------- */

const FLOOR_H = 6.2
const BUILDING_W = 24
const BUILDING_D = 16
const HALF_W = BUILDING_W / 2
const HALF_D = BUILDING_D / 2
const SEGMENTS = 13 // 14 waypoints (plaza, F1..F12, roof)

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))

/** scroll-world lingerEase: monotone dwell remap; f(0)=0, f(1)=1 so seams never pop. */
function lingerEase(x: number, L: number): number {
  const c = clamp(x) - 0.5
  return (1 - L) * x + L * (4 * c * c * c + 0.5)
}

function accentNum(hex?: string | null, fallback = 0xd4af6a): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback
  return parseInt(hex.slice(1), 16)
}

/* -------------------------------------------------------------------------- */
/*  Shared Geometry & Material Cache                                           */
/* -------------------------------------------------------------------------- */

interface SharedAssets {
  box: THREE.BoxGeometry
  cyl: THREE.CylinderGeometry
  sphere: THREE.SphereGeometry
  torus: THREE.TorusGeometry
  circle: THREE.CircleGeometry
  cone: THREE.ConeGeometry
  mats: Map<string, THREE.Material>
  textures: Set<THREE.Texture>
  ownedMats: Set<THREE.Material>
}

function createSharedAssets(): SharedAssets {
  return {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
    sphere: new THREE.SphereGeometry(0.5, 14, 10),
    torus: new THREE.TorusGeometry(1, 0.035, 8, 40),
    circle: new THREE.CircleGeometry(1, 40),
    cone: new THREE.ConeGeometry(0.5, 1, 10),
    mats: new Map(),
    textures: new Set(),
    ownedMats: new Set(),
  }
}

function getMat(
  shared: SharedAssets,
  hex: number | string,
  opts: { rough?: number; metal?: number; emissive?: number; ei?: number; opacity?: number; basic?: boolean } = {},
): THREE.Material {
  const key = `${hex}|${opts.rough ?? 0.6}|${opts.metal ?? 0.2}|${opts.emissive ?? 0}|${opts.ei ?? 0}|${opts.opacity ?? 1}|${opts.basic ? 1 : 0}`
  const cached = shared.mats.get(key)
  if (cached) return cached
  let mat: THREE.Material
  if (opts.basic) {
    mat = new THREE.MeshBasicMaterial({ color: hex, transparent: (opts.opacity ?? 1) < 1, opacity: opts.opacity ?? 1 })
  } else {
    mat = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: opts.rough ?? 0.6,
      metalness: opts.metal ?? 0.2,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.ei ?? 0,
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
    })
  }
  shared.mats.set(key, mat)
  return mat
}

/* -------------------------------------------------------------------------- */
/*  BoxBatcher — 1 draw call for all matte boxes, 1 for all emissive boxes     */
/* -------------------------------------------------------------------------- */

class BoxBatcher {
  private matte: { m: THREE.Matrix4; c: THREE.Color }[] = []
  private glow: { m: THREE.Matrix4; c: THREE.Color }[] = []
  private dummy = new THREE.Object3D()

  add(
    x: number, y: number, z: number,
    sx: number, sy: number, sz: number,
    color: number | string, ry = 0, emissive = false,
  ) {
    this.dummy.position.set(x, y, z)
    this.dummy.rotation.set(0, ry, 0)
    this.dummy.scale.set(sx, sy, sz)
    this.dummy.updateMatrix()
    const entry = { m: this.dummy.matrix.clone(), c: new THREE.Color(color) }
    if (emissive) this.glow.push(entry)
    else this.matte.push(entry)
  }

  build(shared: SharedAssets): THREE.Group {
    const group = new THREE.Group()
    const make = (items: typeof this.matte, basic: boolean) => {
      if (!items.length) return
      const mat = basic
        ? new THREE.MeshBasicMaterial({ color: 0xffffff })
        : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.22 })
      shared.ownedMats.add(mat)
      const mesh = new THREE.InstancedMesh(shared.box, mat, items.length)
      for (let i = 0; i < items.length; i++) {
        mesh.setMatrixAt(i, items[i].m)
        mesh.setColorAt(i, items[i].c)
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      group.add(mesh)
    }
    make(this.matte, false)
    make(this.glow, true)
    return group
  }
}

/* -------------------------------------------------------------------------- */
/*  Procedural Textures (signage, video walls, helipad)                        */
/* -------------------------------------------------------------------------- */

function makeCanvasTexture(shared: SharedAssets, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (ctx) draw(ctx, w, h)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 2
  shared.textures.add(tex)
  return tex
}

function floorSignTexture(shared: SharedAssets, floor: TowerFloor): THREE.CanvasTexture {
  const accent = floor.accent || '#d4af6a'
  const big = floor.kind === 'plaza' ? 'HQ' : floor.kind === 'roof' ? 'SKY' : `F${String(floor.floor_number).padStart(2, '0')}`
  const title = (floor.kind === 'department' ? `${floor.department?.code || ''} · ${floor.title}` : floor.title).toUpperCase()
  return makeCanvasTexture(shared, 512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0b0f18'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = accent
    ctx.lineWidth = 4
    ctx.strokeRect(4, 4, w - 8, h - 8)
    ctx.fillStyle = accent
    ctx.fillRect(14, 16, 6, h - 32)
    ctx.font = 'bold 60px ui-monospace, Consolas, monospace'
    ctx.fillStyle = '#f6e8c8'
    ctx.textBaseline = 'middle'
    ctx.fillText(big, 34, 62)
    ctx.font = 'bold 25px ui-sans-serif, system-ui, sans-serif'
    ctx.fillStyle = accent
    ctx.fillText(title.slice(0, 24), 168, 46)
    ctx.font = '18px ui-monospace, Consolas, monospace'
    ctx.fillStyle = '#9aa7bd'
    ctx.fillText(`${floor.wing}`.toUpperCase().slice(0, 34), 168, 86)
  })
}

function spriteLabelTexture(shared: SharedAssets, text: string, accent: string): THREE.CanvasTexture {
  return makeCanvasTexture(shared, 384, 84, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(8,11,19,0.86)'
    ctx.beginPath()
    ctx.roundRect(6, 8, w - 12, h - 16, 14)
    ctx.fill()
    ctx.strokeStyle = accent
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = '#f6e8c8'
    ctx.font = 'bold 27px ui-monospace, Consolas, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text.toUpperCase().slice(0, 24), w / 2, h / 2 + 1)
  })
}

function wallScreenTexture(shared: SharedAssets, accent: string, variant: 'code' | 'finance' | 'ops' | 'mkt' | 'sales' | 'hr'): THREE.CanvasTexture {
  return makeCanvasTexture(shared, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#070b12'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = accent
    ctx.globalAlpha = 0.25
    for (let y = 32; y < h; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke() }
    ctx.globalAlpha = 1
    ctx.fillStyle = accent
    ctx.font = 'bold 22px ui-monospace, Consolas, monospace'
    const label = { code: 'ATLAS CI/CD · BUILD MATRIX', finance: 'FINANCE LIVE LEDGER · Q4', ops: 'OPERATIONS CONTROL · SLA', mkt: 'BRAND CAMPAIGN PULSE', sales: 'GLOBAL SALES PIPELINE', hr: 'PEOPLE & CULTURE PULSE' }[variant]
    ctx.fillText(label, 22, 36)
    let seed = variant.length * 97 + accent.charCodeAt(1)
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
    for (let i = 0; i < 24; i++) {
      const bh = 24 + rnd() * 130
      ctx.fillStyle = i % 4 === 0 ? '#f6e8c8' : accent
      ctx.globalAlpha = 0.5 + rnd() * 0.5
      ctx.fillRect(22 + i * 19.5, 224 - bh, 13, bh)
    }
    ctx.globalAlpha = 1
  })
}

function helipadTexture(shared: SharedAssets): THREE.CanvasTexture {
  return makeCanvasTexture(shared, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#10141d'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#d4af6a'
    ctx.lineWidth = 14
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 210, 0, Math.PI * 2); ctx.stroke()
    ctx.strokeStyle = '#f6e8c8'
    ctx.lineWidth = 10
    ctx.setLineDash([26, 20])
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 176, 0, Math.PI * 2); ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = '#f6e8c8'
    ctx.font = 'bold 220px ui-sans-serif, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('H', w / 2, h / 2 + 10)
  })
}

/* -------------------------------------------------------------------------- */
/*  Avatars                                                                    */
/* -------------------------------------------------------------------------- */

interface AvatarRig {
  group: THREE.Group
  torso: THREE.Mesh
  head: THREE.Mesh
  legL: THREE.Mesh
  legR: THREE.Mesh
  ring: THREE.Mesh
  personId: number | null
  mode: 'desk' | 'walker' | 'meeting' | 'mentor' | 'intern'
  base: THREE.Vector3
  phase: number
  axis: 'x' | 'z'
  span: number
}

function makeAvatar(shared: SharedAssets, accent: number, kind: 'agent' | 'senior' = 'agent'): AvatarRig {
  const group = new THREE.Group()
  const suitMat = getMat(shared, kind === 'senior' ? 0x2b2416 : 0x1d2636, { rough: 0.55, metal: 0.2 })
  const accentMat = getMat(shared, accent, { rough: 0.4, metal: 0.3, emissive: accent, ei: 0.35 })
  const skinMat = getMat(shared, kind === 'senior' ? 0xe8c9a8 : 0xdcbfa4, { rough: 0.7 })

  const legL = new THREE.Mesh(shared.box, suitMat)
  legL.scale.set(0.17, 0.55, 0.19)
  legL.position.set(-0.12, 0.275, 0)
  const legR = legL.clone()
  legR.position.x = 0.12

  const torso = new THREE.Mesh(shared.box, suitMat)
  torso.scale.set(0.48, 0.62, 0.28)
  torso.position.set(0, 0.85, 0)

  const core = new THREE.Mesh(shared.box, accentMat)
  core.scale.set(0.14, 0.38, 0.03)
  core.position.set(0, 0.02, 0.145)
  torso.add(core)

  const head = new THREE.Mesh(shared.sphere, skinMat)
  head.scale.setScalar(0.36)
  head.position.set(0, 1.34, 0)

  const visor = new THREE.Mesh(shared.box, getMat(shared, accent, { basic: true }))
  visor.scale.set(0.26, 0.06, 0.06)
  visor.position.set(0, 0.02, 0.16)
  head.add(visor)

  const ring = new THREE.Mesh(shared.torus, getMat(shared, accent, { basic: true }))
  ring.rotation.x = Math.PI / 2
  ring.scale.setScalar(0.58)
  ring.position.y = 0.03

  group.add(legL, legR, torso, head, ring)
  return { group, torso, head, legL, legR, ring, personId: null, mode: 'desk', base: new THREE.Vector3(), phase: Math.random() * 6.28, axis: 'x', span: 2 }
}

/* -------------------------------------------------------------------------- */
/*  Floor Builder                                                              */
/* -------------------------------------------------------------------------- */

interface FloorNodes {
  level: number
  key: string
  group: THREE.Group
  core: THREE.Group
  detail: THREE.Group
  slab: THREE.Mesh
  labelSprite: THREE.Sprite
  labelMat: THREE.SpriteMaterial
  avatars: AvatarRig[]
  avatarMeshes: THREE.Object3D[]
  holo: THREE.Object3D[]
  beacons: THREE.Mesh[]
  trainOrbs: THREE.Mesh[]
  floorData: TowerFloor
}

function addDesk(batch: BoxBatcher, glow: BoxBatcher, x: number, y: number, z: number, ry: number, accent: number, activeScreen: boolean, chairSide = 1) {
  const cos = Math.cos(ry)
  const sin = Math.sin(ry)
  const local = (lx: number, lz: number) => ({ x: x + lx * cos + lz * sin, z: z - lx * sin + lz * cos })
  // Desk top
  batch.add(x, y + 0.76, z, 2.0, 0.09, 0.92, 0x1a2232, ry)
  const l1 = local(-0.88, 0)
  const l2 = local(0.88, 0)
  batch.add(l1.x, y + 0.37, l1.z, 0.08, 0.74, 0.84, 0x121826, ry)
  batch.add(l2.x, y + 0.37, l2.z, 0.08, 0.74, 0.84, 0x121826, ry)
  // Monitor on stand
  const m = local(0, -0.2 * chairSide)
  glow.add(m.x, y + 1.18, m.z, 0.88, 0.52, 0.05, activeScreen ? accent : 0x2b4f73, ry, activeScreen)
  batch.add(m.x, y + 0.92, m.z, 0.08, 0.22, 0.08, 0x0d111a, ry)
  // Keyboard
  const kb = local(0, 0.22 * chairSide)
  batch.add(kb.x, y + 0.82, kb.z, 0.62, 0.03, 0.22, 0x2b3548, ry)
  // Chair
  const ch = local(0, 0.82 * chairSide)
  batch.add(ch.x, y + 0.46, ch.z, 0.52, 0.08, 0.5, 0x232d40, ry)
  const cb = local(0, 1.04 * chairSide)
  batch.add(cb.x, y + 0.82, cb.z, 0.5, 0.62, 0.08, 0x232d40, ry)
  // Accent desk edge strip
  const strip = local(0, 0.46 * chairSide)
  glow.add(strip.x, y + 0.77, strip.z, 1.9, 0.025, 0.03, accent, ry, true)
}

function buildFloorInterior(floor: TowerFloor, shared: SharedAssets, detail: THREE.Group, avatars: AvatarRig[], holo: THREE.Object3D[], beacons: THREE.Mesh[], trainOrbs: THREE.Mesh[]) {
  const batch = new BoxBatcher()
  const glow = new BoxBatcher()
  const accent = accentNum(floor.accent)
  const y0 = 0 // detail group positioned at floor surface height

  const deskSlots: { x: number; z: number; ry: number }[] = []
  const registerDesk = (x: number, z: number, ry = 0, chairSide = 1) => {
    deskSlots.push({ x, z, ry })
    addDesk(batch, glow, x, y0, z, ry, accent, false, chairSide)
  }

  if (floor.kind === 'plaza') {
    // Arrival plaza sculpture & landscaping outside footprint
    const ring = new THREE.Mesh(shared.torus, getMat(shared, 0xd4af6a, { metal: 0.7, rough: 0.25, emissive: 0xd4af6a, ei: 0.25 }))
    ring.scale.setScalar(3.2)
    ring.position.set(0, 3.4, 14)
    detail.add(ring)
    holo.push(ring)
    const obelisk = new THREE.Mesh(shared.cyl, getMat(shared, 0x1c2536, { metal: 0.5, rough: 0.3 }))
    obelisk.scale.set(1.6, 5.5, 1.6)
    obelisk.position.set(0, 2.75, 14)
    detail.add(obelisk)
    // Gold runway light strips leading to tower entrance
    for (const sx of [-4.2, 4.2]) {
      glow.add(sx, 0.03, 19, 0.18, 0.04, 18, 0xd4af6a, 0, true)
    }
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue
      batch.add(i * 4.2, 0.6, 20, 0.28, 1.2, 0.28, 0x1a2230)
      glow.add(i * 4.2, 1.24, 20, 0.3, 0.08, 0.3, 0xd4af6a, 0, true)
      // Trees / planters along plaza edges
      batch.add(i * 5, 0.3, 24, 1.4, 0.6, 1.4, 0x1b2432)
      const foliage = new THREE.Mesh(shared.sphere, getMat(shared, 0x1f4a38, { rough: 0.85 }))
      foliage.scale.set(2.2, 2.5, 2.2)
      foliage.position.set(i * 5, 1.9, 24)
      detail.add(foliage)
    }
    // Welcome monolith pylons
    for (const px of [-9.5, 9.5]) {
      batch.add(px, 2.6, 12.5, 1.1, 5.2, 1.1, 0x151d2b)
      glow.add(px, 3.4, 13.07, 0.85, 2.8, 0.04, 0xd4af6a, 0, true)
    }
  } else if (floor.kind === 'roof') {
    // Rooftop helipad
    const padMat = new THREE.MeshBasicMaterial({ map: helipadTexture(shared) })
    shared.ownedMats.add(padMat)
    const pad = new THREE.Mesh(new THREE.CircleGeometry(5.2, 48), padMat)
    pad.rotation.x = -Math.PI / 2
    pad.position.set(-3.6, 0.05, 1.2)
    detail.add(pad)

    const ring = new THREE.Mesh(shared.torus, getMat(shared, 0xd4af6a, { basic: true }))
    ring.rotation.x = Math.PI / 2
    ring.scale.setScalar(5.2)
    ring.position.set(-3.6, 0.12, 1.2)
    detail.add(ring)
    holo.push(ring)

    // Sky lounge glass pavilion on right
    const glass = getMat(shared, 0x8fb8d8, { opacity: 0.16, rough: 0.1, metal: 0.4 })
    const pav = new THREE.Mesh(shared.box, glass)
    pav.scale.set(7.2, 3.8, 8)
    pav.position.set(7.2, 1.9, -1.6)
    detail.add(pav)
    batch.add(7.2, 3.88, -1.6, 7.5, 0.18, 8.3, 0x1c2536)
    batch.add(7.2, 0.45, -1.6, 4.2, 0.9, 1.8, 0x2a2418)
    glow.add(7.2, 3.7, -1.6, 5.5, 0.06, 0.2, 0xf6e8c8, 0, true)

    // Comms spire with beacons
    batch.add(-8.8, 6.5, -5.8, 0.55, 13, 0.55, 0x283348)
    batch.add(-8.8, 4.2, -5.8, 3.4, 0.16, 0.16, 0x283348)
    batch.add(-8.8, 7.6, -5.8, 2.4, 0.14, 0.14, 0x283348)
    for (const by of [6.5, 10, 13.1]) {
      const b = new THREE.Mesh(shared.sphere, getMat(shared, 0xff5d5d, { basic: true }))
      b.scale.setScalar(0.45)
      b.position.set(-8.8, by, -5.8)
      detail.add(b)
      beacons.push(b)
    }
    // Rooftop perimeter glass parapet
    const railGlass = getMat(shared, 0x9ec5e8, { opacity: 0.2, rough: 0.12 })
    for (const [rx, rz, sx, sz] of [[0, 7.7, 23.2, 0.08], [0, -7.7, 23.2, 0.08], [-11.7, 0, 0.08, 15.2], [11.7, 0, 0.08, 15.2]] as const) {
      const m = new THREE.Mesh(shared.box, railGlass)
      m.scale.set(sx, 1.2, sz)
      m.position.set(rx, 0.6, rz)
      detail.add(m)
      glow.add(rx, 1.22, rz, Math.max(sx, 0.06), 0.05, Math.max(sz, 0.06), 0xd4af6a, 0, true)
    }
    // Executive figures on observation deck
    floor.people.slice(0, 5).forEach((p, i) => {
      const rig = makeAvatar(shared, accent, 'senior')
      rig.group.position.set(-8 + i * 2.6, y0, 5.4)
      rig.base.copy(rig.group.position)
      rig.mode = 'walker'
      rig.axis = 'x'
      rig.span = 0.6
      rig.group.traverse(o => { o.userData.personId = p.id })
      detail.add(rig.group)
      avatars.push(rig)
    })
  } else {
    // Shared office floor architecture: meeting pod (back-right), workstations, back-wall features
    const glass = getMat(shared, 0x9ec5e8, { opacity: 0.13, rough: 0.08, metal: 0.3 })

    // Back-wall feature screen / branding (varies by department)
    const variant = floor.department?.code === 'FIN' ? 'finance'
      : floor.department?.code === 'OPS' || floor.department?.code === 'SEC' ? 'ops'
      : floor.department?.code === 'MKT' ? 'mkt'
      : floor.department?.code === 'SAL' ? 'sales'
      : floor.department?.code === 'HR' ? 'hr' : 'code'
    if (floor.kind !== 'training_deck') {
      const tex = wallScreenTexture(shared, floor.accent, variant)
      const m = new THREE.MeshBasicMaterial({ map: tex })
      shared.ownedMats.add(m)
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 3.4), m)
      screen.position.set(1.2, 3.0, -HALF_D + 0.12)
      detail.add(screen)
      batch.add(1.2, 3.0, -HALF_D + 0.06, 7.9, 3.7, 0.08, 0x0b0f17)
    }

    // Conference room glass pod (back-right)
    const podGlass1 = new THREE.Mesh(shared.box, glass)
    podGlass1.scale.set(7.2, 3.9, 0.08)
    podGlass1.position.set(8.0, 1.95, -2.2)
    const podGlass2 = new THREE.Mesh(shared.box, glass)
    podGlass2.scale.set(0.08, 3.9, 5.6)
    podGlass2.position.set(4.4, 1.95, -5.0)
    detail.add(podGlass1, podGlass2)
    // Pod frame + conference table
    batch.add(8.0, 3.92, -2.2, 7.3, 0.1, 0.12, 0x28344a)
    batch.add(4.4, 3.92, -5.0, 0.12, 0.1, 5.7, 0x28344a)
    batch.add(8.0, 0.78, -4.9, 4.8, 0.12, 1.7, 0x212a3c)
    batch.add(8.0, 0.38, -4.9, 2.2, 0.75, 0.7, 0x161d2a)
    glow.add(8.0, 0.85, -4.9, 3.6, 0.02, 0.08, accent, 0, true)
    for (let c = 0; c < 4; c++) {
      for (const side of [-1, 1]) {
        const cx = 6.4 + c * 1.05
        const cz = -4.9 + side * 1.25
        batch.add(cx, 0.45, cz, 0.5, 0.08, 0.5, 0x263145)
        batch.add(cx, 0.82, cz + side * 0.24, 0.5, 0.65, 0.08, 0x263145)
      }
    }

    // Holo centerpiece on conference table
    const holoCore = new THREE.Mesh(shared.sphere, getMat(shared, accent, { opacity: 0.5, emissive: accent, ei: 0.8 }))
    holoCore.scale.setScalar(0.55)
    holoCore.position.set(8.0, 1.5, -4.9)
    detail.add(holoCore)
    holo.push(holoCore)

    if (floor.kind === 'training_deck') {
      // Glass senior training pod on left-center
      const podW = 9.2
      const podD = 8.2
      const px = -5.2
      const pz = -0.6
      const pg1 = new THREE.Mesh(shared.box, getMat(shared, 0x7dd3fc, { opacity: 0.14, rough: 0.08 }))
      pg1.scale.set(podW, 4.0, 0.08)
      pg1.position.set(px, 2, pz - podD / 2)
      const pg2 = new THREE.Mesh(shared.box, getMat(shared, 0x7dd3fc, { opacity: 0.14, rough: 0.08 }))
      pg2.scale.set(0.08, 4.0, podD)
      pg2.position.set(px - podW / 2, 2, pz)
      detail.add(pg1, pg2)
      // Glowing pod frame
      glow.add(px, 4.05, pz - podD / 2, podW + 0.1, 0.09, 0.12, 0x38bdf8, 0, true)
      glow.add(px - podW / 2, 4.05, pz, 0.12, 0.09, podD + 0.1, 0x38bdf8, 0, true)
      glow.add(px, 0.04, pz - podD / 2, podW, 0.05, 0.1, 0x38bdf8, 0, true)
      // Mentor podium
      batch.add(px, 0.55, pz + 1.6, 1.6, 1.1, 0.85, 0x1b2538)
      glow.add(px, 1.12, pz + 1.6, 1.55, 0.06, 0.8, 0xd4af6a, 0, true)
      // Semicircle of intern seats
      const seats = 8
      for (let i = 0; i < seats; i++) {
        const ang = -Math.PI * 0.85 + (i / (seats - 1)) * Math.PI * 0.7
        const sx = px + Math.cos(ang) * 3.1
        const sz = pz + 0.4 + Math.sin(ang) * 2.5
        batch.add(sx, 0.45, sz, 0.56, 0.08, 0.56, 0x25324a)
        batch.add(sx - Math.cos(ang) * 0.25, 0.85, sz - Math.sin(ang) * 0.25, 0.5, 0.7, 0.08, 0x25324a)
      }
      // Knowledge hologram floating between mentor and interns
      const brain = new THREE.Mesh(shared.sphere, getMat(shared, 0x38bdf8, { basic: true, opacity: 0.85 }))
      brain.scale.setScalar(1.1)
      brain.position.set(px, 2.5, pz + 0.2)
      detail.add(brain)
      holo.push(brain)

      // Knowledge stream orbs (mentor -> interns when session active)
      const orbMat = getMat(shared, 0x38bdf8, { basic: true })
      for (let i = 0; i < 12; i++) {
        const orb = new THREE.Mesh(shared.sphere, orbMat)
        orb.scale.setScalar(0.22)
        orb.position.set(px, 2, pz)
        detail.add(orb)
        trainOrbs.push(orb)
      }

      // Onboarding gate portal on front-left
      batch.add(-9.4, 2.0, 6.4, 0.4, 4.0, 0.6, 0x1b2436)
      batch.add(-5.8, 2.0, 6.4, 0.4, 4.0, 0.6, 0x1b2436)
      batch.add(-7.6, 4.05, 6.4, 4.0, 0.3, 0.7, 0x1b2436)
      glow.add(-7.6, 4.22, 6.4, 4.1, 0.06, 0.74, 0xd4af6a, 0, true)

      // Intern desk bay on right side
      for (let col = 0; col < 3; col++) {
        for (let row = 0; row < 3; row++) {
          registerDesk(3.2 + col * 2.7, -0.2 + row * 2.4, 0)
        }
      }

      // Place real floor agents
      const internsOnFloor = floor.people.filter(p => p.zone !== 'workstation')
      const deskAgents = floor.people.filter(p => p.zone === 'workstation')
      internsOnFloor.slice(0, 8).forEach((p, i) => {
        const rig = makeAvatar(shared, accent, p.floor_role === 'agent' ? 'senior' : 'agent')
        const ang = -Math.PI * 0.85 + (i / Math.max(1, Math.min(8, internsOnFloor.length) - 1)) * Math.PI * 0.7
        rig.group.position.set(px + Math.cos(ang) * 3.1, y0 + 0.12, pz + 0.4 + Math.sin(ang) * 2.5)
        rig.group.rotation.y = Math.atan2(px - rig.group.position.x, (pz + 1.6) - rig.group.position.z)
        rig.base.copy(rig.group.position)
        rig.mode = 'intern'
        rig.personId = p.id
        rig.group.traverse(o => { o.userData.personId = p.id })
        detail.add(rig.group)
        avatars.push(rig)
      })
      deskAgents.slice(0, 9).forEach((p, i) => {
        const slot = deskSlots[i % deskSlots.length]
        const rig = makeAvatar(shared, accent)
        rig.group.position.set(slot.x, y0 + 0.1, slot.z + 0.8)
        rig.group.rotation.y = Math.PI
        rig.base.copy(rig.group.position)
        rig.mode = 'desk'
        rig.personId = p.id
        rig.group.traverse(o => { o.userData.personId = p.id })
        detail.add(rig.group)
        avatars.push(rig)
      })

      // Senior mentor(s) at podium — real mentor from training_sessions or mentor_ids
      const activeSession = floor.training_sessions.find(s => s.status === 'in_progress') || floor.training_sessions[0]
      const mentorCount = activeSession ? 1 : 0
      for (let m = 0; m < mentorCount; m++) {
        const rig = makeAvatar(shared, 0xd4af6a, 'senior')
        rig.group.position.set(px, y0, pz + 2.55)
        rig.group.rotation.y = Math.PI
        rig.base.copy(rig.group.position)
        rig.mode = 'mentor'
        rig.personId = activeSession.mentor_id
        if (activeSession) rig.group.traverse(o => { o.userData.personId = activeSession.mentor_id })
        detail.add(rig.group)
        avatars.push(rig)
      }
    } else {
      // Department-specific signature props along back-left wall
      const code = floor.department?.code || ''
      if (code === 'ITD') {
        // Server racks row
        for (let r = 0; r < 6; r++) {
          const rx = -10.4 + r * 1.35
          batch.add(rx, 1.55, -7.1, 1.15, 3.1, 0.9, 0x101624)
          for (let led = 0; led < 6; led++) {
            glow.add(rx, 0.4 + led * 0.45, -6.63, 0.85, 0.06, 0.03, led % 2 === 0 ? 0x8b5cf6 : 0x22d3ee, 0, true)
          }
        }
        // Innovation Lab holo rings near front-right open bay
        for (let k = 0; k < 3; k++) {
          const t = new THREE.Mesh(shared.torus, getMat(shared, accent, { basic: true, opacity: 0.7 }))
          t.scale.setScalar(1.4 + k * 0.45)
          t.position.set(-8.5, 3.0, 3.8)
          t.rotation.x = k * 0.9
          detail.add(t)
          holo.push(t)
        }
      } else if (code === 'FIN') {
        // Golden vault cylinder + locking ring
        const vault = new THREE.Mesh(shared.cyl, getMat(shared, 0xcfa452, { metal: 0.85, rough: 0.25 }))
        vault.scale.set(3.2, 3.2, 3.2)
        vault.position.set(-8.6, 1.6, -4.8)
        detail.add(vault)
        const wheel = new THREE.Mesh(shared.torus, getMat(shared, 0xf6e8c8, { metal: 0.8, rough: 0.2 }))
        wheel.scale.setScalar(0.9)
        wheel.position.set(-8.6, 1.7, -3.15)
        detail.add(wheel)
        holo.push(wheel)
      } else if (code === 'LEG') {
        for (let s = 0; s < 4; s++) {
          const sx = -10.2 + s * 1.8
          batch.add(sx, 1.8, -7.1, 1.5, 3.6, 0.7, 0x2b2118)
          for (let sh = 0; sh < 4; sh++) glow.add(sx, 0.5 + sh * 0.85, -6.72, 1.3, 0.05, 0.03, 0xeab308, 0, true)
        }
      } else if (code === 'SEC') {
        // Security scanner gates near entrance
        for (let g = 0; g < 3; g++) {
          const gx = -6 + g * 3
          batch.add(gx - 0.9, 1.2, 6.6, 0.22, 2.4, 0.7, 0x222c3e)
          batch.add(gx + 0.9, 1.2, 6.6, 0.22, 2.4, 0.7, 0x222c3e)
          batch.add(gx, 2.45, 6.6, 2.0, 0.16, 0.7, 0x222c3e)
          glow.add(gx, 2.45, 6.97, 1.6, 0.06, 0.04, 0xef4444, 0, true)
        }
      } else if (code === 'MKT') {
        // Studio softboxes + ring light
        for (const sx of [-9.5, -6.5]) {
          batch.add(sx, 1.4, 3.5, 0.08, 2.8, 0.08, 0x2b3346)
          glow.add(sx, 3.0, 3.5, 1.4, 1.1, 0.1, 0xf6d5ef, 0, true)
        }
        const ringLight = new THREE.Mesh(shared.torus, getMat(shared, 0xec4899, { basic: true }))
        ringLight.scale.setScalar(1.3)
        ringLight.position.set(-8.0, 2.6, 4.6)
        detail.add(ringLight)
        holo.push(ringLight)
      } else if (code === 'SAL') {
        // Sales pipeline funnel rings
        for (let k = 0; k < 4; k++) {
          const t = new THREE.Mesh(shared.torus, getMat(shared, accent, { basic: true, opacity: 0.8 }))
          t.rotation.x = Math.PI / 2
          t.scale.setScalar(2.0 - k * 0.38)
          t.position.set(-8.4, 1.2 + k * 0.7, 3.2)
          detail.add(t)
          holo.push(t)
        }
      } else if (code === 'RES') {
        // Research holo atom
        const nucleus = new THREE.Mesh(shared.sphere, getMat(shared, accent, { basic: true }))
        nucleus.scale.setScalar(0.6)
        nucleus.position.set(-8.4, 2.8, 2.8)
        detail.add(nucleus)
        for (let k = 0; k < 3; k++) {
          const t = new THREE.Mesh(shared.torus, getMat(shared, accent, { basic: true, opacity: 0.8 }))
          t.scale.setScalar(1.6)
          t.position.copy(nucleus.position)
          t.rotation.set(k * 1.05, k * 0.7, 0)
          detail.add(t)
          holo.push(t)
        }
      } else if (code === 'HR') {
        // Lounge planters + greenery
        for (let k = 0; k < 4; k++) {
          const px = -10 + k * 2.2
          batch.add(px, 0.35, 5.6, 1.3, 0.7, 1.3, 0x2a2438)
          const f = new THREE.Mesh(shared.sphere, getMat(shared, 0x34d399, { rough: 0.8 }))
          f.scale.set(1.5, 1.6, 1.5)
          f.position.set(px, 1.4, 5.6)
          detail.add(f)
        }
      } else {
        // Executive / Ops / Support signature columns & holographic centerpiece
        const t = new THREE.Mesh(shared.torus, getMat(shared, accent, { basic: true, opacity: 0.75 }))
        t.scale.setScalar(1.7)
        t.position.set(-8.2, 2.8, 2.4)
        detail.add(t)
        holo.push(t)
      }

      // Open-plan workstation bays: left block + center-front block
      const cols = code === 'ITD' ? 5 : 4
      const rows = 3
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const dx = -10.2 + c * 2.85
          const dz = -1.0 + r * 2.7
          // Skip signature prop zone on non-ITD floors (keep left aisle clear)
          if (code !== 'ITD' && code !== 'LEG' && c < 1 && r < 2) continue
          registerDesk(dx, dz, 0)
        }
      }

      // Populate avatars from real employees present on this floor
      const deskPeople = floor.people.filter(p => p.presence !== 'training_floor')
      const activeCount = deskPeople.filter(p => p.current_task?.status === 'in_progress').length
      deskPeople.slice(0, deskSlots.length).forEach((p, i) => {
        const slot = deskSlots[i]
        const rig = makeAvatar(shared, accent)
        const busy = p.current_task?.status === 'in_progress'
        if (i % 6 === 5 && !busy) {
          // Walking collaborator moving along aisle
          rig.group.position.set(slot.x, y0, 5.6)
          rig.base.copy(rig.group.position)
          rig.mode = 'walker'
          rig.axis = 'x'
          rig.span = 2.4
        } else if (i % 5 === 3) {
          // Colleague at meeting pod
          rig.group.position.set(6.3 + (i % 4) * 1.1, y0, -6.2)
          rig.group.rotation.y = 0
          rig.base.copy(rig.group.position)
          rig.mode = 'meeting'
        } else {
          rig.group.position.set(slot.x, y0 + 0.12, slot.z + 0.82)
          rig.group.rotation.y = Math.PI
          rig.base.copy(rig.group.position)
          rig.mode = 'desk'
        }
        rig.personId = p.id
        rig.group.traverse(o => { o.userData.personId = p.id })
        detail.add(rig.group)
        avatars.push(rig)
      })
      void activeCount
    }
  }

  // A few glowing ambient ceiling light bars per interior floor
  if (floor.kind !== 'plaza' && floor.kind !== 'roof') {
    for (const lx of [-6, 0, 6]) {
      glow.add(lx, FLOOR_H - 0.45, 0, 0.16, 0.05, 11, 0xdfeaff, 0, true)
    }
  }

  detail.add(batch.build(shared))
  detail.add(glow.build(shared))
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                  */
/* -------------------------------------------------------------------------- */

export function CompanyTower3D({ floors, progressRef, orbitMode, onActiveLevelChange, onJumpToLevel, onPersonClick }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [fallback, setFallback] = useState(false)
  const [hoverInfo, setHoverInfo] = useState<{ title: string; sub: string } | null>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)

  const cbRef = useRef({ onActiveLevelChange, onJumpToLevel, onPersonClick })
  useEffect(() => { cbRef.current = { onActiveLevelChange, onJumpToLevel, onPersonClick } }, [onActiveLevelChange, onJumpToLevel, onPersonClick])
  const floorsRef = useRef(floors)
  useEffect(() => { floorsRef.current = floors }, [floors])
  const orbitRef = useRef(orbitMode)
  useEffect(() => { orbitRef.current = orbitMode }, [orbitMode])

  // Structural key: rebuild scene only when floor population or room layout changes
  const sceneKey = useMemo(() => JSON.stringify(floors.map(f => [
    f.key, f.accent, f.kind,
    f.people.map(p => `${p.id}:${p.presence || ''}:${p.zone || ''}:${p.floor_role || ''}`).join(','),
    f.rooms.length, f.training_sessions.map(s => `${s.id}:${s.status}`).join(','),
  ])), [floors])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    setFallback(false)

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const isMobile = window.innerWidth < 768
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isMobile,
        alpha: true,
        powerPreference: 'high-performance',
      })
    } catch {
      setFallback(true)
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.5))
    renderer.setSize(host.clientWidth || 800, host.clientHeight || 600)
    // Transparent clear so the page's Vanta FOG WebGL backdrop glows through the 3D tower
    renderer.setClearColor(0x05080f, 0.58)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2(0x070b14, 0.0068)

    const camera = new THREE.PerspectiveCamera(44, (host.clientWidth || 800) / (host.clientHeight || 600), 0.3, 420)
    camera.position.set(30, 14, 56)

    // Lights — warm champagne executive key + cool architectural fill
    const ambient = new THREE.AmbientLight(0xb8c7e6, 1.05)
    const hemi = new THREE.HemisphereLight(0xdbe7ff, 0x1a1426, 0.85)
    const keyLight = new THREE.DirectionalLight(0xffe6bf, 2.2)
    keyLight.position.set(35, 95, 48)
    const fillLight = new THREE.DirectionalLight(0x7ea8ff, 1.1)
    fillLight.position.set(-45, 60, -30)
    scene.add(ambient, hemi, keyLight, fillLight)

    const shared = createSharedAssets()
    const building = new THREE.Group()
    scene.add(building)

    // Ground campus plaza slab & perimeter grid
    const groundMat = getMat(shared, 0x0c111b, { rough: 0.85, metal: 0.15 })
    const ground = new THREE.Mesh(shared.box, groundMat)
    ground.scale.set(120, 0.4, 120)
    ground.position.y = -0.6
    scene.add(ground)

    const grid = new THREE.GridHelper(140, 56, 0xd4af6a, 0x1b2638)
    grid.position.y = -0.38
    const gm = grid.material as THREE.Material
    gm.transparent = true
    gm.opacity = 0.26
    scene.add(grid)

    // Plaza podium (level 0 surface)
    const plazaSlab = new THREE.Mesh(shared.box, getMat(shared, 0x151d2b, { rough: 0.5, metal: 0.35 }))
    plazaSlab.scale.set(38, 0.5, 34)
    plazaSlab.position.set(0, -0.25, 6)
    building.add(plazaSlab)

    const matSlab = getMat(shared, 0x182131, { rough: 0.45, metal: 0.35 })
    const matColumn = getMat(shared, 0x222d40, { rough: 0.4, metal: 0.5 })
    const matGlassWall = getMat(shared, 0x7fb2e5, { opacity: 0.1, rough: 0.08, metal: 0.3 })
    const matCeilingBack = getMat(shared, 0x111827, { rough: 0.7 })

    // Exterior panoramic elevator shaft (front-left corner)
    const shaftGlass = new THREE.Mesh(shared.box, getMat(shared, 0x9ec5e8, { opacity: 0.09, rough: 0.1 }))
    shaftGlass.scale.set(2.6, 13 * FLOOR_H + 2, 2.6)
    shaftGlass.position.set(-HALF_W - 2.1, (13 * FLOOR_H) / 2, 5.4)
    building.add(shaftGlass)
    for (const sx of [-1.3, 1.3]) {
      const rail = new THREE.Mesh(shared.box, matColumn)
      rail.scale.set(0.12, 13 * FLOOR_H + 2, 0.12)
      rail.position.set(-HALF_W - 2.1 + sx, (13 * FLOOR_H) / 2, 5.4 + 1.3)
      building.add(rail)
    }
    const elevatorCab = new THREE.Group()
    const cabBody = new THREE.Mesh(shared.box, getMat(shared, 0xd4af6a, { emissive: 0xd4af6a, ei: 0.6, metal: 0.4 }))
    cabBody.scale.set(2.1, 0.35, 2.1)
    const cabGlass = new THREE.Mesh(shared.box, getMat(shared, 0xf6e8c8, { opacity: 0.32, emissive: 0xd4af6a, ei: 0.3 }))
    cabGlass.scale.set(2.0, 2.3, 2.0)
    cabGlass.position.y = 1.3
    elevatorCab.add(cabBody, cabGlass)
    elevatorCab.position.set(-HALF_W - 2.1, 0.4, 5.4)
    building.add(elevatorCab)

    // Build each floor
    const floorNodes: FloorNodes[] = []
    const clickable: THREE.Object3D[] = []
    const dataFloors = floorsRef.current

    dataFloors.forEach((floor, idx) => {
      const baseY = floor.level === 0 ? 0 : floor.level * FLOOR_H
      const group = new THREE.Group()
      group.position.set(0, baseY, 0)
      building.add(group)

      const core = new THREE.Group()
      const detail = new THREE.Group()
      group.add(core, detail)

      // Slab & columns
      const slabW = floor.kind === 'plaza' ? 26 : BUILDING_W
      const slabD = floor.kind === 'plaza' ? 20 : BUILDING_D
      const slab = new THREE.Mesh(shared.box, matSlab)
      slab.scale.set(slabW, 0.36, slabD)
      slab.position.set(0, -0.18, 0)
      slab.userData.level = floor.level
      slab.userData.floorKey = floor.key
      core.add(slab)
      clickable.push(slab)

      // Floor accent LED edge strip (front edge)
      const accent = accentNum(floor.accent)
      const trimMat = new THREE.MeshBasicMaterial({ color: accent })
      shared.ownedMats.add(trimMat)
      const trim = new THREE.Mesh(shared.box, trimMat)
      trim.scale.set(slabW, 0.09, 0.09)
      trim.position.set(0, -0.03, slabD / 2 + 0.02)
      core.add(trim)

      // Back wall & side curtain-wall mullions (open-front cutaway architecture)
      if (floor.kind !== 'plaza' && floor.kind !== 'roof') {
        const backWall = new THREE.Mesh(shared.box, matCeilingBack)
        backWall.scale.set(BUILDING_W, FLOOR_H - 0.4, 0.24)
        backWall.position.set(0, (FLOOR_H - 0.4) / 2, -HALF_D + 0.12)
        core.add(backWall)

        // Illuminated floor sign on back wall
        const signMat = new THREE.MeshBasicMaterial({ map: floorSignTexture(shared, floor) })
        shared.ownedMats.add(signMat)
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.7), signMat)
        sign.position.set(-7.6, 3.2, -HALF_D + 0.26)
        core.add(sign)

        // Corner + mid columns
        for (const cx of [-HALF_W + 0.25, 0, HALF_W - 0.25]) {
          const col = new THREE.Mesh(shared.box, matColumn)
          col.scale.set(0.45, FLOOR_H - 0.35, 0.45)
          col.position.set(cx, (FLOOR_H - 0.35) / 2, -HALF_D + 0.3)
          core.add(col)
        }
        // Front glass balustrade + gold handrail (open view into interior)
        const rail = new THREE.Mesh(shared.box, matGlassWall)
        rail.scale.set(BUILDING_W - 1, 0.95, 0.06)
        rail.position.set(0, 0.48, HALF_D - 0.2)
        core.add(rail)
        const railTop = new THREE.Mesh(shared.box, trimMat)
        railTop.scale.set(BUILDING_W - 1, 0.05, 0.07)
        railTop.position.set(0, 0.97, HALF_D - 0.2)
        core.add(railTop)

        // Front corner glass side wings
        for (const sx of [-1, 1]) {
          const wing = new THREE.Mesh(shared.box, matGlassWall)
          wing.scale.set(0.08, FLOOR_H - 0.4, 3.5)
          wing.position.set(sx * (HALF_W - 0.1), (FLOOR_H - 0.4) / 2, HALF_D - 2)
          core.add(wing)
        }
      }

      // Floating label sprite above front-left (fades out when camera is close)
      const labelMat = new THREE.SpriteMaterial({
        map: spriteLabelTexture(shared, floor.kind === 'plaza' ? 'ATLAS HQ' : floor.kind === 'roof' ? 'SKY SUMMIT' : `F${String(floor.floor_number).padStart(2, '0')} ${floor.department?.code || (floor.kind === 'training_deck' ? 'TRAINING' : '')}`,
          floor.accent),
        transparent: true,
        depthWrite: false,
      })
      shared.ownedMats.add(labelMat)
      const labelSprite = new THREE.Sprite(labelMat)
      labelSprite.scale.set(7.2, 1.58, 1)
      labelSprite.position.set(-HALF_W + 2.8, floor.kind === 'roof' ? 4.6 : FLOOR_H - 1.0, HALF_D + 0.6)
      core.add(labelSprite)

      const avatars: AvatarRig[] = []
      const holo: THREE.Object3D[] = []
      const beacons: THREE.Mesh[] = []
      const trainOrbs: THREE.Mesh[] = []
      buildFloorInterior(floor, shared, detail, avatars, holo, beacons, trainOrbs)

      // Invisible floor pick-box spanning the floor volume for easy clicking from outside
      const pickBox = new THREE.Mesh(shared.box, new THREE.MeshBasicMaterial({ visible: false }))
      shared.ownedMats.add(pickBox.material as THREE.Material)
      pickBox.scale.set(BUILDING_W, floor.kind === 'plaza' ? 1.5 : FLOOR_H - 0.5, BUILDING_D)
      pickBox.position.set(0, floor.kind === 'plaza' ? 0.6 : (FLOOR_H - 0.5) / 2, 0)
      pickBox.userData.level = floor.level
      pickBox.userData.floorKey = floor.key
      group.add(pickBox)
      clickable.push(pickBox)

      floorNodes.push({
        level: floor.level, key: floor.key, group, core, detail, slab, labelSprite, labelMat,
        avatars, avatarMeshes: avatars.map(a => a.group), holo, beacons, trainOrbs, floorData: floor,
      })
      void idx
    })

    const activeAvatarPool: THREE.Object3D[] = []
    let lastLodMask = ''
    const syncLodAndPool = (activeFloatPos: number) => {
      let mask = ''
      for (const fn of floorNodes) {
        const want = Math.abs(fn.level - activeFloatPos) < 2.45
        if (fn.detail.visible !== want) fn.detail.visible = want
        mask += want ? '1' : '0'
      }
      if (mask !== lastLodMask) {
        lastLodMask = mask
        activeAvatarPool.length = 0
        for (const fn of floorNodes) {
          if (fn.detail.visible) for (const m of fn.avatarMeshes) activeAvatarPool.push(m)
        }
      }
    }
    const peopleById = new Map<number, TowerPerson>()
    let lastFloorsRef: TowerFloor[] | null = null
    const syncPeopleMap = () => {
      const cur = floorsRef.current
      if (cur === lastFloorsRef) return
      lastFloorsRef = cur
      peopleById.clear()
      for (const f of cur) {
        for (const p of f.people) peopleById.set(p.id, p)
      }
    }
    syncPeopleMap()
    syncLodAndPool(0)

    // Rising atrium data streams (Points, zero per-frame allocations)
    const pCount = isMobile ? 140 : 260
    const positions = new Float32Array(pCount * 3)
    const speeds = new Float32Array(pCount)
    const maxY = 13 * FLOOR_H + 16
    for (let i = 0; i < pCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 68
      positions[i * 3 + 1] = Math.random() * maxY
      positions[i * 3 + 2] = (Math.random() - 0.5) * 54 + 4
      speeds[i] = 1.5 + Math.random() * 4.2
    }
    const pGeo = new THREE.BufferGeometry()
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const pMat = new THREE.PointsMaterial({ color: 0xd4af6a, size: 0.26, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false })
    const points = new THREE.Points(pGeo, pMat)
    scene.add(points)

    // Starlight / skyline ring silhouettes far behind tower for depth
    const skylineBatch = new BoxBatcher()
    for (let i = 0; i < 26; i++) {
      const ang = (i / 26) * Math.PI * 2
      const r = 62 + (i % 3) * 8
      const h = 18 + ((i * 37) % 55)
      skylineBatch.add(Math.cos(ang) * r, h / 2 - 0.5, Math.sin(ang) * r, 7 + (i % 4) * 2, h, 7 + (i % 3) * 2, 0x0e1624)
    }
    scene.add(skylineBatch.build(shared))

    // Continuous Catmull-Rom camera & target curves (one continuous take, no cuts)
    const posWaypoints: THREE.Vector3[] = []
    const tgtWaypoints: THREE.Vector3[] = []
    dataFloors.forEach((f, i) => {
      const baseY = f.level === 0 ? 0 : f.level * FLOOR_H
      if (f.kind === 'plaza') {
        posWaypoints.push(new THREE.Vector3(30, 13, 56))
        tgtWaypoints.push(new THREE.Vector3(0, 14, 0))
      } else if (f.kind === 'roof') {
        posWaypoints.push(new THREE.Vector3(-17, baseY + 14, 34))
        tgtWaypoints.push(new THREE.Vector3(0, baseY + 1.5, 0))
      } else {
        // Alternate three-quarter interior viewpoints smoothly so every floor is seen clearly
        const side = i % 2 === 0 ? 1 : -1
        const xOffset = isMobile ? side * 8 : side * 12.5
        const zDist = isMobile ? 34 : 27.5
        posWaypoints.push(new THREE.Vector3(xOffset, baseY + 5.2, zDist))
        tgtWaypoints.push(new THREE.Vector3(side * -1.2, baseY + 2.1, -0.6))
      }
    })
    const posCurve = new THREE.CatmullRomCurve3(posWaypoints, false, 'centripetal', 0.5)
    const tgtCurve = new THREE.CatmullRomCurve3(tgtWaypoints, false, 'centripetal', 0.5)

    const samplePose = (progress: number, outPos: THREE.Vector3, outTgt: THREE.Vector3) => {
      const p = clamp(progress)
      const s = p * SEGMENTS
      const seg = Math.min(SEGMENTS - 1, Math.floor(s))
      const f = s - seg
      const lf = lingerEase(f, 0.44)
      const u = (seg + lf) / SEGMENTS
      posCurve.getPoint(u, outPos)
      tgtCurve.getPoint(u, outTgt)
      // Exact endpoint pinning so final frame is exact
      if (p <= 0.0001) { outPos.copy(posWaypoints[0]); outTgt.copy(tgtWaypoints[0]) }
      if (p >= 0.9999) { outPos.copy(posWaypoints[posWaypoints.length - 1]); outTgt.copy(tgtWaypoints[tgtWaypoints.length - 1]) }
    }

    // OrbitControls (free orbit mode + drag-to-peek in flight mode)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enableZoom = false
    controls.enablePan = false
    controls.enabled = orbitRef.current

    // Drag-to-peek offsets in flight mode (wheel always goes to page scroll!)
    let peekX = 0, peekY = 0, targetPeekX = 0, targetPeekY = 0
    let dragging = false, dragStartX = 0, dragStartY = 0, movedDist = 0
    let pinchPrevDist = 0

    const canvas = renderer.domElement
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let pointerClient = { x: 0, y: 0 }
    let pointerDirty = false
    let hoverThrottle = 0

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return // leave touch gestures to scroll/orbit cleanly
      dragging = true
      movedDist = 0
      dragStartX = e.clientX
      dragStartY = e.clientY
    }

    const onPointerMove = (e: PointerEvent) => {
      pointerClient = { x: e.clientX, y: e.clientY }
      pointerDirty = true
      if (dragging && !orbitRef.current) {
        const dx = e.clientX - dragStartX
        const dy = e.clientY - dragStartY
        movedDist = Math.max(movedDist, Math.hypot(dx, dy))
        targetPeekX = clamp(dx * 0.018, -5.5, 5.5)
        targetPeekY = clamp(-dy * 0.014, -3.5, 3.5)
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = movedDist < 6
      dragging = false
      if (!wasClick || e.pointerType === 'touch') return
      const rect = canvas.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      // Prefer avatar hits (direct person click)
      const hitAv = raycaster.intersectObjects(activeAvatarPool, true)[0]
      if (hitAv) {
        let obj: THREE.Object3D | null = hitAv.object
        while (obj && obj.userData.personId == null) obj = obj.parent
        const pid = obj?.userData.personId as number | undefined
        if (pid != null) {
          cbRef.current.onPersonClick?.(pid)
          return
        }
      }
      if (orbitRef.current) return
      const hits = raycaster.intersectObjects(clickable, false)
      if (hits.length) {
        const lvl = hits[0].object.userData.level as number
        cbRef.current.onJumpToLevel?.(lvl)
      }
    }

    const onPointerLeave = () => {
      dragging = false
      targetPeekX = 0
      targetPeekY = 0
      setHoverInfo(null)
      if (tooltipRef.current) tooltipRef.current.style.opacity = '0'
    }

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchPrevDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
      }
    }
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchPrevDist > 0) {
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
        targetPeekX = clamp(targetPeekX + (d - pinchPrevDist) * 0.02, -5.5, 5.5)
        pinchPrevDist = d
      }
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointerleave', onPointerLeave)
    canvas.addEventListener('touchstart', onTouchStart, { passive: true })
    canvas.addEventListener('touchmove', onTouchMove, { passive: true })

    // Resize + visibility handling
    const resize = () => {
      const w = host.clientWidth || 800
      const h = host.clientHeight || 600
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const ro = new ResizeObserver(resize)
    ro.observe(host)

    let visible = true
    let pageVisible = !document.hidden
    const io = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? true }, { threshold: 0.02 })
    io.observe(host)
    const onVis = () => { pageVisible = !document.hidden }
    document.addEventListener('visibilitychange', onVis)

    // Animation state
    let raf = 0
    let lastT = performance.now()
    let elapsed = 0
    let smoothProgress = clamp(progressRef.current)
    let lastLevel = -1
    let prevOrbit = orbitRef.current
    let blendBack = 0
    const exitOrbitPos = new THREE.Vector3()
    const exitOrbitTgt = new THREE.Vector3()
    const pathPos = new THREE.Vector3()
    const pathTgt = new THREE.Vector3()
    const lookTarget = new THREE.Vector3()
    const tmpVec = new THREE.Vector3()
    let activeFloat = 0

    const setInitialPose = () => {
      samplePose(smoothProgress, pathPos, pathTgt)
      camera.position.copy(pathPos)
      lookTarget.copy(pathTgt)
      camera.lookAt(lookTarget)
      controls.target.copy(pathTgt)
    }
    setInitialPose()

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - lastT) / 1000)
      lastT = now
      if (!visible || !pageVisible) return
      elapsed += dt

      const isOrbit = orbitRef.current
      if (isOrbit !== prevOrbit) {
        if (isOrbit) {
          controls.target.copy(lookTarget)
          controls.enabled = true
          controls.update()
        } else {
          controls.enabled = false
          exitOrbitPos.copy(camera.position)
          exitOrbitTgt.copy(controls.target)
          blendBack = 1
        }
        prevOrbit = isOrbit
      }

      const targetP = clamp(progressRef.current)
      if (reduced) smoothProgress = targetP
      else smoothProgress += (targetP - smoothProgress) * (1 - Math.exp(-5.5 * dt))

      samplePose(smoothProgress, pathPos, pathTgt)

      // Map progress -> floating active floor level via segment dwell position
      const sPos = smoothProgress * SEGMENTS
      const segIdx = Math.min(SEGMENTS - 1, Math.floor(sPos))
      activeFloat = segIdx + lingerEase(sPos - segIdx, 0.44)
      const activeLevel = clamp(Math.round(activeFloat), 0, 13)

      if (activeLevel !== lastLevel) {
        lastLevel = activeLevel
        const fk = dataFloors.find(f => f.level === activeLevel)?.key || `floor-${activeLevel}`
        cbRef.current.onActiveLevelChange?.(activeLevel, fk)
      }
      syncLodAndPool(activeFloat)
      syncPeopleMap()

      if (isOrbit) {
        controls.update()
        lookTarget.copy(controls.target)
      } else {
        if (blendBack > 0) blendBack = Math.max(0, blendBack - dt * 1.8)
        peekX += (targetPeekX - peekX) * (1 - Math.exp(-8 * dt))
        peekY += (targetPeekY - peekY) * (1 - Math.exp(-8 * dt))
        if (!dragging) { targetPeekX *= 0.92; targetPeekY *= 0.92 }

        tmpVec.copy(pathPos)
        tmpVec.x += peekX
        tmpVec.y += peekY
        if (blendBack > 0 && !reduced) {
          const u = 1 - blendBack
          const s = u * u * (3 - 2 * u)
          camera.position.lerpVectors(exitOrbitPos, tmpVec, s)
          lookTarget.lerpVectors(exitOrbitTgt, pathTgt, s)
        } else {
          camera.position.copy(tmpVec)
          lookTarget.copy(pathTgt)
        }
        camera.lookAt(lookTarget)
      }

      // Update label sprite visibility (fade close labels, show from afar)
      for (const fn of floorNodes) {
        const dist = camera.position.distanceTo(fn.labelSprite.getWorldPosition(tmpVec))
        const opacity = clamp((dist - 32) / 24, 0.12, 0.95)
        if (Math.abs(fn.labelMat.opacity - opacity) > 0.02) fn.labelMat.opacity = opacity
      }

      // Animate avatars, holo props, training orbs, beacons on visible floors
      const trainingLive = (floorsRef.current.find(f => f.kind === 'training_deck')?.stats.training_active || 0) > 0
      for (const fn of floorNodes) {
        if (!fn.detail.visible) continue
        const accentCol = accentNum(fn.floorData.accent)

        for (let i = 0; i < fn.avatars.length; i++) {
          const av = fn.avatars[i]
          // Reflect live task status in floor halo ring (reads prebuilt map, zero allocations)
          if (av.personId != null) {
            const p = peopleById.get(av.personId)
            const busy = p?.current_task?.status === 'in_progress' || av.mode === 'mentor'
            av.ring.visible = busy || av.mode === 'mentor'
          }
          if (reduced) continue
          const t = elapsed + av.phase
          if (av.mode === 'walker') {
            const offset = Math.sin(t * 0.65) * av.span
            if (av.axis === 'x') {
              av.group.position.x = av.base.x + offset
              av.group.rotation.y = Math.cos(t * 0.65) >= 0 ? Math.PI / 2 : -Math.PI / 2
            }
            av.group.position.y = av.base.y + Math.abs(Math.sin(t * 5)) * 0.05
            av.legL.rotation.x = Math.sin(t * 5) * 0.45
            av.legR.rotation.x = -Math.sin(t * 5) * 0.45
          } else if (av.mode === 'desk') {
            av.torso.position.y = 0.85 + Math.sin(t * 6) * 0.02
            av.head.rotation.y = Math.sin(t * 1.4) * 0.28
          } else if (av.mode === 'mentor') {
            av.torso.position.y = 0.85 + Math.sin(t * 2.5) * 0.03
            av.group.rotation.y = Math.PI + Math.sin(t * 1.1) * 0.22
          } else {
            av.head.rotation.x = Math.sin(t * 1.8) * 0.12
          }
          if (av.ring.visible) {
            const pulse = 0.56 + Math.sin(elapsed * 4 + av.phase) * 0.07
            av.ring.scale.setScalar(pulse)
          }
        }

        for (let h = 0; h < fn.holo.length; h++) {
          if (reduced) break
          fn.holo[h].rotation.y += dt * (0.6 + (h % 3) * 0.35)
          if (h % 2 === 1) fn.holo[h].rotation.z += dt * 0.35
        }

        // Training knowledge links flowing from mentor to interns
        if (fn.trainOrbs.length) {
          const show = trainingLive
          for (let i = 0; i < fn.trainOrbs.length; i++) {
            const orb = fn.trainOrbs[i]
            orb.visible = show
            if (!show) continue
            const interns = fn.avatars.filter(a => a.mode === 'intern')
            const mentor = fn.avatars.find(a => a.mode === 'mentor')
            if (!mentor || !interns.length) { orb.visible = false; continue }
            const targetAv = interns[i % interns.length]
            const phase = ((elapsed * 0.55) + i * 0.083) % 1
            const sx = mentor.group.position.x
            const sy = mentor.group.position.y + 1.4
            const sz = mentor.group.position.z
            orb.position.set(
              sx + (targetAv.group.position.x - sx) * phase,
              sy + (targetAv.group.position.y + 1.2 - sy) * phase + Math.sin(phase * Math.PI) * 0.9,
              sz + (targetAv.group.position.z - sz) * phase,
            )
          }
        }

        for (let b = 0; b < fn.beacons.length; b++) {
          const s = reduced ? 0.42 : 0.35 + (Math.sin(elapsed * 4.5 + b * 1.3) * 0.5 + 0.5) * 0.3
          fn.beacons[b].scale.setScalar(s)
        }
        void accentCol
      }

      // Elevator cab tracks scroll elevation smoothly
      elevatorCab.position.y = activeFloat * FLOOR_H + 0.35

      // Atrium rising particles
      if (!reduced) {
        const arr = pGeo.attributes.position.array as Float32Array
        for (let i = 0; i < pCount; i++) {
          arr[i * 3 + 1] += speeds[i] * dt
          if (arr[i * 3 + 1] > maxY) arr[i * 3 + 1] = 0
        }
        pGeo.attributes.position.needsUpdate = true
      }

      // Hover raycast (throttled to ~20Hz, updates tooltip DOM directly)
      hoverThrottle += dt
      if (pointerDirty && hoverThrottle > 0.05 && !dragging && !isOrbit) {
        hoverThrottle = 0
        pointerDirty = false
        const rect = canvas.getBoundingClientRect()
        pointer.x = ((pointerClient.x - rect.left) / rect.width) * 2 - 1
        pointer.y = -((pointerClient.y - rect.top) / rect.height) * 2 + 1
        raycaster.setFromCamera(pointer, camera)
        let found: { title: string; sub: string } | null = null
        const hitAv = raycaster.intersectObjects(activeAvatarPool, true)[0]
        if (hitAv) {
          let obj: THREE.Object3D | null = hitAv.object
          while (obj && obj.userData.personId == null) obj = obj.parent
          const pid = obj?.userData.personId as number | undefined
          const person = pid != null ? peopleById.get(pid) ?? null : null
          if (person) {
            found = { title: person.name, sub: person.current_task ? `Working: ${person.current_task.title.slice(0, 42)}` : person.designation }
          }
        }
        if (!found) {
          const hits = raycaster.intersectObjects(clickable, false)
          if (hits.length) {
            const lvl = hits[0].object.userData.level as number
            const fl = floorsRef.current.find(f => f.level === lvl)
            if (fl) found = { title: `${fl.label} · ${fl.title}`, sub: 'Click to fly to this floor' }
          }
        }
        canvas.style.cursor = found ? 'pointer' : 'grab'
        setHoverInfo(prev => (prev?.title === found?.title && prev?.sub === found?.sub ? prev : found))
        if (tooltipRef.current) {
          tooltipRef.current.style.opacity = found ? '1' : '0'
          const hostRect = host.getBoundingClientRect()
          tooltipRef.current.style.transform = `translate3d(${pointerClient.x - hostRect.left + 14}px, ${pointerClient.y - hostRect.top + 14}px, 0)`
        }
      }

      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      canvas.removeEventListener('touchstart', onTouchStart)
      canvas.removeEventListener('touchmove', onTouchMove)
      controls.dispose()

      scene.traverse(obj => {
        const mesh = obj as THREE.Mesh
        if (mesh.isMesh) {
          const g = mesh.geometry
          if (g && g !== shared.box && g !== shared.cyl && g !== shared.sphere && g !== shared.torus && g !== shared.circle && g !== shared.cone) {
            g.dispose()
          }
        }
        const inst = obj as THREE.InstancedMesh
        if (inst.isInstancedMesh) inst.dispose()
      })
      shared.box.dispose()
      shared.cyl.dispose()
      shared.sphere.dispose()
      shared.torus.dispose()
      shared.circle.dispose()
      shared.cone.dispose()
      pGeo.dispose()
      pMat.dispose()
      shared.textures.forEach(t => t.dispose())
      shared.mats.forEach(m => m.dispose())
      shared.ownedMats.forEach(m => m.dispose())
      gm.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      if (canvas.parentElement === host) host.removeChild(canvas)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey])

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={hostRef} className="absolute inset-0 touch-pan-y" role="img" aria-label="Interactive 3D model of Atlas Global Technologies skyscraper with live department floors" />
      {fallback && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070a12] text-center p-6">
          <Building2 className="w-10 h-10 text-[#d4af6a] mb-3" />
          <div className="text-sm font-semibold text-white">3D WebGL view unavailable on this device</div>
          <p className="text-xs text-slate-400 mt-1 max-w-sm">Your department data and floor controls remain available in the panel below.</p>
        </div>
      )}
      <div
        ref={tooltipRef}
        className="pointer-events-none absolute left-0 top-0 z-20 opacity-0 transition-opacity duration-150 rounded-xl border border-[#d4af6a]/35 bg-[#080b13]/92 backdrop-blur-xl px-3 py-2 shadow-2xl max-w-[240px]"
      >
        {hoverInfo && (
          <>
            <div className="text-xs font-semibold text-[#f6e8c8] leading-snug">{hoverInfo.title}</div>
            <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">{hoverInfo.sub}</div>
          </>
        )}
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 hidden sm:flex items-center gap-1.5 rounded-lg bg-[#070a12]/70 border border-white/[0.06] px-2 py-1 text-[9px] font-mono-tech text-slate-500">
        <RotateCcw className="w-3 h-3 text-[#d4af6a]/60" /> {orbitMode ? 'ORBIT MODE · DRAG TO ROTATE · SCROLL PAGE WITH WHEEL OUTSIDE CANVAS' : 'DRAG TO PEEK · CLICK FLOOR TO FLY · SCROLL TO CLIMB'}
      </div>
    </div>
  )
}
