import type {Group,Vector3} from 'three'
import type {MotionAnchor,MotionState} from '../motion/types'
import type {SkinPalette} from './skinning'
import {castTime,loadPulse} from '../motion/cast'
import {roofAt} from '../motion/geometry'
import type {HeroState} from './approach'
import type {Clock} from './movement'
import {type Pose,type Side, SIDES, inverse, mix, pulse, q, rotated, smooth, sub, turn, v, webSocket} from './pose'

/** The two cartridges have different firing and contact times. Retain the
 * last hand loads for the push, after the controller lets both lines go. */
export interface Charge {
  age:number
  heading:number
  grounded:boolean
  paired:boolean
  height:number
  contact:number
  left:number
  right:number
  gradeX:number
  gradeZ:number
}

function groundNormal(h:Charge,heading:number){
  const cs=Math.cos(heading),sn=Math.sin(heading)
  return v(-cs*h.gradeX-sn*h.gradeZ,1,sn*h.gradeX-cs*h.gradeZ).normalize()
}

/** During entry and toe-off the rendered boots follow a blend of poses.
 * Limit penetration against the same slope until the last toe is free. */
export function launchClearance(s:MotionState,c:Clock,frame:Group,center:Vector3,skin:SkinPalette) {
  const h=c.charge
  if(!h?.grounded||(s.mode==='burst'?s.age>.071:s.age-h.contact>.209))return
  const n=groundNormal(h,c.heading),up=rotated(n,inverse(frame.quaternion))
  const rise=s.pos.y-h.height-s.pos.x*h.gradeX-s.pos.z*h.gradeZ
  const bottom=frame.position.dot(n)+skin.supportAlong(up)-center.dot(up)+rise*n.y
  if(bottom<0)frame.position.y+=Math.min(.241,-bottom/n.y)
}

/** Fit a common support plane under both soles and the glove. Sample
 * the same roof patch throughout, ignoring adjacent walls and drops. */
function support(p:Pose,s:HeroState,h:Charge,heading:number,dt:number) {
  const {world,pos:{x,y,z}}=s
  h.height=y
  if(!world)return
  const roof=Math.abs(world.floor(x,z)-y)<.016?undefined:
    world.query(x,z,.41).find(b=>b.roofY&&Math.abs(roofAt(b,x,z)-y)<.016)
  const height=(a:number,b:number)=>roof?roofAt(roof,a,b):world.floor(a,b)
  const grade=(dx:number,dz:number)=>{
    const a=height(x-dx,z-dz),b=height(x+dx,z+dz)
    // A single kerb or a missing half-plane must not roll the torso.
    return Math.abs(a+b-2*y)<.023&&Math.abs(a-b)<.361?(b-a)/.72:0
  }
  const ease=dt>0?1-Math.exp(-21*dt):1
  h.gradeX=mix(h.gradeX,grade(.36,0),ease)
  h.gradeZ=mix(h.gradeZ,grade(0,.36),ease)
  h.height=y-x*h.gradeX-z*h.gradeZ
  const plane=q().setFromUnitVectors(v(0,1,0),groundNormal(h,heading))
  p.base.applyQuaternion(plane)
  p.orientation.premultiply(plane)
}

// Pivot about the ball instead of sliding the foot as the heel comes up.
function stance(p:Pose,i:Side,x:number,z:number,yaw:number,heel:number,knee:number,lift=0) {
  const toe=.132*Math.cos(heel)-.055*Math.sin(heel)
  x-=toe*Math.sin(yaw)
  z+=toe*Math.cos(yaw)
  // Keep the kneecap tracking over the toes even with the rear leg
  // nearly horizontal. A fixed forward pole twists the calf on this leg.
  const axis=v(x,.095+.091*Math.sin(heel)+lift,z).sub(p.base).sub(p.legs.get(i)!.upper.point())
  const pole=v(Math.cos(yaw),0,Math.sin(yaw)).cross(axis).normalize()
  pole.x+=knee
  p.plant(i,x,z,yaw,heel,pole,lift)
}

/** With no lines, roll the weight into the front knee and opposite
 * fingertips. The free elbow sweeps back as the chest comes down. */
