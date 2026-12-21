import {Vector3} from 'three'
import {raycast} from './geometry'
import type {MotionWorld} from './types'

export const ROLL_TIME=.452

/** Air pressure redirects momentum. Integrate a smooth torque pulse around
 * a fixed bank axis. Even a near vertical dive keeps its kinetic energy and
 * turns progressively, without replacing the fall by a horizontal jump. */
export class AirRoll {
  private readonly axis=new Vector3()
  private angle=0
  side:-1|1=1
  pitch=0

  begin(world:MotionWorld,pos:Vector3,v:Vector3,look:Vector3,aim:Vector3,prefer:number){
    const speed=v.length(),run=Math.hypot(v.x,v.z)
    this.angle=Math.min(.675,15/Math.max(1,speed))
    this.pitch=Math.atan2(-v.y,Math.max(run,9))
    const right=run>3.5?new Vector3(-v.z/run,0,v.x/run):new Vector3(-look.z,0,look.x)
    const sign=look.x*right.z-look.z*right.x<0?-1:1
    const steer=look.x*aim.z-look.z*aim.x
    let side=(Math.abs(steer)>.28?Math.sign(steer):prefer)*sign
    if(Math.abs(steer)<=.28){
      // No explicit left/right input. Check both halves of the banked
      // trajectory at shoulder height, choosing the side with more room.
      const from=pos.clone()
      from.y+=1.15
      const lane=(direction:number)=>{
        let start=from
        for(const part of [.5,1]){
          const t=ROLL_TIME*part
          const offset=speed*Math.sin(this.angle)*t*(part<1?.191:.5)
          const end=from.clone().addScaledVector(v,t).addScaledVector(right,direction*(offset+.49))
          end.y-=4.905*t*t
          const hit=raycast(world,start,end)
          if(hit)return part-.5+.5*hit.distance/Math.max(.01,start.distanceTo(end))
          start=end
        }
        return 1
      }
      const room=lane(side)
      if(room<1&&lane(-side)>room+.025)side*=-1
    }
    this.side=side<0?-1:1
    this.axis.crossVectors(v,right).normalize().multiplyScalar(this.side)
    if(this.axis.lengthSq()<.9)this.angle=0
  }

  bank(v:Vector3,age:number,dt:number){
    const sweep=(t:number)=>{
      const u=Math.min(1,Math.max(0,t/ROLL_TIME))
      return u*u*(3-2*u)
    }
    const arc=this.angle*(sweep(age)-sweep(age-dt))
    if(arc)v.applyAxisAngle(this.axis,arc)
  }
}
