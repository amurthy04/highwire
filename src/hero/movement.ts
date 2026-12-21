import {evade} from './evade'
import type {Footing} from './footing'
import {flightAnkles} from './ankle'
import {brace} from './brace'
import {charge,launchArm,type Charge} from './charge'
import {holdDepth} from './holds'
import {glidePose,type WingLoad} from './glide'
import {hurdle} from './hurdle'
import {touchdown} from './touchdown'
import {rollout} from './rollout'
import {rebound} from './rebound'
import {skid} from './skid'
import {mantle} from './mantle'
import {pointPose} from './point'
import {bearingHand,transfer} from './transfer'
import type {BodyDynamics} from './dynamics'
import {surface} from './surface'
import {tumble} from './tumble'
import {wallKick} from './wallKick'
import {castTime,loadPulse} from '../motion/cast'
import type { Vector3 } from 'three'
import type { MotionAnchor, MotionMode, MotionState, WallRelief } from '../motion/types'
import { PI, Pose, SIDES, TAU, compose, inverse, mix, pulse, q, rotated, saturate, smooth, sub, turn, v } from './pose'
import type { Side } from './pose'

export interface Clock {
  response?:BodyDynamics
  wingLoad?:WingLoad
  charge?:Charge
  footing?:Footing
  time:number
  stride:number
  heading:number
  bank:number
  previousSide:Side
  evadeSide?:Side
  load?:number
  trail?:number
  wallHeading?:number
  wallPhase?:number
  wallX?:number
  wallY?:number
  wallFace?:WallRelief
  wallDepth?:number
  prep?:number
  push?:number
  release?:number
  curl?:number
  pullIntent?:number
  handover?:number
  lastReach?:number
  stroke?:number
  reelKick?:number
  reach?:number
  reachHand?:Side
  diveCatch?:number
  plunge?:number
  guard?:number
  focusYaw?:number
  focusPitch?:number
  close?:number
  interest?:number
  glanceYaw?:number
  glancePitch?:number
  glanceChest?:number
  lastMove?:MotionMode
  flightSource?:MotionMode
  flightStart?:number
  lastLineSide?:Side
  lastLineAngle?:number
  lastLineLoad?:number
  lastDraw?:number
  lastInversion?:number
  pushSide?:Side
  pushPitch?:number
}

export function toFacing(vec:Vector3,yaw:number) {
  const cs=Math.cos(yaw),sn=Math.sin(yaw)
  return v(vec.x*cs+vec.z*sn,vec.y,vec.z*cs-vec.x*sn)
}

export function lineDirection(s:MotionState,anchor:MotionAnchor,yaw:number){
  const d=sub(anchor.point,s.pos)
  d.y-=1.31
  return toFacing(d,yaw).normalize()
}

function perch(p:Pose,c:Clock) {
  // Let the ribcage open on the inhale without shifting the three contacts.
  const breathe=Math.sin(c.time*1.85)
  const look=pulse(1.5,3.3,5.48,c.time%9.7)
  const survey=pulse(6.3,7.4,9.1,c.time%9.7)
  const sway=.009*Math.sin(.86*c.time)
  p.body(v(.012+sway,.422+.003*breathe,.113),q(),turn(.493,.074,-.027),
    turn(1.32-.015*breathe,.143+.048*look,.466),turn(.055+.035*breathe+.095*survey,.94+.34*look-.64*survey,-.045))
  p.plant(-1,-.261,-.095,-.498,.245,v(-.746,.392,-.969))
  p.plant(1,.089,.347,1.014,1.114,v(.55,.15,-.28),0,.248)
  // Bring the forearm behind the knee for a clear loaded silhouette.
  p.arm(-1,v(-.326,.646+.014*look,.026).sub(p.base),v(-.346,.961,.466),{
    protract:-.168,lift:.116,back:v(-.85,.12,.41),fingers:v(-.37,-.94,.41),
    grip:'relax',gripFrom:'rest',gripProgress:.31+.18*breathe
  })
  p.plantHand(1,.499,-.239,.48,v(.90,.49,.49),.605,-.15)
}

/** The launching toe and palm stay in the original cornice frame. The
 * knee drives first, then the torso opens out into the descent. */
function launchFromPerch(p:Pose,s:MotionState,c:Clock){
  const start=s.takeoff!
  const t=start.age,drive=smooth(.004,.112,t)
  const rise=smooth(.015,.11,t)
  const delta=toFacing(sub(s.pos,start.origin),c.heading)
  const lead=start.dive?.847:.372
  const breath=Math.sin(c.time*1.85)
  p.body(v(.012-.085*drive,.422+.003*breath+.439*drive,.113-.187*drive),
    turn(lead*rise,.025*drive,-.093*drive),
    turn(.493-.284*drive,.074-.246*drive,-.027+.116*drive),
    turn(1.32-.015*breath-1.013*drive,.143+.215*drive,.466-.651*drive),
    turn(.055-(start.dive?.511:.291)*drive,.94*(1-smooth(0,.073,t)),-.045+.14*rise))
  for(const i of SIDES){
    const left=i<0,fly=smooth(left?.041:.018,left?.107:.093,t)
    const z=left?-.095:.347
    const lock=1-smooth(left?.049:.02,left?.09:.068,t)
    const heel=left?.245+.473*drive:1.114-.341*drive
    const knee=left?v(-.746,.392,-.969):v(.55,.15,-.28)
    p.plant(i,(left?-.261:.089)-delta.x*lock,z-delta.z*lock,left?-.498:1.014,heel,knee,
      -delta.y*lock,!left&&t<.026?.248-delta.y:undefined)
    if(fly){
      const leg=p.legs.get(i)!
      const ankle=v().copy(leg.end.position).lerp(left?v(-.205,-.79,.361):v(.264,-.407,-.232),fly)
      p.leg(i,ankle,knee.lerp(v(i*.415,.163,-1),fly),q().copy(leg.end.rotation).slerp(
        turn(left?.942:.714,.21*i,.064*i),fly),heel*.86*(1-fly))
    }
  }
  const wind=smooth(.003,.096,t)
  const left=p.local(v(-.326,.646,.026).sub(p.base)).lerp(v(-.791,.126,.432),wind)
  p.arm(-1,left,v(-.346,.961,.466).lerp(v(-.61,-.15,.761),wind),{
    protract:-.168+.115*wind,lift:.116,back:v(-.85,.12,.41),
    fingers:v(-.37,-.94,.41),grip:'open',gripFrom:'rest',gripProgress:.21+.79*wind})
  const release=smooth(.014,.096,t)
  const wrist=p.local(v(.499,.112,-.239).sub(delta).sub(p.base))
  const hand=v(.495,.56,-.542)
  wrist.lerp(hand,release)
  wrist.x+=.176*4*release*(1-release)
  const pole=v(.90,.49,.49).lerp(v(.718,-.76,.171),release)
  if(!release)p.plantHand(1,.499-delta.x,-.239-delta.z,.48,pole,.605,-.15)
  else p.arm(1,wrist,pole,{protract:.605-.453*release,lift:-.15+.38*release,
    back:v(.17,1,.03),grip:'open',gripFrom:'brace',gripProgress:release,fingerLag:.24})
}

/** Keep focus in the hero's local frame. Changing targets can take the
 * head across the whole field of view, so filter the look separately. */
export function trackThreat(c:Clock,s:MotionState,threat:Vector3|undefined,dt:number,snap:boolean){
  const active=!!threat&&s.grounded&&s.mode==='idle'
  const old=c.guard??0
  c.guard=snap?+active:saturate(old+dt*(active?2.33:-1.99))
  if(!active)return
  const delta=toFacing(sub(threat,s.pos),c.heading)
  const distance=Math.hypot(delta.x,delta.z)
  const azimuth=Math.atan2(delta.x,-delta.z)
  const behind=delta.z>0&&Math.abs(delta.x)<delta.z*.28
  const yaw=behind&&old&&!snap?Math.sign(c.focusYaw||1)*1.13:Math.max(-1.13,Math.min(1.13,azimuth))
  const elevation=Math.atan2(1.48-delta.y,Math.max(.1,distance))
  const pitch=Math.max(-.77,Math.min(.58,elevation))
  const ease=old&&!snap?1-Math.exp(-dt*9):1
  const previous=c.focusYaw??0
  c.focusYaw=ease===1?yaw:previous+Math.max(-dt*5.4,Math.min(dt*5.4,(yaw-previous)*ease))
  c.focusPitch=mix(c.focusPitch??0,pitch,ease)
  c.close=mix(c.close??0,smooth(12,2.8,distance),ease)
}

/** The hero notices a passing face before turning the shoulders. A passerby
 * can leave at either edge of view without dragging the mask across the back
 * of the head. Threats own the combat look and the planted stance. */
export function trackAttention(c:Clock,s:MotionState,attention:Vector3|undefined,dt:number,snap:boolean){
  if(snap){
    c.lastMove=c.flightSource=undefined
    c.flightStart=undefined
    c.interest=c.glanceYaw=c.glancePitch=c.glanceChest=0
  }
  let weight=0
  if(attention&&s.mode==='idle'&&s.grounded&&(c.guard??0)<.05){
    const delta=toFacing(sub(attention,s.pos),c.heading)
    const distance=Math.hypot(delta.x,delta.z)
    const yaw=Math.atan2(delta.x,-delta.z)
    const pitch=Math.atan2(1.66-delta.y,Math.max(.37,distance))
    weight=smooth(10,3,distance)*smooth(2.35,1.52,Math.abs(yaw))*smooth(.15,.65,distance)
    if(weight>.005){
      const bound=(a:number,b:number,rate:number,speed:number)=>{
        const step=(b-a)*(1-Math.exp(-rate*dt))
        return a+Math.max(-speed*dt,Math.min(speed*dt,step))
      }
      const first=(c.interest??0)<.001
      const azimuth=Math.min(1.17,Math.max(-1.02,yaw))
      const elevation=Math.min(.61,Math.max(-.57,pitch))
      c.glanceYaw=first?azimuth:bound(c.glanceYaw??0,azimuth,12.8,3.7)
      c.glancePitch=first?elevation:bound(c.glancePitch??0,elevation,10.7,2.32)
    }
  }
  const old=c.interest??0
  c.interest=mix(old,weight,1-Math.exp(-dt*(weight>old?4.84:3.89)))
  c.glanceChest=mix(c.glanceChest??0,(c.glanceYaw??0)*c.interest,1-Math.exp(-4.2*dt))
}

interface Greeting {
  yaw:number
  pitch:number
  phase:number
  selfie:boolean
}

function foot(p:Pose,c:Clock,i:Side,x:number,z:number,yaw:number,heel:number,knee:Vector3,lift:number){
  p.plant(i,x,z,yaw,heel,knee,lift,undefined,c.footing?.sole(x,z,yaw,heel,lift))
}

