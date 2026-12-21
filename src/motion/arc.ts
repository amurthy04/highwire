import type {Vector3} from 'three'
import type {MotionBuilding,MotionWorld} from './types'
import {surfaceHeight,sweep} from './geometry'

const clamp=(a:number,min:number,max:number)=>Math.max(min,Math.min(max,a))

/** An assisted catch aims through the lower half of a long, visible arc.
 * The vertical component of entry speed matters as much as road speed here.
 * A short overhead hook steals almost all the energy of a steep dive. */
export interface Entry {
  lead:number
  rise:number
  drop:number
  radius:number
  down:number
  along:number
}
export function diveArc(speed:number,down:number,clearance:number):Entry {
  const velocity=Math.hypot(speed,down)
  // A rotating velocity vector at constant normal acceleration a describes
  // a circle with radius v²/a. Leave a little space for line flight, wrist
  // height, elastic stretch and terrain variations under the arc.
  const available=Math.max(4,clearance-5-down*.14)
  const slope=clamp((speed+6)/Math.max(down,1),.42,1.52)
  const factor=Math.sqrt(1+slope*slope)-slope
  const drop=Math.min(available,clamp((velocity*1.56+18)*factor,15,92))
  const lead=clamp(drop/factor,21,128)
  const rise=clamp((lead*lead-drop*drop)/(2*drop),.36*lead,138)
  return {lead,rise,drop,radius:Math.hypot(lead,rise),down,along:speed}
}

/** Predict when a held dive + swing must start opening the web.
 * Sweep the body, including its future position on sloping roofs.
 * A falling player can pass the roof edge before reaching its elevation. */
export function recoveryZone(world:MotionWorld,start:Vector3,vel:Vector3,end:Vector3,slide=false,aim?:Vector3) {
  const down=-vel.y
  if(down<2)return false
  const h=Math.hypot(vel.x,vel.z)
  const v=Math.hypot(h,down)
  const distance=7+.17*down+v*(v-h)/68
  if(start.y-world.floor(start.x,start.z)<distance)return true
  const horizon=clamp(distance/Math.max(7,down),.18,1.38)
  end.copy(start).addScaledVector(vel,horizon)
  end.y-=4.905*horizon*horizon
  if(end.y-world.floor(end.x,end.z)<4)return true
  // A tall face only takes the inward component of a dive. Continue to
  // check for a terrace below the feet even when a corner of that face
  // would be the first hit. Keep pitched roofs with any lower vertices.
  const obstructed=(near:readonly MotionBuilding[],radius:number)=>{
    const blocks=slide?near.filter(b=>b.height<=start.y||b.roofY?.some(y=>y<=start.y)):near
    return !!sweep(blocks,start,end,radius,0,1.85)
  }
  const close=world.query((start.x+end.x)*.5,(start.z+end.z)*.5,.51*h*horizon+.7)
  if(obstructed(close,.48))return true
  // The dive steers at up to 19 m/s². Check the chord to the banked
  // position as well as the straight ray so a turn cannot pull the
  // boots back over a corner that just cleared. The second chord stays
  // within the same query disk. Use the mean heading over the interval.
  if(aim&&down>24&&h>9&&vel.dot(aim)<.90*h){
    const t=Math.min(.84,horizon)
    const sign=Math.sign(vel.x*aim.z-vel.z*aim.x)
    const half=Math.min(.9,9.5/h)*t
    const c=Math.cos(half),s=Math.sin(half)*sign
    end.set(start.x+t*c*(vel.x*c-vel.z*s),start.y-t*(down+4.905*t),start.z+t*c*(vel.z*c+vel.x*s))
    if(obstructed(close,.48))return true
  }
  // A steep dive can miss every terrace on its downward ray, but the
  // body travels much farther forward as the web turns it horizontal.
  if(down<12||h<1)return false
  const travel=.17*h+v*down/68+.32*v
  const advance=travel/h
  end.set(start.x+vel.x*advance,start.y-distance,start.z+vel.z*advance)
  const lower=world.query((start.x+end.x)*.5,(start.z+end.z)*.5,.5*travel+.72)
  return obstructed(lower,.54)
}

/** Once a rescue flare has cleared its roof, distinguish open sky from
 * a short gap between terraces. Reserve space for another pull-out below
 * the ballistic path. A player banking off the current heading can clear
 * a distant tower, so the straight sweep has a shorter useful horizon. */
export function roomToDive(world:MotionWorld,p:Vector3,v:Vector3,course:number,end:Vector3){
  if(p.y-surfaceHeight(world,p.x,p.z,Infinity,.5)<=31||recoveryZone(world,p,v,end))return false
  const forward=clamp((course-.90)/.095,0,1)
  const t=1.4+1.35*forward*forward*(3-2*forward)
  end.copy(p).addScaledVector(v,t)
  end.y-=4.905*t*t
  const near=world.query(.5*(p.x+end.x),.5*(p.z+end.z),.5*t*Math.hypot(v.x,v.z)+.56)
  return !sweep(near,p,end,.54,25,1.85)
}

