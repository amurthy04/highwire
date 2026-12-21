import {Vector3} from 'three'
import {raycast,sweep} from '../motion/geometry'
import type {MotionWorld} from '../motion/types'
import type {HeroState} from './approach'
import {q,rotated,saturate,smooth,sub,v,type Pose,type Side} from './pose'

const look=.186,step=.04

function support(world:MotionWorld,pos:Vector3,vel:Vector3,n:Vector3,seconds:number){
  const next=v().copy(pos).addScaledVector(vel,seconds)
  next.y+=.76
  return raycast(world,next,v().copy(next).addScaledVector(n,-.67))
}

/** A fast pass across the last few centimetres of a facade leaves no
 * surface for a running step. Keep the flight and fold the near arm. */
export class Graze {
  private readonly normal=new Vector3()
  private side:Side=1
  private weight=0
  private closing=0
  private angle?:number

  advance(s:HeroState,heading:number,dt:number,reset:boolean):HeroState {
    const {world,vel,pos}=s
    const wall=s.mode==='wallrun'
    const free=s.mode==='fall'
    if(reset||!world||!free&&!wall||s.braced||s.clinging||s.wallKick||s.takeoff||s.grounded){
      this.weight=0
      return s
    }
    let target=0
    if(!this.weight)this.angle=undefined
    const speed=Math.hypot(vel.x,vel.z)
    if(free&&speed>14){
      const end=v().copy(pos).addScaledVector(vel,look)
      const near=world.query((pos.x+end.x)/2,(pos.z+end.z)/2,.41+look*speed/2)
      const hit=sweep(near,pos,end,.4,0,1.85)
      if(hit&&hit.normal.y===0){
        const n=hit.normal,closing=-n.dot(vel)
        const across=n.x*Math.cos(heading)+n.z*Math.sin(heading)
        const side=across>0?-1:1
        const same=!this.weight||this.normal.dot(n)>.96&&side===this.side
        if(same&&closing>0&&closing<.62*speed&&Math.abs(across)>.65&&hit.building.height-hit.point.y>1.9){
          const tangent=v().copy(vel).addScaledVector(n,closing)
          // Keep the regular brace if the chest's path meets the face.
          if(!support(world,hit.point,tangent,n,Math.min(step,.4/closing))){
            this.normal.copy(n)
            this.side=side
            this.closing=closing
            target=saturate((look-look*hit.t)/.143)
          }
        }
      }
    }
    // A real climb, grip or kick always takes over. Bridge only the
    // collision solver's short wait for the next wall sample.
    // A probe taken just before the edge can leave the controller on
    // the wall for a second interval, with no glass under the feet.
    const touch=wall&&this.weight>0&&s.age<.09&&this.normal.dot(s.wallNormal)>.91&&
      !support(world,pos,vel,s.wallNormal,Math.max(0,step-s.age))
    if(wall&&!touch){this.weight=0;return s}
    if(touch)target=1
    this.weight+=Math.max(-dt/.18,Math.min(dt/.143,target-this.weight))
    if(!touch)return s
    // The collision redirects the hips immediately. Let the torso
    // and trailing feet absorb that turn over the contact interval.
    const drift=this.closing*smooth(step,0,s.age+.5*dt)
    const flow=v().copy(vel).addScaledVector(this.normal,-drift)
    return Object.create(s,{mode:{value:'fall'},vel:{value:flow}})
  }

  pose(p:Pose,heading:number,dt:number){
    if(!this.weight)return
    const u=smooth(0,1,this.weight),cs=Math.cos(heading),sn=Math.sin(heading)
    const n=this.normal,out=v(n.x*cs+n.z*sn,0,n.z*cs-n.x*sn)
    const axis=v(out.z,0,-out.x)
    p.base.addScaledVector(out,.134*u)
    p.orientation.premultiply(q().setFromAxisAngle(axis,.34*u))
    // Banking away can sweep a trailing boot back into the corner.
    const leg=p.legs.get(this.side)!,local=p.local(out)
    const span=-Math.min(leg.lower.position.dot(local),leg.end.position.dot(local))
    const fold=q().setFromAxisAngle(p.local(axis),-.224*u*smooth(.26,.47,span))
    leg.upper.aim(fold.multiply(leg.upper.rotation))
    const arm=p.arms.get(this.side)!
    const dir=rotated(sub(arm.end.position,arm.upper.position),p.orientation).normalize()
    const inward=-out.dot(dir)
    // Follow the existing arc along the wall. A hand pointing straight
    // at the pane has no stable projected direction, so cap the turn.
    const a=Math.atan2(dir.dot(axis),dir.y+.31)
    const error=a-(this.angle??a)
    this.angle=(this.angle??a)+Math.max(-dt*5,Math.min(dt*5,Math.atan2(Math.sin(error),Math.cos(error))))
    if(inward<=.22)return
    const toward=axis.multiplyScalar(Math.sin(this.angle)).setY(Math.cos(this.angle))
      .multiplyScalar(.9755).addScaledVector(out,-.22)
    const turn=q().setFromUnitVectors(p.local(dir),p.local(toward))
    arm.upper.aim(q().slerp(turn,u*smooth(.22,.47,inward)).multiply(arm.upper.rotation))
  }
}
