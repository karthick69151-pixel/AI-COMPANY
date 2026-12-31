// Design Tokens - Motion, Tower, and UI Constants
// vibe-review: Eliminate magic numbers, centralize constants
// web-motion: Single source of truth for timing, easing, springs

export const TOWER = {
  // Architecture
  FLOOR_HEIGHT: 6.2,
  BUILDING_WIDTH: 24,
  BUILDING_DEPTH: 16,
  HALF_WIDTH: 12,
  HALF_DEPTH: 8,
  SEGMENTS: 13,
  TOTAL_LEVELS: 14,
  PLAZA_LEVEL: 0,
  ROOF_LEVEL: 13,
  
  // Colors
  GOLD: 0xd4af6a,
  GOLD_HEX: '#d4af6a',
  FOG_COLOR: 0x070b14,
  FOG_DENSITY: 0.0068,
  
  // Camera
  CAMERA_FOV: 44,
  CAMERA_NEAR: 0.3,
  CAMERA_FAR: 420,
  INITIAL_CAMERA_Y: 14,
  INITIAL_CAMERA_Z: 56,
  
  // Lighting
  AMBIENT_INTENSITY: 1.05,
  HEMISPHERE_SKY: 0xdbe7ff,
  HEMISPHERE_GROUND: 0x1a1426,
  HEMISPHERE_INTENSITY: 0.85,
  KEY_LIGHT_COLOR: 0xffe6bf,
  KEY_LIGHT_INTENSITY: 2.2,
  FILL_LIGHT_COLOR: 0x7ea8ff,
  FILL_LIGHT_INTENSITY: 1.1,
  
  // Materials
  SLAB_THICKNESS: 0.36,
  SLAB_COLOR: 0x182131,
  SLAB_ROUGHNESS: 0.45,
  SLAB_METALNESS: 0.35,
  COLUMN_COLOR: 0x222d40,
  COLUMN_ROUGHNESS: 0.4,
  COLUMN_METALNESS: 0.5,
  GLASS_OPACITY: 0.1,
  GLASS_ROUGHNESS: 0.08,
  GLASS_METALNESS: 0.3,
  CEILING_COLOR: 0x111827,
  CEILING_ROUGHNESS: 0.7,
  TRIM_HEIGHT: 0.09,
  
  // Label sprites
  LABEL_SCALE_X: 7.2,
  LABEL_SCALE_Y: 1.58,
  LABEL_Y_OFFSET_ROOF: 4.6,
  LABEL_Y_OFFSET_FLOOR: 5.2,
  LABEL_X_OFFSET: -12 + 2.8,
  LABEL_Z_OFFSET: 8 + 0.6,
  LABEL_FADE_MIN_DIST: 32,
  LABEL_FADE_MAX_DIST: 24,
  LABEL_MIN_OPACITY: 0.12,
  LABEL_MAX_OPACITY: 0.95,
  
  // Elevator
  ELEVATOR_X_OFFSET: -12 - 2.1,
  ELEVATOR_WIDTH: 2.6,
  ELEVATOR_DEPTH: 2.6,
  CAB_WIDTH: 2.1,
  CAB_HEIGHT: 0.35,
  CAB_DEPTH: 2.1,
  CAB_GLASS_HEIGHT: 2.3,
  CAB_Y_OFFSET: 0.35,
  
  // Ground
  GROUND_SIZE: 120,
  GROUND_THICKNESS: 0.4,
  GROUND_Y: -0.6,
  GROUND_COLOR: 0x0c111b,
  GRID_SIZE: 140,
  GRID_DIVISIONS: 56,
  GRID_COLOR_CENTER: 0xd4af6a,
  GRID_COLOR_OUTER: 0x1b2638,
  GRID_OPACITY: 0.26,
  GRID_Y: -0.38,
  
  // Plaza
  PLAZA_SLAB_WIDTH: 26,
  PLAZA_SLAB_DEPTH: 20,
  PLAZA_SLAB_THICKNESS: 0.5,
  PLAZA_SLAB_Y: -0.25,
  PLAZA_SLAB_Z: 6,
  PLAZA_SLAB_COLOR: 0x151d2b,
  
  // Performance
  DPR_MAX: 1.5,
  DPR_MOBILE: 1.25,
  PARTICLE_MAX_DESKTOP: 260,
  PARTICLE_MAX_MOBILE: 140,
  PARTICLE_SIZE: 0.26,
  PARTICLE_OPACITY: 0.65,
  PARTICLE_SPEED_MIN: 1.5,
  PARTICLE_SPEED_MAX: 5.7,
  PARTICLE_MAX_Y: 13 * 6.2 + 16,
  
  // Skyline
  SKYLINE_BUILDINGS: 26,
  SKYLINE_BASE_RADIUS: 62,
  SKYLINE_RADIUS_VARIANCE: 8,
  SKYLINE_MIN_HEIGHT: 18,
  SKYLINE_MAX_HEIGHT: 73,
  SKYLINE_MIN_WIDTH: 7,
  SKYLINE_MAX_WIDTH: 13,
  SKYLINE_COLOR: 0x0e1624,
  
  // Animation
  CAMERA_BLEND_SPEED: 8,
  CAMERA_EXIT_BLEND_SPEED: 1.8,
  LOOK_TARGET_LERP_SPEED: 8,
  PEEK_X_SPEED: 18,
  PEEK_Y_SPEED: 14,
  PEEK_RETURN_SPEED: 0.92,
  LABEL_OPACITY_SPEED: 0.02,
  HOVER_THROTTLE: 0.05,
  ORBIT_DAMPING: 0.08,
  
  // Raycast
  RAYCAST_MAX_DISTANCE: 100,
  CLICK_THRESHOLD: 6,
  TOUCH_PEEK_SENSITIVITY: 0.02,
  
  // Cursor
  CURSOR_DEFAULT: 'grab',
  CURSOR_HOVER: 'pointer',
  
  // Tooltip
  TOOLTIP_OFFSET_X: 14,
  TOOLTIP_OFFSET_Y: 14,
  TOOLTIP_FADE_DURATION: 150,
  
  // HUD
  HUD_BOTTOM_OFFSET: 3,
  HUD_LEFT_OFFSET: 3,
  HUD_FONT_SIZE: 9,
  
  // LOD
  LOD_DISTANCE: 2.45,
} as const