function crouch(p:Pose,t:number,load:number,breath:number,shift:number,pull:number,look:number){
  const step=smooth(.034,.315,t)
  const plant=smooth(.051,.369,t)
  const drive=smooth(.29,1,load)
  const catchWeight=pulse(.18,.375,.593,t)
  const x=-.055-.037*drive+.026*shift+.019*catchWeight
  const height=.813-.353*plant-.024*drive-.021*catchWeight+.021*breath-.017*pull
  const back=.057+.019*plant-.034*drive+.029*shift-.017*pull
  p.body(v(x,height,back),q(),
    turn(.174+.326*plant+.076*drive+.047*pull,.129+.092*shift-.064*drive,-.077-.043*shift),
    turn(.444+.878*plant+.064*catchWeight-.049*drive+.044*pull,
      .087+.102*plant+.089*drive+.116*shift,.133+.386*plant+.051*breath-.034*shift),
    turn(.319-.407*plant-.128*drive+.038*breath+.059*catchWeight,
      .371-.065*drive+.066*shift+.384*look,-.06-.062*shift))

  // Follow the shoulder down to the contact. Once the fingertips touch
  // their position and the plane of the pads do not follow the breathing.
  const reach=.257+.327*plant
  const root=v().copy(p.shoulder(1,reach,-.146)).add(p.base)
  const limit=Math.sqrt(Math.max(.005,.505**2-(root.x-.319)**2-(root.z+.309)**2))
  const high=Math.max(0,root.y-.112-limit+.036)
  const raise=high-.036*Math.tanh(high/.036)
  p.base.y-=raise
  p.plantHand(1,.319,-.309,.297,v(.851,.129,.597),reach,-.146)
  p.base.y+=raise*smooth(.365,.265,t)
  stance(p,-1,-.391,-.351,-.717,.08+.236*plant+.106*drive+.061*pull,-.107-.046*shift)
  stance(p,1,.252,.139+.704*step,-.115,.314+.949*step+.047*drive+.051*pull,
    .063-.027*shift,.079*Math.sin(Math.PI*step))

  const protract=-.071-.145*plant-.109*drive+.071*shift
  const lift=.051+.099*drive+.067*pull
  const arm=p.arms.get(-1)!
  const shoulder=p.shoulder(-1,protract,lift)
  const sweep=smooth(.043,.437,t)
  const upper=v(-.927-.182*shift,-.169+.416*sweep+.143*drive+.178*pull,.744-.242*drive).normalize()
  const lower=v(-.734-.205*breath,-.458+.387*drive+.219*shift,.138+.827*sweep+.315*pull).normalize()
  const wrist=v().copy(shoulder).addScaledVector(upper,arm.a).addScaledVector(lower,arm.b)
  p.arm(-1,wrist,upper,{protract,lift,roll:-.517+.202*shift,
    gripFrom:'open',grip:'fist',gripProgress:.172+.721*load+.086*pull,fingerLag:.22})
  // Set the rear toe diagonally behind the hip so the knee can drive
  // forward past the planted hand without twisting the ankle.
  p.orientation.copy(turn(0,-.506))
  p.base.applyQuaternion(p.orientation)
  p.base.z-=.109
}

