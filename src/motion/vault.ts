import {Vector3} from 'three'
import {sweep} from './geometry'
import type {MotionWorld} from './types'

export const VAULT_TIME=.36
const G=9.81
const NORMAL_EXIT=.28
const STEEP_EXIT=1.46
const TURN_BUDGET=40.5
const TURN_ACCEL=220
const RAMP=.035
const MAX_DRIVE=RAMP+TURN_BUDGET/TURN_ACCEL
const LOOKAHEAD=VAULT_TIME+.18

/** Integral of a smooth load, a short constant push and its mirror on
 * release. Integrating both ends keeps partial steps at takeoff and
 * release independent of the frame rate. */
function drive(t:number,duration:number) {
  if(t<=0)return 0
  if(t>=duration)return 1
  const edge=Math.min(t,duration-t)
  const u=edge/RAMP
  const area=u<1?edge*u*u*(1-.5*u):edge-.5*RAMP
  const fraction=area/(duration-RAMP)
  return t<duration*.5?fraction:1-fraction
}

/** Turn only in the plane normal to the wall. Leave the player's
 * sideways motion alone and coast through the rest of the animation. */
export function carryVault(dt:number,remaining:number,n:Vector3,v:Vector3,exit:number){
  const t=VAULT_TIME-remaining
  if(t>=MAX_DRIVE) {
    v.y-=G*dt
    return
  }
  const into=-v.dot(n)
  const turn=Math.PI*.5-exit
  // Gravity can remove at most g*t of the entry speed. Use that bound
  // to give faster climbs enough time to turn without a force spike.
  const speed=Math.hypot(into,v.y)+G*t
  const duration=Math.min(MAX_DRIVE,Math.max(.13,RAMP+speed*turn/TURN_ACCEL))
  const d=turn*(drive(t+dt,duration)-drive(t,duration))
  const c=Math.cos(d),s=Math.sin(d)
  // Split gravity around the energy-preserving rotation.
  v.y-=G*dt*.5
  v.addScaledVector(n,into-(into*c+v.y*s))
  v.y=v.y*c-into*s-G*dt*.5
}

/** Manhattan setbacks can put a second wall a few strides behind the
 * first. Test the curved path before tipping the torso over the rim.
 * Drive the trailing leg upward to clear a low step. A taller facade
 * still receives a wall run, with the body already facing up the wall. */
export function vaultExit(world:MotionWorld,pos:Vector3,vel:Vector3,n:Vector3) {
  const into=-vel.dot(n)
  const entry=Math.atan2(vel.y,into)
  const speed=Math.hypot(into,vel.y)
  // Measure the turn from a vertical climb, allowing for any existing
  // inward speed. Reserve pitch for gravity on slower, lower takeoffs.
  const exit=(goal:number)=>Math.PI*.5-Math.max(0,Math.min(entry-goal,TURN_BUDGET/Math.max(1,speed)))
  const open=exit(NORMAL_EXIT+Math.atan2(G*VAULT_TIME,speed))
  const nearby=world.query(pos.x,pos.z,.86+vel.length()*LOOKAHEAD)
    .filter(b=>b.height>pos.y+.025)
  if(!nearby.length)return open
  const start=new Vector3(),end=new Vector3(),v=new Vector3()
  const clear=(pitch:number)=>{
    start.copy(pos)
    v.copy(vel)
    // Resolve the tight curve near the lip. The ballistic tail needs
    // only a few chords, each just below the actual arc.
    const push=15,coast=5
    for(let i=0;i<push+coast;i++) {
      const dt=i<push?MAX_DRIVE/push:(LOOKAHEAD-MAX_DRIVE)/coast
      if(i<push)carryVault(dt,VAULT_TIME-i*dt,n,v,pitch)
      else v.y-=dt*G
      end.copy(start).addScaledVector(v,dt)
      if(sweep(nearby,start,end,.72,0,1.85))return false
      start.copy(end)
    }
    return true
  }
  if(clear(open))return open
  // At slingshot speed even a near-vertical arc can drive the shoulder
  // into a close second face. Allow a steeper turn to keep it clear.
  const steep=exit(Math.max(STEEP_EXIT,Math.atan2(speed,3.5)))
  if(!clear(steep))return steep
  let lo=open,hi=steep
  for(let j=0;j<5;j++){
    const mid=.5*(lo+hi)
    if(clear(mid))hi=mid
    else lo=mid
  }
  return Math.min(steep,hi+.054)
}

export function upwardDrive(pitch:number) {
  return Math.max(0,Math.min(1,(pitch-NORMAL_EXIT)/(STEEP_EXIT-NORMAL_EXIT)))
}

/** Keep the requested bearing and push speed. Clear a low setback, or
 * meet a sheer facade with the legs already driving up the wall. */
export function springElevation(world:MotionWorld,pos:Vector3,heading:Vector3,speed:number,y:number) {
  // The toe push averages half speed for the first tenth of a second.
  // Probe the distance travelled by about 0.7 seconds.
  const reach=.65*speed*Math.sqrt(1-y*y)
  const nearby=world.query(pos.x+heading.x*reach*.5,pos.z+heading.z*reach*.5,reach*.5+.84)
    .filter(b=>b.height>pos.y+.04)
  if(!nearby.length)return y
  const start=new Vector3(),end=new Vector3()
  let fallback=y
  const safe=(vertical:number)=>{
    const h=speed*Math.sqrt(1-vertical*vertical)
    // A steeper push takes longer to reach the same face. Follow it for
    // up to a second, including forward air control at low planar speed.
    const drive=4.5*Math.max(0,1-h/19)
    const horizon=Math.min(1,2*reach/(h+Math.sqrt(h*h+4*drive*reach)))
    start.copy(pos)
    for(let i=1;i<=4;i++){
      const t=horizon*i/4
      end.copy(pos).addScaledVector(heading,h*t+drive*t*t)
      end.y+=vertical*speed*t-.5*G*t*t
      const hit=sweep(nearby,start,end,.46,.07,1.85)
      if(hit){
        if(hit.normal.y!==0)return false
        // Skimming a parallel face costs almost no speed. Preserve the
        // aim even when the shoulder starts within the clearance margin.
        const approach=-heading.dot(hit.normal)
        if(approach<.1)return true
        fallback=Math.max(fallback,vertical)
        // A high wall can support a run. Limit the speed lost normal to
        // its face and let the foot finish pushing before contact.
        const run=Math.hypot(hit.point.x-pos.x,hit.point.z-pos.z)
        const rise=hit.building.height-pos.y
        return (rise>4*run||rise>.8*speed)&&run>=.055*h&&
          h*approach<=Math.min(.36*speed,18)
      }
      start.copy(end)
    }
    return true
  }
  if(safe(y))return y
  // An overhang can close the path again at high angles. Find the first
  // open interval, then refine the shallowest takeoff within it.
  const angle=Math.asin(y)
  let lo=y
  for(let j=1;j<=7;j++){
    let hi=Math.sin(angle+(1.42-angle)*j/7)
    if(!safe(hi)){lo=hi;continue}
    for(let i=0;i<5;i++){
      const mid=.5*(lo+hi)
      if(safe(mid))hi=mid
      else lo=mid
    }
    const margin=Math.min(.989,hi+.008)
    return safe(margin)?margin:hi
  }
  return fallback
}