export function idle(p:Pose,c:Clock,greeting?:Greeting){
  const t=c.time,stance=c.guard??0,guard=smooth(0,1,stance)
  const focus=c.focusYaw??0,pitch=c.focusPitch??0,near=c.close??0
  // Look first, let the collar and shoulders follow. The back elbow has
  // more flex and the near hand rests farther forward over the loaded leg.
  const respiratory=t*1.861+.14*Math.sin(t*.71)
  const inhale=Math.sin(respiratory)
  const breathe=.82*inhale+.18*Math.sin(2*respiratory-.52)
  const scan=(u:number)=>.30*pulse(2.18,2.94,4.59,u%12.6)-.52*pulse(7.4,8.21,10.19,u%12.6)
  const look=scan(t),follow=scan(t-.22)
  const shift=.017*Math.sin(.76*t)+.019*Math.sin(.491*t-.61)
  const attention=smooth(0,1,c.interest??0)
  const gaze=mix(.286+look+.084*Math.sin(.917*t),c.glanceYaw??0,attention)
  const elevation=mix(.023-.034*breathe+.033*Math.sin(t*1.06),c.glancePitch??0,attention)
  const turnBack=.304+.036*Math.sin(.51*t)+.19*follow*(1-attention)+.116*(c.glanceChest??0)
  const rhythm=3.73*t+.51*Math.sin(1.48*t)
  const bob=Math.sin(rhythm),sway=Math.sin(rhythm*.5-.35),press=Math.cos(rhythm*.5+.19)
  // Greet someone from this exact stance. The mask finds the face first,
  // the sternum turns, and the wrist follows a beat behind the elbow.
  const phase=greeting?.phase??0,selfie=greeting?.selfie
  const lookAt=smooth(.004,.172,phase)*smooth(1,.837,phase)
  const greet=smooth(.018,.219,phase)*smooth(.99,.777,phase)
  const nod=pulse(.158,.29,.429,phase)+.38*pulse(.659,.712,.817,phase)
  const chest=mix(mix(turnBack,.43+.32*focus+.058*sway,guard),.064+.26*(greeting?.yaw??0),greet)
  const face=mix(gaze,greeting?.yaw??0,lookAt)
  const nodAngle=mix(elevation,(greeting?.pitch??0)+(selfie?-.038:.019),lookAt)+(selfie?.051:.146)*nod
  // Move the rear boot first, transfer weight, then plant the lead boot.
  // The reverse path closes the stance without skating across the floor.
  const right=smooth(0,.47,stance),left=smooth(.52,1,stance)
  const rearLift=Math.sin(PI*right),leadLift=Math.sin(PI*left)
  const weight=mix(.059+shift,.048+.032*sway,guard)+.031*rearLift-.057*leadLift
  p.body(v(-weight+.022*greet,(c.footing?.lift??0)+mix(.955+.004*inhale-.007*Math.sin(.76*t),.817-.039*near+.016*bob,guard)-.011*nod,
    mix(.042+.009*Math.sin(.91*t),.069-.039*press,guard)-.009*greet),q(),
    turn(mix(.079,.205,guard),mix(.124,.213+.107*focus,guard)-.103*greet,mix(.04+.42*shift,.073,guard)),
    turn(mix(.116-.029*breathe+.052*attention*elevation,.427+.094*near-.031*bob+.146*pitch,guard)+.036*nod,
      chest,mix(.029+.364*shift,-.085+.084*sway,guard)-.061*greet),
    turn(mix(nodAngle,.028+.92*pitch+.018*bob,guard),
      mix(face,focus,guard),mix(-.055-.116*look*(1-attention)-.068*attention*gaze,.065+.025*press,guard)-.097*greet))
  foot(p,c,-1,mix(-.157,-.245,left),mix(-.098,-.24,left),mix(-.158,-.263,left),0,
    v(mix(-.208,-.48,guard),.08,-1),.036*leadLift)
  foot(p,c,1,mix(.166,.302,right),mix(.144,.29,right),mix(.404,.583,right),0,
    v(mix(.352,.548,guard),.10,-1),.046*rearLift)
  for(const i of SIDES){
    const lead=i===-1
    const lag=Math.sin(t*1.81-.44*i+.5)
    const relax=.5+.25*Math.sin(t*1.29+i)+.25*Math.sin(t*.71-i)
    let protract=mix((lead?.082:-.036)+.026*lag,lead?.239:-.069,guard)
    let lift=mix((lead?-.064:-.167)+.023*breathe+.014*Math.sin(respiratory-.24*i),lead?.143:.041,guard)
    const upper=lead?v(-.275-.047*lag,-1,.053+.038*lag):v(.636+.045*lag,-1,.401+.058*lag)
    const lower=lead?v(-.237,-1,-.341-.047*lag):v(.005+.034*lag,-1,-.409-.039*lag)
    upper.normalize().lerp(lead?v(-.741,-.654,-.573):v(.694,-.817,.685),guard).normalize()
    lower.normalize().lerp(lead?v(-.045,.387+.15*bob-.26*pitch,-.90):v(.274,-.381+.121*bob,-.895),guard).normalize()
    const greetingHand=!lead&&greet>0
    const wave=greetingHand&&!selfie?Math.sin(TAU*(2.83*phase-.13))*pulse(.136,.406,.852,phase):0
    const palm=greetingHand?smooth(.039,.255,phase)*smooth(.962,.764,phase):0
    if(greetingHand){
      protract+=.161*greet
      lift+=.327*greet
      upper.lerp(v(.811+.052*wave,selfie?-.543:-.352,-.537),greet).normalize()
      // Sweep the forearm forward on its way up and reverse the path
      // on the way down. A direct lerp would collapse near the mid-point.
      const angle=mix(Math.atan2(-lower.z,-lower.y),selfie?2.722:2.785,palm)
      lower.set(mix(lower.x,(selfie?-.284:-.071)+.213*wave,palm),-Math.cos(angle),-Math.sin(angle)).normalize()
    }
    const arm=p.arms.get(i)!
    const wrist=v().copy(p.shoulder(i,protract,lift)).addScaledVector(upper,arm.a)
      .addScaledVector(lower,arm.b)
    const fingers=v(i*.083,-1,lead?-.166:-.337)
      .lerp(lead?v(-.188,.262+.179*bob-.21*pitch,-1):v(.272,-.165,-1),guard)
    const back=v(i,.043,lead?.431:.671)
    if(greetingHand){
      const angle=mix(Math.atan2(-fingers.z,-fingers.y),3.222,palm)
      fingers.set(mix(fingers.x,(selfie?-.157:.064)+.449*wave,palm),-Math.cos(angle),-Math.sin(angle)).normalize()
    }
    // As the forearm swings through vertical the palm-facing constraint
    // is ambiguous. Unwind the radius gradually across the whole arc.
    const roll=greetingHand?mix(1.30,(selfie?-.847:-.635)-.87*(greeting?.yaw??0)+.091*wave,palm):undefined
    const soften=smooth(0,.039,phase)*smooth(.993,.962,phase)
    p.arm(i,wrist,upper,{protract,lift,back,fingers,gripFrom:'rest',
      roll,rollWeight:greetingHand?smooth(0,.187,greet):undefined,
      grip:palm?(selfie?'peace':'open'):lead?'relax':'grasp',
      gripProgress:palm||(lead?mix(relax,.42+.26*bob,guard):mix(.23*relax,.92+.07*press,guard)*(1-soften)),
      fingerLag:palm?.16:0})
  }
}

/** One complete left/right stride at sprint speed. */
export function cadence(speed:number) {
  return mix(.69+.21*Math.min(speed,2.2),Math.min(2.63,1.34+speed*.111),smooth(1.9,4.4,speed))
}

// Phase, fore-aft ankle offset, lift and toe angle after toe-off.
// A cubic Hermite through recovery, knee drive, extension and heel strike.
const gait=[
  [.20,.486,0,.66],[.263,.630,.073,.941],[.376,.641,.266,1.183],
  [.498,.436,.421,1.356],[.626,.021,.418,1.044],[.76,-.311,.298,.528],
  [.884,-.521,.144,.078],[.948,-.493,.054,-.061],[1,-.352,0,-.126]
]
function gaitSample(t:number,j:number) {
  let i=0
  while(i<gait.length-2&&gait[i+1][0]<t)i++
  const a=gait[i],b=gait[i+1],h=b[0]-a[0]
  const tangent=(k:number)=>{
    if(k===0||k===gait.length-1)return j===1?4.19:0
    const prev=gait[k-1],next=gait[k+1]
    return (next[j]-prev[j])/(next[0]-prev[0])
  }
  const u=(t-a[0])/h
  return mix(a[j],b[j],u*u*(3-2*u))+
    h*u*(1-u)*((1-u)*tangent(i)-u*tangent(i+1))
}

function run(p:Pose,s:MotionState,c:Clock) {
  const speed=Math.hypot(s.vel.x,s.vel.z)
  const drive=smooth(2,8.2,speed)
  const stroll=1-smooth(1.92,3.55,speed)
  const phase=c.stride%1
  const stride=Math.cos(TAU*(phase-.044))
  const bounce=Math.cos(2*TAU*(phase-.108))
  const weight=Math.sin(TAU*(phase+.066))
  const slip=(s.sidestep??0)*(.4+.6*drive)
  p.body(v((.021+.023*stroll)*weight,(c.footing?.lift??0)+.935+.024*stroll-(.012+.025*drive)*bounce,.021),q(),
    turn(.086+.095*drive,-.175*stride-.134*slip,.041*weight+c.bank*.28+.117*slip),
    turn(.133+.21*drive+.028*bounce+.09*Math.abs(slip),.293*stride-.32*slip,.047*weight+c.bank*.67+.26*slip),
    turn(.054+.021*bounce,.051*stride-.293*slip,-.011*weight+c.bank*.26+.095*slip))
  for(const i of SIDES) {
    const a=(phase+(i<0?.5:0))%1
    const arm=Math.cos(TAU*(a-.032))
    // During stance, ankle motion in the facing frame cancels translation
    // of the runner. Recovery is shorter at low speed.
    const travel=Math.min(4.19,speed/cadence(speed))
    const z=a<.2?(a-.084)*travel:gaitSample(a,1)*travel/4.19
    const lift=a<.2?0:Math.max(0,gaitSample(a,2))*(.41+.59*drive)
    const heel=(a<.2?mix(-.126,.66,smooth(.035,.2,a)):gaitSample(a,3))*(.59+.41*drive)
    // During a walk the sole remains on the pavement through 56% of
    // the cycle. A full stride therefore includes double support.
    const recovery=saturate((a-.56)/.44),rollOff=Math.sin(PI*recovery)
    const walkZ=(a-.28-smooth(0,1,recovery))*travel
    const walkToe=.37*pulse(.385,.615,.83,a)-.118*pulse(.82,.948,1.07,a)
    foot(p,c,i,i*(.092+.025*lift),mix(z,walkZ,stroll),.071*i,mix(heel,walkToe,stroll),
      v(.11*i,.26,-1),mix(lift,.096*rollOff,stroll))
    // Oppose the pelvis with the shoulder girdle. Prescribing both arc
    // angles keeps the elbow plane away from its pole singularity.
    const swing=mix(.289+(.484+.357*drive)*arm,.152+.33*Math.cos(TAU*(a-.056)),stroll)
    const fore=swing-mix(1.417+.347*drive-.211*arm,.43-.13*arm,stroll)
    const protract=-.154*arm,raise=.035-.023*arm
    const upper=v(.184*i,-Math.cos(swing),Math.sin(swing)).normalize()
    const lower=v(-.237*i,-Math.cos(fore),Math.sin(fore)).normalize()
    const limb=p.arms.get(i)!
    const wrist=v().copy(p.shoulder(i,protract,raise)).addScaledVector(upper,limb.a)
      .addScaledVector(lower,limb.b)
    p.arm(i,wrist,upper,{protract,lift:raise,roll:.147*i,grip:'hold',gripFrom:'relax',gripProgress:1-stroll})
  }
}


