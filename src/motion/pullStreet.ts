import {Vector3} from 'three'
import type {MotionAnchor,MotionWorld,StreetObstacle} from './types'
import type {PullPath} from './points'
import {CHEST} from './cable'
import {trafficLevel} from './street'

// Fastest road, route variation and driver variation in street/traffic.
const maxRoadSpeed=31

/** Clip in the obstacle's moving frame. Return the fraction at the lower
 * end of the crossing so a safety test includes the first bumper corner,
 * even when both sample centres miss a vehicle travelling across the zip. */
function lowest(o:StreetObstacle,p:Vector3,q:Vector3,start:number,end:number,r:number,paid=0){
  const x=p.x-o.x,z=p.z-o.z,vx=q.x-p.x,vz=q.z-p.z
  if(o.kind==='tree'||o.kind==='post'){
    const a=vx*vx+vz*vz,b=x*vx+z*vz,c=x*x+z*z-(o.halfWidth+r)**2
    if(a<1e-10)return c<0?(q.y<p.y?1:0):-1
    const d=b*b-a*c
    if(d<=0)return -1
    const root=Math.sqrt(d),s=Math.max(0,(-b-root)/a),t=Math.min(1,(-b+root)/a)
    return s<=t?(q.y<p.y?t:s):-1
  }
  // Cover the continuous interval between hard braking and throttle
  // (16.7 and 2.9 m/s² in Traffic), also the time a strand was exposed.
  const brake=Math.min(o.speed*end,8.35*end*end+o.speed*paid)
  const gas=o.speed>0?Math.min(Math.max(0,maxRoadSpeed-o.speed)*end,1.45*end*end):0
  const l=o.halfLength+(brake+gas)*.5,w=o.halfWidth
  const u=x*o.dx+z*o.dz-o.speed*start+(brake-gas)*.5,v=z*o.dx-x*o.dz
  const a=vx*o.dx+vz*o.dz-o.speed*(end-start),b=vz*o.dx-vx*o.dz
  let lo=0,hi=1
  // The two diagonal planes keep a legal walk past a parked corner legal.
  for(let i=0;i<4;i++){
    const t=i===0?u:i===1?v:i===2?u+v:u-v
    const d=i===0?a:i===1?b:i===2?a+b:a-b
    const span=i===0?l+r:i===1?w+r:l+w+Math.SQRT2*r
    if(Math.abs(d)<1e-10){
      if(Math.abs(t)>=span)return -1
    }else {
      const k=d>0?span:-span
      lo=Math.max(lo,(-k-t)/d)
      hi=Math.min(hi,(k-t)/d)
      if(lo>hi)return -1
    }
  }
  return q.y<p.y?hi:lo
}

/** Live fallback for a late turn, stop or newly streamed piece of street
 * furniture. Release the pair into the ordinary contact solver. */
export function blockedPull(world:MotionWorld,p:Vector3,q:Vector3) {
  if(!world.obstacles||Math.min(p.y,q.y)>trafficLevel(world,q.x,q.z)+14)return false
  const nearby=world.obstacles((p.x+q.x)*.5,(p.z+q.z)*.5,.48+.5*Math.hypot(q.x-p.x,q.z-p.z))
  for(const o of nearby){
    if(Math.min(p.y,q.y)>=o.height-.014||Math.max(p.y,q.y)+1.85<=o.base)continue
    const t=lowest(o,p,q,0,0,.4)
    if(t>=0&&p.y+(q.y-p.y)*t<o.height-.014)return true
  }
  return false
}

type Sample=(path:PullPath,time:number,out:Vector3)=>Vector3

/** The cubic lies inside its controls' convex hull. Use the same small
 * broad phase for parked traffic, moving traffic and the building sweep. */
export function pullBounds(path:PullPath,pins:MotionAnchor[]){
  const p=path.from,end=path.target.pos
  const x=(p.x+end.x)*.5,z=(p.z+end.z)*.5
  const d=(v:Vector3)=>(v.x-x)**2+(v.z-z)**2
  const radius=Math.sqrt(Math.max(d(p),d(path.entry),d(path.control1),d(path.control2),
    d(pins[0].point),d(pins[1].point)))+.68
  return {x,z,radius}
}

/** Measure how much extra clearance is needed, rather than guessing at
 * a fixed jump on every street cast. Raising the wall contact clears a
 * blocked shot. Raising the cubic controls clears the boots independently.
 * Distances are metres. Wait is an additional wind-up time in seconds. */
