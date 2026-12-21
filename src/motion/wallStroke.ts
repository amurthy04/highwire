import {Vector3} from 'three'
import {sweep,roofAt} from './geometry'
import type {MotionWorld,Hit} from './types'

/** Extra metres from fully extending the leading shoulder at speed. */
export function shoulderReach(closing:number){
  const t=Math.min(1,Math.max(0,(closing-39)/13))
  return .085*t*t*(3-2*t)
}

/**
 * The palms reach the glass first. Give the elbows and loaded knee the
 * last fraction of a metre to absorb the normal velocity. The component
 * along the wall is untouched. The residual impulse is delivered by the
 * ordinary sweep at the actual surface, never by a predicted hit.
 */
export class WallStroke {
  private readonly end=new Vector3()
  private readonly normal=new Vector3()
  private index?:number
  private speed=0
  private reach=0
  private tail=0
  reset(){this.speed=0;this.index=undefined}
  get loading(){return this.speed>0}
  impact(hit:Hit,remaining:number){
    const same=this.index===hit.building.id&&this.normal.dot(hit.normal)>.998
    const speed=same?Math.max(remaining,this.speed):remaining
    this.reset()
    return speed
  }
  /** The collision sweep used a mean velocity. Restore the instantaneous
   * value before the next force and animation samples. */
  settle(v:Vector3) {
    if(this.speed)v.addScaledVector(this.normal,Math.max(0,-v.dot(this.normal)-this.tail))
  }
  absorb(world:MotionWorld,p:Vector3,v:Vector3,facing:Vector3,dt:number,skimming=false) {
    const h=Math.hypot(v.x,v.z)
    if(h<(this.loading?1:8)){this.reset();return}
    const look=Math.min(.24,(skimming?4.4:2.8)/h+dt)
    const end=this.end.copy(p).addScaledVector(v,look)
    const near=world.query((p.x+end.x)*.5,(p.z+end.z)*.5,.44+.5*h*look)
    const hit=sweep(near,p,end,.4,0,1.85)
    if(!hit||hit.normal.y!==0||!skimming&&hit.normal.dot(facing)>-.17||
       roofAt(hit.building,hit.point.x,hit.point.z,.401)<hit.point.y+1.78) {
      this.reset();return
    }
    const n=hit.normal,into=-v.dot(n)
    if(this.index!==hit.building.id||n.dot(this.normal)<.998)this.reset()
    // A glancing pass can load the side of the suit without the
    // deliberate two-hand plant that leads into a wall run.
    if(skimming&&into>.49*h||into<(this.speed?1:skimming?2.5:7)){this.reset();return}
    const remaining=into*look*hit.t
    if(!this.speed){
      // A sideways catch or a slow vertical descent uses a shorter reach.
      const align=Math.max(0,Math.min(1,-facing.dot(n)*1.17))
      // The leading finger pads meet a flat pane 1.05–1.10 m ahead
      // of the foot origin. The cylinder already covers its last 40 cm.
      const reach=skimming?.612:.439+align*(Math.min(.253,into*.009)+shoulderReach(into))
      if(remaining>=reach+dt*into)return
      this.index=hit.building.id
      this.speed=into
      this.reach=reach
      this.normal.copy(n)
    }
    const free=Math.max(0,remaining-this.reach)/into
    const t=dt-free
    if(t<=0){this.reset();return}
    // Integrate work against the wall over the remaining travel. Sample
    // the *mean* over this substep, including a partial first extension.
    const stop=skimming?.48:Math.min(2.8,Math.max(1.35,.062*this.speed))
    const brake=(this.speed*this.speed-stop*stop)/ (2*this.reach)
    const start=Math.sqrt(2*brake*Math.min(remaining,this.reach)+stop*stop)
    const yielding=Math.min(t,(start-stop)/brake)
    this.tail=Math.max(stop,start-brake*t)
    const stroke=yielding*(start-.5*brake*yielding)+(t-yielding)*stop
    const actual=(free*into+stroke)/dt
    v.addScaledVector(n,Math.max(0,into-actual))
  }
}
