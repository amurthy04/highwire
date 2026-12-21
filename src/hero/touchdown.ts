import type {Vector3} from 'three'
import type {MotionState} from '../motion/types'
import type {Clock} from './movement'
import {type Pose,type Side,PI,mix,pulse,q,smooth,sub,turn,v} from './pose'

/** Ease the wrist onto a plane without pivoting the pads as the elbow folds.
 * The left palm meets the vertical surface, the right meets the pavement. */
function support(p:Pose,side:Side,wrist:Vector3,pole:Vector3,protract:number,lift:number,
  yaw:number,flat:number,release:number,run:number){
  const hand=p.hands.get(side)!
  const dir=v(Math.sin(yaw)*Math.cos(.514),-Math.sin(.514),-Math.cos(yaw)*Math.cos(.514))
  const normal=v(0,1,0).applyAxisAngle(dir,.096*side)
  if(side<0){
    const upright=turn(-PI*.5)
    dir.applyQuaternion(upright)
    normal.applyQuaternion(upright)
  }
  p.arm(side,wrist,pole,{protract,lift,roll:side*(.23+.42*flat),gripFrom:'open',
    grip:'hold',gripProgress:release*(.456+.544*run),fingerLag:.16,catchFrame:hand.frame(dir,normal),catchWeight:flat})
  if(!flat)return
  const loose=flat<1?hand.digits.map(d=>d.bones.map(j=>q().copy(j.local))):undefined
  hand.grip('brace','brace',1,true)
  if(loose)for(const [i,d] of hand.digits.entries())
    for(const [k,j] of d.bones.entries())j.bend(loose[i][k].slerp(j.local,flat))
}

/** A steep arrival with no room to carry the fall into a shoulder roll.
 * The forward boot arrests the drop. The opposite palm loads, then the
 * back toe drives the hips forward as the mask finds the next heading. */
