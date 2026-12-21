import type { Camera } from 'three'
import type { GeoTile } from '../geo/types'
import type { MotionEvent, MotionState, MotionWorld } from '../motion/types'
import type { CombatEvent, CombatState } from '../combat/types'
import type { StreetEvent } from '../street/events'
import type { Brush } from '../street/branch'

export interface SoundSettings {
  /** Unit interval, linear controls. */
  master:number
  music:number
  effects:number
  ambience:number
  muted:boolean
  /** Stereo speakers remain available without reloading the world. */
  headphones?:boolean
}

export const DEFAULT_SOUND:Readonly<SoundSettings>={
  master:0.82, music:0.72, effects:0.9, ambience:0.82, muted:false, headphones:true,
}

/** Read-only views of already simulated sources. The audio thread never
 * spawns, parks or moves a vehicle. */
export interface RoadSource {
  readonly id:number
  readonly x:number; readonly y:number; readonly z:number
  readonly yaw:number; readonly kind:number; readonly parked:boolean
  readonly speed?:number; readonly brake?:number
}
export interface ChaseSource {
  readonly x:number; readonly y:number; readonly z:number
  readonly speed:number; readonly phase:string
}
export interface SmokeSource {
  readonly x:number; readonly y:number; readonly z:number
  readonly remaining:number
}

export interface SoundFrame {
  motion:MotionState
  /** Read the pose after animation has resolved the grip and feet. */
  pose?:import('../hero/types').Hero['poseTiming']
  combat?:CombatState|null
  camera:Camera
  /** Streamed building collision geometry, if available. */
  world?:MotionWorld
  /** Terrain elevation at the player. */
  ground:number
  tile?:GeoTile
  cars?:readonly RoadSource[]
  pursuit?:ChaseSource|null
  incident?:SmokeSource|null
  /** Strongest bough or leaf cluster disturbed during this frame. */
  brush?:Readonly<Brush>
  wet?:number
  water:boolean
  /** Optional values from zero to one. */
  urban?:number
  night?:number
  storm?:number
  paused?:boolean
}

export type UICue='start'|'open'|'close'|'select'|'travel'|'level'|'objective'|'victory'|'defeat'|'checkpoint'

export interface AudioController {
  /** Call directly from the pointer or key-down handler. Safe to repeat. */
  unlock():Promise<void>
  set(settings:Partial<SoundSettings>):void
  motion(event:MotionEvent):void
  combat(event:CombatEvent):void
  street(event:StreetEvent):void
  ui(cue:UICue):void
  /** Optional horizontal pan from -1 to 1, then strength from 0 to 1. */
  thunder(pan?:number,strength?:number):void
  update(dt:number,frame:SoundFrame):void
  dispose():void
}
