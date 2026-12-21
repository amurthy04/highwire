import {Vector3} from 'three'
import {sweep} from './geometry'
import type {MotionBuilding,MotionWorld} from './types'
import type {TrickChoice} from './tricks'

/** Air control can redirect an existing horizontal component. It has
 * much less leverage during the rising, nearly vertical part of a spin. */
export function rotationalDrive(speed:number,up:number) {
  const vertical=Math.max(0,Math.min(1,(up-19)/18))
  const upright=Math.max(0,1-speed/6)
  return 1-vertical*upright*upright
}

/**
 * A normal launch may convert to a wall run after the leg has extended.
 * A committed trick needs room until the feet are under the hips again.
 * Reserve that space while the boot can still redirect the impulse.
 * The subsequent live test in Motion.flip remains authoritative.
 */
export function reserveRotation(world:MotionWorld,origin:Vector3,exit:Vector3,choice:TrickChoice,steering?:Vector3){
  const last=choice.duration+.322
  const speed=exit.length()
  const xs=exit.x,zs=exit.z,azimuth=Math.atan2(xs,-zs)
  const range=last*Math.hypot(xs,zs)+7.5
  let nearby=world.query(origin.x,origin.z,range).filter(b=>b.height>origin.y+.015)
  if(!nearby.length)return
  const pitch=Math.atan2(exit.y,Math.hypot(xs,zs))
  const a=new Vector3(),b=new Vector3(),velocity=new Vector3()
  const flight=new Vector3(),probe=new Vector3()
  // Most jumps can use the initial heading. On obstructed paths cache
  // the horizontal bounds once, before testing extra takeoff directions.
  const boxes:number[]=[],batch:MotionBuilding[]=[]
  const blocked=(from:Vector3,to:Vector3,r:number,below:number,above:number)=>{
    if(!boxes.length)return sweep(nearby,from,to,r,below,above)
    const x0=Math.min(from.x,to.x)-r,x1=Math.max(from.x,to.x)+r
    const z0=Math.min(from.z,to.z)-r,z1=Math.max(from.z,to.z)+r
    batch.length=0
    for(let i=0;i<nearby.length;i++){
      const k=i*4
      if(x0<=boxes[k+2]&&x1>=boxes[k]&&z0<=boxes[k+3]&&z1>=boxes[k+1])batch.push(nearby[i])
    }
    return batch.length?sweep(batch,from,to,r,below,above):null
  }
  const moving=steering&&steering.lengthSq()>.001
  const target=moving?Math.atan2(steering.x,-steering.z):0
  const test=(p:number,turn:number)=>{
    const h=p>=Math.PI/2?0:Math.cos(p)*speed
    velocity.set(Math.sin(azimuth+turn)*h,Math.sin(p)*speed,-Math.cos(azimuth+turn)*h)
    // One tenth of a second of contact, averaging half exit speed.
    // By .135 s of full-speed travel the boots can start a rotation.
    a.copy(origin)
    b.copy(origin).addScaledVector(velocity,.05)
    flight.copy(velocity)
    for(let i=0;i<=4;i++){
      const dt=i?(last-.135)/8:.0425
      for(let step=0;step<2;step++){
        b.addScaledVector(flight,.5*dt)
        if(moving){
          // Approximate the same lateral acceleration and limited yaw
          // as the live air controls. Held forward can undo a small
          // heading correction before the feet are under the player.
          const v=Math.hypot(flight.x,flight.z),angle=Math.atan2(flight.x,-flight.z)
          const d=target-angle,limit=dt*Math.min(2.7,14/Math.max(v,.5))
          const delta=Math.atan2(Math.sin(d),Math.cos(d))*(1-Math.exp(-3.9*dt))
          const yaw=angle+Math.min(limit,Math.max(-limit,delta))
          const drive=9*dt*Math.max(0,1-v/19)*rotationalDrive(v,flight.y)
          flight.x=Math.sin(yaw)*v+steering.x*drive
          flight.z=-Math.cos(yaw)*v+steering.z*drive
        }
        flight.y-=9.81*dt
        flight.multiplyScalar(Math.exp(-.00185*dt*flight.length()))
        b.addScaledVector(flight,.5*dt)
      }
      if(blocked(a,b,i===0?.451:.735,i===0?0:.064,1.96))return false
      if(!i){
        // Check the input-time safety chord as well as the bent path.
        const span=choice.duration+.055
        probe.copy(b).addScaledVector(flight,span)
        probe.y-=4.905*span*span
        if(blocked(b,probe,.55,.19,1.92))return false
      }
      a.copy(b)
    }
    return true
  }
  if(test(pitch,0))return
  // Bridge decks and projecting galleries can be crossed underneath.
  // A shallower impulse can cover more horizontal distance. Include the
  // full extent before evaluating those alternatives.
  const overhead=nearby.some(b=>b.base>origin.y+1.96&&b.base<origin.y+speed*last+2)
  if(overhead&&range<speed*last+3)nearby=world.query(origin.x,origin.z,speed*last+3)
    .filter(b=>b.height>origin.y+.015)
  if(nearby.length>=4)for(const {points} of nearby){
    let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
    for(let i=0;i<points.length;i+=2){
      minX=Math.min(minX,points[i]);maxX=Math.max(maxX,points[i])
      minZ=Math.min(minZ,points[i+1]);maxZ=Math.max(maxZ,points[i+1])
    }
    boxes.push(minX,minZ,maxX,maxZ)
  }
  // Preserve heading whenever possible. A slight change either way can
  // clear a corner with much less lost range than a near-vertical push.
  const side=choice.spin||1
  let best=Infinity
  const angles=moving?[0,.14,-.14,.335,-.335,.54,-.54]:[0,.16,-.16,.34,-.34,.57,-.57,.84,-.84]
  const search=(angle:number,limit:number)=>{
    let prev=pitch
    const price=(e:number)=>Math.abs(e-pitch)+Math.abs(angle)*.67+.5*Math.max(0,e-1.17)
    for(let i=0;i<=10;i++){
      const p=pitch+(limit-pitch)*i/10
      if(price(prev)>=best)break
      if(!test(p,angle*side)){prev=p;continue}
      let open=p
      for(let j=0;i&&j<4;j++){
        const mid=(prev+open)*.5
        if(test(mid,angle*side))open=mid
        else prev=mid
      }
      const pad=Math.sign(limit-pitch)*Math.min(Math.abs(limit-open),.014)
      const fit=test(open+pad,angle*side)?open+pad:open
      if(price(fit)<best&&test(fit,angle*side)){
        best=price(fit)
        exit.copy(velocity)
      }
      break
    }
  }
  const low=Math.asin(Math.min(.39,(4.5+5*last)/speed))
  for(const angle of angles){
    if(overhead&&low<pitch)search(angle,low)
    search(angle,1.495)
  }
  // In the tight gap between a pier and the deck overhead, trade a
  // forward push for a lateral one only if no forward rotation fits.
  if(overhead&&best===Infinity&&low<pitch){
    for(const angle of [.79,-.79,1.035,-1.035,1.275,-1.275,1.48,-1.48])search(angle,low)
  }
  if(best===Infinity){
    // A ledge immediately below another setback can leave just enough
    // room to press straight up and tuck. Preserve the jump's energy.
    for(const aim of [1.527,1.55,Math.PI/2]){
      if(test(aim,0)){exit.copy(velocity);break}
    }
  }
}