function shoot(p:Pose,s:MotionState,line:MotionAnchor,heading:number,breath:number,shift:number,pull:number){
  const i=line.side,arm=p.arms.get(i)!
  const windup=line.windup??0,flight=line.flight??windup+castTime(line.length)
  const set=smooth(-.002,-.093,line.age-windup)
  const recoil=pulse(.006,.032,.086,line.age-windup)
  const grip=smooth(flight,flight+.099,line.age)
  const tension=line.tension
  const caught=loadPulse(line.age,line.length,tension,flight)
  const draw=.34*smooth(0,.52,tension)+.66*smooth(.39,1,tension)
  const strain=draw*(.155*pull+.124*shift*i-.076*breath)
  const protract=.204-.378*draw-.173*set+.072*caught-.063*strain
  const lift=.221-.167*draw-.111*set+.081*caught+.045*breath
  const shoulder=p.shoulder(i,protract,lift)
  const d=sub(line.point,s.pos)
  const cs=Math.cos(heading),sn=Math.sin(heading)
  d.set(d.x*cs+d.z*sn,d.y,d.z*cs-d.x*sn).sub(p.base)
  const ray=p.local(d).sub(shoulder).normalize()
  // When turning past the anchor, keep the elbow outside the mask.
  // Transport its plane from a lateral reach, even for a vertical shot.
  ray.x=i*Math.max(.046,i*ray.x)
  ray.normalize()
  const pole=v(0,-.878,.479+.096*i*shift).normalize()
    .applyQuaternion(q().setFromUnitVectors(v(i,0,0),ray))

  // As the strands bite, rotate the upper arm down and back. Keep the
  // forearm in line with the load instead of bending the hand to meet it.
  const flex=.469+1.03*set+.089*recoil+(s.grounded?1.184:.968)*draw+strain
  const start=Math.atan2(arm.b*Math.sin(flex),arm.a+arm.b*Math.cos(flex))
  const angle=mix(start,flex,smooth(.02,.64,tension))+.792*set
  const wrist=v().copy(shoulder)
    .addScaledVector(ray,arm.a*Math.cos(angle)+arm.b*Math.cos(angle-flex))
    .addScaledVector(pole,arm.a*Math.sin(angle)+arm.b*Math.sin(angle-flex))
  const style={lift,protract,gripFrom:'cast' as const,grip:'grasp' as const,gripProgress:grip,
    castExtension:1-grip,fingerLag:.162,roll:i*(.514-.261*draw+.073*strain),fingers:ray,fingerStrength:.72-.61*grip}
  p.arm(i,wrist,pole,style)
  // Aim the offset emitter while paying out. The web transfers into
  // the palm only as that hand closes, independently of the other shot.
  const aim=(1-set)*(1-grip)
  if(aim>0){
    const muzzle=webSocket(i,v()).applyQuaternion(arm.end.rotation).add(arm.end.position)
    const correction=q().setFromUnitVectors(muzzle.sub(shoulder).normalize(),ray).slerp(q(),1-aim)
    wrist.sub(shoulder).applyQuaternion(correction).add(shoulder)
    p.arm(i,wrist,pole.applyQuaternion(correction),{...style,fingers:ray.applyQuaternion(correction)})
  }
  return grip
}