/** Preserve the cause of free flight through jump → fall and across
 * short wall contacts. The same velocity can follow a loaded line, the
 * last footfall on a wall, a somersault or a deliberate rooftop jump. */
function flightHistory(s:MotionState,c:Clock){
  const airborne=s.mode==='jump'||s.mode==='fall'
  if(airborne){
    if(c.flightStart===undefined||c.time<c.flightStart||c.lastMove!=='jump'&&c.lastMove!=='fall'){
      c.flightSource=c.lastMove??(s.mode==='jump'?'idle':undefined)
      c.flightStart=c.time-s.age
    }
  }else{
    c.flightStart=undefined
    if(s.mode==='zip'&&c.lastMove!=='zip')c.flightSource=c.lastMove
    if(s.mode==='spring'){
      c.pushSide=s.pointTarget?(s.pointTarget.id%2===0?1:-1):c.previousSide
      const v=s.wallExit??s.vel
      c.pushPitch=Math.atan2(v.y,Math.max(1,Math.hypot(v.x,v.z)))
    }
    if(s.mode==='swing'&&s.anchors.length){
      const line=bearingHand(s)
      c.lastLineSide=line.side
      c.lastLineAngle=lineDirection(s,c.response?.corner.read(line)??line,c.heading).x
      c.lastLineLoad=Math.max(c.load??0,c.trail??0,line.tension)
      c.lastInversion=c.curl??0
      c.lastDraw=s.webDraw??0
    }
  }
  c.lastMove=s.mode
}

