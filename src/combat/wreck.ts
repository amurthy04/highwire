import { Vector3 } from 'three'
import type { MotionWorld } from '../motion/types'
import { surfaceHeight } from '../motion/geometry'
import { clamp } from './actors'
import type { Rig } from './rigs'

/** Separate the existing meshes, retaining their poses and materials for
 * the instant of impact. These are short-lived visual bodies only. */
export function breakSentry(rig: Rig, world: MotionWorld) {
  const e = rig.fighter
  const root = rig.root
  const floor = surfaceHeight(world,root.position.x,root.position.z,root.position.y,.15)
  const impulse = e.velocity.clone().multiplyScalar(.52).addScaledVector(e.push,.34).clampLength(0,7)
    .applyQuaternion(root.quaternion.clone().invert())
  rig.finish.lights.forEach(light=>light.w=0)
  rig.finish.state.set(0,0,-.35)
  const pieces = rig.breakable.map((part,index)=>{
    const parent = part.parent!
    const home = part.position.clone()
    const rotation = part.quaternion.clone()
    root.attach(part)
    const sign = Math.sign(part.position.x)
    const rotor = index < 2, housing = index===4
    const phase = e.seed*93 + index*2.3
    const speed = rotor ? 5.8 : 3.4
    const velocity = new Vector3(housing ? .5*Math.cos(phase) : sign*speed,
      housing ? -.6 : .72+1.84*Math.sin(phase), (rotor?2.3:1.6)*Math.cos(phase)).add(impulse)
    const axis = new Vector3(Math.sin(phase),.7,rotor?3.1:Math.cos(phase)).normalize()
    let spin = (index%2 ? 1 : -1) * (rotor ? 37 : housing ? 6.3 : 13)
    const clearance = (housing?.21:rotor?.082:.16)+floor-root.position.y
    const life = .76+.19*Math.cos(phase)
    return {
      step(dt:number, age:number) {
        const p=part.position
        p.addScaledVector(velocity,dt)
        p.y-=4.905*dt*dt
        velocity.y-=9.81*dt
        velocity.multiplyScalar(Math.exp(-dt*(rotor?1.26:.51)))
        if (p.y<clearance && velocity.y<0) {
          p.y=clearance
          velocity.y*=-.31
          velocity.multiplyScalar(.71)
          spin*=.64
        }
        part.rotateOnAxis(axis,spin*dt)
        const s=clamp((life-age)/.26)
        part.visible=s>0
        part.scale.setScalar(s*s*(3-2*s))
      },
      reset() {
        parent.add(part)
        part.position.copy(home)
        part.quaternion.copy(rotation)
        part.scale.setScalar(1)
        part.visible=true
      },
    }
  })
  let age=0
  return {
    rig,
    step(dt:number) {
      dt=clamp(dt,0,.15)
      age+=dt
      for(const piece of pieces)piece.step(dt,age)
      return age<.95
    },
    reset() { for(const piece of pieces)piece.reset() },
  }
}