/** While pressed against glass, cast and turn the opening arc along it.
 * Keep the incoming tangent. Only a nearly head-on slide has a choice of
 * exits, in which case prefer the side with room beyond the next corner.
 * The returned heading supplies no impulse or attachment by itself. */
export function diveTangent(world:MotionWorld,p:Vector3,v:Vector3,aim:Vector3,end:Vector3) {
  end.copy(p).addScaledVector(aim,1.12)
  const hit=sweep(world.query(p.x,p.z,1.5),p,end,.32,0,1.85)
  if(!hit||hit.normal.y!==0||hit.normal.dot(aim)>-.42)return aim
  const n=hit.normal
  const along=v.x*n.z-v.z*n.x
  const side=Math.sign(Math.abs(along)>.5?along:aim.x*n.z-aim.z*n.x)||1
  const tangent=end.set(side*n.z,0,-side*n.x)
  if(Math.abs(along)>=4){
    // At a corner the current heading can clear the face during the
    // wrist turn and shot. Keep that choice if the wall ends in time.
    const next=p.clone().addScaledVector(tangent,Math.abs(along)*.3)
    next.y+=v.y*.3-.44
    const probe=next.clone().addScaledVector(n,-.75)
    const face=sweep(world.query(next.x,next.z,.8),next,probe)
    if(!face||face.normal.dot(n)<.96)return aim
  }else{
    const span=clamp(-v.y,15,50)
    const near=world.query(p.x,p.z,span+.4)
    const probe=p.clone()
    const room=(i:number)=>sweep(near,p,probe.copy(p).addScaledVector(tangent,i*span),.34,0,1.85)?.distance??span
    if(room(1)+.2<room(-1))tangent.negate()
  }
  return tangent
}

/** Curve a descending trajectory into the trough. Normal acceleration
 * redirects existing momentum and does no work. It cannot add speed.
 * The cable still has a one-sided spring and rate-limited braking force. */
export function openArc(vel:Vector3,heading:Vector3,dt:number,clearance:number,lead:number) {
  // A hook arriving exactly on the substep boundary can request a
  // zero-duration first slice of lift. No angle or force has accrued.
  if(!(dt>0)||vel.y>=-.5)return 0
  const horizontal=Math.hypot(vel.x,vel.z)
  const speed=Math.hypot(horizontal,vel.y)
  const fall=Math.atan2(-vel.y,horizontal)
  const room=Math.max(.5,clearance-3.3)
  const floor=speed*(speed-horizontal)/room
  const axis=speed*-vel.y/Math.max(2,lead)
  const lift=Math.min(102,Math.max(floor*1.12,axis*.77)+9.81*horizontal/speed)
  const angle=Math.min(fall,lift*dt/speed)
  const c=Math.cos(angle),s=Math.sin(angle)
  const forward=horizontal*c-vel.y*s
  vel.y=vel.y*c+horizontal*s
  if(horizontal>1e-4){
    vel.x*=forward/horizontal;vel.z*=forward/horizontal
  }else{
    vel.x=heading.x*forward;vel.z=heading.z*forward
  }
  return angle*speed/dt
}

/** A steep assisted catch may put a high corner immediately after the
 * trough. Look for a clear arc a few degrees to either side. Leave the
 * heading alone for a true dead end or a straight unobstructed route. */
export function openBearing(world:MotionWorld,p:Vector3,v:Vector3,aim:Vector3) {
  if(v.y> -15)return 0
  const speed=v.length(),h=Math.hypot(v.x,v.z)
  if(h<2||v.dot(aim)<.94*h)return 0
  const range=clamp(1.38*speed,29,78)
  const y=p.y-Math.min(45,.11*-v.y+speed*(speed-h)/89)
  const start=p.clone()
  const end=p.clone()
  const list=world.query(p.x+aim.x*.5*range,p.z+aim.z*.5*range,.56*range+1)
  const clear=(angle:number)=>{
    const c=Math.cos(angle),s=Math.sin(angle)
    const x=aim.x*c-aim.z*s,z=aim.z*c+aim.x*s
    start.set(p.x+x*.32*range,y+1,p.z+z*.32*range)
    end.set(p.x+x*range,y+.105*range,p.z+z*range)
    return !sweep(list,start,end,.94,0,1.85)
  }
  if(clear(0))return 0
  for(const a of [.074,.143,.219]){
    if(clear(a))return a+.043
    if(clear(-a))return -a-.043
  }
  return 0
}
