/** Spatial cues for the host's audio mixer. Positions are world metres. */
export type StreetEvent = {
  kind: 'gasp' | 'cheer' | 'shutter' | 'wave' | 'warn' | 'shout' |
    'honk' | 'skid' | 'pass' | 'brake' | 'chatter'
  x: number
  y: number
  z: number
  voice: number
  energy: number
  /** Planar velocity in m/s at the instant of this cue. */
  vx?: number
  vz?: number
}
export type StreetPhoto = {
  /** Planned walker position and orientation. Local -Z faces forward. */
  x:number; y:number; z:number; yaw:number
  /** Estimated lens position when the shutter trips, in world metres. */
  phoneX:number; phoneY:number; phoneZ:number
  shutter:number
  paired:boolean
}
export type StreetContact = {
  id: number
  x: number
  y: number
  z: number
  name: string
  gesture: 'wave' | 'selfie' | 'nod' | 'cheer'
  pose?:StreetPhoto
  line: string
  voice: number
}
export type StreetListener = (event: StreetEvent) => void
