import {Vector3} from 'three'
import type {MotionWorld} from '../motion/types'
import {sweep,surfaceHeight} from '../motion/geometry'
import {meters,SYRACUSE,TRADE_PLAZA} from './places'

export function travelStart(world:MotionWorld,base:Vector3,forward:Vector3) {
  // When headed toward One World, line up the climb past the entrance
  // canopy. Keep routes out across the plaza open in other directions.
  if(meters(base,TRADE_PLAZA)<.35){
    const climb=new Vector3(.46,0,-.89).normalize()
    if(climb.dot(forward)>.9)return {base,forward:climb,perch:false}
  }
  // The Syracuse marker falls in a narrow roof recess. The roof
  // 1.5 m southwest supports both feet and opens directly over the street.
  if(meters(base,SYRACUSE)<.35){
    const x=SYRACUSE.x-.73,z=SYRACUSE.z+1.31
    const y=surfaceHeight(world,x,z)
    if(y>base.y+2&&surfaceHeight(world,x,z,Infinity,.42)===y)base.set(x,y,z)
  }
  return {base,forward:launchHeading(world,base,forward),perch:false}
}

/**
 * A full charge carries the player about 100 m in 1.6 seconds at level
 * one, further with upgrades. Two chords below the rising arc allow
 * room for the legs and for a slightly early release.
 */
export function launchHeading(world:MotionWorld,base:Vector3,forward:Vector3) {
  const reach=146
  const close=world.query(base.x,base.z,19)
  const objects=world.obstacles?.(base.x,base.z,reach)??[]
  const chest=base.clone()
  chest.y+=1.2
  const mid=new Vector3(),end=new Vector3()
  const course=forward.clone().normalize()
  function clearance(angle:number) {
    const c=Math.cos(angle),s=Math.sin(angle)
    const dx=c*course.x-s*course.z,dz=s*course.x+c*course.z
    mid.set(base.x+dx*58,base.y+17,base.z+dz*58)
    end.set(base.x+dx*reach,base.y+31,base.z+dz*reach)
    const near=world.query((base.x+end.x)/2,(base.z+end.z)/2,reach/2+1)
    const hit=sweep(near,base,mid,.62,0,1.95)
    let range=hit?hit.t*58:58+(sweep(near,mid,end,.88,0,1.95)?.t??1)*(reach-58)
    // On the ground, trees and street fixtures are separate colliders.
    for(const o of objects){
      if(o.height<base.y||o.speed)continue
      const x=o.x-base.x,z=o.z-base.z
      const along=x*dx+z*dz
      if(along<=0||along>range+4)continue
      // Project both axes of a bench or barrier. Along its length, a
      // narrow gap beside the fixture can still be a safe way through.
      const round=o.kind==='tree'||o.kind==='post'
      const u=Math.abs(dx*o.dx+dz*o.dz),v=Math.abs(dx*o.dz-dz*o.dx)
      const across=round?o.halfWidth:u*o.halfWidth+v*o.halfLength
      if(Math.abs(x*dz-z*dx)>across+.48)continue
      const size=.48+(round?o.halfWidth:u*o.halfLength+v*o.halfWidth)
      const d=Math.max(0,along-size)
      if(base.y+.25*d<o.height&&base.y+.38*(along+size)+1.85>o.base)
        range=Math.min(range,d)
    }
    for(let d=8;d<range;d+=12){
      if(world.floor(base.x+d*dx,base.z+d*dz)>base.y+.25*d){range=d;break}
    }
    // Leave space behind the shoulder and an open view over the first
    // few strides, even if a rising launch would clear a short obstacle.
    end.set(base.x-3.2*dx-.335*dz,base.y+1.65,base.z-3.2*dz+.335*dx)
    if(sweep(close,chest,end,.27)||world.floor(end.x,end.z)>base.y+1.3)range-=30
    end.set(base.x+18*dx,chest.y,base.z+18*dz)
    const wall=sweep(close,chest,end,.42)
    if(wall)range-=18-wall.distance
    return range
  }
  let best=clearance(0),turn=0
  if(best===reach)return forward
  // Sweep outward from the objective. Prefer the middle of a usable gap
  // to a grazing shot right along its edge.
  const step=Math.PI/60
  for(let i=1;i<=60;i++) {
    for(const side of [-1,1]){
      const angle=side*i*step
      const range=clearance(angle)
      const score=range-i*.4
      if(score>best){best=score;turn=angle}
      if(range===reach&&clearance(angle+side*step)===reach){
        return course.applyAxisAngle(new Vector3(0,1,0),-angle-side*step)
      }
    }
    if(best>=reach-i*.4&&i>=5)break
  }
  return turn?course.applyAxisAngle(new Vector3(0,1,0),-turn):forward
}