function airborne(p:Pose,s:MotionState,c:Clock) {
  const age=Math.max(s.age,c.time-(c.flightStart??c.time))
  const from=c.flightSource,ground=from==='perch'||from==='idle'||from==='run'||from==='land'||from==='skim'
  const line=from==='swing',wall=from==='wallrun'||from==='vault'
  const spring=from==='spring'
  const side=line?c.lastLineSide??c.previousSide:spring?c.pushSide??c.previousSide:c.previousSide
  const speed=Math.hypot(s.vel.x,s.vel.z),air=smooth(4,36,speed)
  const rise=smooth(-1,19,s.vel.y),drop=smooth(-1,-32,s.vel.y)
  const wind=toFacing(s.vel,c.heading)
  const slip=Math.min(.65,Math.max(-.65,wind.x/Math.max(6,speed)))
  const approach=c.prep??0,prep=mix(approach,smooth(0,1,approach),.72),free=1-prep
  const load=line?c.lastLineLoad??0:0
  const takeoff=+(ground||s.mode==='jump'&&!wall&&!line)*smooth(.62,.215,age)*free
  const press=+(from==='perch')*takeoff*smooth(.223,.036,age)
  const release=+line*smooth(.824+.138*load,.089,age)*free
  const kick=release*smooth(.24,.68,c.lastDraw??0)*smooth(.514,.22,age)*
    (1-smooth(.16,.78,c.lastInversion??0))
  const extension=kick*pulse(.017,.187,.426,age)
  const push=+wall*smooth(.674,.076,age)*free
  const opened=+(from==='trick'||from==='evade')*smooth(.704,.034,age)*free
  const foil=+(from==='glide'||from==='dive'||from==='burst')*smooth(.63,.045,age)*free
  // The toe-off leaves a raised knee and the opposite arm driving
  // forward. The trailing foot swings through as the arms row against
  // the air. A high wall push spends longer climbing than a flat vault.
  const height=spring?smooth(.23,1.18,c.pushPitch??0):0
  const arc=age/(1+.51*height)
  const springOut=+spring*smooth(.979,.389,arc)*free
  const exchange=smooth(.019,.54,arc)
  const row=springOut*pulse(-.054,.304,.767,arc)
  const drive=pulse(-.022,.199,.5,age)
  const reach=pulse(.068,.326,.74,age)
  const split=pulse(.21,.519,.95,age)
  const recoil=pulse(.02,.192,.46,age)
  const flight=.53*Math.sin(age*2.86+.24)+.47*Math.sin(1.58*age+.46*side)
  const heave=.84*Math.sin(2.11*age-.64)+.16*Math.sin(4.71*age+.35)
  const steer=c.bank+.29*slip+.164*(c.response?.lag??0)
  const sweep=release*(c.lastLineAngle??0)
  const whip=side*(takeoff*(.16+.265*drive)+push*.289+release*(.324+.205*load)+opened*.31+.208*row)
  // Head and shoulder line spot the exit. The hips and trailing leg catch
  // up later. Stay on the same quaternion arc while recovering from a reel.
  const inverted=smooth(.54,.99,c.lastInversion??0)*release*smooth(.586,.386,age)
  // A falling body progressively turns into the slipstream. Preserve
  // the broad, readable silhouette just after a jump or a line release.
  // The last part of the dive narrows and reaching for the next web has
  // a definite leading side. This is driven by trajectory, not a loop.
  const plunge=smooth(-8,-36,s.vel.y)*smooth(.57,1.66,age)*free
  const slope=Math.atan2(-s.vel.y,Math.max(4,speed))
  // A high release can coast for several seconds. Estimate the launch
  // speed under gravity to distinguish that arc from a short rooftop hop.
  // The falling vertical speed cues one change of lead. The eyes find
  // the descent before the chest tips over and the heels float up last.
  const up=s.vel.y
  const coast=smooth(12,26,up+9.81*age)*smooth(.56,1.34,age)*smooth(-15,-4,up)*(1-springOut)*free
  const climb=smooth(7,49,up),spot=pulse(-6,4.8,20,up)
  const crest=smooth(12,-1,up),float=pulse(-11,-1.5,8,up)
  const shoulder=smooth(34,8,up),palm=smooth(31,5,up),step=smooth(28,4,up)
  const cruise=mix(.418+.574*drop+.274*air-.55*rise+.043*flight,
    1.454+.866*slope+.043*heave,plunge)
  const pitch=mix(cruise+.193*push+.079*release+.262*foil+.14*opened,
    .67-.41*drive,takeoff)+springOut*(.143-.175*height)-.073*row+coast*(.123*crest-.13*climb)
  const lean=mix(pitch,.056,inverted)*free-.164*extension
  const bank=(steer+side*(.109*heave-.129*takeoff-.208*push+.171*opened+coast*(.117-.186*shoulder))+.265*sweep)*free
  const yaw=(.074*flight-.087*slip-.135*sweep+.058*side*takeoff)*free
  const chestTurn=-(.118+.115*flight)*side-whip+.176*sweep+.225*side*extension+coast*side*(.341-.525*shoulder)
  const gaze=mix(-.72*lean+.029-.076*drive+.054*drop-.221*springOut*height,-.639-.058*heave,plunge)
  p.body(v(.026*heave-.036*side*takeoff,.964-.066*takeoff*(1-drive)+.024*recoil-.086*prep,
    .032*takeoff-.041*release+.044*prep),turn(lean,yaw,bank),
    turn(.089+.123*row+.173*drive*takeoff+.071*opened+.091*prep-.126*extension,
      (.143+.067*heave-coast*(.304-.452*step))*side+.303*whip-.082*sweep,-.075*side-.167*bank),
    turn(-.123-.127*row+.092*takeoff-.081*recoil*release+.34*prep+.071*coast*crest,
      chestTurn,.071*side+.094*whip-.041*sweep),
    turn(gaze+coast*(.218*spot-.303*climb),
      (.119+coast*(.267*shoulder-.181))*side-.132*yaw+.254*slip+.31*(c.response?.look??0),-.38*bank))
  for(const i of SIDES) {
    const lead=i===side
    const stagger=lead?1:-1
    const stride=(lead?.57:.17)+.156*flight*stagger+.084*steer*i
    const splitKnee=lead?-.057:.061
    const tuck=(lead?.21:.063)*drive*takeoff+(lead?.118:.026)*push
    const ankle=v(i*(.166+.068*stride+.041*heave*stagger+.087*drop),
      -.846+.301*stride+.076*rise+tuck,
      .241-.472*stride+.13*drop+.064*heave*stagger)
    if(takeoff)ankle.lerp(lead?v(i*.18,-.557+.239*drive,-.126-.247*drive):
      v(i*.138,-.741-.079*drive,.33+.079*drive),takeoff)
    if(press&&!lead)ankle.lerp(v(i*.194,-.63,.159),press)
    if(release){
      const scissor=smooth(.086,.568,age)
      const bend=lead?1-scissor:scissor
      ankle.lerp(v(i*(.204+.095*recoil),-.784+.349*bend+.109*recoil,.184-.473*bend+.053*split),release)
    }
    if(kick){
      // The knee on the gripping side unfolds first. The opposite foot
      // trails in the slipstream as the throwing arm clears the hip.
      const out=smooth(-.036,.246,age)
      ankle.lerp(lead?v(i*(.267-.07*out),-.297-.436*out,-.339-.216*out):
        v(i*.192,-.761+.062*drive,.417-.215*reach),kick)
    }
    if(push)ankle.lerp(lead?v(i*.26,-.437,-.296):v(i*.138,-.778,.371),push)
    if(springOut){
      const fold=lead?1-exchange:exchange
      ankle.lerp(v(i*(.138+.118*fold+.076*row),-.818+.31*fold+.088*row,
        .369-.581*fold-.084*row),springOut)
    }
    if(opened)ankle.lerp(lead?v(i*.232,-.502-.148*split,-.273):v(i*.188,-.683,.205),opened)
    if(foil)ankle.lerp(v(i*.207,-.812+.065*stagger,.119+splitKnee),foil)
    const knee=lead?1-step:step
    if(coast)ankle.lerp(v(i*(.14+.102*knee+.067*float),-.836+.37*knee+.078*float,
      .233-.5*knee+.133*float),.84*coast)
    if(plunge)ankle.lerp(v(i*(.117+.048*stagger*heave),-.832+stagger*(.046+.03*flight),
      .105+.069*stagger+.069*heave),plunge)
    if(prep)ankle.lerp(v(i*.215,-.653,.224*i),prep)
    p.leg(i,ankle,v(i*(.378+.239*stride+.142*recoil*release),.173+.18*tuck,-1),
      turn(mix(.706+.159*drop+.089*stagger*heave+.127*drive+.157*foil+coast*(.217-.407*knee),i>0?.39:.11,prep),
        .192*i+.038*flight,.123*i-.095*bank))

    // Prescribe the two segment directions, then resolve their exact
    // lengths. The elbow trails the shoulder and the wrist follows a
    // wider arc. This also avoids the palms-up pose of a single fixed pole.
    const lag=.8*Math.sin(age*2.86-.27)+.2*Math.sin(age*1.58+.23*i)
    // Freefall has a leading palm and a trailing palm. The sweep catches
    // up after a release and reverses slowly as the opposite knee rises.
    const catchAir=.68*Math.sin(2.05*age-.28)+.32*Math.sin(3.46*age+.061*i)
    const scoop=stagger*(.131+.172*catchAir)
    const lift=.083*lag*stagger+.223*steer*i+.098*drop+scoop+.158*(c.response?.kick??0)
    const upper=v(i*(.831+.127*air),.027+lift,.211+.089*stagger+.046*lag)
    const lower=v(i*(.778-.137*scoop),-.256+.926*lift,-.412-.164*stagger-.101*flight-.183*catchAir)
    if(takeoff){
      upper.lerp(lead?v(.562*i,-.73+.392*drive,.634+.217*drive):v(.49*i,-.331+.54*drive,-.692),takeoff)
      lower.lerp(lead?v(.392*i,-.86+.46*reach,-.073+.332*drive):v(-.166*i,.608+.034*drive,-.697),takeoff)
    }
    if(press){
      upper.lerp(lead?v(i*.761,-.695,.541):v(i*.824,-.546,-.078),press)
      lower.lerp(lead?v(i*.39,-.87,-.162):v(i*.299,.012,-.998),press)
    }
    if(release){
      const send=smooth(.014,.482,age),follow=smooth(.096,.603,age)
      upper.lerp(lead?v(i*(.411+.391*send),.814-1.19*send,.114+.394*send):
        v(i*.566,-.192+.486*reach,-.467+.283*split),release)
      lower.lerp(lead?v(i*(.174+.407*follow),.941-1.417*follow,-.268+.616*follow):
        v(-i*.065,.49-.738*split,-.873),release)
    }
    if(kick){
      // Keep the forearm long through the pull. Follow the elbow down
      // and out in an arc, with the palm passing in front of the ribs
      // before it can drift aft into the free-flight position.
      const pull=smooth(.024,.34,age),follow=smooth(.083,.452,age)
      const angle=.924-2.643*follow
      upper.lerp(lead?v(i*(.554+.097*pull),.517-1.04*pull,.492+.181*pull):
        v(i*.716,.073+.158*drive,-.563),kick)
      lower.lerp(lead?v(i*(.197+.342*follow),Math.sin(angle),-Math.cos(angle)):
        v(i*.139,.383-.258*reach,-.833),kick)
    }
    if(push){
      upper.lerp(lead?v(.569*i,.414-.66*reach,.528):v(.637*i,-.217,-.639),push)
      lower.lerp(lead?v(.332*i,.721-1.09*reach,-.468):v(-.061*i,.496,-.803),push)
    }
    if(springOut){
      const lag=smooth(lead?.063:.018,lead?.643:.58,arc)
      upper.lerp(lead?v(i*(.868-.393*exchange),-.173-.318*exchange,.411-.913*exchange):
        v(i*(.812-.313*exchange),.052-.575*exchange,-.273+.933*exchange),springOut)
      lower.lerp(lead?v(i*(.771-.572*lag),-.524+.784*lag,-.289-.59*lag):
        v(i*(.628-.23*lag),.164-.975*lag,-.733+.561*lag),springOut)
    }
    if(opened){
      upper.lerp(lead?v(.724*i,.081,.487):v(.487*i,-.347,-.629),opened)
      lower.lerp(lead?v(.287*i,-.747,-.102):v(.152*i,.746,-.769),opened)
    }
    if(foil){
      // Draw in one forearm, then the other to unload the membranes.
      // The elbows sweep aft before the palms spread to balance the fall.
      const gather=from==='glide'?pulse(.01,lead?.174:.217,.492,age):0
      upper.lerp(v(i*(.949-.35*gather),.164-.807*gather,.238+.262*gather),foil)
      lower.lerp(v(i*(.905-.622*gather),-.077+.251*gather,-.234-.657*gather),foil)
    }
    if(coast){
      // The trailing hand comes through as the opposite knee gathers.
      // Keep the elbow bent and open both sleeves across the crest.
      const arm=lead?shoulder:1-shoulder,hand=lead?palm:1-palm
      upper.lerp(v(i*(.552+.29*crest),-.859+1.31*arm+.361*crest,.669-.72*arm),.79*coast)
      lower.lerp(v(i*(.388+.263*crest),-.841+1.62*hand+.14*crest,-.131-.626*hand),.79*coast)
    }
    if(plunge){
      // One hand cuts through the air, the other trails the hip. Avoid
      // collinear elbow directions even as the lead shoulder reaches out.
      const draw=.5+.5*catchAir
      upper.lerp(lead?v(i*(.472+.204*draw),.695+.12*draw,.29+.12*flight):
        v(i*(.39+.25*draw),-.774+.097*draw,.434+.092*heave),plunge)
      lower.lerp(lead?v(i*(.26+.186*draw),.922,-.23-.118*heave):
        v(i*.163,-.966,-.123+.078*flight),plunge)
    }
    if(prep){
      // Keep the trailing elbow behind its wrist as the torso pitches
      // upright. Collinear segments can flip the sleeve on final approach.
      upper.lerp(i>0?v(.58,-.78,.36):v(-.673,-.583,.677),prep)
      lower.lerp(i>0?v(.25,-.55,-.789):v(-.317,-.673,-.178),prep)
    }
    upper.normalize()
    lower.normalize()
    const elevation=.043+.153*upper.y+.105*Math.max(0,lower.y)
    const advance=-.161*upper.z-.071*lower.z+.069*upper.y
    const arm=p.arms.get(i)!
    const wrist=v().copy(p.shoulder(i,advance,elevation)).addScaledVector(upper,arm.a).addScaledVector(lower,arm.b)
    const fingers=v().copy(lower).add(v(i*.104,-.139+.16*lag,-.019)).normalize()
    const loosen=line?saturate((age+(lead?.016:.037))/.148):.57+.24*lag+.13*air-row*(lead?.315:.114)
    p.arm(i,wrist,upper,{protract:advance,lift:elevation,
      grip:'open',gripFrom:line?'grasp':'relax',gripProgress:loosen,fingerLag:.27,
      back:v(.43*i,.787,.516),fingers,fingerStrength:.75})
  }
}
function streamline(p:Pose,s:MotionState,c:Clock) {
  if(s.mode==='glide')return glidePose(p,s,c)
  const dive=s.mode==='dive'
  const drift=Math.sin(3.07*c.time)
  const speed=Math.hypot(s.vel.x,s.vel.z)
  const slope=Math.atan2(-s.vel.y,Math.max(3,speed))
  const open=c.prep??0
  const fold=4*open*(1-open)
  const spread=smooth(0,1,open)
  const brake=4*spread*(1-spread)
  const wind=.68*Math.sin(2.67*c.time+.69)+.32*Math.sin(4.86*c.time+.29)
  const cut=dive?smooth(.24,1.7,s.age)*(1-open):0
  const spear=dive?pulse(.043,.45,1.22,s.age)*(1-open):0
  // Exit a plunge with the eyes and firing shoulder. A hand can aim at
  // the selected building while the rest of the body is still falling.
  const drive=s.mode==='burst'?(1-open)*(1-smooth(.16,.91,s.phase)):0
  // The first push still belongs to the loaded stance. Lift the chest
  // before the rear toe kicks through, then punch into the flight path.
  const launch=s.mode==='burst'?c.charge:undefined
  const step=launch?.grounded?1-smooth(.029,.144,s.age):0
  const strike=launch?pulse(.032,.169,.399,s.age):0
  const extend=launch?1-smooth(.027,.237,s.age):0
  const draw=dive?(c.reach??0)*(1-open):0
  // The forecast can select the opposite glove. Let the existing dive
  // roll and scissor cross over gradually as that arm takes the lead.
  const casting=draw&&c.reachHand?c.reachHand:c.previousSide
  const windSide=mix(c.previousSide,casting,smooth(0,.61,draw))
  const yawLead=windSide*smooth(.037,.84,draw)
  const uncoil=smooth(.072,1,draw)
  const anticipate=smooth(0,.71,draw)
  const swoop=dive?smooth(.36,1.25,s.age)*(1-open):0
  const roll=windSide*(.109+.084*wind)*swoop
  const pitch=(dive?mix(2.14+.546*slope,1.372+.092*slope,uncoil):1.33+.56*slope)*(1-open)
  // Fold at the waist first, then reach with staggered feet and one glove.
  // The head finds the landing before the pelvis completes its rotation.
  p.body(v(-.09*yawLead,.948-.115*open-.065*anticipate-.094*step,.051*open-.054*anticipate),
    turn(pitch-.348*step,.056*windSide*cut+.044*(c.response?.lag??0)-.22*yawLead,
      c.bank*(1-open)+.104*wind*cut-.148*spear*windSide+roll+.32*yawLead+.132*strike),
    turn(.07+.29*fold+.12*open+.274*anticipate,.03-.13*open+.041*wind*(1-open)+.104*swoop*windSide+.194*yawLead+.168*strike,-.021-.099*yawLead),
    turn(-.126+.435*open+.35*fold-.238*anticipate+.231*step,-.082-.052*wind*(1-open)-.184*yawLead-.171*strike,-.044-.071*open-.147*yawLead),
    turn(mix(dive?-.538:-.903,-.03,open)-.28*fold-.349*anticipate+.263*step,
      .053+.238*c.bank+.079*wind+.28*(c.response?.look??0)+.209*yawLead,-.021-.136*c.bank-.315*yawLead))
  for(const i of SIDES) {
    const same=i===casting
    const lead=.5+.5*i*windSide
    // Scissor the legs around the roll, then fold the knee opposite the
    // casting arm. One leg still trails as the chest turns toward the shot.
    const follow=smooth(same?.39:.157,1,draw)
    const liftKnee=follow*(same?.26:1.24)
    const skew=i*windSide*swoop
    const stride=i<0?drive:0
    const gap=.112+.092*spear+swoop*(.063+.048*wind*i)+follow*(same?.027:.184)
    const ankle=v(i*gap,-.862+.034*i,.158+.043*i*drift)
      .lerp(v(i*.219,-.653,i*.224),spread)
    ankle.z+=mix(-.128,.211,lead)*spear+.051*i*drift*cut
    ankle.z+=skew*(.121+.087*wind)+(same?.13:-.483)*follow
    ankle.y+=.231*liftKnee+.064*skew*drift+.261*stride
    ankle.z+=.169*drive-.667*stride+(i<0?.271:-.236)*step
    ankle.x+=i*(.148*stride+.058*drive)
    ankle.y+=(i>0?.182:.237)*brake
    ankle.z-=.231*brake
    // Control the knee angle directly near extension. A linear inward
    // motion of a nearly straight ankle produces an abrupt knee snap.
    const leg=p.legs.get(i)!,hip=leg.upper.point()
    const knee=mix((i>0?.593:.287)+i*.113*wind,1.34,open)+(i>0?.85:1.04)*fold+
      mix(.136,.643,lead)*spear+(.238+.127*skew*wind)*swoop+.838*liftKnee+1.252*stride
    const reach=Math.sqrt(leg.a**2+leg.b**2+2*leg.a*leg.b*Math.cos(knee))
    ankle.sub(hip).setLength(reach).add(hip)
    p.leg(i,ankle,v(i*(.31+.22*open+.43*follow+.09*swoop),.05+.12*anticipate,-1),
      turn(mix(1.011+.077*i*wind,i>0?.42:.07,open)-.228*liftKnee-.127*skew-.588*stride,.16*i+.094*i*follow,.14*i+.095*yawLead),-.082*follow)

    // Follow the elbow through the entire braking arc, including the first
    // frame a roof enters the probe. Both sleeves remain under tension.
    const full=!dive&&i>0
    const upper=full?v(.162,.982,-.198):v(i*(dive?.36:.503),-.789+.051*i*wind,.492)
    const lower=full?v(-.453,.824,-.173):v(i*(dive?.043:.213),-.982,.076+.047*drift)
    // Start by cutting a path into the drop with one hand, then fold
    // into the slipstream. Open the elbows before the catch, still
    // leaving the braking pose in charge near an approaching surface.
    const handLead=mix(.36,1,lead)*spear
    if(launch&&extend)launchArm(i,i<0?launch.left:launch.right,extend,upper,lower)
    if(dive){
      const spreadArm=(.523+.21*i*wind)*cut*smooth(33,58,-s.vel.y)
      upper.x+=i*spreadArm
      lower.x+=.71*i*spreadArm
      upper.lerp(v(i*.447,.866,.257),handLead)
      lower.lerp(v(i*.161,.824,-.528),handLead)
      upper.x+=.38*i*Math.sin(3.14159*handLead)
      lower.x+=.596*i*Math.sin(3.14159*handLead)
    }
    upper.lerp(i>0?v(.58,-.78,.36):v(-.673,-.583,.677),spread)
    lower.lerp(i>0?v(.25,-.55,-.789):v(-.317,-.673,-.178),spread)
    upper.x+=i*.519*brake
    upper.y+=.33*brake
    lower.x+=i*.473*brake
    lower.y+=.42*brake
    lower.z-=.257*brake
    upper.normalize()
    lower.normalize()
    const lift=mix(full?.28:-.044+.197*handLead,-.067,spread)+.127*brake+(same?.291:.121)*anticipate
    const protract=mix(full?.094:-.21+.278*handLead,i>0?.035:-.091,spread)+
      (same?.369:-.052)*anticipate+.049*skew
    const arm=p.arms.get(i)!
    const shoulder=p.shoulder(i,protract,lift)
    const wrist=v().copy(shoulder).addScaledVector(upper,arm.a).addScaledVector(lower,arm.b)
    const fingers=v().copy(lower)
    const preparing=same&&draw&&s.nextGrip
    if(dive){
      wrist.x+=i*(.139+.071*wind)*swoop
      wrist.z+=.089*skew
    }
    if(preparing){
      // Leave the exact slipstream pose on a shoulder arc. Control the
      // elbow angle independently so the wrist cannot cross its socket.
      const target=p.local(lineDirection(s,preparing,c.heading))
      // A turn can take the predicted hook across the mask. Carry the
      // forearm overhead until the live cast picks its firing shoulder.
      const across=Math.max(0,-i*target.x-.41)
      if(across){
        target.x+=i*across
        target.y+=across+Math.max(0,.47-target.y)*smooth(.018,.29,across)
        target.normalize()
      }
      const sweep=smooth(.015,.913,draw)
      const initial=sub(wrist,shoulder)
      const lengths=arm.a**2+arm.b**2,twice=2*arm.a*arm.b
      const start=Math.acos(Math.max(-1,Math.min(1,(initial.lengthSq()-lengths)/twice)))
      const bend=mix(start,.69,sweep)+.96*4*sweep*(1-sweep)
      initial.normalize()
      const axis=v().copy(initial).lerp(target,sweep)
        .addScaledVector(v(.66*i,0,-.47),Math.sin(PI*sweep)).normalize()
      wrist.copy(shoulder).addScaledVector(axis,Math.sqrt(lengths+twice*Math.cos(bend)))
      // Carry the pole through an outward reach. Rotating directly from
      // the trailing arm to the shot can cross an antipodal singularity.
      const outward=v(i,0,0)
      upper.applyQuaternion(q().setFromUnitVectors(initial,outward))
        .projectOnPlane(outward).normalize().lerp(v(0,-.76,.71),sweep)
        .applyQuaternion(q().setFromUnitVectors(outward,axis))
      fingers.lerp(target,sweep)
    }else if(dive&&!same){
      wrist.lerp(v(.79*i,.29,.485),anticipate)
      upper.lerp(v(.29*i,.11,.91),anticipate)
    }
    fingers.y-=.077*(1-spread)
    fingers.x+=i*.057*wind
    // Follow the forearm through the sweep, then extend into the shot.
    const fingerStrength=preparing?1-smooth(.015,.34,draw)+smooth(.72,.967,draw):1-.73*anticipate
    p.arm(i,wrist,upper,{lift,protract,fingers:fingers.normalize(),fingerStrength,
      roll:preparing?.61*i:0,rollWeight:smooth(.13,.82,draw),
      back:v(.73*i,0,.57).lerp(v(.43*i,.787,.516),spread),
      grip:preparing?'cast':'open',gripFrom:dive?'open':full?'fist':'relax',gripProgress:preparing?anticipate:launch?extend:spread,fingerLag:.146})
  }
}

