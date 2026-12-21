import type {Vector3} from 'three'
import type {MotionState,MotionWorld} from './types'
import {surfaceHeight,sweep} from './geometry'
import {streetGap,trafficLevel} from './street'

export type Rollout=NonNullable<MotionState['rollout']>
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n))
const midSpeed=(speed:number)=>clamp(.82*speed,5,8)
function ease(t:number){
  t=clamp(t,0,1)
  return t*t*(3-2*t)
}

/** The shoes take the first braking impulse and the shoulder carries
 * momentum across the floor. The final foot plant sets the exit speed. */
export function rollingSpeed(state:Rollout,t:number){
  const middle=midSpeed(state.speed)
  return state.speed+(middle-state.speed)*ease(t/.36)+(state.exit-middle)*ease((t-.62)/.38)
}

/** Do not start a blind shoulder roll at the lip of a roof, into a wall,
 * a moving car, or through a piece of street furniture. */
export function findRoll(world:MotionWorld,p:Vector3,v:Vector3,impact:number,exit:number,side:-1|1):Rollout|undefined {
  const speed=Math.hypot(v.x,v.z)
  if(impact<13||speed<5.2||speed>42)return
  const duration=clamp(.62+.0029*impact-.0085*speed,.46,.71)
  // Integrated smoothstep averages one half over the duration of a
  // ramp. Reserve room for the last step even if W is pressed late.
  const length=duration*(.18*speed+.63*midSpeed(speed)+.19*10.5)+.63
  const f=v.clone().setY(0).normalize()
  const end=p.clone().addScaledVector(f,length)
  const near=world.query((end.x+p.x)/2,(end.z+p.z)/2,length/2+.9)
  const start=p.clone()
  start.y+=.13;end.y+=.13
  if(sweep(near,start,end,.66,0,1.64))return
  const n=v.clone(),onStreet=p.y<world.floor(p.x,p.z)+10.8
  const traffic=onStreet||p.y<trafficLevel(world,p.x,p.z)+10.8
  const count=Math.ceil(length/.48)
  for(let k=1;k<=count;k++){
    const d=k*length/count,x=p.x+d*f.x,z=p.z+d*f.z
    const floor=surfaceHeight(world,x,z,p.y+.23,.12)
    if(Math.abs(floor-p.y)>.195||onStreet&&world.water(x,z))return
    if(!traffic||!world.obstacles)continue
    const obs=world.obstacles(x,z,1.2)
    for(const o of obs){
      if(o.height<p.y+.06||o.base>p.y+1.65)continue
      if(streetGap(o,x,z,n)<.79)return
    }
  }
  return {speed,duration,exit,side}
}
