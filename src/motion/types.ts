import type { Vector3 } from 'three'
import type { Building } from '../geo/types'

/** World distances are metres, time in seconds. Y is up. Position is feet. */
export type MotionBuilding = Pick<Building, 'id' | 'points' | 'holes' | 'base' | 'height' | 'ground' | 'minGround' | 'roofY'> & {
  /** Transient rooftop equipment can obstruct a cable without supporting one. */
  anchorable?: boolean
  /** A street fixture's actual platform or a bridge rail, if available. */
  pointKind?:'fixture'|'rail'
}
/** A real ledge or a supporting patch of wall, in world-space metres. */
export interface PointTarget {
  pos:Vector3
  kind:'ledge'|'fixture'|'rail'|'wall'
  /** Horizontal normal pointing away from a vertical plant. */
  normal?:Vector3
  id:number
  distance:number
  /** Vector across the rim, used to separate the twin anchor strands. */
  edge:Vector3
  /** Exposed contact. Boot centres sit slightly behind the edge. */
  pin?:Vector3
}
/** A single foot on a facade. The peak support point is the projection
 * of origin onto the wall at t=load. All times use simulation seconds. */
export interface WallKick {
  age:number
  load:number
  drive:number
  normal:Vector3
  origin:Vector3
  incoming:Vector3
  exit:Vector3
  side:1|-1
  choice:import('./tricks').TrickChoice
}
/** A near wall described in metres along the wall and above the feet.
 * Valid only until the next relief lookup. This describes the visible
 * surface, independently of the collision mesh used for free flight. */
export interface WallRelief {
  readonly maximum:number
  lip(height:number):number
  at(across:number,y:number,halfWidth?:number,halfHeight?:number,margin?:number):number
}
/**
 * Range for the palm centre in obstacle coordinates. Along follows the
 * long axis (dx,dz), across follows (-dz,dx). A narrow rail may accept
 * contact anywhere along it but have zero travel across it.
 */
export interface Handhold {
  along:number;across:number
  length?:number;width?:number
  pair?:boolean;ring?:number
}
/** Street furniture and live traffic. The long axis is (dx,dz) and
 * height, like the building contract, is the absolute top elevation. */