/** Intersect the proposed hand path with the reach sphere of this arm.
 * Leave enough elbow flexion to avoid the solver's soft extension limit. */
function availableReach(p:Pose,i:Side,start:Vector3,axis:Vector3){
  const arm=p.arms.get(i)!
  const d=sub(start,arm.upper.position),along=d.dot(axis)
  const max=arm.a+arm.b-.016
  return Math.sqrt(Math.max(0,max*max-d.lengthSq()+along*along))-along
}

function swing(p:Pose,s:MotionState,c:Clock) {
  const pin=s.anchors[0]
  if(!pin){airborne(p,s,c);return}
  if(s.anchors.length===2){transfer(p,s,c);return}
  const line=c.response?.corner.read(pin)??pin
  const side=line.side, d=lineDirection(s,line,c.heading)
  const rise=smooth(-4,18,s.vel.y)
  const tension=c.load??line.tension
  const shared=s.anchors.length===1
  const heavy=smooth(.55,.94,tension)
  const curl=smooth(0,1,c.curl??0)
  const squeeze=smooth(.015,.95,s.webDraw??0)*(1-curl)
  // On a shallow forward cast the line never sweeps behind the player
  // before release. Allow the free arm to catch up on time alone.
  const passing=smooth(.147,.913,line.age)*smooth(-.58,.086,d.z+.135*rise+.046*heavy)
  // The free arm reaches for the line before the winch rotates the pelvis.
  // Counterbalance with the other knee as the falling body takes load.
  const gather=smooth(.04,.99,c.pullIntent??0)*smooth(.12,.92,line.age)
  // A regular winch is a succession of short, loaded draws. Lead with
  // the shoulders, follow with the pelvis, then let the arms extend.
  // Keep both gloves on the same axis while the elbows come down.
  const stroke=c.stroke??0
  const loaded=stroke?gather*(1-curl)*smooth(.065,.55,tension):0
  const haul=loaded*(.49-.41*Math.cos(stroke)-.08*Math.cos(2*stroke))
  const follow=loaded*(.5-.5*Math.cos(stroke-.83))
  const planned=shared?Math.max(gather,mix(passing,1,smooth(.31,1.32,line.age)),smooth(0,.45,curl)):0
  // Limit travel both ways. A short snatch cannot teleport the second
  // hand into the grip, or a change in steering throw it away again.
  const step=c.response?.dt??0
  const past=line.age>=(c.lastReach??0)?c.handover??planned:0
  const inbound=step?Math.max(smooth(.28,1.29,line.age),Math.min(planned,past+1.65*step)):planned
  const peel=(c.response?.detach??0)*(1-gather)*(1-smooth(0,.27,c.curl??0))
  const joining=Math.min(inbound,1-peel)
  let join=step?Math.max(past-2.04*step,Math.min(joining,past+2.24*step)):joining
  if(step&&c.response?.extended&&c.response.payout){
    // Ease off the reach-speed limit as the off hand approaches the
    // closing grip. Exact step of ds/dt = rate*tanh((goal-s)/width).
    const rate=joining>past?2.18:1.94,width=.148
    const residual=width*Math.asinh(Math.sinh((joining-past)/width)*Math.exp(-step*rate/width))
    join=mix(join,joining-residual,c.response.extended*c.response.payout)
  }
  c.handover=join
  c.lastReach=line.age
  const invert=smooth(0,.56,c.curl??0)
  const arrival=line.flight??castTime(line.length)
  const attach=smooth(arrival-.024,arrival+.105,line.age)
  const recoil=loadPulse(line.age,line.length,tension,arrival)
  const trail=c.trail??tension
  const catchUp=tension-trail
  const sweep=smooth(8,49,Math.hypot(s.vel.x,s.vel.z))
  const draw=pulse(arrival-.014,arrival+.105,arrival+.35,line.age)*tension+.53*recoil
  // The falling hip uncurls as the foot of the arc approaches. Tangential
  // velocity measures how quickly the rope sweeps about its current pivot.
  const radial=d.dot(toFacing(s.vel,c.heading))
  const angular=Math.sqrt(Math.max(0,s.vel.lengthSq()-radial*radial))/Math.max(3,line.length)
  const drop=smooth(0,24,-s.vel.y)
  const carry=(1-join)*smooth(.09,1.35,line.age)*(.44*drop+.56*smooth(.09,.85,angular))
  const windup=(1-join)*pulse(.063,.49,1.31,line.age)
  const scissor=windup-.84*carry+.24*(1-join)*Math.sin(angular*line.age*1.8+.32)*sweep
  const swingThrough=(1-curl)*smooth(.05,.94,line.age)*smooth(-3,17,-radial)
  // Weight transfers across the ribs as the second hand catches. Close
  // the hips against the loaded web, then send the other knee through.
  // Keep the leg drive alive even on a long, shallow descending cast.
  const pull=join*(1-curl)*(.47+.34*sweep+.19*heavy)
  const brace=pull*pulse(.547,1.268,2.11,line.age)
  const drive=pull*smooth(.973,2.248,line.age)*(.42+.58*drop)*(1-.8*rise)
  const turnIn=pull*(.62*rise+.38*swingThrough)+.78*drive-.61*brace
  const flex=.79*Math.sin(line.age*3.42-.18)+.21*Math.sin(line.age*5.23+.47)
  const response=c.response
  const catchLead=c.diveCatch??0
  const catchRoll=catchLead*side*(1-curl)
  // Let the throwing shoulder find the hook before the falling mass
  // turns. The hips and heels complete the turn as the line loads.
  const plunge=c.plunge??0
  const tail=plunge*smooth(arrival+.175,(line.windup??0)+.039,line.age)
  const wave=response?.wave??0,arcFlex=response?.curl??0
  const wind=response?.wind??0,whip=response?.kick??0,lean=response?.lean??0
  const ribLoad=response?.rib??0,lag=response?.lag??0,twist=response?.twist??0
  const look=response?.look??0
  // Closing on a distant anchor takes up metres of line before the
  // first real load. At street-launch speeds the web cannot yet bank
  // the torso or support a wide squat. Tuck the free knee into the
  // slipstream, then send the opposite heel through as the radius turns.
  const speed=s.vel.length()
  const light=smooth(.228,.912,line.age)*smooth(7,21,speed)*smooth(47,29,speed)*
    smooth(.76,.138,trail)*(1-.86*gather)*(1-smooth(.018,.5,c.curl??0))
  const working=Math.max(.83*light,
    smooth(.16,.86,line.age)*sweep*(1-smooth(0,.84,c.curl??0))*smooth(.037,.236,tension+.18*wind))
  const pedal=(response?.pedal??0)*working,counter=(response?.counter??0)*working
  // Pump into the upswing from the bend in the flight path, not a
  // repeating gait. When the hips pass under the web the high knee
  // opens into a kick. The opposite heel stays behind before following.
  const incline=Math.atan2(s.vel.y,Math.max(.1,Math.hypot(s.vel.x,s.vel.z)))
  const powerRise=smooth(-.354,.119,incline)*smooth(11,46,s.vel.length())*
    smooth(.056,.615,tension)*smooth(.29,1.05,line.age)*(1-smooth(.04,.58,c.curl??0))
  const open=pulse(-.27,.452,1.32,incline)
  const trailFoot=smooth(.41,1.285,incline)
  const power=powerRise*(.387+.613*open)
  // As rope leaves the spool, throw the trailing foot back and roll
  // onto the outside shoulder. A change of support changes the timing.
  const paying=(response?.payout??0)*smooth(.154,.496,line.age)*(1-smooth(.03,.67,c.curl??0))
  const paid=response?.travel??0
  const cross=(response?.cross??0)*(1-smooth(.032,.56,c.curl??0))*(1-.83*paying)*(1-.73*gather)
  const switchLeg=response?.drive??0
  const sweepBack=cross*(2*switchLeg-1)
  // The first shoulder check follows cable travel. A sustained release
  // transfers the load back through the hips, then the other knee. Keep
  // a phase offset so the outside arm has room to clear the rising thigh.
  const extended=response?.extended??0
  const beat=response?.pedal??0,lagged=response?.counter??0
  const change=Math.tanh(1.56*beat-.47*lagged-.46*incline+.31*whip)
  const shift=paying*mix(.93-1.86*smooth(2.47,10.12,paid)-.243*wave,
    -.57*change-.23*beat-.17*lean,extended)
  const lengthen=paying*(.77+.23*sweep)
  const pulseChest=(.092*wave+.093*whip-.053*lean-.082*wind)*(1-curl)+.074*counter
  const pitch=(.59-.226*smooth(.8,.96,-d.z))*tail+catchLead*.51+.203*sweepBack+.112*peel+pulseChest-.79*d.z-.30*rise+.089+.17*catchUp+.057*(1-trail)+.204*scissor-.143*haul+.113*shift+.12*lengthen+
    .136*swingThrough-.132*gather+.092*brace-.107*drive-.217*power
  // On a sharp turn the firing shoulder can still be on the far side
  // of the hook. Roll under that arm until the second glove takes load.
  const acrossHook=smooth(.29,.76,-side*d.x)*smooth(-.41,.33,d.z)*(1-join)*(1-invert)
  // Shoulder through the gap before the legs come round. The ribcage
  // turns past the pole while the hips and eyes counter the roll. Apply
  // this before the two glove targets so the loaded wrist stays planted.
  const pass=(response?.skim.post??0)*(1-curl)*(1-catchLead)
  const bank=.163*pass+catchRoll*.313+.174*sweepBack*side+(.69-.24*light)*d.x+.096*light*counter*side+.48*c.bank+.132*lag+.061*side*arcFlex-.115*side-.075*side*draw-.108*side*turnIn-.156*side*power-.67*side*acrossHook
  const tuck=Math.max(join*(.91-.41*gather*(1-curl)*(1-heavy)),rise*.77)
  // Momentum continues down the legs after the upper hand has caught.
  // Extend the lead boot on the descent, then gather it into the climb.
  const extension=drop*smooth(.44,1.38,line.age)*(1-passing)
  // Flex at the hip first, then let the momentum of the legs carry the
  // pelvis above the shoulders. Leave the boots either side of the web.
  const fold=smooth(0,.84,c.curl??0)
  // The lower hand drives the near hip into the turn. One knee leads
  // the rotation, then its boot opens as the far heel folds behind it.
  // Counter-rotate the shoulders to keep the grip above the sternum.
  const exit=c.reelKick??0
  const switchHip=(2*exit-1)*curl
  const body=turn(mix(pitch,-2.49-.139*rise+.044*flex-.187*exit,curl)+.052*switchHip,
    -.169*catchRoll-.186*sweepBack*side-.63*d.x*curl-.095*turnIn*side+.079*lag-.093*wave*side-.164*side*power+.173*side*switchHip+.182*side*shift,
    mix(bank,(.417+.052*flex)*side,curl)+.216*side*switchHip)
  const torso=turn(mix(-.11-.565*tail-.116*sweepBack-.15*rise-.07*draw-.081*brace+.061*drive-.085*ribLoad+.057*arcFlex-.138*catchLead+.106*power,.21,curl),
    (-.219+.29*tail+.08*join+.137*sweepBack-.172*scissor-.132*turnIn+.087*wave-.128*counter-.113*switchHip-.161*shift)*side-.154*twist+.184*pass)
  const aim=rotated(d,inverse(body))
  // The lower wrist stays aligned with the radius as the shoulder girdle
  // rolls into a stacked grip. Unwind before the inversion on a power reel.
  const axisAtChest=rotated(aim,inverse(torso))
  // A second glove on a side-loaded line crosses the head. Duck toward
  // the lead shoulder and carry both hands in front of the mask as the
  // anchor recedes. Do this before solving reach so neither glove slips.
  const crossBody=smooth(.39,.90,Math.abs(d.x)+.31*d.z)*join*(1-invert)
  const receding=smooth(-.29,.215,d.z)
  const tilt=Math.atan2(axisAtChest.x,Math.max(.32,axisAtChest.y))+.166*side
  const roll=-(.18+.253*tail+.084*draw)*side*(1-join)+Math.max(-.68,Math.min(.68,tilt))*join*(1-invert)
  p.body(v(-d.x*.087-.045*lag+.070*pass,.985-.024*Math.abs(pass)+.03*wave-.042*whip-.045*draw+.017*tuck+.244*curl-.038*gather*(1-curl),d.z*-.071+.048*catchUp+.084*pedal)
      .addScaledVector(d,.086*haul),
    body,
    turn(.127+.128*tail-.149*sweepBack+.151*wave+.117*lean-.147*whip+.23*tuck-.10*catchUp+.29*fold+.128*brace-.103*drive+.166*follow+.108*pedal-.143*power-.195*lengthen,
      (.22+.154*sweepBack+.13*draw+.227*scissor+.18*turnIn+.056*flex*curl-.191*wave+.23*pedal+.189*power+.175*shift)*side+.164*lag,(-.093+.093*turnIn+.101*arcFlex)*side+.082*lag-.118*pass),
    compose(torso,turn(0,0,roll-.088*twist+.063*side*wave)),
    turn(mix(-.66*pitch-.18+.072*drive-.074*draw+.068*arcFlex-.112*whip,.15+.064*flex,curl),
      (.083-.096*sweepBack+.118*turnIn-.112*draw-.093*wave+.111*counter)*side+.11*catchRoll+.073*d.x+.40*look+.112*twist,
      .22*crossBody*side-(.46-.37*crossBody)*bank*(1-curl)-.109*side*switchHip+.103*side*shift-.21*side*acrossHook))
  const together=v().copy(p.chest.position).add(rotated(v(0,.158,-.054),p.chest.rotation))
    .addScaledVector(aim,.395+.033*tension-.039*tuck+.044*gather*(1-curl)*(1-heavy))
  if(curl){
    // Bring the line across the sternum during the inversion.
    const through=smooth(.06,.69,c.curl??0)
    together.lerp(v(.092*aim.x,.283+.243*(1-curl),-.382-.143*Math.sin(PI*curl)),through)
  }
  const other=side===1?-1:1
  const overhead=.18+.103*tension+.077*smooth(.26,.93,aim.y)
  const shoulderRoll=.19-.129*heavy*smooth(.22,.94,aim.y)+.10*join
  const plant=join*(1-invert)
  const leadLift=mix(overhead+.287*tail+.095*join,.032+.111*tension+.079*whip+.066*wave,plant),leadPro=mix(shoulderRoll+.304*tail,.148-.045*arcFlex+.042*twist,plant)
  const freeLift=mix(overhead,.418-.063*wave+.029*ribLoad,plant),freePro=mix(shoulderRoll,.251+.105*crossBody+.063*twist+.057*arcFlex,plant)
  const leadShoulder=p.shoulder(side,leadPro,leadLift)
  const freeShoulder=p.shoulder(other,freePro*join,freeLift*join)
  // Solve for both palm centres on the ray from the chest toward the
  // actual anchor. Stagger the knuckles to leave room for curled fingers.
  const front=.149+(.064+.25*receding)*crossBody
  const base=v().lerpVectors(leadShoulder,freeShoulder,.5).add(rotated(v(0,.012,-front),p.chest.rotation))
  const anchorPoint=p.local(toFacing(sub(line.point,s.pos),c.heading).sub(p.base))
  const axis=sub(anchorPoint,base).normalize()
  const across=sub(leadShoulder,freeShoulder).projectOnPlane(axis)
  if(across.lengthSq()<.001)across.copy(rotated(v(0,0,-1),p.chest.rotation)).projectOnPlane(axis)
  across.normalize()
  const leadHand=p.hands.get(side)!,freeHand=p.hands.get(other)!
  const leadAim=v().copy(axis).multiplyScalar(Math.cos(.168)).addScaledVector(across,-Math.sin(.168))
  const leadBack=v().copy(across).applyAxisAngle(leadAim,-.81*side)
  const leadFrame=leadHand.frame(leadAim,leadBack)
  const freeAim=v().copy(axis).multiplyScalar(Math.cos(.50)).addScaledVector(across,Math.sin(.50))
  const freeFrame=freeHand.frame(freeAim,v().copy(across).negate().applyAxisAngle(freeAim,.42*side))
  const leadGoal=sub(base,rotated(leadHand.gripPoint,leadFrame))
  const freeGoal=sub(base,rotated(freeHand.gripPoint,freeFrame)).addScaledVector(axis,.111)
  const available=Math.min(availableReach(p,side,leadGoal,axis),availableReach(p,other,freeGoal,axis))
  const taut=cross*heavy*smooth(.23,.81,switchLeg)
  const bend=Math.max(0,.024*wave+.021*arcFlex+.053*whip+.018*ribLoad)*(1-curl)*join*(1-.89*taut)+
    .068*light*(.54+.46*counter)*join
  const middle=v().copy(base).addScaledVector(axis,available+.0555-bend-.143*haul*join-.041*paying*(.5+.5*wave)-.112*squeeze*(1-.76*haul)).lerp(together,invert)
  // The shoulders follow the new load over several frames. Keep the
  // spacing between closed gloves on the physical strand throughout.
  const contactPoint=pin===line?anchorPoint:p.local(toFacing(sub(pin.point,s.pos),c.heading).sub(p.base))
  const strand=sub(contactPoint,middle).normalize()
  // The leading hand catches first, the trailing hand slides onto the
  // same line during the backswing, then the legs tuck into the ascent.
  for(const i of SIDES){
    const lead=i===side
    const anchor=s.anchors.find(a=>a.side===i)
    const raised=lead||!!anchor?1:join
    // The collarbone elevates and retracts as the arm moves overhead.
    // Maintain a distinct shoulder plane for the trailing hand.
    const lift=(lead?leadLift:freeLift)*raised
    const protract=(lead?leadPro:freePro)*raised
    const shoulder=p.shoulder(i,protract,lift)
    const solo=v().copy(shoulder).addScaledVector(aim,
      .549-.044*recoil-.016*attach+.027*tension-.104*squeeze)
    const underhand=lead?0:(1-curl)*smooth(.015,.5,gather)
    const pole=v(i*(.29+.42*raised),.11-.09*raised,.91-.201*raised)
      .lerp(v(i*(.32+.51*raised),.11-.17*raised,.91-.487*raised),plant)
    // Sweep the elbow below the wrist, out of the way of the mask.
    pole.y-=.82*underhand+(1-curl)*(.161*wave*(lead?1:-1)+.119*whip)
    // As a hand-held line passes overhead the shoulder rolls forward.
    // Keep the underhand pole clear of the receding wrist axis.
    pole.z-=(.37+.521*smooth(.215,.49,d.z))*underhand
    pole.lerp(v(.95*i,-.43*underhand,0),invert)
    if(!lead)pole.z-=.61*crossBody*receding
    pole.z-=1.04*invert*(1-invert)*underhand
    const hand=lead?leadHand:freeHand,frame=lead?leadFrame:freeFrame
    // Keep the shooting palm lower so the cable never has to jump hands.
    const center=v().copy(middle).addScaledVector(strand,lead?-.0555:.0555)
    const settle=mix((lead?.86:.47+.254*taut)*smooth(.66,.98,join),1,invert)
    if(settle>0){
      // Solve the two-link reach through to the grip, then turn the
      // hand with its forearm so the reel cannot fold the wrist back.
      const limb=p.arms.get(i)!
      const toward=sub(center,shoulder)
      const length=Math.max(.14,toward.length()),radius=limb.b+hand.gripPoint.length()
      toward.normalize()
      const slide=(length*length+limb.a*limb.a-radius*radius)/(2*length)
      const height=Math.sqrt(Math.max(.0004,limb.a*limb.a-slide*slide))
      const plane=v().copy(pole).projectOnPlane(toward).normalize()
      const elbow=v().copy(shoulder).addScaledVector(toward,slide).addScaledVector(plane,height)
      const dir=sub(center,elbow).normalize()
      const oldGrip=rotated(hand.gripPoint,frame).normalize()
      const bend=q().setFromUnitVectors(oldGrip,dir)
      frame.premultiply(q().slerp(bend,settle))
    }
    const target=sub(center,rotated(hand.gripPoint,frame))
    const rest=v(i*(.525+.177*carry),.077-.101*rise-.095*draw+.311*scissor-.131*swingThrough,.332+.078*rise+.121*catchUp-.184*carry)
    if(!lead&&peel)rest.lerp(v(.762*i,.287-.24*rise,.493+.195*wave),peel)
    // Brace against the air with the free elbow while the valve hand
    // sights the facade. Give the fabric actual span before it takes load.
    if(!lead&&pin.airBrake)rest.lerp(v(.80*i,.286+.077*wave,.167),s.flare??0)
    if(!lead&&!anchor&&i*pass<0){
      // Fold the free forearm along the ribs, then let the wind reopen
      // the hand. The other palm may still need to meet it on the rope.
      const fold=-i*pass*(1-(s.flare??0))
      rest.lerp(v(.275*i,-.052,.218),fold)
      pole.lerp(v(.136*i,.04,.88),fold*(1-join))
    }
    const reach=v(i*(.778-.22*gather),.57-.085*gather,-.145-.26*gather)
    // A web under load cannot fold the casting elbow before the other
    // hand arrives. Turn on the shoulder's reach sphere, then take the
    // weight across both palms. Bring the second hand in fingers first.
    const take=smooth(.19,.966,join)
    const close=smooth(.708,.997,join)
    const contact=smooth(.162,.966,join)
    const extending=rest.lerp(reach,smooth(.013,.68,join)).lerp(target,contact)
    const wrist=lead?solo:anchor?solo:extending
    const releasing=Math.max(paying,smooth(.035,.38,peel))
    if(!lead&&!anchor&&releasing){
      // The free palm sweeps on a radius. A straight interpolation from
      // the grip to the side shortens the forearm and then hits the elbow
      // stop while the glove is still receding.
      const arm=p.arms.get(i)!
      const radius=(arm.a+arm.b)*(.916+.028*wave-.073*Math.sin(PI*join))
      const amount=releasing*smooth(.942,.609,join)
      wrist.lerp(sub(wrist,shoulder).setLength(radius).add(shoulder),amount)
    }
    if(lead&&join>0){
      const radius=mix(solo.distanceTo(shoulder),target.distanceTo(shoulder),close)
      wrist.lerp(target,take).sub(shoulder).setLength(radius).add(shoulder)
    }
    const thumb=v().copy(aim).multiplyScalar(.91).add(v(-i*.39,0,0)).normalize()
    p.arm(i,wrist,pole,
      {lift,protract,grip:'grasp',gripFrom:lead||anchor?'cast':'open',
       castExtension:lead?smooth(arrival+.094,arrival,line.age):0,
       catchFrame:frame,catchWeight:smooth(.49,.988,join),
       fingers:thumb,fingerStrength:join*.353,
       gripProgress:lead||anchor?attach:smooth(.629,.998,join),roll:i*(.35-.21*raised-.31*join+.47*(1-attach)*raised)})
    const step=.253*drive-.079*brace
    const raisedKnee=lead?1-.39*swingThrough-step:.10+.43*swingThrough+step
    const y=-.799+.307*raisedKnee+.178*tuck+(lead?.105:-.077)*draw+.07*catchUp+(lead?.164*scissor:.254*carry)
    const z=.245-.54*raisedKnee-.185*tuck-.104*rise+.194*catchUp+(lead?-.046:.142)*sweep*(1-tuck)+(lead?-.15*scissor:-.345*carry)
    const ankle=v(i*(.213+.067*raisedKnee+.057*scissor+.058*brace),
      y+(lead?-.127:.063)*drive,z+(lead?.163:-.107)*drive)
    if(lead){ankle.y-=.247*extension;ankle.z+=.141*extension}
    if(loaded) {
      ankle.y+=lead?.085*follow:-.065*follow
      ankle.z+=lead?-.127*follow:.143*follow
      ankle.x+=i*.032*haul
    }
    if(working&&response){
      // Change which knee leads as the hips move under the anchor.
      // The far boot trails through the air, then passes the other leg.
      const advance=.5+(lead?-.5:.5)*response.pedal
      const extended=v(i*(.126+.162*advance),-.843+.523*advance,.284-.803*advance)
      ankle.lerp(extended,working*(.595-.087*loaded))
      if(light>0){
        const gatherKnee=smooth(.08,.916,advance)
        const feet=v(i*(.119+.13*gatherKnee)+.077*d.x,
          -.858+.55*gatherKnee+.035*wave,.32-.586*gatherKnee+.122*arcFlex)
        ankle.lerp(p.local(feet),light*.79)
      }
    }
    if(catchLead>0){
      const hooked=v(i*(lead?.182:.36),lead?-.807:-.418,lead?.29:-.302)
      ankle.lerp(hooked,catchLead)
    }
    if(plunge){
      const follow=plunge*smooth(arrival+(lead?.222:.16),(line.windup??0)+.023,line.age)
      ankle.lerp(lead?v(i*.213,-.637,.547):v(i*.344,-.526,.213),follow)
    }
    if(fold) {
      const reach=lead?exit*(.64+.36*exit):(1-exit)*(1-.44*exit)
      const sweep=Math.sin(PI*exit)
      // Leave space beside the cable for the trailing calf. The toe
      // arcs around the knee instead of sliding along a straight chord.
      const target=v(i*(.301-.135*reach+(lead?.083:-.051)*sweep+.037*flex),
        -.243-.549*reach+.043*flex+(lead?.055:-.177)*sweep,
        -.142+.321*reach-.22*sweep+(lead?-.065:.078)*flex)
      ankle.lerp(target,fold)
    }
    const knee=v(i*(.47+.22*raisedKnee+.26*fold),.18+.35*fold,-1)
    knee.x+=i*((lead?-.237:.237)*switchHip+(lead?.164:-.217)*curl)
    knee.x*=1-.215*light
    knee.z+=fold*.27
    let ankleKick=(response?.leg(i,body,ankle,knee,fold)??0)+(lead?.24:-.24)*switchHip+
      (lead?.193:-.193)*light*counter
    if(powerRise){
      // Measure the sweep in the travel frame. Re-applying the torso's
      // bank here hides the two legs behind one another in a fast turn.
      const angle=lead?.474+.91*incline+.629*open+.254*counter:
        -.764+.532*incline+1.162*trailFoot-.214*pedal+.092*whip
      const length=lead?.691+.137*open-.134*trailFoot:.672+.141*trailFoot+.049*counter
      const goal=v(i*(lead?.283+.143*open+.066*trailFoot:.224-.061*trailFoot),-length*Math.cos(angle),-length*Math.sin(angle))
      goal.x+=.086*lag
      ankle.lerp(p.local(goal),powerRise*(.612+.152*open))
      knee.x*=1+(lead?.186:-.51)*powerRise
      knee.y+=powerRise*(lead?.289*open:-.146)
      ankleKick+=powerRise*(lead?-.296*open:.309*(1-trailFoot))
    }
    if(cross>.0001){
      // Unfold both legs into the relative wind, then drive the outside
      // knee through. Work in the travel frame so a bank cannot hide the
      // sweep. Keep the heels separated through the instant they pass.
      const advance=lead?1-smooth(.005,.664,switchLeg):smooth(.275,.975,switchLeg)
      const windBack=.104+.237*smooth(46,77,speed)
      const bend=saturate(advance+.107*(lead?-counter:pedal))
      const slip=v(i*(.185+.126*bend)-.14*lag,
        -.828+.519*bend+.069*wave,
        .237+windBack-.948*bend-.085*arcFlex)
      ankle.lerp(p.local(slip),cross*.843)
      knee.x*=1+cross*(.566*bend-.16)
      knee.y+=cross*(.35*bend-.16)
      ankleKick+=cross*(.29-.53*bend-.139*whip)
    }
    if(paying>.0001){
      const check=lead?1-smooth(1.28,7.32,paid):smooth(5.41,12.69,paid)
      const drive=lead?smooth(.29,-.82,change):smooth(-.067,.85,change)
      const transfer=mix(check,drive,extended)
      const bend=saturate(.068+.787*transfer+(lead?1:-1)*(.114*wave-.134*whip))
      const drift=(lead?.11:-.09)*mix(Math.sin(1.33+.296*paid),-.85*lagged,extended)
      const air=v(i*(.157+.138*bend+.043*flex),
        -.788+.523*bend+.117*lean+drift,
        .409-.861*bend-.18*incline+(lead?-.073:.14)*sweep+.135*wind)
      air.x+=.14*lag
      const extension=paying*(.865-(.275-.197*extended)*powerRise)
      ankle.lerp(p.local(air),extension)
      knee.x*=1+extension*(.39*bend-.44)
      knee.y+=extension*(.39*bend-.132)
      ankleKick+=extension*(.317-.473*bend-.247*whip)
    }
    if(squeeze){
      ankle.lerp(lead?v(i*.266,-.29,-.33):v(i*.18,-.78,.287),.76*squeeze)
      knee.x+=i*.137*squeeze
      ankleKick+=(lead?-.37:.14)*squeeze
    }
    const foot=turn(.72+.31*rise+.28*fold+.141*turnIn+.091*flex*fold+ankleKick+(lead?.146:-.146)*counter,
      i*(.18+.149*raisedKnee+.145*arcFlex),.116*i+.137*lag+.167*ankleKick*i)
    response?.skim.gather(i,body,ankle,knee,foot,(1-fold)*(1-catchLead))
    p.leg(i,ankle,knee,foot,-.114*ankleKick)
  }
}

