import {Quaternion} from 'three'
import {q,smooth} from './pose'

/** A late cast can interrupt a forward dive while the legs are still
 * travelling overhead. Aiming the wrist does not immediately reverse
 * the angular momentum of the chest. */
export class DiveTurn {
  private readonly step=new Quaternion()
  private interval=0
  private duration=0

  record(frame:Quaternion,dt:number,entering:boolean){
    this.step.copy(frame)
    this.interval=entering?dt:0
  }

  begin(from:Quaternion,to:Quaternion,span:number,flight:number){
    this.duration=0
    if(!(this.interval>0&&this.interval<.14))return
    // Keep the tracking arc on a cross-body cast near a half turn.
    if(from.angleTo(to)>2.34)return
    this.step.invert().multiply(from)
    // Spend some of the strand's flight turning the torso after the
    // fingers are in place. Finish before the hook takes any weight.
    this.duration=Math.min(flight,span+.052)
  }

  get active(){return this.duration>0}

  orient(out:Quaternion,from:Quaternion,to:Quaternion,t:number){
    const u=Math.min(1,t/this.duration)
    out.slerpQuaternions(from,to,smooth(0,1,u))
    // A Hermite tangent starts at the displayed angular velocity and
    // fades to zero displacement and velocity as the chest catches up.
    const carry=t*(1-u)**2
    out.multiply(q().slerp(this.step,carry/this.interval))
  }
}
