import type {MotionState,MotionWorld} from '../motion'
import {sweep} from '../motion/geometry'

/**
 * The exit vector is available before the leg has finished pushing.
 * Steer along it immediately, then bring the lens around in one sweep.
 * Tracking the body's facing instead would follow the spin of the trick.
 */
export class WallTurn {
  private detected=false
  private start=0
  private sweep=0
  private duration=0
  private viewDuration=0
  private time=0
  viewOffset=0
  constructor(private world:MotionWorld) {}

  reset() {
    this.detected=false
    this.viewDuration=this.viewOffset=0
  }

  get turning(){return this.viewDuration>0}
  get guiding(){return this.turning&&this.time<this.duration}
  get aim(){return this.start+this.sweep}

  /** The two paths around a head-on kick are almost equal. Check the
   * shoulder room at mid-turn once, before committing to either arc. */
  private orbit(m:MotionState,yaw:number,angle:number) {
    const error=Math.PI-Math.abs(angle)
    if(error>.12)return angle
    // At normal incidence match the head turn instead of the sign of a
    // rounding error. A wall beside that shoulder can override the tie.
    const shoulder=m.wallKick?-m.wallKick.side:m.mode==='spring'&&(m.pointTarget?.id??0)%2!==0?-1:1
    let sign=error<.0001?shoulder:Math.sign(angle)
    // About half a second into the arc the fall from gravity nearly
    // cancels the chest height. Test both lateral viewing rays there.
    const centre=m.pos.clone().addScaledVector(m.wallExit!,.48)
    const near=this.world.query(centre.x,centre.z,4)
    const eye=centre.clone()
    const room=(side:number)=>{
      eye.x=centre.x-side*3.6*Math.cos(yaw)
      eye.z=centre.z-side*3.6*Math.sin(yaw)
      return sweep(near,centre,eye,.22)?.distance??3.6
    }
    const gap=room(sign)
    if(gap<2.8&&room(-sign)>gap+.48)sign=-sign
    return sign*angle<0?angle+sign*2*Math.PI:angle
  }

  /** Reserve room for the camera arm from mid-turn until just past the
   * reveal. Sweep back as well to catch a tight corner at the near end. */
  private openFlight(m:MotionState,t:number) {
    const push=m.wallExit!
    const a=m.pos.clone().addScaledVector(push,.43)
    const b=m.pos.clone().addScaledVector(push,t)
    b.y+=1.18-4.905*t*t
    const radius=4.2
    if(b.y<this.world.floor(b.x,b.z)+radius)return false
    const near=this.world.query((a.x+b.x)/2,(a.z+b.z)/2,.5*Math.hypot(a.x-b.x,a.z-b.z)+radius)
    return !sweep(near,a,b,radius)&&!sweep(near,b,a,radius)
  }

  update(dt:number,m:MotionState,yaw:number,follow:boolean,cancel:boolean) {
    const push=m.wallExit
    // Consume even a cancelled push so releasing the look stick cannot
    // start the same turn again while the foot is still extending.
    const launched=push&&!this.detected
    this.detected=!!push
    if(cancel||m.grounded||m.clinging||m.braced||m.mode==='wallrun'||m.mode==='charge'||m.mode==='zip'||m.mode==='plant'){
      this.viewDuration=this.viewOffset=0
      return yaw
    }
    if(launched){
      this.start=yaw
      const turn=Math.atan2(push.x,-push.z)-yaw
      const angle=Math.atan2(Math.sin(turn),Math.cos(turn))
      this.sweep=this.orbit(m,yaw,angle)
      const size=Math.abs(this.sweep)
      this.duration=.27+size/3.84
      this.viewDuration=this.duration
      // A running flip can use the whole spin to reveal a clear exit.
      // Leave the quicker turn in place for a near wall or a point launch.
      const slow=Math.min(this.duration+.22,.27+size/2.84)
      if(m.wallKick&&size>1.2&&this.openFlight(m,slow+.2))this.viewDuration=slow
      // Give an unsteered point launch a brief view of the push-off.
      // Even a hands-off coast must reveal the next obstacle.
      this.time=m.mode==='spring'?-.30:0
    }
    if(!this.turning)return yaw
    if(follow && this.time<0)this.time=0
    const guiding=this.guiding,previous=this.viewOffset
    this.time+=dt
    if(this.time<=0)return yaw
    // Keep the original stick handoff. Brake the lens early enough to
    // leave room for another steering input during the last part of the turn.
    const course=arc(this.sweep,this.time,this.duration)
    this.viewOffset=this.viewDuration>this.duration?
      arc(this.sweep,this.time,this.viewDuration,.2,.4)-course:0
    if(this.time>=this.viewDuration)this.viewDuration=0
    return guiding?this.start+course:yaw-previous
  }
}

/** Distance turned under a linear ramp, cruise and brake. */
function arc(angle:number,t:number,d:number,ramp=Math.min(.215,d*.33),brake=ramp) {
  if(t>=d)return angle
  const span=d-.5*(ramp+brake)
  const progress=t<ramp?t*t/(2*ramp):t>d-brake?span-(d-t)*(d-t)/(2*brake):t-.5*ramp
  return angle*progress/span
}
