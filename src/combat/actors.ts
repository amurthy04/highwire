import { Vector3 } from 'three'
import type { Behavior, Enemy, EnemyKind, Spawn, Threat } from './types'
import type { HeroAction } from '../hero/types'

export const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x))
export const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)

interface Profile {
  hp: number
  xp: number
  radius: number
  /** Front surface struck by a glove or boot, measured from the torso origin. */
  depth: number
  /** Minimum clearance to the center of a hovering enemy. */
  lift: number
  /** Desired spacing when shooting, metres. */
  range: number
  speed: number
  pattern: Threat[]
  color: number
}

export const PROFILES: Record<EnemyKind, Profile> = {
  sentry: {
    hp: 38, xp: 25, radius: .52, depth: .31, lift: 1.7, range: 10, speed: 11,
    pattern: ['bolt'], color: 0xff553d,
  },
  switchback: {
    hp: 520, xp: 125, radius: 1.31, depth: .939, lift: 2.5, range: 7, speed: 8,
    pattern: ['ram', 'bolt', 'wave', 'ram', 'volley'], color: 0xff8322,
  },
  murmuration: {
    hp: 610, xp: 150, radius: .92, depth: .56, lift: 2.3, range: 11, speed: 12,
    pattern: ['summon', 'volley', 'bolt', 'volley', 'summon', 'wave'], color: 0xc162ff,
  },
  tempest: {
    hp: 710, xp: 175, radius: 1.35, depth: .98, lift: 3.6, range: 10, speed: 9,
    pattern: ['lightning', 'volley', 'wave', 'lightning', 'ram'], color: 0x29dfff,
  },
  doom: {
    hp: 1420, xp: 250, radius: .48, depth: .205, lift: 1.9, range: 6, speed: 10,
    pattern: ['hex', 'rift', 'wave', 'hex', 'lightning', 'ram'], color: 0x32ff79,
  },
}

export const ATTACKS: Record<Threat, { windup: number; duration: number; damage: number }> = {
  bolt: { windup: 1, duration: .18, damage: 12 },
  ram: { windup: 1.15, duration: .51, damage: 19 },
  volley: { windup: 1.18, duration: .67, damage: 12 },
  lightning: { windup: 1.42, duration: .36, damage: 23 },
  summon: { windup: 1.08, duration: .4, damage: 0 },
  wave: { windup: 1.06, duration: .75, damage: 17 },
  hex: { windup: 1.05, duration: .52, damage: 16 },
  rift: { windup: 1.55, duration: .55, damage: 25 },
}

/** Stable per-encounter timing and body motion. */
function salt(id: string) {
  let h = 2166136261
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return (h >>> 0) / 4294967296
}

export class Fighter implements Enemy {
  readonly id: string
  readonly kind: EnemyKind
  readonly level: number
  readonly position: Vector3
  readonly home: Vector3
  readonly radius: number
  readonly maxHp: number
  readonly spec: Profile
  readonly seed: number
  hp: number
  destroyed = false
  distance = Infinity
  phase = 1
  engaged = false
  visible = false
  shield = 0
  shieldCooldown = 0
  poise = 0
  behavior: Behavior = 'patrol'
  threat: Threat | null = null
  charge = 0
  stun = 0
  web = 0
  recoil = 0
  /** Contact absorbs the blow before the body translates away. */
  compression = 0
  recoilPeak = 0
  readonly impactOffset=v3()
  /** Clip timing for the rig, resets when behavior changes. */
  age = 0
  windup = 0
  elapsed = 0
  cooldown = 0
  pattern = 0
  lastThreat: Threat | null = null
  /** Timed second detonation of a phase-two or phase-three spatial rift. */
  echo = 0
  readonly echoPoint = v3()
  /** Paired escort drones choose opposite sides of the host's firing lane. */
  flank = 0
  /** Wall damage requires a recent heavy impact, never normal pathfinding. */
  collisionWindow = 0
  shots = 0
  alertTime = 0
  sightTimer = 0
  clearanceTimer = 0
  minY = 0
  castFrom = v3()
  aim = v3()
  dir = v3(0, 0, 1)
  velocity = v3()
  push = v3()
  /** World-space yaw, 0 faces south (+Z). */
  yaw = 0
  pitch = 0
  bank = 0
  parentId?: string

  constructor(config: Spawn, location: Vector3) {
    this.id = config.id
    this.kind = config.kind
    this.level = clamp(Math.floor(config.level ?? 1), 1, 50)
    this.spec = PROFILES[this.kind]
    this.radius = this.spec.radius
    this.maxHp = this.hp = Math.round(this.spec.hp * (1 + (this.level - 1) * .065))
    this.home = location.clone()
    this.position = location
    this.seed = salt(config.id)
    this.elapsed = this.seed * 50
    if (this.kind === 'doom') this.shield = 1
  }

  get surface() { return this.shield > 0 ? 1.135 : this.spec.depth }

  enter(next: Behavior) {
    this.behavior = next
    this.age = 0
    if (next !== 'attack' && next !== 'charge') {
      this.charge = 0
      this.threat = null
    }
  }
}

export interface Projectile {
  owner: Fighter
  threat: Threat
  position: Vector3
  velocity: Vector3
  radius: number
  damage: number
  age: number
  life: number
}

export interface Action {
  kind: HeroAction
  target: Fighter | null
  age: number
  duration: number
  /** Initial web-assisted travel before entering the strike clip. */
  travel: number
  counter: boolean
  finisher: boolean
  carry: number
  hit: boolean
  aim: Vector3
  contact?: Vector3
}

export interface Effect {
  kind: 'shatter' | 'hit' | 'block' | 'bolt' | 'lightning' | 'blast' | 'spell' |
        'surge' | 'perfect' | 'snare' | 'hurt' | 'shield' | 'wave' | 'rift' | 'wind'
  point: Vector3
  to?: Vector3
  color: number
  strength: number
}
