import { Vector3 } from 'three'
import type { Group } from 'three'
import type { HeroState } from './approach'
import {facades,type Facade} from '../motion/facades'
import {liftOff} from '../motion/pullStreet'
import {streetGap,trafficLevel} from '../motion/street'
import {inverse,rotated,smooth,v} from './pose'
import type {SkinPalette} from './skinning'

/** Resolve the outer skin after blending, in the pose that will actually
 * be drawn. A wrist can sweep into the glass even when both source poses
 * fit. A setback has a finite height, so an arm above a lip stays free. */
export class SuitClearance {
  private walls:Facade[]=[]
  private next:Facade[]=[]
  private offset=new Vector3()
  private applied=new Vector3()
  private depths=new Float32Array(4)

  // The last rendered base includes contact already. Blending from it
  // and then applying contact again would kick the body away twice.
  unconstrained(from:Vector3) {
    return from.sub(this.applied)
  }

  fit(s:HeroState,heading:number,dt:number,snap:boolean,frame:Group,center:Vector3,skin:SkinPalette){
    this.applied.set(0,0,0)
    const world=s.world
    const offset=this.offset
    if(!world||s.mode==='perch'||s.onSurface||s.mode==='plant'){
      offset.set(0,0,0)
      return
    }
    // Keep only the brief settling tail. Track it in world coordinates
    // so it cannot swing round to the far side as the actor turns.
    if(snap)offset.set(0,0,0)
    // Budget an incoming correction from the last visible position.
    // Counting the settling motion against it each frame left too little
    // travel for the glove until it was already through the wall.
    const flying=s.mode==='fall'||s.mode==='swing'
    const before=flying?v().copy(offset):offset
    const left=offset.length()
    if(left>0)offset.multiplyScalar(Math.max(0,1-5.3*dt/left,Math.exp(-dt*24)-.003/left))
    const speed=Math.hypot(s.vel.x,s.vel.z)
    const anticipate=(!s.grounded&&!s.clinging&&speed>2)?Math.min(.078,1.24/speed):0
    const walls=this.walls,count=facades(world,s.pos,walls,1.18+anticipate*speed)
    const landing=s.grounded&&s.mode==='land'&&(s.age<.27||!!s.rollout||s.impact>=13)
    const hop=s.mode==='zip'&&s.age<.061?s.pointHop:0
    const stride=s.mode==='run'||s.mode==='idle'||s.mode==='zip'&&s.age<.16&&!!s.pointHop
    const curb=stride&&world.obstacles&&s.pos.y<trafficLevel(world,s.pos.x,s.pos.z)+3.4?
      world.obstacles(s.pos.x,s.pos.z,1.04):undefined
    if(!count&&!landing&&!hop&&!curb?.length&&offset.lengthSq()===0)return
    const cs=Math.cos(heading),sn=Math.sin(heading)
    const inv=inverse(frame.quaternion)
    const up=rotated(v(0,1,0),inv)
    const base=frame.position
    let originY=base.y-center.dot(up)
    if(landing){
      const floor=originY+skin.supportAlong(up)
      const seat=s.rollout?-.052-.023*smooth(.062,.019,s.age):s.skid?-.038:0
      const correction=Math.max(seat,Math.min(.26,.001-floor))*(s.rollout||s.impact>=13?1:smooth(.265,.182,s.age))
      base.y+=correction
      originY+=correction
    }
    if(hop){
      // During the first knee bend the blended boot follows an arc.
      // Keep its lowest point on the takeoff plane until the toe rolls up.
      const gap=originY+skin.supportAlong(up)+liftOff(hop,s.age)
      const correction=Math.max(-.028,Math.min(.028,.0007-gap))*smooth(.061,.033,s.age)
      base.y+=correction
      originY+=correction
    }
    // At the end of a running stop the forearm can still be on its
    // forward stroke as the jump begins. Only correct actual intrusions
    // near a bumper. Leave an actor on the roof or vaulting a prop alone.
    if(curb)for(const o of curb){
      const top=o.height-s.pos.y,bottom=o.base-s.pos.y
      if(o.kind!=='vehicle'||top<=.045||bottom>1.86)continue
      const n=v(),gap=streetGap(o,s.pos.x,s.pos.z,n)
      if(gap<.28||gap>1.04)continue
      const facing=v(n.x*cs+n.z*sn,0,n.z*cs-n.x*sn)
      const axis=rotated(facing,inv)
      const shell=skin.supportAlong(axis,up,bottom-originY-.01,top-originY+.01)
      const depth=gap+base.dot(facing)+shell-center.dot(axis)+offset.dot(n)
      if(depth<0)offset.addScaledVector(n,Math.min(.31,.004-depth))
    }
    const wallRun=s.mode==='wallrun'||s.mode==='vault'
    for(let i=0;i<count;i++){
      const {top,bottom,gap,normal:n}=walls[i]
      const rim=wallRun&&(s.mantleGap??3)<=2.05&&n.dot(s.wallNormal)>.92&&Math.abs((s.mantleOut??.4)-gap)<.075
      if(s.grounded&&top<=.035||rim&&top<=0){
        this.depths[i]=-Infinity
        continue
      }
      const facing=v(n.x*cs+n.z*sn,0,n.z*cs-n.x*sn)
      const axis=rotated(facing,inv)
      let shell=rim?Infinity:skin.supportAlong(axis,up,bottom-originY-.01,top-originY+.01)
      const trim=gap<1.29&&top>0?world.relief?.(s.pos,n,gap):undefined
      const brush=trim&&s.mode==='swing'?smooth(11,33,Math.abs(s.vel.x*n.z-s.vel.z*n.x)):0
      if(trim){
        const tangent=v(facing.z,0,-facing.x)
        const across=rotated(tangent,inv)
        const originX=base.dot(tangent)-center.dot(across)
        const pad=s.mode==='swing'?.016*smooth(5,16,speed):0
        const plane=shell
        shell=Math.min(shell,skin.supportOnRelief(axis,up,across,originX,originY,trim,rim?top-.008:Infinity,pad))
        // At 35 m/s the hips travel the width of a window jamb in a
        // frame. Carry some clearance past the highest nearby molding
        // so the rider doesn't pump sideways in the gaps between fins.
        if(brush&&Number.isFinite(plane)){
          const room=smooth(1.18,.62,gap)
          shell-=Math.max(0,shell-plane+trim.maximum+pad)*.72*brush*room
        }
      }
      const depth=gap+base.dot(facing)+shell-center.dot(axis)
      // Do not disturb authored wall contacts or squeeze the player
      // outward merely because the collision cylinder is close.
      const approach=-s.vel.dot(n)
      let reach=depth<-.001?.003-depth:-Infinity
      // At sprint pace the last step can be shorter than the time the
      // boot needs to turn. Let the hips travel the final few centimetres
      // into the loaded toe. Ease the weight off as soon as it peels up.
      const k=s.wallKick
      if(k&&k.age<k.load+k.drive&&n.dot(k.normal)>.995){
        const weight=smooth(0,k.load,k.age)*smooth(.67*k.drive,.14*k.drive,k.age-k.load)
        const goal=Math.max(-.055*weight,.0006-depth)
        const shift=goal-offset.dot(n)
        if(shift<0)offset.addScaledVector(n,Math.max(-dt*3.2,shift))
        reach=Math.max(reach,goal)
      }
      // The brace already reaches for this plane and absorbs the closing
      // speed. A second predicted offset would pull the palms off it.
      const catching=s.braced&&n.dot(s.wallNormal)>.985
      if(!catching&&approach>2&&anticipate&&top>.3&&bottom<1.7){
        // Start taking in the limbs as the available room closes. The
        // radius limits the prediction when the player hits the wall.
        const travel=Math.min(Math.max(0,gap-.4),approach*anticipate)
        const peak=.003-depth+travel
        if(peak>0){
          const precatch=peak*(flying?.87:.78)*smooth(anticipate+.025+.044*brush,.002,travel/approach)
          reach=Math.max(reach,Math.min(precatch,before.dot(n)+dt*(6.9-3.6*brush)))
        }
      }
      this.depths[i]=reach
    }
    // At a corner the nearest normal can turn by a right angle in two
    // frames. Catch the approach of the second face while the free wrist
    // or trailing boot is still passing the first.
    if(anticipate&&speed>6&&count&&walls[0].gap<(flying?2.35:1.1)){
      const next=this.next
      // Project far enough to see the other side of an exposed corner.
      // The cylinder still stops at 40 cm even if that sample goes closer.
      const travel=flying?Math.min(.052*speed,2.2,Math.max(.755,walls[0].gap-.15)):Math.min(.021*speed,.58)
      const ahead=v().copy(s.pos).addScaledVector(s.vel,travel/speed)
      const total=facades(world,ahead,next,.945)
      for(let i=0;i<total;i++){
        const {top,bottom,gap,normal:n}=next[i]
        if(gap<(flying?.2:.328)||top<.3||bottom>1.63||flying&&n.dot(s.vel)>0)continue
        let corner=false
        for(let j=0;j<count;j++)if(walls[j].id===next[i].id&&n.dot(walls[j].normal)<.97)corner=true
        if(!corner)continue
        const facing=v(n.x*cs+n.z*sn,0,n.z*cs-n.x*sn)
        const axis=rotated(facing,inv)
        const shell=skin.supportAlong(axis,up,bottom-originY,top-originY)
        const depth=(flying?Math.max(.4,gap):gap)+base.dot(facing)+shell-center.dot(axis)
        const target=Math.min(-depth*(flying?.97:.69),before.dot(n)+(flying?8.3:6)*dt)
        const press=target-offset.dot(n)
        if(depth<-.023&&press>0)offset.addScaledVector(n,press)
      }
    }
    for(let pass=0;pass<(count>1?2:1);pass++)for(let i=0;i<count;i++){
      const n=walls[i].normal
      const intrusion=this.depths[i]-offset.dot(n)
      if(intrusion>0)offset.addScaledVector(n,intrusion)
    }
    offset.clampLength(0,.616)
    this.applied.set(offset.x*cs+offset.z*sn,0,offset.z*cs-offset.x*sn)
    base.add(this.applied)
  }
}
