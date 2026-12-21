import type { Group, Vector3 } from 'three'
import type { MotionState } from '../motion/types'

export type HeroAction =
  | 'punchR' | 'punchL' | 'kick' | 'uppercut' | 'slam' | 'dodge'
  | 'block' | 'hurt' | 'down' | 'snare' | 'surge'

export type HeroSocialAction = 'wave' | 'selfie'

export interface HeroCombat {
  action: HeroAction | HeroSocialAction | null
  /** Normalized time. Strikes contact at 0.4. */
  actionPhase: number
  /** Unit vector in world space. */
  aim?: { x: number; y: number; z: number }
  /** Live world point on the opponent's surface for a melee strike. */
  contact?: { x: number; y: number; z: number }
}

export interface Hero {
  /** Model origin tracks the feet. Add directly to the world scene. */
  readonly root: Group
  /** Loaded reel pose, independent of button intent. */
  readonly inversion?:number
  /** Confirm the inversion only after the blended head passes below the pelvis. */
  readonly inverted?:boolean
  /** Rendered limb phases shared with close-up sound effects. */
  readonly poseTiming?:Readonly<Pick<import('./movement').Clock,'stride'|'wallPhase'|'handover'|'curl'>>
  /** Yaw is clockwise from north. A threat is the world-space torso position of the engaged opponent. */
  update(dt: number, state: MotionState, combat?: HeroCombat | null, heading?: number, threat?: Vector3, attention?: Vector3): void
  /** World-space cable origin. Side -1 is anatomical left, +1 right. */
  wrist(side: -1 | 1, out: Vector3): Vector3
  flow?(): import('../engine/flow').FlowSource
  /** Releases the model, geometry, textures and all associated GPU resources. */
  dispose(): void
}