export function streetLift(world:MotionWorld,path:PullPath,pins:MotionAnchor[],sample:Sample,bounds=pullBounds(path,pins)){
  if(!world.obstacles)return
  const p=path.from,end=path.target.pos,c1=path.control1,c2=path.control2
  const {x,z,radius}=bounds
  const base=Math.max(trafficLevel(world,p.x,p.z),trafficLevel(world,end.x,end.z),trafficLevel(world,x,z))
  if(Math.min(p.y,end.y,path.entry.y,c1.y,c2.y)>base+16)return
  const nearby=world.obstacles(x,z,radius+maxRoadSpeed*path.duration)
  if(!nearby.length)return

  let wall=0,arch=0,hop=0,wait=0
  const a=new Vector3(),b=new Vector3()
  // Test each line as it leaves the wrist, reaches the wall and loads.
  // A moving bumper can pass behind the tip and cut the paid line.
  for(const pin of pins)for(let step=0;step<5;step++){
    const fire=pin.windup!
    const time=step===0?fire:path.flight+.066*(step-1)
    sample(path,time,a)
    a.y+=CHEST
    a.addScaledVector(path.heading,.53)
    a.x-=path.heading.z*.214*pin.side
    a.z+=path.heading.x*.214*pin.side
    for(const o of nearby){
      if(o.height+.22<Math.min(a.y,pin.point.y)||o.base>Math.max(a.y,pin.point.y))continue
      const t=lowest(o,a,pin.point,time,time,.116,step===1?time-fire:step>=2?.066:0)
      if(t<0)continue
      const need=o.height+.22-(a.y+(pin.point.y-a.y)*t)
      if(need>0){
        wall=Math.max(wall,need/Math.max(.001,t))
        hop=Math.max(hop,need/Math.max(.001,1-t))
        // At bumper distance the elbows have to stay folded until the
        // whole extension, not just the wrist at firing, clears the rim.
        const reach=t*Math.hypot(pin.point.x-a.x,pin.point.z-a.z)
        wait=Math.max(wait,.078*Math.min(1,(.73-reach)/.34))
      }
    }
  }
  if(wall>0)return {wall,arch,hop,wait}
  // Include the interval before the anchors bite. A running step into a
  // parked car cannot be fixed by changing the subsequent pull.
  const n=9+Math.ceil(path.duration*16),before=path.hop?5:path.airborne?2:1
  a.copy(p)
  let start=0
  for(let i=1-before;i<=n;i++){
    const time=i<0?path.flight*(1+i/before):path.flight+(path.duration-path.flight)*i/n
    sample(path,time,b)
    for(const o of nearby){
      if(o.height+.14<=Math.min(a.y,b.y)||o.base>=Math.max(a.y,b.y)+1.85)continue
      // The shorter step can consume a few centimetres of the walking
      // buffer at a bumper, while preserving the airborne body radius.
      const t=lowest(o,a,b,start,time,o.kind==='vehicle'&&!path.step ? .448 : .414)
      if(t<0)continue
      // It is safe to take off from the top of a car or bench.
      const y=a.y+(b.y-a.y)*t
      if(p.y>=o.height-.016&&y>=o.height-.016)continue
      const need=o.height+.14-y
      if(need<=0)continue
      hop=Math.max(hop,need-CHEST+.21)
      if(i<=1)wait=.078
      const k=Math.max(0,(i-1+t)/n)
      const u=k+(path.target.normal?k*k:.61*k*k*k)*(1-k)
      // A quartic rise has zero slope at both ends. Extra clearance must
      // never give the body a sudden velocity change at attachment.
      const gain=16*(u*(1-u))**2
      arch=Math.max(arch,need/Math.max(.001,gain))
    }
    start=time
    a.copy(b)
  }
  if(arch>0)return {wall,arch,hop,wait}
}

/** A nearby van may screen a low lamp even when the feet would clear.
 * The push-off reaches speed continuously, then coasts until the web takes
 * the load. Start the valve as soon as the wrists have cleared the roof. */
const push=.078
function integral(t:number,span:number){
  if(t>=span)return t-.5*span
  const k=t/span
  return t*k*k*(1-.5*k)
}
export function liftOff(speed:number,t:number){
  return speed*integral(t,push)-4.905*Math.max(0,t-push)**2
}
export function riseSpeed(speed:number,t:number){
  return speed-9.81*(t-push)
}
export function hopToClear(height:number,wait:number){
  // A full leg drive clears a close parked van before the pulling arc.
  // A weaker push would require a late hump just ahead of the wall.
  const speed=Math.min(10.8,9.4+1.5*height)
  const rest=Math.max(0,height+.132-.5*push*speed)
  const time=Math.max(.125,push+2*rest/(speed+Math.sqrt(Math.max(0,speed*speed-19.62*rest))))
  return {speed,time:time+wait}
}

/** Use the last planted step to redirect running speed into a jump.
 * Retain all incoming speed when it would not reach the obstacle during
 * the cast. The velocity then stays constant until both webs catch. */
export function shortStep(world:MotionWorld,p:Vector3,v:Vector3,flight:number){
  const speed=Math.hypot(v.x,v.z)
  if(!world.obstacles||speed<.02)return
  const end=flight+.066
  const q=p.clone().addScaledVector(v,end).setY(p.y)
  const list=world.obstacles(p.x,p.z,.6+(speed+maxRoadSpeed)*end)
  let room=end
  for(const o of list){
    if(o.height<=p.y+.04||o.base>p.y+1.85)continue
    const t=lowest(o,p,q,0,end,.45)
    if(t>=0)room=Math.min(room,t*end)
  }
  if(room>=end)return
  const span=Math.min(push,Math.max(1.8*room,.012,speed/145))
  const brake=Math.min(1,(end-room+.012)/(end-.5*span))
  return {span,brake}
}
export function stepTime(t:number,step:PullPath['step']){
  return step?t-step.brake*integral(t,step.span):t
}