export function wall(p:Pose,s:MotionState,c:Clock,normal=s.wallNormal,climb=s.clinging) {
  const wall=toFacing(normal,c.heading).normalize()
  const yaw=c.wallHeading===undefined?(wall.lengthSq()>.1?Math.atan2(-wall.x,wall.z):0):
    c.wallHeading-c.heading
  const surface=turn(0,yaw)
  const relief=c.wallFace
  const stand=c.wallDepth??0
  if(climb) {
    // A diagonal pair advances while the opposite pair holds. The linear
    // part of each path cancels the actual displacement of the root.
    const phase=c.wallPhase??0, dx=c.wallX??0, dy=c.wallY??1
    const weight=Math.sin(TAU*(phase-.02)), shift=.038*weight
    const breathing=.008*Math.cos(c.time*2.06)
    const offset=.032+breathing+stand
    p.body(v(shift,.941,offset).applyQuaternion(surface),surface,
      turn(.215,-.193*weight,.114*dx),turn(.177,.176*weight,.214*dx),
      turn(-.41*dy,.526*dx,.096*weight))
    for(const i of SIDES){
      for(const hand of [true,false]){
        const t=(phase+((i===1)===hand?0:.5))%1
        const release=saturate((t-.506)/.494)
        // Cubic recovery matches stance speed at both ends.
        const along=(.2825-t+smooth(0,1,release))*.944
        const free=Math.sin(PI*release)**2
        if(hand) {
          const wrist=v(i*(.236+.051*free)-shift+dx*along,.614+dy*along,-.364-offset+.126*free)
          if(relief){
            const contact=holdDepth(relief,wrist.x+shift+(.024-.051*free)*i,wrist.y+1.025,true,dx,dy,release)
            wrist.z+=contact*(1-.322*free)
          }
          p.arm(i,wrist,v(i*.91,-.44,.55+.34*Math.abs(dx)+.23*stand),{grip:'brace',protract:.141,
            lift:.166+.205*dy*along,palmLock:true,back:v(0,0,1),fingers:v(.23*i+.28*dx,1,-.045+.19*free).normalize()})
        } else {
          const sole=v(i*(.222+.028*free)-shift+dx*along,-.466+dy*along,-.298-offset+.111*free)
          if(relief)sole.z+=holdDepth(relief,sole.x+shift-i*.028*free,sole.y+.989,false,dx,dy,release)*(1-.247*free)
          p.leg(i,sole,v(i*.936,.244,-.396),turn(-PI*.5+.144*free,0,.168*i))
        }
      }
    }
    return
  }
  const tangent=toFacing(s.vel,c.heading+yaw)
  const traverse=Math.max(-1,Math.min(1,tangent.x/18))
  const cycle=c.stride*TAU
  const push=c.push??0
  const step=mix(Math.cos(cycle),1,push)
  // Solve in the wall's tangent frame. Climbing into a diagonal wall and
  // moving sideways along it have the same contact plane, no mode switch.
  p.body(v(0,.951,.021+stand).applyQuaternion(surface),surface,
    turn(.108+.174*push,-.146*step+.157*traverse,.092*traverse),
    turn(.217+.115*push,.151*step+.12*traverse,.174*traverse),turn(-.558,.419*traverse))
  for(const i of SIDES) {
    const f=i*step
    // The glove and opposite sole bear weight together. Their measured
    // wrist and ankle offsets include the 21 mm stand-off of the pelvis.
    const swing=i*Math.sin(cycle),free=smooth(.015,.862,swing)
    const release=smooth(.004,.98,-swing)
    const boot=v(i*.192-.128*f*traverse,-.459-.256*f,-.319+.103*free)
        .lerp(i===1?v(.174,-.846,-.17):v(-.18,-.31,-.21),push)
    const range=Math.min(.62,.17+.014*s.vel.length())
    boot.z+=((relief?.at(boot.x,boot.y+.98,.088,.174,range)??0)-stand)*(1-push)
    p.leg(i,boot,v(.795*i,.194,-.512),turn(-PI*.5+.158*free+.655*push,.109*i*free,.168*i+.104*traverse*free))
    const angle=.038+.215*release+.21*push+(i<0?.515*pulse(0,.35,.63,push):0)
    // Draw the front fingers below the coping before the final push.
    const reach=.628+.191*f-.13*smooth(.01,.17,push)*smooth(0,1,f)
    const sweep=-i*.095-.26*traverse-(i<0?2.39*smooth(.087,.685,push):0)
    const normal=v(0,0,1)
    const fingers=v(Math.sin(sweep),Math.cos(sweep),-Math.sin(angle)).normalize()
    const hand=v(i*.287+.063*f*traverse,reach,-.382+.105*release)
        .lerp(i===1?v(.271,.708,-.294):v(-.604,.183,.107),push)
    hand.z+=((relief?.at(hand.x,hand.y+1.034,.087,.121,range)??0)-stand)*(1-push)
    p.arm(i,hand,v(i*.836,-.245+.28*push,.98),{grip:'brace',protract:.14,lift:.114+.106*f,
      back:normal,fingers,palmLock:true})
  }
}