export function touchdown(p:Pose,s:MotionState,c:Clock){
  const t=s.phase,impact=smooth(13,45,s.impact)
  const wall=s.landingWall,brace=wall?.contact??0
  const run=smooth(.6,7.5,Math.hypot(s.vel.x,s.vel.z))*(1-smooth(0,.85,brace))
  const bottom=.321-.082*impact
  const load=smooth(-.071,bottom,t)
  const rise=smooth(.369+.028*impact,1,t)
  const drop=load*(1-rise)
  const reach=smooth(-.01,bottom-.017,t)*smooth(.945,.441,t)
  const spot=pulse(bottom-.04,bottom+.216,.909,t)
  const drive=pulse(.453,.729,1,t)
  const free=smooth(.54,1,t)
  const shift=brace*(1-free)
  const h=.801-(.412+.028*impact)*load+(.541+.028*impact)*rise
  const x=.034*drop-.078*drive-(.056-.032*run)*rise
  const z=.046+.081*drop-.055*drive+(.213-.068*smooth(.4,.5,wall?.gap??0))*shift-.052*run*rise
  p.body(v(x,h,z),q(),
    turn(.152+.34*drop-.068*rise,.127+.059*drop-.267*run*rise,.035-.115*drop),
    turn(.315+.977*reach+.231*drive-.163*rise+.201*run*rise,
      -.094-.163*reach+.302*rise+.112*drive,.066+.364*reach-.042*rise),
    turn(.126+.446*drop-.383*spot-.083*drive-.086*rise,
      .076+.141*spot+.093*rise,-.035-.071*reach))

  // A forefoot landing rolls the rear heel up. Keep the toe in place
  // until the recovery step passes outside the weight-bearing knee.
  const step=mix(smooth(.493,.808,t),smooth(.524,.983,t),run)
  const adjust=smooth(.808,1,t)
  const close=mix(adjust,smooth(.595,1,t),run)
  const sprint=smooth(.17,.93,run)
  const heel=mix(.55+.606*load+.117*drive,.211*run,step)
  const yaw=mix(.493,.403-.332*run,step)
  const toe=.132*Math.cos(heel)-.055*Math.sin(heel)
  p.plant(1,mix(.228+.105*brace-toe*Math.sin(yaw),.166-.064*run,step),
    mix(.486+.193*brace+toe*Math.cos(yaw),.144-.588*run,step),
    yaw,heel,v(.394-.207*drop-.272*run*step,.133,-1),.083*(1-smooth(0,.136,t))+
      (.061+.056*run)*Math.sin(PI*step)+.172*sprint*step)
  if(step)p.at('toe_R').bend(turn(-.86*heel*(1-step)))
  p.plant(-1,mix(-.251,-.157+.054*run,close),mix(-.197+.185*brace,-.098+.612*run,close),
    mix(-.44,-.158+.087*run,close),.136*(1-load)+1.027*run*close,
    v(-.414-.519*drop-.338*shift+.225*close,.129,-1),
    .037*smooth(.17,0,run)*Math.sin(PI*adjust)+.111*sprint*smooth(.879,1,t))

  // The glove approaches the pavement along the shoulder's arc. Let the
  // elbow give as the ribcage moves past it and extend during the push.
  const press=smooth(-.036,bottom-.012,t)*smooth(.849,.47,t)
  const peel=smooth(.47,.866,t)
  const advance=.043+.416*reach-.106*rise
  const lift=-.057-.093*reach-.059*rise+.133*run*peel
  const shoulder=p.shoulder(1,advance,lift)
  const wrist=v(.28+.138*brace,.112,-.415+.25*brace).sub(p.base)
  const arm=p.arms.get(1)!
  const upper=v(.571,-.78,.36).lerp(v(.636-.452*run,-1+.212*run,.4+.187*run),peel).normalize()
  const lower=v(.231,-.55,-.79).lerp(v(.016-.253*run,-1+.506*run,-.41-.425*run),peel).normalize()
  const loose=v().copy(shoulder).addScaledVector(upper,arm.a).addScaledVector(lower,arm.b)
  wrist.lerp(loose,1-press)
  const swing=pulse(.47,.685,.945,t)
  wrist.x+=(.089+.195*run+.049*brace)*swing+.062*run*peel
  wrist.y+=.086*run*peel
  wrist.z+=(.056+.151*run-.026*brace)*swing
  const axis=sub(wrist,shoulder)
  const radius=axis.length()
  const span=.443+.041*load-.179*run*peel
  if(radius>span)wrist.copy(shoulder).add(axis.setLength(span+.029*Math.tanh((radius-span)/.029)))
  support(p,1,wrist,v(.757,.02,.617).lerp(sub(upper,lower),peel),
    advance,lift,.321+.667*brace,smooth(0,bottom-.036,t)*smooth(.831,.484,t),peel,run)

  // Counter with the free arm. On a vertical slide the high glove stays
  // on the glass through compression, then peels off around the knee.
  const back=pulse(-.05,bottom+.126,.92,t)
  const left=p.arms.get(-1)!
  const push=brace*smooth(.854,.415,t)
  const protract=-.081-.172*back+.164*rise+.234*push
  const raise=-.051+.206*back-.038*rise+.062*push
  const socket=p.shoulder(-1,protract,raise)
  const a=v(-.676-.079*back,-.583+1.487*back,.677+.064*back)
    .lerp(v(-.308+.124*run,-1,.079-.139*run),rise)
  const b=v(-.317-.612*back,-.673+.783*back,-.178+.904*back)
    .lerp(v(-.232+.469*run,-1+1.331*run,-.341-.572*run),rise)
  a.x-=.243*drive*(1-run)
  b.x-=(.12+.364*run)*drive
  a.normalize()
  b.normalize()
  const freeHand=v().copy(socket).addScaledVector(a,left.a).addScaledVector(b,left.b)
  const elbow=sub(a,b)
  if(wall&&push){
    const pin=v(-.39,.915+.192*(1-load),.112-wall.gap).sub(p.base)
    freeHand.lerp(pin,push)
    freeHand.x-=.123*Math.sin(PI*push)
    elbow.lerp(v(-.98,-.233,.311),push)
    elbow.z+=.66*4*push*(1-push)
  }
  if(wall){
    const yaw=Math.atan2(-wall.normal.x,wall.normal.z)-c.heading
    const align=brace*(1-.6*smooth(.705,1,t))
    const turnBy=Math.atan2(Math.sin(yaw),Math.cos(yaw))
    p.orientation.copy(turn(0,turnBy*align))
    // Fold the elbow when the player turns before the fingers are clear.
    const angle=turnBy*(1-align)
    const normal=v(-Math.sin(angle),0,Math.cos(angle))
    const gap=wall.gap+p.base.dot(normal)+freeHand.dot(normal)
    const clearance=.112+.103*(1-push**5)
    freeHand.addScaledVector(normal,Math.max(0,clearance-gap)*smooth(0,.14,brace))
    p.base.applyQuaternion(p.orientation)
  }
  support(p,-1,freeHand,elbow,protract,raise,-.477,push,rise,run)
}
