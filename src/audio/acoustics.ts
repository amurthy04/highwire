import { Vector3 } from 'three'
import { raycast, sweep, touches } from '../motion/geometry'
import type { Hit, MotionBuilding, MotionWorld } from '../motion/types'
import type { WallMaterial } from '../geo/types'

// Horizontal first reflections from nearby facades. Reuse the same broad-phase
// query at every angle and the same colliders as cables, including courtyards,
// overhead spans, roof heights and holes. Update at 8–14 Hz, not per voice.
const reach=42
export const soundSpeed=343
/** At emission the listener may already have moved during a delayed trigger.
 * Solve |source - (listener + velocity * t)| = c*t for positive arrival time.
 * The finite horizon drops unphysical tails from long-distance teleports. */
export function travelTime(ear:Vector3,source:Vector3,velocity:Vector3,delay=0) {
  const x=source.x-ear.x-velocity.x*delay
  const y=source.y-ear.y-velocity.y*delay
  const z=source.z-ear.z-velocity.z*delay
  const rr=x*x+y*y+z*z
  if(rr<1e-8)return 0
  const rv=x*velocity.x+y*velocity.y+z*velocity.z
  const n=Math.max(1,soundSpeed**2-velocity.lengthSq())
  return Math.min(.75,rr/(Math.sqrt(rv*rv+n*rr)+rv))
}

// Broadband reflectivity and cutoff, followed by the level and cutoff of
// sound leaking around a blocked path. Approximate material families only.
const properties:Record<WallMaterial,readonly [number,number,number,number]>={
  glass:[.98,14900,.34,2500], stone:[.93,10900,.24,1180],
  metal:[.99,16200,.29,2080], concrete:[.94,10000,.25,1240],
  brick:[.83,7800,.26,1490], wood:[.64,4700,.38,1800],
}
function material(b:MotionBuilding) {
  return (b as MotionBuilding & {material?:WallMaterial}).material
}
function response(hit:Hit) {
  return properties[material(hit.building)??'concrete']??properties.concrete
}

/** Resolve only at impact. A wrapped cable still ends at its original
 * building. A kick, in contrast, has a shoe print but no building ID. */
export function contactTone(world:MotionWorld|undefined,at:Vector3,id?:number,fixture=false) {
  let surface:WallMaterial|undefined=fixture?'metal':undefined
  if(world&&!surface){
    for(const b of world.query(at.x,at.z,.36)){
      if(id!==undefined?b.id!==id:
        b.base>at.y+.12||b.height<at.y-.12||!touches(b,at.x,at.z,.06))continue
      surface=b.pointKind?'metal':material(b)
      break
    }
  }
  const cutoff=properties[surface??'concrete']?.[1]??10000
  return {cutoff,rate:Math.pow(cutoff/10000,.225)}
}
export function obstruction(world:MotionWorld,ear:Vector3,source:Vector3) {
  const d=ear.distanceTo(source)
  // A latch against its own facade is audible. Very distant / post-travel
  // emitters are attenuated already and must not request a cross-state sweep.
  if(d<1 || d>155)return null
  const hit=raycast(world,ear,source)
  return hit&&hit.distance<d-.34 ? response(hit) : null
}
export const blocked=(world:MotionWorld,ear:Vector3,source:Vector3)=>!!obstruction(world,ear,source)