export function charge(p:Pose,s:MotionState,c:Clock){
  const t=s.age,pair=s.anchors.length===2
  if(!c.charge||t<c.charge.age)c.charge={age:t,heading:c.heading,grounded:s.grounded,paired:pair,
    contact:0,left:0,right:0,gradeX:0,gradeZ:0,height:s.pos.y}
  const h=c.charge
  const dt=h.grounded===s.grounded?t-h.age:0
  if(s.grounded!==h.grounded||pair!==h.paired)h.contact=t
  h.grounded=s.grounded
  h.paired=pair
  h.age=t
  h.left=h.right=0
  const age=t-h.contact,load=smooth(.01,.989,s.charge)
  // The legs stay planted as the eyes lead a change of aim. Give the
  // hips time to finish turning before the contacts bear the full load.
  const error=c.heading-h.heading
  const follow=pair?0:smooth(.52,1.34,Math.abs(error))*(1-Math.exp(-9*dt))
  const heading=h.heading=mix(h.heading,c.heading,1-smooth(.043,.197,age)*(1-follow))
  const yaw=heading-c.heading
  const look=-Math.sin(yaw)
  const exertion=smooth(.46,.959,load)
  const cycle=2.74*t+.25*Math.sin(1.32*t)
  const breath=exertion*(.794*Math.sin(cycle-1.04)+.206*Math.sin(cycle*2-.25))
  const shift=exertion*(.688*Math.sin(3.47*t-.813)+.312*Math.sin(1.91*t-.314))
  const pull=exertion*(.64*Math.sin(4.31*t-2.204)+.36*Math.sin(5.98*t+1.89))
  const a=s.anchors[0],b=s.anchors[1]
  const tension=pair?(a.tension+b.tension)*.5:0
  const draw=.26*smooth(.021,.59,tension)+.74*smooth(.31,1,tension)
  const catchBeat=(line:MotionAnchor)=>loadPulse(line.age,line.length,line.tension,line.flight)
  const impact=pair?.5*(catchBeat(a)+catchBeat(b)):0
  const twist=pair?(.093*(catchBeat(a)-catchBeat(b))+.108*shift):0
  if(!s.grounded){
    const side=c.previousSide
    const wind=.51*Math.sin(2.71*t)+.27*Math.sin(4.37*t)+.22*shift
    const pitch=.47+.156*wind+.231*smooth(7,-25,s.vel.y)-.176*load-.184*draw+.09*impact
    const hip=side*(.122+.198*load+.061*breath)
    p.body(v(-.027*side*load+.025*shift,.969-.071*load+.023*breath,.031*load-.025*pull),
      turn(pitch,-.098*side,c.bank*.46+.081*wind),
      turn(.173+.139*load,hip,.048*side-.092*shift),
      turn(.232+.193*load-.102*draw-.082*breath,pair?-hip+twist:-hip*1.51,-.116*side*load+.093*shift),
      turn(-.632*pitch-.217*load+.053*pull,.127*side+.214*look,.103*side-.074*wind))
    for(const i of SIDES){
      const lead=i===side
      const leg=lead?v(i*(.282+.049*load+.052*shift),-.488+.231*load-.051*pull,-.224-.163*load-.069*wind):
        v(i*(.219+.069*wind),-.724+.079*load+.072*shift,.276+.112*load+.118*pull)
      p.leg(i,leg,v(i*(lead?.69:.43),.2+.135*wind,-1),turn(.834+.151*load+.117*i*wind,.159*i,.105*i))
      if(!pair){
        const wrist=lead?v(i*(.446-.319*load),.34+.166*load+.049*breath,-.431+.037*load):
          v(i*(.644-.631*load),.129+.279*load+.049*breath,.111-.465*load)
        p.arm(i,wrist,v(.85*i,lead?-.592:-.54,.386),{lift:lead?.102:.028,protract:lead?.14:.07,
          grip:lead?'fist':'hold',gripFrom:'open',gripProgress:.2+.8*load,roll:i*(lead?.7:-.22),fingerLag:.21})
      }
    }
  }else if(!pair){
    crouch(p,age,load,breath,shift,pull,look)
  }else{
    const brace=smooth(.049,.323,age)
    const rear=smooth(.083,.307,age)
    const lean=.053*shift+.023*pull
    const tuck=.206*draw+.047*pull-.025*breath
    p.body(v(-.076+.052*draw+lean,.843-.093*brace-tuck+.027*impact,
      .047+.029*brace+.161*draw-.061*impact+.041*pull-.049*shift),q(),
      turn(.189+.146*brace+.166*draw-.059*shift,-.181+.132*draw-.62*twist,.068+.087*shift),
      turn(.228+.221*brace+.247*draw-.103*breath+.064*impact,.154-.257*draw+twist+.147*look,
        .074+.077*draw-.141*shift),
      turn(-.183-.198*draw-.078*breath+.036*pull,-.023-.068*shift+.557*look,-.047-.071*shift))
    stance(p,-1,-.361,-.329,-.521,.048+.069*draw+.041*pull,-.103-.029*shift)
    stance(p,1,.114,.074+.334*rear,.172,.246+.831*rear+.163*draw+.103*pull,.037+.023*shift,
      .075*Math.sin(Math.PI*rear))
  }
  if(s.grounded)support(p,s,h,heading,dt)
  if(pair)for(const line of s.anchors){
    const grip=shoot(p,s,line,heading,breath,shift,pull)
    if(line.side<0)h.left=grip
    else h.right=grip
  }
  const align=turn(0,yaw)
  p.base.applyQuaternion(align)
  p.orientation.premultiply(align)
}

/** A loaded elbow first follows the departing strand. The planted hand
 * instead comes up from below the shoulder. Interpolate the entire elbow
 * plane so the forearm cannot reverse around a straightening upper arm. */
export function launchArm(i:Side,web:number,t:number,upper:Vector3,lower:Vector3){
  const lead=i>0
  const start=v(i*.783,mix(lead?-.294:-.318,.092,web),lead?.219:.317).normalize()
  const hand=v(mix(lead?-.082:-.56,i*.431,web),mix(lead?.451:-.832,.793,web),
    mix(lead?-.861:.216,-.213,web)).normalize()
  const bend=mix(upper.angleTo(lower),start.angleTo(hand),t)
  upper.normalize()
  const pole=v().copy(lower).projectOnPlane(upper).normalize()
  const turnTo=q().setFromUnitVectors(upper,start)
  const at=rotated(pole,turnTo)
  hand.projectOnPlane(start).normalize()
  const twist=Math.atan2(v().crossVectors(at,hand).dot(start),at.dot(hand))
  const sweep=q().slerp(q().setFromAxisAngle(start,twist).multiply(turnTo),t)
  upper.applyQuaternion(sweep)
  lower.copy(upper).multiplyScalar(Math.cos(bend)).addScaledVector(pole.applyQuaternion(sweep),Math.sin(bend))
}
