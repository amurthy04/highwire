import {Vector3} from 'three'
import type {MotionWorld,WallKick} from './types'
import type {TrickChoice} from './tricks'
import {sweep} from './geometry'
import {blockedPull} from './pullStreet'

const clip=(x:number,l:number,h:number)=>Math.min(h,Math.max(l,x))

/** Use the same directional inputs as an air trick. A running wall flip
 * rotates away from the wall. A lateral press changes the support foot
 * and sends the player across the facade instead of into the glass. */
export function wallChoice(want:TrickChoice):TrickChoice {
  const {axis,spin,form}=want
  const side=spin===1?'Right':'Left'
  if(form==='twist')return {axis:'back',spin,form,label:side+' wall corkscrew',duration:.824}
  if(axis==='left'||axis==='right')return {axis,spin,form:'star',label:side+' wall aerial',duration:.747}
  const open=form==='layout'
  return {axis:'back',spin:0,form:open?'layout':'tuck',label:open?'Wall layout':'Wall backflip',duration:open?.782:.687}
}

/** Find a shoe-sized patch at the apex of the loaded step. Contact is
 * verified again just before leaving it in case geometry streamed in.
 * Do not grant a push from a corner, a thin rail or an absent storey. */
export function supportsKick(world:MotionWorld,k:WallKick){
  const {origin,normal:n,side}=k
  const near=world.query(origin.x,origin.z,1.12)
  const a=new Vector3(),b=new Vector3()
  for(const dx of [side*.21-.1,side*.21+.1]) for(const h of [.32,.675]){
    a.set(origin.x+dx*n.z,origin.y+h,origin.z-dx*n.x)
    const hit=sweep(near,a,b.copy(a).addScaledVector(n,-.59))
    if(!hit||hit.normal.dot(n)<.995||Math.abs(.59*hit.t-.4)>.046)return false
  }
  return true
}

/** Plan the short supporting stride, leg extension, and ballistic exit.
 * Both the running component along the wall and the incoming climb are
 * retained. Tight alleys reduce the outgoing normal component first. */
export function planWallKick(world:MotionWorld,foot:Vector3,n:Vector3,v:Vector3,
                              compression:number,want:TrickChoice):WallKick|undefined {
  if(v.y< -21||Math.abs(v.dot(n))>.6||Math.abs(n.lengthSq()-1)>.001||Math.abs(n.y)>.001)return
  const choice=wallChoice(want)
  const incoming=v.clone().addScaledVector(n,-v.dot(n))
  const travel=incoming.length()
  // Keep the boot within reach as the hips pass it at sprint speed.
  const load=clip(.474/Math.max(1,travel),.019,.104)
  const drive=clip(1.05/Math.max(1,travel),.044,.096)
  const origin=foot.clone().addScaledVector(incoming,load)
  const along=n.z*v.x-n.x*v.z,dir=choice.spin
  const side:1|-1=dir!==0?dir===1?-1:1:along>=0?-1:1
  const k:WallKick={age:0,load,drive,normal:n.clone(),origin,incoming,exit:new Vector3(),side,choice}
  if(!supportsKick(world,k))return
  const speed=clip(compression,0,48)
  const up=clip(Math.max(v.y+3.9,13.7+.188*speed),12.7,55)
  const cross=dir?dir*Math.max(10.6,.94*Math.max(0,along*dir)+5.2):.94*along
  const normal=(dir?10.3:15.1)+.356*speed
  const horizon=choice.duration+.105
  const near=world.query(foot.x,foot.z,Math.hypot(normal,cross)*(horizon+drive)+2.5)
  if(sweep(near,foot,origin,.393,0,2.07)||blockedPull(world,foot,origin))return
  const a=new Vector3(),b=new Vector3(),toe=new Vector3()
  // Integrated smoothstep has a mean of one half over the extension.
  // Use multiple chords, so a low lintel above the arc cannot be missed.
  for(const gain of [1,.76,.54,.36,.21]){
    const out=normal*gain
    k.exit.set(n.x*out+n.z*cross,up,n.z*out-n.x*cross)
    toe.copy(origin).addScaledVector(incoming,.5*drive).addScaledVector(k.exit,.5*drive)
    if(sweep(near,origin,toe,.393,0,2.04)||blockedPull(world,origin,toe)||
       toe.y<world.floor(toe.x,toe.z)-.001)continue
    a.copy(toe)
    let clear=true
    for(let i=1;i<=7;i++){
      const t=horizon*i/7
      b.copy(toe).addScaledVector(k.exit,t)
      b.y-=4.905*t*t
      if(sweep(near,a,b,i===1?.408:.765,.008,2.138)||blockedPull(world,a,b)||
          b.y<world.floor(b.x,b.z)+.48){clear=false;break}
      a.copy(b)
    }
    if(clear)return k
  }
}
