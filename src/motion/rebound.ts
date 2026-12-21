import {Vector3} from 'three'
import type {TrickChoice} from './tricks'
import type {MotionBuilding,MotionWorld,PointTarget} from './types'
import {sweep,roofAt} from './geometry'
import {CHEST} from './cable'
import {baseOf} from './roof'

const limit=(x:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,x))
export const standOff=.407

/** Find one continuous patch for BOTH webs, both soles and both palms.
 * The anchor can be on the side of the building even if its roof is
 * hundreds of metres overhead. Never guess at a wall behind the first hit. */
export function wallPatch(world:MotionWorld,near:readonly MotionBuilding[],p:Vector3,
  look:Vector3,pitch:number,velocity:Vector3,grounded:boolean){
  const eye=p.clone()
  eye.y+=CHEST
  const slope=limit(Math.tan(pitch),-.84,1.02)
  const aim=eye.clone().addScaledVector(look,118)
  // From a street the chase camera sees the road behind the player.
  // Lift that low aim so the pin sits above awnings and door headers.
  aim.y+=118*(grounded?Math.max(.162,slope):slope)
  const hit=sweep(near,eye,aim)
  if(!hit||hit.normal.y!==0||hit.normal.dot(look)>-.44)return
  const {building:b,point,normal}=hit
  if(b.anchorable===false||b.pointKind||b.id< -1_000_000)return
  const distance=eye.distanceTo(point)
  if(distance<Math.max(8.25,.255*velocity.dot(look)+4)||distance>122)return
  const floor=world.floor(point.x,point.z)
  const top=roofAt(b,point.x,point.z,.06)
  const low=Math.max(baseOf(b)+2.3,floor+4.05)
  if(!(top>low+1.08))return
  point.y=limit(point.y,low,top-1.08)
  const edge=new Vector3(normal.z,0,-normal.x)
  if(!supports(near,point,normal,edge,b.id))return
  const origin=point.clone().addScaledVector(normal,standOff)
  origin.y-=1.61
  const target:PointTarget={kind:'wall',id:b.id,normal,edge,
    pos:origin,pin:point.clone().addScaledVector(normal,.012),distance:eye.distanceTo(point)}
  return target
}


function supports(near:readonly MotionBuilding[],point:Vector3,normal:Vector3,edge:Vector3,id:number){
  const left=new Vector3(),right=new Vector3()
  // Validate the extents at both the hand and foot levels. A vertical
  // edge or a glass sliver is not a four-contact support.
  for(const dx of [-.59,.59])for(const dy of [-1.65,.53]){
    left.copy(point).addScaledVector(edge,dx).addScaledVector(normal,.92)
    left.y+=dy
    right.copy(left).addScaledVector(normal,-1)
    const patch=sweep(near,left,right)
    if(!patch||patch.building.id!==id||patch.normal.dot(normal)<.997||
      Math.abs(patch.t-.92)>.02)return false
  }
  return true
}

/** Streamed geometry can change during the pull or while the player waits
 * for the next move. Revalidate the same face, even if a replacement tile
 * has kept its source id but added a setback. */
export function wallStillThere(world:MotionWorld,t:PointTarget) {
  if(!t.normal||!t.pin)return false
  const point=t.pin.clone().addScaledVector(t.normal,-.012)
  return supports(world.query(point.x,point.z,1.24),point,t.normal,t.edge,t.id)
}

/** Reflect the incoming line across the wall and turn the component the
 * player aims into it into lift. Steering parallel to the wall preserves
 * more lateral speed. A turned camera can direct a full outward push. */
export function reboundVelocity(world:MotionWorld,foot:Vector3,n:Vector3,aim:Vector3,
  approach:Vector3,speed:number,pitch:number,out:Vector3,trick?:TrickChoice,steering=false){
  // The stick is occupied selecting a trick. Use its direction in the
  // local support frame instead of inheriting an accidental camera skew.
  const tangent=trick?.spin ? .86*trick.spin : aim.x*n.z-aim.z*n.x
  const carried=approach.x*n.z-approach.z*n.x
  const across=limit(tangent+(1-Math.abs(tangent))*.27*carried,-1,1)
  const outward=Math.max(0,n.dot(aim))
  const lift=limit(.882-.33*across*across-.32*outward+.31*pitch,.31,.944)
  const angle=Math.asin(across)*.81
  const eyes=new Vector3(foot.x,foot.y+1.21,foot.z)
  // The chest can be a storey above the target by the time the lens
  // catches up. Keep that first arc clear. When the player has already
  // turned to aim away from the wall, limit assistance to the toe push.
  const clearance=trick ? trick.duration+.334 : 0
  const horizon=Math.max(clearance+.08,2.31-1.85*limit(outward*2,0,1))
  const obstacles=world.query(eyes.x,eyes.z,horizon*speed+.9)
  const begin=new Vector3(),end=new Vector3()
  const set=(turn:number,rise:number)=>{
    const r=Math.sqrt(1-rise*rise),a=Math.sin(turn)*r,b=Math.cos(turn)*r
    out.set(a*n.z+b*n.x,rise,-a*n.x+b*n.z)
  }
  const test=(turn:number,rise:number)=>{
    set(turn,rise)
    begin.copy(eyes)
    // Six parabolic chords keep the sagitta below 19 cm. Test both
    // the feet and the catching hand against overhangs and narrow lips.
    for(let i=1;i<=6;i++){
      const t=horizon*i/6
      end.copy(eyes).addScaledVector(out,speed*t)
      end.y-=4.905*t*t
      const spin=trick&&i>1&&t-horizon/6<clearance
      const hit=sweep(obstacles,begin,end,spin ? .788 : .394,1.21,1.05)
      if(hit)return (i-1+hit.t)/6
      begin.copy(end)
    }
    return 1
  }
  const clear=test(angle,lift)
  if(clear<.999){
    // Near a tall opposite facade, redirect the carried speed down the
    // avenue on the requested side. Preserve height when there is room.
    const preferred=Math.sign(across)||1
    const options=[angle,angle*.45,0,preferred*.72,preferred*1.04,preferred*1.265,preferred*1.357]
    if(Math.abs(across)<.21)options.push(-preferred*.84,-preferred*1.357)
    // Recessed bays can open on only one side. A centred press should
    // take the open exit even if the camera faces the closed corner.
    if(!steering&&!trick?.spin)options.push(-preferred*.32,-preferred*.69,-preferred*1.12)
    // A wider angle with a small aim error cannot outrank the time needed
    // to fully unfold the requested flip. Where both sides are tight, keep
    // the lateral intent and convert the remaining impulse into height.
    const score=(room:number)=>room-(room*horizon+.0001<clearance ? .89 : 0)
    let choice=score(clear),bestAngle=angle,bestLift=lift
    for(const s of (trick?[lift,.934,.734,.568,.97,.986]:[lift,.934,.734,.568]))for(const a of options){
      const price=.29*Math.abs(lift-s)+.087*Math.abs(a-angle)+.42*Math.max(0,s-.892)
      if(1-price<=choice)continue
      const room=score(test(a,s))-price
      if(room>choice){choice=room;bestAngle=a;bestLift=s}
    }
    set(bestAngle,bestLift)
  }
  return out.multiplyScalar(speed)
}