export interface StreetObstacle {
  id:number
  kind:'vehicle'|'tree'|'post'|'fixture'
  handhold?:Handhold
  x:number;z:number
  base:number;height:number
  dx:number;dz:number
  halfLength:number;halfWidth:number
  speed:number
}
export interface MotionWorld {
  obstacles?(x:number,z:number,radius:number):readonly StreetObstacle[]
  relief?(pos:Vector3,normal:Vector3,gap:number):WallRelief|undefined
  perches?(x:number,z:number,radius:number):readonly PointTarget[]
  /** Terrain or bridge surface only, not rooftops. Usually 0. */
  floor(x:number, z:number): number
  water(x:number, z:number): boolean
  /** Include all buildings whose footprints intersect the given circle. Extras OK. */
  query(x:number, z:number, radius:number): readonly MotionBuilding[]
}
export interface MotionInput {
  /** World-space direction, length 0..1. Only XZ is used. */
  move: Vector3
  /** Camera world look vector. Y used to angle a charged launch. */
  forward: Vector3
  walk?: boolean
  /** Hold to chain (assisted) or keep this line (manual), release to coast. */
  swing?: boolean
  /** Jump or kick off an active cable. */
  jump?: boolean
  /** Hold for an aerodynamic dive. */
  dive?: boolean
  /** Hold to deploy wings. */
  glide?: boolean
  /** Hold, aim, release for a kinetic launch. */
  boost?: boolean
  /** Tap during a swing to cast from the opposite hand before releasing. */
  switchWeb?:boolean
  /** Evasive step (or aerial roll). */
  evade?: boolean
  /** Tap for a twin-strand pull to the selected surface. */
  zip?:boolean
  /** Stick or keyboard intent before travel steering. */
  horizontal?:number
  vertical?:number
  /** Tap to flip. Hold and change direction to link rotations in the air. */
  trick?: boolean
}
export type MotionMode = 'perch'|'idle'|'run'|'jump'|'fall'|'dive'|'swing'|'glide'|'charge'|'burst'|'wallrun'|'vault'|'evade'|'trick'|'land'|'skim'|'zip'|'plant'|'spring'
export interface MotionAnchor {
  /** Nearest load-bearing pivot. This is what the hand and torso aim at. */
  point: Vector3
  /** Remaining path in order beyond point, ending at the original shot. */
  bends?: Vector3[]
  /** Recoverable extension in metres. Omit for an inextensible line. */
  stretch?: number
  /** -1 = left hand, +1 = right hand relative to the character's heading. */
  side: -1 | 1
  /** Has this line delivered a real radial impulse since contact? */
  carried?:boolean
  /** Entry into a steep dive arc, either requested early or caught automatically. */
  opening?:'dive'|'recovery'
  /** Whether this catch had enough space at contact for a gradual load. */
  easeCatch?:boolean
  /** Emergency underarm membrane deployment while the first strand travels. */
  airBrake?:number
  /** 0..1 visual tension. */
  tension: number
  /** Flight duration measured at the instant of firing. */
  flight?: number
  /** Time spent raising the casting arm, already included in flight. */
  windup?:number
  /** Seconds since firing. */
  age: number
  /** Free segment length in metres, including elastic extension. */
  length: number
  buildingId: number
}
/** An athletic hand-supported pass over low street furniture. */
export interface StreetVault {
  palm:Vector3
  side:-1|1
  age:number
  duration:number
  contact:number
  rise:number
  speed:number
}
export interface MotionState {
  /** Discontinuous relocation, including a short travel onto another support. */
  readonly arrivalId?:number
  readonly hurdle?:StreetVault
  readonly sidestep?:number
  /** Shoulder clearance on a low swing. Positive passes the trunk on the right. */
  readonly streetBank?:number
  /** Drive a diagonal shoulder roll over a safe stretch after a hard landing. */
  readonly rollout?:{side:-1|1;speed:number;duration:number;exit:number}
  readonly landingWall?:{normal:Vector3;gap:number;contact:number}
  pos: Vector3
  vel: Vector3
  /** Normalized horizontal direction. */
  forward: Vector3
  /** Unit vector pointing away from wall when wallrunning or vaulting. */
  wallNormal: Vector3
  /** Zero, one, or two active lines. */
  anchors: readonly MotionAnchor[]
  mode: MotionMode
  /** Mode age, in seconds. */
  age: number
  /** Action progress 0..1 for evade, vault, land and trick. */
  phase: number
  /** Bank about forward axis in radians. Positive = leaning toward right. */
  roll: number
  trickAxis: 'forward'|'back'|'left'|'right'
  trickForm?:import('./tricks').TrickForm
  trickSpin?:-1|0|1
  trickChain?:number
  trickName?:string
  /** A free-flight trick has room to finish along the current path. */
  trickRoom?:boolean
  /** A forecast can lead a reach, but transmits no force until cast. */
  nextGrip?:MotionAnchor
  reachLead?:number
  canSwing?:boolean
  reelSpeed?:number
  /** Fraction of the final loaded pull before a deliberate web kick. */
  webDraw?:number
  /** The loaded grip can convert a push through the bottom of this arc. */
  kickReady?:boolean
  /** The player requested a kick while a new line is still in flight. */
  kickQueued?:boolean
  /** A requested early recast found no support on the current bearing. */
  kickMiss?:boolean
  /** Short-lived confirmation, only for a kick off a tensioned web. */
  kickResult?:'web'|'timed'
  /** The grip is pulling inward, including during winch reversal. */
  reeling?:boolean
  /** The player has asked the winch to let out line. */
  feeding?:boolean
  /** Remaining safe web payout in metres at the current height. */
  lineRoom?:number
  /** Trick during a reel or a second reel press requests a single inverted pull under load. */
  invertReel?:boolean
  readonly canInvert?:boolean
  /** Remaining feedback time after an attempted or completed web switch. */
  switchMiss?:number
  switchWindow?:number
  readonly switchPending?:boolean
  /** A nearby wall obstructed the body before the spare hand could fire. */
  readonly switchBlocked?:boolean
  /** How far the ledge push travels vertically into the next setback. */
  vaultRise?:number
  /** Signed height and outward distance to the lip during a slow mantle. */
  mantleGap?:number
  mantleOut?:number
  /** Real time until a vertical plant, while the two strands are hauling. */
  readonly wallArrival?:number
  /** Take-off velocity during the push from an upright surface. */
  readonly wallExit?:Vector3
  readonly wallKick?:WallKick
  pointTarget?:PointTarget
  nextPoint?:PointTarget
  pointPrimed?:boolean
  /** A confirmed acrobatic plant, or no trick on a regular point jump. */
  readonly pointTrick?:string
  /** Time left to finish a rotation before a requested zip can start. */
  readonly pointBusy?:number
  pointWindow?:boolean
  pointGrounded?:boolean
  /** Takeoff speed during a hop to clear a screened shot, in metres per second. */
  pointHop?:number
  /** Seconds by which the planted leg leads the upward impulse. */
  pointDrive?:number
  /** Follow-through strength at the feet, derived from the measured approach. */
  pointCarry?:number
  /** Time that the feet absorbed the preceding approach. */
  pointHold?:number
  /** The corner and push age while the last boot still bears weight. */
  takeoff?:{origin:Vector3;age:number;dive:boolean}
  pointPerfect?:boolean
  pointMiss?:number
  swingHeld?:boolean
  lowCatch?:boolean
  /** An assisted pullout was requested but the web has not reached a wall yet. */
  waitingCatch?:boolean
  /** Membrane load in the first second of a steep, unhooked recovery. */
  flare?:number
  extended?:boolean
  /** Predicted seconds to the assisted release, capped at two for distant exits. */
  lineExit?:number
  /** True while treading, swimming, skimming, or charging from water. */
  onSurface?:boolean
  /** Ground or rooftop. Water skim is considered grounded. */
  grounded: boolean
  /** A deliberate wall hold uses the wallrun pose at climbing speed. */
  clinging?: boolean
  /** Arms-length passive contact with a facade during free fall or charge. */
  braced?:boolean
  braceGap?:number
  /** A glancing wall landing keeps the inside glove against the facade. */
  skid?:{normal:Vector3;side:-1|1;gap:number;contact:number;speed:number}
  /** Vertical landing speed (positive m/s). */
  impact: number
  /** Normalized charge 0..1 while holding boost. */
  charge: number
  /** Seconds until next launch and evade are available. */
  boostCooldown: number
  /** Remaining seconds after attempting to launch during cooldown. */
  launchWait?:number
  evadeCooldown: number
  /** Aerial roll relative to the direction of flight. */
  evadeSide?:-1|1
  airRollPitch?:number
  /** Seconds after dodge activation. */
  evadeAge: number
  invulnerable: boolean
  /** Set by the game to reflect progression. */
  level: number
}
export type MotionEventName = 'jump'|'attach'|'release'|'kick'|'glide'|'burst'|'charge'|'split'|'splash'|'wallrun'|'vault'|'evade'|'trick'|'land'|'zip'|'plant'|'spring'
export interface MotionEvent {
  type: MotionEventName
  /** The individual wrist for a slingshot, switch or single-line release. */
  side?: -1|1
  /** Relative intensity, 0..1. */
  strength: number
}
export interface Hit {
  point: Vector3
  normal: Vector3
  /** Distance from the ray's start in metres. */
  distance: number
  /** Fraction along start -> end, in [0,1]. */
  t: number
  building: MotionBuilding
}
export interface MotionController extends MotionState {
  /** Frame time in seconds. Internally substepped; 1/120 is ideal. */
  update(dt:number, input:MotionInput): void
  teleport(pos:Vector3, forward:Vector3, perch?:boolean): void
  impulse(delta:Vector3, breakLine?:boolean): void
  setVelocity(v:Vector3, breakLine?:boolean): void
  face(direction:Vector3, seconds?:number): void
  /** Temporarily hand control of velocity to combat. Buildings still collide. */
  combatControl(seconds:number, velocity:Vector3, facing:Vector3): void
}