interface Wall {
  distance:number
  strength:number
  pan:number
  cutoff?:number
}
class Surface implements Wall {
  distance=reach
  strength=0
  pan=0
  cutoff=0
  reflectivity=0
  readonly normal=new Vector3()
  readonly point=new Vector3()
  reset(){this.distance=reach;this.pan=this.strength=0}
  consider(hit:Hit,pan:number,incidence:number) {
    const distance=Math.max(.7,hit.distance*incidence)
    const [reflectivity,cutoff]=response(hit)
    const gain=reflectivity*incidence**3/(1+distance/13)
    if(gain<=this.strength)return
    this.point.copy(hit.point)
    this.normal.copy(hit.normal)
    this.distance=distance
    this.strength=gain
    this.reflectivity=reflectivity
    this.cutoff=cutoff
    this.pan=.86*pan
  }
}
export class AcousticField {
  readonly left=new Surface()
  readonly right=new Surface()
  readonly ceiling=new Surface()
  readonly surfaces=[this.left,this.right,this.ceiling]
  private buildings:readonly MotionBuilding[]=[]
  private readonly to=new Vector3()
  private readonly reflection=new Vector3()
  private readonly sampled=new Vector3(Infinity,0,0)
  private next=-1
  private priorWorld?:MotionWorld
  enclosure=0
  proximity=0
  pan=0
  update(world:MotionWorld|undefined,ear:Vector3,right:Vector3,t:number,speed:number) {
    if(this.priorWorld===world&&t<this.next&&ear.distanceToSquared(this.sampled)<81)return false
    this.priorWorld=world
    this.next=t+(speed>21?.07:.125)
    this.sampled.copy(ear)
    for(const side of this.surfaces)side.reset()
    this.enclosure=this.proximity=this.pan=0
    this.buildings=[]
    if(!world)return true
    const buildings=this.buildings=world.query(ear.x,ear.z,reach+.001)
    if(!buildings.length)return true
    const above=sweep(buildings,ear,this.to.set(ear.x,ear.y+reach,ear.z))
    if(above&&above.normal.y<-.9&&above.distance>.1) {
      this.ceiling.consider(above,0,1)
      this.enclosure+=.31*this.ceiling.strength
    }
    const offset=Math.atan2(right.z,right.x)
    for(let i=0;i<8;i++){
      const angle=offset+i*Math.PI*.25
      const x=Math.cos(angle), z=Math.sin(angle)
      const hit=sweep(buildings,ear,this.to.set(ear.x+x*reach,ear.y,ear.z+z*reach))
      if(!hit||hit.distance<.11)continue
      const incidence=Math.max(0,-hit.normal.x*x-hit.normal.z*z)
      this.enclosure+=Math.min(1,incidence*1.6)*(1-.48*hit.distance/reach)/8
      // First-order image source for an effect emitted by the listener.
      // Favor near-normal incidence, avoiding imaginary reflections beyond corners.
      if(incidence<.75)continue
      const pan=-hit.normal.dot(right)
      const side=pan<0?this.left:this.right
      side.consider(hit,pan,incidence)
    }
    const left=Math.max(0,1-this.left.distance/12),rightWall=Math.max(0,1-this.right.distance/12)
    this.proximity=Math.max(left,rightWall)
    this.pan=.85*(rightWall-left)
    this.enclosure=Math.min(1,this.enclosure)
    return true
  }

  /** Strongest valid early bounce for a local transient. Reuse the surveyed
   * colliders, reject finite wall edges, holes and blocked return paths.
   * A mirror position is valid only where the ray meets that same plane. */
  image(ear:Vector3,source:Vector3,right:Vector3) {
    const direct=ear.distanceTo(source)
    if(!this.buildings.length||direct>reach||direct<.2)return null
    let best=null
    for(const wall of this.surfaces){
      if(wall.strength<.05)continue
      const n=wall.normal
      const offset=this.to.subVectors(source,wall.point).dot(n)
      if(offset<.18)continue
      const image=this.reflection.copy(source).addScaledVector(n,-2*offset)
      const length=image.distanceTo(ear)
      if(length>reach*2||length-direct<.29)continue
      const first=sweep(this.buildings,ear,image)
      if(!first||first.normal.dot(n)<.995||first.distance>reach||
          Math.abs(this.to.subVectors(first.point,wall.point).dot(n))>.05)continue
      const second=sweep(this.buildings,source,first.point)
      if(second&&second.distance<length-first.distance-.34)continue
      const direction=this.to.subVectors(image,ear).multiplyScalar(1/length)
      const level=.39*wall.reflectivity*Math.max(.2,-direction.dot(n))
      const gain=level*(direct+4)/(length+4)
      if(best&&best.gain>=gain)continue
      best={gain,delay:(length-direct)/soundSpeed,pan:direction.dot(right)*.92,cutoff:wall.cutoff/(1+.033*length)}
    }
    return best
  }
}

/** Two alternatives per side. Retune a silent tap then cross-fade on changing
 * street width, avoiding a pitch sweep across sustained effects. No feedback. */
export class EarlyReturn {
  private readonly taps
  private current=0
  private prior=-1
  constructor(ctx:AudioContext,send:GainNode,destination:GainNode) {
    this.taps=[0,1].map(()=>{
      const delay=ctx.createDelay(.27)
      const filter=ctx.createBiquadFilter()
      filter.type='lowpass'
      filter.Q.value=-3
      const pan=ctx.createStereoPanner()
      const amp=ctx.createGain()
      amp.gain.value=0
      send.connect(delay).connect(filter).connect(pan).connect(amp).connect(destination)
      return {delay,filter,pan,amp}
    })
  }
  update(wall:Wall,t:number){
    const time=2*wall.distance/soundSpeed
    if(Math.abs(time-this.prior)>.004&&wall.strength>0) {
      this.taps[this.current].amp.gain.setTargetAtTime(0,t,.011)
      this.current^=1
      this.taps[this.current].delay.delayTime.setValueAtTime(time,t)
      this.prior=time
    }
    const {amp,filter,pan}=this.taps[this.current]
    pan.pan.setTargetAtTime(wall.pan,t,.027)
    filter.frequency.setTargetAtTime((wall.cutoff??9100)/(1+.078*wall.distance),t,.021)
    amp.gain.setTargetAtTime(wall.strength*.23,t,.015)
  }
  dispose(){
    for(const {delay,filter,pan,amp} of this.taps){
      delay.disconnect()
      filter.disconnect()
      pan.disconnect()
      amp.disconnect()
    }
  }
}
