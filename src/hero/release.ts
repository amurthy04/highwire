import {Quaternion,Vector3,type Group} from 'three'
import type {Pose} from './pose'

/** A blend from a frozen pose loses the whole body's angular velocity
 * the moment the wrist opens. Continue the *displayed* swing tangents
 * through the first part of the release. This is local to the skeleton.
 * The centre of the arc and the actual line still belong to physics. */
class Turn {
  private readonly prior=new Quaternion()
  private readonly delta=new Quaternion()
  private readonly rotation=new Quaternion()
  private scale=0
  constructor(private readonly displayed:Quaternion){}
  save(dt:number){
    if(dt>0){
      this.delta.copy(this.prior).invert().multiply(this.displayed)
      // A cast caught mid-turn can be at the rig's angular speed limit.
      // Only carry a bounded amount through the next change of support.
      const angle=2*Math.acos(Math.min(1,Math.abs(this.delta.w)))
      this.scale=1/Math.max(dt,angle/12.6)
    }
    else this.scale=0
    this.prior.copy(this.displayed)
  }
  continue(target:Quaternion,t:number){
    target.multiply(this.rotation.identity().slerp(this.delta,t*this.scale))
  }
}

export class ReleaseMotion {
  private readonly joints=new Map<Quaternion,Turn>()
  private readonly axis:Turn
  private readonly prior=new Vector3()
  private readonly velocity=new Vector3()
  private recording=false
  private active=false
  private carry=0
  constructor(pose:Pose,private readonly frame:Group){
    for(const [id,j] of pose.joints)if(!id.startsWith('finger'))this.joints.set(j.node.quaternion,new Turn(j.node.quaternion))
    this.axis=new Turn(frame.quaternion)
  }
  change(swing:boolean,release:boolean,snap:boolean){
    this.active=this.recording&&release&&!snap
    this.recording=swing&&this.recording&&!snap
  }
  private readonly adjust=(joint:Quaternion,target:Quaternion)=>this.joints.get(joint)?.continue(target,this.carry)
  advance(t:number,duration:number){
    if(!this.active)return
    const u=Math.min(1,t/Math.min(.205,duration))
    // Hermite tangent. Unit velocity at t=0 and zero offset and rate at
    // the handoff, even if the following fall lasts several seconds.
    this.carry=t*(1-u)**2
    if(u>=1){this.active=false;return}
    // Add the tangent to the target *before* the joint speed limiter.
    // A correction made after the limiter would accumulate at high Hz.
    return this.adjust
  }
  orient(target:Quaternion){
    if(this.active)this.axis.continue(target,this.carry)
  }
  finish(dt:number,swing:boolean){
    const base=this.frame.position
    if(swing){
      if(dt<=0)return
      if(this.recording)this.velocity.subVectors(base,this.prior).multiplyScalar(1/dt).clampLength(0,1.96)
      else this.velocity.set(0,0,0)
      this.prior.copy(base)
      this.axis.save(this.recording?dt:0)
      for(const joint of this.joints.values())joint.save(this.recording?dt:0)
      this.recording=true
    }else if(this.active){
      base.addScaledVector(this.velocity,this.carry)
    }
  }
}
