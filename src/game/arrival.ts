import {arrivalView} from './views'
import { Vector3 } from 'three'
import type {MotionWorld} from '../motion'
import {sweep, roofAt, surfaceHeight} from '../motion/geometry'
import {baseOf} from '../motion/roof'
import {mainBridge,mainBridgeTrail} from '../bridges'
import {along,cellDist2,scratchPoint,type RoadCell} from '../street/network'
import {canWalk,walkOffset} from '../street/paths'
import type {Point2} from '../world/spatial'

interface Stop {
  base:Vector3
  forward:Vector3
  perch:boolean
}

/**
 * A gazetteer point often lands at the middle of the building it names.
 * Select a position on a real walkable path, on either side of the street.
 * Evaluate the whole character and the approach of the camera at arrival.
 */
export function streetArrival(world:MotionWorld, location:Point2, facing:Vector3, cells?:Iterable<RoadCell>):Stop {
  const scene=arrivalView(location)
  const pin=scene?.path??location
  const base=new Vector3(),forward=facing.clone()
  const center=new Vector3(),eye=new Vector3(),view=new Vector3()
  let score=Infinity
  // The historic stone fort below the statue has deep recesses between
  // each pair of bastions. Prefer public paths past the outermost tip.
  const liberty=Math.hypot(location.x+4965.5,location.z-6572)<1.0

  function consider(x:number,z:number,penalty:number,dx:number,dz:number){
    const distance=Math.hypot(pin.x-x,pin.z-z)
    if(liberty&&Math.hypot(location.x-x,location.z-z)<61)return
    let cost=distance+penalty
    if(cost>=score)return
    const floor=world.floor(x,z)
    const water=world.water(x,z)
    const grade=mainBridgeTrail(x,z)||mainBridge(x,z)
    const y=surfaceHeight(world,x,z,Math.max(floor+.24,grade+.5),.42)
    if(water&&y<floor+.45)return
    const obstacles=world.query(x,z,5.4)
    for(const b of obstacles){
      if(baseOf(b)>=y+2.15||b.height<=y+.08)continue
      if(roofAt(b,x,z,.6)>y+.08)return
    }
    center.set(x,y+1.2,z)
    if(scene)view.set(scene.look.x-x,0,scene.look.z-z)
    else view.set(dx,0,dz)
    if(view.lengthSq()<.001)view.copy(facing)
    view.normalize()
    // A sidewalk is useful only when the arriving camera can pull back.
    eye.copy(center).addScaledVector(view,-3.8)
    eye.y+=.87
    if(sweep(obstacles,center,eye,.35))cost+=22
    const uphill=world.floor(eye.x,eye.z)-y
    if(uphill>1.12)cost+=18+uphill
    eye.copy(center).addScaledVector(view,5)
    if(sweep(obstacles,center,eye,.25))cost+=14
    const horizon=center.clone().addScaledVector(view,13)
    if(sweep(world.query(x,z,13.3),center,horizon,.36))cost+=8
    if(world.floor(horizon.x,horizon.z)>y+1.45)cost+=7
    if(cost>=score)return
    base.set(x,y,z)
    forward.copy(view)
    score=cost
  }
  const target=scratchPoint()
  if(cells)for(const cell of cells){
    if(cellDist2(cell,pin.x,pin.z)>140*140)continue
    for(const route of cell.routes){
      if(!canWalk(route))continue
      const trail=route.road.kind==='trail'
      const edge=trail?0:walkOffset(route)
      for(let i=1;i<route.nodes.length;++i){
        const a=route.nodes[i-1],b=route.nodes[i]
        const s=Math.min(b.s,Math.max(a.s,a.s+(pin.x-a.x)*a.dx+(pin.z-a.z)*a.dz))
        if(Math.hypot(pin.x-a.x-(s-a.s)*a.dx,pin.z-a.z-(s-a.s)*a.dz)>Math.min(130,score+edge+8))continue
        const direction=a.dx*facing.x+a.dz*facing.z>=0?1:-1
        for(const q of [s,s-5.5,s+5.5]){
          if(q<a.s||q>b.s)continue
          const crossing=!trail&&Math.min(a.from+q-a.s,b.to+b.s-q)<1.1
          if(crossing)continue
          for(const offset of trail?[0]:[-edge,edge]){
            along(route,q,offset,target)
            if(Math.hypot(target.x-pin.x,target.z-pin.z)>122)continue
            if(!route.road.bridge&&cell.barriers.blocked(target.x,target.z,false))continue
            if(cell.barriers.objectNear(target.x,target.z,.62))continue
            const dx=direction*a.dx,dz=direction*a.dz
            const bias=trail?0:1
            for(const side of [1,-1]){
              const behind=cell.barriers.objectNear(target.x-dx*side*2,target.z-dz*side*2,1.18)
              consider(target.x,target.z,bias+(behind?15:0)+(side<0?2:0),dx*side,dz*side)
            }
          }
        }
      }
    }
  }
  // On bridge decks and in parks there may be no mapped sidewalk nearby.
  // Use navigable open space. A submerged street from a terrain tile is unsafe.
  if(score>32){
    const penalty=mainBridge(pin.x,pin.z)?0:24
    consider(pin.x,pin.z,penalty,facing.x,facing.z)
    for(let r=2;r<=155&&r+penalty<score;r+=r<18?2:5){
      const steps=Math.min(80,Math.ceil(2*Math.PI*r/2.5))
      for(let j=0;j<steps;j++){
        const a=2*Math.PI*j/steps+.187*r
        const x=Math.cos(a),z=Math.sin(a)
        consider(pin.x+r*x,pin.z+r*z,penalty,-x,-z)
      }
    }
  }
  if(!Number.isFinite(score)){
    // Remote water pins intentionally retain open-water traversal. An unusually
    // large building may only offer a rooftop within the loaded scene.
    if(scene)return streetArrival(world,{x:pin.x,z:pin.z},facing,cells)
    base.set(pin.x,surfaceHeight(world,pin.x,pin.z,Infinity,.42),pin.z)
  }
  return {base,forward,perch:false}
}
