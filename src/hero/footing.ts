import type {HeroState} from './approach'
import type {MotionWorld} from '../motion/types'
import {mix,smooth} from './pose'

/** The physics origin follows the kerb exactly. A runner's centre of mass
 * moves on a wider arc while the soles pick up two different surfaces.
 * All Y values used by the pose are relative to the physical foot origin. */
export class Footing {
  private world?:MotionWorld
  private x=0
  private y=0
  private z=0
  private cs=1
  private sn=0
  private settled=0
  lift=0
  update(s:HeroState,yaw:number,dt:number,snap:boolean){
    const {pos,world}=s
    const active=world&&s.grounded&&(s.mode==='run'||s.mode==='idle')&&!s.onSurface&&
      Math.abs(pos.y-world.floor(pos.x,pos.z))<.013
    if(!active){this.world=undefined;this.lift=0;return}
    const fresh=!this.world||snap||Math.abs(pos.y-this.y)>.32
    this.world=world
    this.x=pos.x;this.z=pos.z;this.y=pos.y
    this.cs=Math.cos(yaw);this.sn=Math.sin(yaw)
    const speed=Math.hypot(s.vel.x,s.vel.z)
    const moving=smooth(.45,3.2,speed)
    const reach=.148+Math.min(.414,.049*speed)
    // Lead the contact by a fraction of a step. At rest keep the pelvis
    // over the lower boot so both knees have room to articulate.
    const a=this.height(-.158,-reach),b=this.height(.158,reach)
    const c=this.height(.142,-reach),d=this.height(-.142,reach)
    const mean=.32*(a+c)+.18*(b+d)
    const target=pos.y+mix(Math.min(a,b)+.105*Math.abs(a-b),mean-.115*(Math.max(a,b,c,d)-Math.min(a,b,c,d)),moving)
    const delta=(target-this.settled)*(1-Math.exp(-dt*(19+6*moving)))
    const step=dt*(.78+1.26*moving)
    this.settled=fresh?target:this.settled+Math.max(-step,Math.min(step,delta))
    this.lift=Math.max(-.24,Math.min(.24,this.settled-pos.y))
    return this
  }
  private height(x:number,z:number) {
    const y=this.world!.floor(this.x+this.cs*x-this.sn*z,this.z+this.sn*x+this.cs*z)-this.y
    return Math.abs(y)>.28?0:y
  }
  /** Probe the loaded portion of the sole. As the boot leaves the ground
   * its trajectory follows the body and clears the next riser in advance. */
  sole(x:number,z:number,yaw:number,heel:number,lift:number){
    const dx=Math.sin(yaw),dz=-Math.cos(yaw)
    const toe=this.height(x+dx*.151,z+dz*.151)
    const back=this.height(x-dx*.041,z-dz*.041)
    const under=Math.max(toe-Math.max(0,-heel*.192),back-Math.max(0,heel*.173))
    const lead=lift>.003?Math.max(0,this.height(x+dx*.264,z+dz*.264)-under):0
    const clear=smooth(.008,.063,lift)
    return mix(under+lead*clear,this.lift,smooth(.079,.191,lift))
  }
}