/** Clear the parapet by driving one knee over it while the other leg
 * finishes pushing. The rig remains airborne throughout the vault. */
function vault(p:Pose,s:MotionState,c:Clock) {
  const through=smooth(.02,.89,s.phase)
  const draw=pulse(.02,.356,.95,s.phase)
  const high=s.vaultRise??0
  p.body(v(0,.962-.109*draw,.056*high-.041*draw),turn(.118+.557*through*(1-high),0,c.bank*.33),
    turn(.13+.15*draw-.072*high,-.109,.064),turn(.21+.31*draw-.18*high,.252,-.083),
    turn(-.281-.24*through-.086*high,.116))
  for(const i of SIDES) {
    const lead=i<0
    p.leg(i,v(.224*i,lead?-.236-.226*through:-.806+.278*draw,lead?-.407:.208+.122*draw),
      v(i*.66,.24,-1),turn(lead?.146:.947,.21*i))
    p.arm(i,lead?v(-.437,.12+.229*through,.279):
      v(.357,.796-.662*through,-.382+.37*through),v(i*.736,-.201,.67),
      {grip:'open',lift:lead?.02:.17*(1-through),back:v(i*.16,.77,.34)})
  }
}

function groundAction(p:Pose,s:MotionState,c:Clock) {
  const f=pulse(-.31,.286,1,s.phase)*(.55+.45*smooth(4,21,s.impact))
  const light=smooth(13,5,s.impact)
  p.body(v(.052*f,.912-.524*f,.142*f),q(),turn(.086+.269*f,.157),
    turn(.114+1.051*f,-.31*f,.18*f),turn(.067+.25*f,.043))
  for(const i of SIDES){
    p.plant(i,i*(.169+.147*f),i*.327*f,.48*i*f,i===1?.673*f:.13*f,
      v(i*.68,.11,-1))
    // A light step needs balance, leaving the leading palm above the knee.
    // Let the free elbow trail the hip as the hand lowers beside the thigh.
    const lead=i===1,settle=lead?0:smooth(.56,0,f)
    const wrist=lead?v(.201+(.1+.28*f)*light,.049-.296*f+(.07+.15*f)*light,-.148-.353*f):
      v(-.267-.372*f-.052*settle,.075+.123*f,.30*f)
    p.arm(i,wrist,v(i*(.95-.32*settle),-.19,.16+.4*settle),
      {grip:lead?'brace':'open',protract:lead?.13:-.16,
        back:lead?v(.1,1,.01):v(i,.18,.17),fingers:lead?v(.15,-.15,-1):v(-.083,-1,-.166),
        fingerStrength:lead?1:.72*settle})
  }
}