export const GOLD = 0xd4af6a
export const GOLD_HEX = '#d4af6a'
export const LINGER_STRENGTH = 0.44

export const DEPARTMENT_ACCENTS: Record<string, number> = {
  EXEC: 0xf59e0b,
  FIN: 0x22c55e,
  SAL: 0x3b82f6,
  MKT: 0xec4899,
  SUP: 0x14b8a6,
  HR: 0xa855f7,
  RES: 0x06b6d4,
  ITD: 0x8b5cf6,
  OPS: 0xf97316,
  LEG: 0xeab308,
  SEC: 0xef4444,
} as const

export const DEPARTMENT_FLOOR_MAP: Record<string, number> = {
  SEC: 1,
  LEG: 3,
  OPS: 4,
  ITD: 5,
  RES: 6,
  HR: 7,
  SUP: 8,
  MKT: 9,
  SAL: 10,
  FIN: 11,
  EXEC: 12,
} as const

export const MOTION = {
  DURATION: {
    instant: 0,
    micro: 100,
    fast: 200,
    normal: 350,
    slow: 500,
    hero: 800,
    cinematic: 1200,
  },
  EASING: {
    entrance: [0.16, 1, 0.3, 1] as const,
    exit: [0.4, 0, 1, 1] as const,
    movement: [0.4, 0, 0.2, 1] as const,
    springGentle: { stiffness: 180, damping: 26, mass: 0.5 },
    springSnappy: { stiffness: 340, damping: 32, mass: 0.4 },
    springBouncy: { stiffness: 260, damping: 20, mass: 0.6 },
  },
  STAGGER: { micro: 20, normal: 50, loose: 80, wave: 120, section: 200 },
  REDUCE: { duration: 0, easing: 'linear' as const, stagger: 0 },
} as const

export function clamp(x: number, a = 0, b = 1): number {
  return Math.min(b, Math.max(a, x))
}

export function lingerEase(x: number, L = LINGER_STRENGTH): number {
  const c = clamp(x) - 0.5
  return (1 - L) * x + L * (4 * c * c * c + 0.5)
}

export function accentNum(hex?: string | null, fallback = 0xd4af6a): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback
  return parseInt(hex.slice(1), 16)
}