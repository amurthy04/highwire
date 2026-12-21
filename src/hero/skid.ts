import type {MotionState} from '../motion/types'
import type {Clock} from './movement'
import {type Pose,PI,SIDES,pulse,q,smooth,turn,v} from './pose'

/** Carry a four-point wall slide down to the pavement. Author the pose
 * along the wall tangent, then return it to the current facing frame. */
export function skid(p:Pose,s:MotionState,c:Clock){
  const {normal:n,side,gap,speed,contact}=s.skid!
  const t=s.phase
  const bank=smooth(6,29,speed)
  const run=smooth(1,10,Math.hypot(s.vel.x,s.vel.z))
  const slide=smooth(.88,.14,t)
  const drop=pulse(-.28,.265,.968,t)*(.72+.28*bank)
  const drive=smooth(.02,.61,t)
  const follow=pulse(.295,.686,1,t)
  const rise=smooth(.56,1,t)
  const h=.903-.443*drop-.085*slide+.037*follow
  const across=-side*(.074*slide+.042*drop)
  const z=.145*drop-.067*follow-.039*rise*run
  // Take the last push through the shoulder closest to the glass. The
  // pelvis leads the turn while the gaze already tracks down the street.
  p.body(v(across,h,z),q(),
    turn(.074+.19*drop,side*(.54*slide-.24*follow),-side*.118*drop),
    turn(.103+.613*drop+.165*follow,side*(.76*slide-.38*drive+.31*rise),-side*(.14*slide+.221*drop)),
    turn(.061+.185*drop-.151*follow,side*(.275*slide-.143*follow),-side*.085*slide))
  for(const i of SIDES){
    const inner=i===side
    const x=i*(.136+(inner?-.024:.177)*drop)
    const fore=inner?.46*drop+.18*slide-.06*follow:-.426*drop-.13*slide+.14*follow
    const heel=inner?.782*drop+.16*slide+.079*follow:-.178*drop+.23*follow
    const yaw=i*(.093+(inner?.37:.17)*drop)
    const knee=v(i*(inner?-.11:.61),.191,-1)
    p.plant(i,x,fore,yaw,heel,knee)
    if(inner&&h+p.legs.get(i)!.lower.position.y<.079)
      p.plant(i,x,fore,yaw,heel,knee,0,.079)
  }
  const outside=side===1?-1:1
  p.arm(outside,v(outside*(.313+.358*slide+.071*follow),.049+.263*slide-.337*drop,.382*slide-.407*follow),
    v(outside*.84,-.011,.51),{protract:-.177*slide+.183*follow,grip:'open',
      fingers:v(.42*outside,-.82,.23),fingerStrength:.63,back:v(outside,.32,.06)})
  // Reuse the pad contact solve with the glass as the horizontal plane.
  const peel=1-contact*smooth(.865,.395,t)
  const elbow=v(-.45*side,-.117,.83)
  const roll=turn(0,0,side*PI*.5)
  const handHeight=h+.405+.109*slide-.083*drop
  p.orientation.copy(roll)
  p.base.set(across-side*gap,h,z).applyQuaternion(roll)
  p.plantHand(side,side*handHeight,.054+.088*drive,side*(.826-1.609*drive),elbow,-.13,.109)
  p.base.set(across,h,z)
  if(peel>0){
    const arm=p.arms.get(side)!
    const frame=q().copy(arm.end.rotation)
    const hand=p.hands.get(side)!
    const fingers=peel<.19?hand.digits.map(d=>q().copy(d.bones[0].local)):undefined
    // Lead with the elbow on release. Let the fingers trail behind the
    // rising hip and turn the thumb forward before the arm settles.
    const settle=smooth(.71,.968,t)
    const wrist=v().copy(arm.end.position).lerp(
      v((.252+.026*settle)*side,.029-.112*follow,.23*follow+.115*settle),peel)
    wrist.x-=side*.096*Math.sin(PI*peel)
    p.arm(side,wrist,elbow.lerp(v((.47-.32*settle)*side,-.156,.802),peel),
      {gripFrom:'brace',grip:'relax',gripProgress:peel,lift:.109*(1-peel),
       protract:-.13*(1-peel),catchFrame:frame,catchWeight:1-peel,roll:(-.39+.47*settle)*side,
       fingers:v(.067*side,-1,-.171),fingerStrength:.8*settle})
    if(fingers)for(const [k,d] of hand.digits.entries()){
      d.bones[0].bend(fingers[k].slerp(d.bones[0].local,smooth(0,.19,peel)))
      d.bones[1].bend(d.bones[1].local)
      d.bones[2].bend(d.bones[2].local)
    }
  }
  const yaw=Math.atan2(-side*n.z,-side*n.x)
  p.orientation.copy(turn(0,Math.atan2(Math.sin(yaw-c.heading),Math.cos(yaw-c.heading))*(1-rise)))
  p.base.applyQuaternion(p.orientation)
}
