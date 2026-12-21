import {clamp, mix, random, smooth, TAU} from './math'
import type {WalkerPose} from './peopleMesh'

/** Travel in metres for one complete cycle, i.e. two steps. Cadence varies
 * across the crowd without introducing a discontinuity at a jog. */
export function strideLength(p:Pick<WalkerPose,'height'|'id'|'speed'>,velocity=p.speed) {
  const speed=velocity/p.height
  const travel=.92+.44*smooth(.14,1.72,speed)+.81*smooth(1.71,3.9,speed)
  return p.height*travel*(.943+.105*random(p.id+248))
}

// Seat boards finish 489 mm above the fixture origin. Allow for the
// difference between each rig's hip pivot and its clothed sitting surface.
const seatedOffset=[.877,.842,.871,.843]
export function seatedDrop(p:Pick<WalkerPose,'height'|'model'|'seated'>) {
  return p.seated?.489-p.height*seatedOffset[p.model]:0
}

export class Foot {
  z=0
  rise=0
  pitch=0
  knee=0
  hip=0
  turn=0
  /** Signed distance and height of the ankle in the moving hip frame. During
   * stance the point touching the ground travels backwards at walking speed.
   * The pivot rolls from heel to toe, then follows a continuous swing arc. */
  sample(q:number,run:number,amplitude:number,length:number,ankle:number) {
    const support=.589-.218*run
    const strike=.259-.085*run
    const liftOff=support-strike
    const heel=.18-.11*run, toe=.55+.26*run
    let z:number,pitch:number,contact:number,clearance=0
    if(q<support) {
      const f=q/support
      z=length*(q-strike)
      pitch=heel*(1-smooth(0,.23,f))-toe*smooth(.68,1,f)
      contact=pitch>=0?.064:-.162
    } else {
      const u=(q-support)/(1-support)
      const trail=u*(1-u)*(1-2*u)
      z=length*(mix(liftOff,-strike,smooth(0,1,u))+trail*(1-support)*.84)
      pitch=mix(-toe,heel,smooth(.12,.97,u))-(.17+.22*run)*Math.sin(Math.PI*u)
      contact=mix(-.162,.064,smooth(.32,.75,u))
      const lift=Math.sin(Math.PI*u)
      clearance=lift*lift*(.073+.132*run)*(1.18-.52*u)
    }
    this.pitch=pitch*amplitude
    this.turn=0
    const cosine=Math.cos(this.pitch),sine=Math.sin(this.pitch)
    this.rise=clearance*amplitude+Math.max(0,ankle*(cosine-1)+contact*sine)
    this.z=z*amplitude+ankle*sine+contact*(1-cosine)
  }
  /** One planted heel and one short placement step while turning in place.
   * On the ground the foot counter-rotates at the speed of the pelvis. */
  pivot(phase:number,strength:number,hip:number) {
    const swing=smooth(.51,1,phase)
    const lift=Math.sin(Math.PI*swing)**2
    this.turn=strength*1.87*(.253-phase+swing)
    this.z-=hip*Math.sin(this.turn)
    this.rise+=Math.abs(strength)*.046*lift
    this.pitch-=Math.abs(strength)*.133*lift
  }

  /** Lower the pelvis only as far as needed to keep each leg in reach. */
  maxDrop(length:number,offset:number) {
    return Math.sqrt(Math.max(0,length*length-this.z*this.z))-length+this.rise-offset-.002
  }
  solve(upper:number,lower:number,drop:number) {
    const down=upper+lower+drop-this.rise
    const c=(down*down+this.z*this.z-upper*upper-lower*lower)/(2*upper*lower)
    this.knee=-Math.acos(clamp(c,-.99999,1))
    this.hip=Math.atan2(-this.z,down)-Math.atan2(lower*Math.sin(this.knee),upper+lower*Math.cos(this.knee))
  }
}

/** Shared scratch solver. No per-person allocations while walking. */
export class WalkerGait {
  readonly right=new Foot()
  readonly left=new Foot()
  yaw=0
  roll=0
  drop=0
  sway=0
  walking=0
  run=0
  sample(p:WalkerPose,h:Float32Array,weight=0,speed=p.speed,turn=0,placement=0) {
    if(p.seated) {
      this.walking=this.run=this.roll=this.yaw=0
      this.sway=.004*weight
      this.drop=seatedDrop(p)/p.height
      // Leave one ankle farther forward. Both soles stay flat on the real
      // paving, even for people at opposite ends of the height range.
      const lead=(random(p.id+671)-.5)*.163
      const reach=.435+.043*random(p.id+518)
      this.right.sample(0,0,0,0,h[19])
      this.left.sample(0,0,0,0,h[28])
      this.right.z=-reach+lead
      this.left.z=-reach-lead
      this.right.solve(h[13]-h[16],h[16]-h[19],this.drop)
      this.left.solve(h[22]-h[25],h[25]-h[28],this.drop)
      return
    }
    const walking=this.walking=smooth(.012,.87,speed/p.height)
    const run=this.run=smooth(1.77,3.42,speed/p.height)
    const length=strideLength(p,speed)/p.width
    const phase=p.stride*TAU
    this.right.sample(p.stride,run,walking,length,h[19])
    this.left.sample((p.stride+.5)%1,run,walking,length,h[28])
    const lead=Math.cos(phase-.15)
    // Plant a relaxed stagger when standing. Move the pelvis over the
    // supporting leg, retaining the same heel positions as weight shifts.
    const rest=1-walking
    if(Math.abs(turn)*rest>.001){
      this.right.pivot(placement,turn*rest,h[12])
      this.left.pivot((placement+.5)%1,turn*rest,h[21])
    }
    const stagger=rest*(random(p.id+189)-.5)*.142
    this.yaw=(.093+.028*run)*walking*lead-stagger*.47
    this.roll=-.021*Math.sin(phase)*walking+.023*rest*weight
    this.sway=.024*Math.sin(phase-.19)*walking*(1-.56*run)+.037*rest*weight
    this.right.z+=stagger
    this.left.z-=stagger
    const rightH=this.roll*h[12],leftH=this.roll*h[21]
    // Counter the motion of each hip about the pelvis, particularly visible
    // while the heel is planted during a close camera pass.
    this.right.z+=this.yaw*h[12]
    this.left.z+=this.yaw*h[21]
    const low=-.014-.043*lead*lead
    const high=.027-.10*Math.cos(phase-1.01)**2
    const crouch=p.gesture==='flinch'?.108*p.intensity:0
    this.drop=Math.min(mix(low,high,run)*walking-.005*rest,
      this.right.maxDrop(h[13]-h[19],rightH),
      this.left.maxDrop(h[22]-h[28],leftH))-crouch
    this.right.solve(h[13]-h[16],h[16]-h[19],this.drop+rightH)
    this.left.solve(h[22]-h[25],h[25]-h[28],this.drop+leftH)
  }
}
