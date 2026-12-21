import type { Vector3 } from 'three'
import type { HeroCombat } from '../hero/types'

export type EnemyKind = 'sentry' | 'switchback' | 'murmuration' | 'tempest' | 'doom'
export type BossKind = Exclude<EnemyKind, 'sentry'>

export const DOSSIER: Record<EnemyKind, { name: string; color: string; story: string; tip: string }> = {
  sentry: {
    name: 'Sentry', color: '#ff725c',
    story: 'A maintenance drone has switched from watching the streets to hunting anything that moves.',
    tip: 'Chain strikes to take the sentries down.',
  },
  switchback: {
    name: 'Switchback', color: '#ff9b47',
    story: 'A rail-yard rescue frame welded itself to a prototype linear motor. Its magnetic claws are pulling the rails apart.',
    tip: 'Dodge the red lock. Strike while its coils vent.',
  },
  murmuration: {
    name: 'Murmuration', color: '#cb94ff',
    story: 'Hundreds of survey drones have elected a single mind. It is replacing live street feeds with an empty city.',
    tip: 'Web the core to break formation. Clear the sentries.',
  },
  doom: {
    name: 'Doctor Doom', color: '#65ff97',
    story: 'The machines are silent. Their stolen power now feeds a single suit of armor. Victor von Doom has arrived.',
    tip: 'Break the shield with a web snare or a surge. Dodge through his spells, then counter.',
  },
  tempest: {
    name: 'Tempest', color: '#64eaff',
    story: 'A weather array once built to draw lightning away from power lines now aims every strike.',
    tip: 'Leave the lightning field. Close in after the storm.',
  },
}

export interface Spawn {
  /** Unique encounter ID supplied by the game. Child sentries use their own namespaced IDs. */
  id: string
  kind: EnemyKind
  /** Desired center of the hovering body in world metres. Lifted above floors and roofs if needed. */
  position: Vector3
  /** Difficulty rank starting at 1. Defaults to 1. */
  level?: number
}

export interface CombatInput {
  /** Held booleans, also buffered on the rising edge. */
  strike: boolean
  snare: boolean
  surge: boolean
  /** Camera look direction, world space. */
  aim: Vector3
  level: number
  /** Available energy on a 0–100 scale. Apply 'energy' events immediately. */
  energy: number
  alive: boolean
}

export const POWERS = {
  strike: { cost: 0, range: 60 },
  snare: { cost: 15, range: 85, cooldown: 3.5 },
  surge: { cost: 40, range: 21, cooldown: 8 },
} as const

export type Threat = 'bolt' | 'ram' | 'volley' | 'lightning' | 'summon' | 'wave' | 'hex' | 'rift'
export type Behavior = 'patrol' | 'pursue' | 'charge' | 'attack' | 'recover' | 'stunned' | 'finisher'

/** Live view. Read but do not mutate. */
export interface Enemy {
  id: string
  kind: EnemyKind
  /** Present only on summoned sentries, which are removed with their parent. */
  parentId?: string
  level: number
  /** World-space torso center where the hit marker should point. */
  position: Vector3
  /** Approximate collision radius around the central body. */
  radius: number
  hp: number
  maxHp: number
  /** Distance to the hero, metres. */
  distance: number
  engaged: boolean
  /** Barrier strength as a fraction from 0 to 1. */
  shield: number
  /** 1 = normal, 2 = overdrive, 3 = final stand. */
  phase: number
  behavior: Behavior
  /** Active attack or telegraph. */
  threat: Threat | null
  /** Progress of the windup, in [0, 1]. */
  charge: number
  /** Seconds of vulnerability from a web snare, perfect counter, or heavy impact. */
  stun: number
}

export interface CombatState {
  /** Final encounter's web-assisted cinematic strike, 1.9 simulation seconds. */
  finisher: { enemy: Enemy; phase: number } | null
  enemies: readonly Enemy[]
  /** Best available automatic lock. Includes snare-only targets. */
  target: Enemy | null
  canStrike: boolean
  /** Combat overlay for Hero.update. */
  hero: HeroCombat
  /** True while the hero or any nearby foe is actively fighting. */
  active: boolean
  /** Consecutive hits followed by seconds left to extend the streak. */
  combo: number
  comboTime: number
  /** Cooldowns, seconds remaining. */
  snareCooldown: number
  surgeCooldown: number
  /** Perfect dodge window earned, seconds remaining to counter with a strike. */
  counterTime: number
  /** Nearest incoming threat that still needs evasion, or null. */
  warning: { enemy: Enemy; seconds: number; threat: Threat } | null
}

/** Events arrive synchronously during Combat.step. Damage/energy/XP storage belongs to the caller. */
export type CombatEvent =
  | { type: 'energy'; delta: number }
  | { type: 'damage'; amount: number; enemy: Enemy }
  | { type: 'hit'; amount: number; enemy: Enemy; combo: number; heavy: boolean }
  | { type: 'defeat'; enemy: Enemy; xp: number }
  | { type: 'engage' | 'phase' | 'shield' | 'break' | 'finisher' | 'charge' | 'fire'; enemy: Enemy }
  | { type: 'perfect' | 'counter' | 'snare' | 'surge' | 'swing' }

export type CombatSink = (event: CombatEvent) => void

/** Optional world-space origin for rendered web lines. */
export type Wrist = (side: -1 | 1, out: Vector3) => Vector3
