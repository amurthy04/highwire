import {Vector3} from 'three'
import type {MotionAnchor,MotionWorld} from './types'
import {CHEST,pickAnchors,constrain} from './cable'
import {castTime} from './cast'
import {raycast,sweep} from './geometry'

/** The spare hand has to come off the first rope and turn the palm out.
 * After the shot arrives the old hand yields through a short shared load. */
export const TRANSFER_REACH=.337
export const TRANSFER_OVERLAP=.212

/** Aim from the projected release of the wrist. The new facade must be
 * visible from both here and there, and on the free side of the body.
 * A blocked reach (null) can clear as the current line rounds a corner. */
export function transferTarget(world:MotionWorld,p:Vector3,v:Vector3,forward:Vector3,
  aim:Vector3,old:MotionAnchor,rounding=false):MotionAnchor|undefined|null {
  const side=old.side>0?-1:1
  const speed=Math.hypot(v.x,v.z)
  const start=p.clone()
  start.y+=CHEST
  const time=TRANSFER_REACH
  const shot=p.clone().addScaledVector(v,time)
  shot.y-=4.905*time*time
  const radial=old.point.clone().sub(start).normalize()
  const tangent=Math.max(0,v.lengthSq()-v.dot(radial)**2)
  const pull=Math.min(68,tangent/Math.max(4.5,old.length)+9.81*radial.y)
  shot.addScaledVector(radial,.5*time*time*old.tension*pull)
  if(shot.y<world.floor(shot.x,shot.z)+.4)return
  const close=world.query(.5*(p.x+shot.x),.5*(p.z+shot.z),.5*time*speed+4)
  if(sweep(close,p,shot,.47,0,1.85))return null
  const heading=new Vector3()
  const pick=(lateral?:number,facade=false)=>{
    if(lateral===undefined)heading.copy(forward).lerp(aim,.33).normalize()
    else heading.set(forward.x-forward.z*lateral,0,forward.z+forward.x*lateral).normalize()
    return pickAnchors(world,shot,heading,speed,old.side,old.buildingId,false,undefined,
      {side,pivot:old.point,origin:start,forward,edge:lateral!==undefined,facade})[0]
  }
  // Try the usual shot, then look outward along the free forearm. On
  // a narrowing avenue a high facade may sit just inside this spread.
  // After a tight turn sight along the shoulders first. A low hook can
  // already be behind the rider by the time both hands share the load.
  const regular=()=>pick()??pick(.215*side)
  const high=()=>pick(rounding?0:-.075*side,true)
  const target=rounding?high()??regular():regular()??high()
  if(!target)return
  target.length=start.distanceTo(target.point)
  target.windup=time
  target.flight=time+castTime(target.length)
  target.tension=0
  return target
}

/** Revalidate at the moving wrist up to impact. We never move a shot to
 * an unseen building after launch. A blocked second strand can drop while
 * the old one continues to support the player. */
export function clearShot(world:MotionWorld,chest:Vector3,line:MotionAnchor) {
  const hit=raycast(world,chest,line.point)
  return !hit||hit.t>=1-1e-5
}

export function transferLoad(line:MotionAnchor,dt:number) {
  const t=Math.min(1,Math.max(0,(line.age+.5*dt-(line.flight??0))/TRANSFER_OVERLAP))
  return t*t*(3-2*t)
}

/** The old hand normally releases at the crest. During a switch it must
 * stay attached until the other shot lands. If the rider is climbing past
 * that pivot toward the new one, let the old clutch pay out under load. */
export function transferGrip(old:MotionAnchor,next:MotionAnchor,p:Vector3,v:Vector3){
  const y=p.y+CHEST,rise=old.point.y-y
  const wait=(next.flight??0)+TRANSFER_OVERLAP-next.age
  const crest=v.y*wait-4.905*wait*wait-rise
  if(v.y<=0||crest<=-1.35)return 1
  const x=p.x-old.point.x,z=p.z-old.point.z
  const outward=(x*v.x+z*v.z-rise*v.y)/Math.max(.1,Math.hypot(x,rise,z))
  const closing=((next.point.x-p.x)*v.x+(next.point.y-y)*v.y+(next.point.z-p.z)*v.z)/Math.max(.1,next.length)
  if(outward<=0||closing<=0)return 1
  // At full payout the component opposing travel is capped at 8% of
  // the available pull. Keep the force radial and let the ordinary
  // one-sided solve determine stretch and slip. The spare hand gets no
  // extra force budget before impact.
  const brake=.08*v.length(),grip=brake/Math.hypot(brake,outward)
  // Blend at the normal release height and when turning away from the
  // new support. A sideways turn can still be climbing toward a tall hook.
  const t=Math.min(1,1+crest/1.35,v.y/4,closing/4)
  return 1-(1-grip)*t*t*(3-2*t)
}

/** Both hands share a single acceleration budget. The new reel can take
 * in loose silk as fast as the body is already closing, without converting
 * that entire speed into another impulse or stealing the initial drop. */
export function drawSecond(line:MotionAnchor,p:Vector3,v:Vector3,dt:number,floor:number,
  motor:number,assisted:boolean,share:number) {
  const dx=line.point.x-p.x,dy=line.point.y-p.y-CHEST,dz=line.point.z-p.z
  const radius=Math.hypot(dx,dy,dz)
  const closing=(v.x*dx+v.y*dy+v.z*dz)/Math.max(.001,radius)
  const rest=line.length-(line.stretch??0)
  const clutch=Math.max(0,Math.min(rest-4.5,rest-radius+closing*dt))
  line.length-=clutch
  // Progressive take-up, with a modest final squeeze of the new hand.
  // The normal one-sided solve below sets the force, even in manual mode.
  const take=share*(.66+2.36*(1-share))
  constrain(line,p,v,dt,floor,take,motor,assisted,0,share)
}