export function onRebound(s:MotionState) {
  return s.pointTarget?.normal!==undefined&&(s.mode==='plant'||s.mode==='spring'||
    s.mode==='zip'&&(s.wallArrival??Infinity)<=.236)
}

export function movement(p:Pose,s:MotionState,c:Clock) {
  flightHistory(s,c)
  if(s.mode!=='burst'&&(s.mode!=='charge'||s.braced||s.onSurface))c.charge=undefined
  if(s.wallKick){wallKick(p,s,c);return}
  if(s.takeoff){launchFromPerch(p,s,c);return}
  if(onRebound(s)){rebound(p,s,c);return}
  if(s.mantleGap!==undefined&&s.mantleGap<=2.05&&(s.mode==='wallrun'||s.mode==='vault')){
    mantle(p,s,c)
    return
  }
  if(s.braced&&(s.mode==='fall'||s.mode==='charge')){brace(p,s,c);return}
  if(s.mode==='skim'||s.mode==='charge'&&s.onSurface){surface(p,s,c);return}
  switch(s.mode){
    case 'zip': case 'plant': case 'spring':pointPose(p,s,c);break
    case 'perch': perch(p,c); break
    case 'idle': idle(p,c); break
    case 'run': run(p,s,c); break
    case 'jump': case 'fall': airborne(p,s,c); break
    case 'glide': case 'dive': case 'burst': streamline(p,s,c); break
    case 'swing': swing(p,s,c); break
    case 'charge': charge(p,s,c); break
    case 'wallrun': wall(p,s,c); break
    case 'trick': tumble(p,s); break
    case 'evade': evade(p,s,s.evadeSide??c.evadeSide??1); break
    case 'vault': if(s.hurdle)hurdle(p,s,c);else vault(p,s,c); break
    case 'land':
      if(s.skid)skid(p,s,c)
      else if(s.rollout)rollout(p,s,c)
      else if(s.impact>=13)touchdown(p,s,c)
      else groundAction(p,s,c)
      break
  }
  if(!s.grounded&&(s.mode==='dive'||s.mode==='jump'||s.mode==='fall'||s.mode==='swing'||
    s.mode==='trick'||s.mode==='evade'||s.mode==='charge'||s.mode==='burst'&&c.charge))flightAnkles(p)
}
