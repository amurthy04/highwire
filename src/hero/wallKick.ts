import type {Quaternion} from 'three'
import type {MotionState, WallKick} from '../motion/types'
import type {Clock} from './movement'
import {type Pose, PI, SIDES, blend, compose, mix, pulse, q, smooth, sub, suffix, turn, v} from './pose'
import {flightAnkles} from './ankle'
import {tumble} from './tumble'

/** Last step of a running wall flip. The support foot and the hand
 * sweep are measured in the facade frame, independent of camera yaw. */
function step(p:Pose,s:MotionState,c:Clock,k:WallKick,lean:Quaternion,roll:number) {
  const {normal:n,side,choice}=k
  const t=k.age-k.load
  const set=smooth(-k.load,.006,t)
  const press=smooth(0,k.drive,t)
  const load=set*(1-press)
  const lateral=choice.spin
  const twist=choice.form==='twist'?lateral:0
  const delta=sub(s.pos,k.origin)
  const across=delta.x*n.z-delta.z*n.x
  const away=delta.dot(n)
  const gap=.4001+away
  const trim=smooth(.884,.462,gap)
  const shift=side*(.069*load-.031*press)
  const climb=smooth(12,19,k.incoming.y)
  const height=.958-(.048+.049*climb)*load+.064*press
  const depth=gap+.094+.112*load+.087*press-.127*climb+trim*1.415*(c.wallDepth??0)
  const bank=roll*.107*load
  const twistUp=twist*(.311*press-.159*load)
  // Rotate the wall to horizontal for the boot contact solve. The upper
  // body can already be pitching off the wall while the toe is planted.
  p.body(v(shift,depth,-height),compose(turn(PI*.5),lean),
    turn(.115+.181*load-.212*press,-.138*side*load+.368*twistUp,bank),
    turn(.143+.043*load-.376*press,.152*side*load+twistUp,-.114*side*load+.183*roll*press),
    turn(-.327-.186*press,.262*lateral+.593*twistUp,.082*roll))

  // Keep one toe over the verified shoe print as the hips move past.
  // At sprint speed the body travels more than a leg length during the
  // push. Roll off before the moving root can pull the knee straight.
  const travel=delta.length()
  const cap=t<0?.255:.188
  const hold=travel<cap?1:(cap+.086*Math.tanh((travel-cap)/.086))/travel
  const peel=smooth(.19*k.drive,k.drive+.069,t)
  const toe=.319*smooth(-.009,k.drive*.86,t)
  const heel=1.049-.288*climb+toe
  const yaw=(.347+.24*climb)*side
  // Horizontal component of the same ball and toe offsets as Pose.plant.
  // The loaded inside edge of this boot is 39 mm in from its midline.
  const sole=.132*Math.cos(heel)-.055*Math.sin(heel)+.047*Math.cos(.14*heel)-.04*Math.sin(.14*heel)
  const x=(.21+.039)*side-across*hold-sole*Math.sin(yaw)
  const y=.414+.073*smooth(0,14,k.incoming.y)-delta.y*hold-sole*Math.cos(yaw)
  const relief=trim*(c.wallFace?.at(x,y+.06,.087,.167,.155)??0)
  // Bring the knee over the shoe. A faster climbing step starts wider
  // to clear the glass, then narrows as the support leg uncoils.
  const stride=climb*(1-smooth(-.004,.05,t))
  const knee=v(side*(.183+.64*stride),.617-.263*stride,-.735+.189*stride)
  p.plant(side,x,-y,yaw,heel,knee,-.00058-.00112*climb,undefined,relief+(1-hold)*away)
  if(peel){
    const leg=p.legs.get(side)!
    const ankle=sub(leg.end.position,leg.upper.position)
    const r=ankle.length()
    const stretch=r<.752?r:.752+.125*Math.tanh((r-.752)/.125)
    const target=v(side*.125,-.847,-.137)
    ankle.normalize().lerp(target.normalize(),peel).setLength(mix(stretch,.863,peel))
    p.leg(side,ankle.add(leg.upper.position),knee.lerp(v(.342*side,.18,-1),peel),
      blend(leg.end.rotation,turn(.596,side*.202),peel),heel*.86*(1-peel))
  }

  // Drive the other thigh through first. A side aerial opens outwards
  // off the standing leg. The corkscrew crosses the shoulders instead.
  const kneeLift=smooth(-k.load*.75,k.drive+.061,t)*(1-.41*smooth(k.drive+.057,k.drive+.195,t))
  const free=side===1?-1:1
  p.leg(free,v(free*(.23+.17*Math.abs(roll)*kneeLift),-.544+.324*kneeLift,-.113-.065*kneeLift),
    v(free*(1.144-.658*press),.276,-.424-.502*press),turn(-.806+1.682*smooth(-.024,k.drive+.099,t),.196*free))
  for(const i of SIDES){
    const leading=i===side
    const high=twist?i===twist:leading
    const sweep=smooth(-k.load*(leading?.54:.21),k.drive+(leading?.074:.097),t)
    // Flex the elbow as the shoulder loads, then let the hand continue
    // past the ear. The overhead arc starts folding before the knee peaks.
    const brake=smooth(.015,.092,k.load)*pulse(-k.load,.087*k.drive,.91*k.drive+.026,t)
    const fold=pulse(.012,k.drive*.81,k.drive+.104,t)
    const row=pulse(k.drive+.04,k.drive+.159,k.drive+.326,t)
    const spread=mix(leading?.887:1.074,i===roll?1.492:high?.73:1.189,sweep)+.183*fold+.248*row+(leading?.132:.446)*brake
    const reach=mix(leading?.749:.558,i===roll?.343:high?1.227:.568,sweep)+.271*fold-.491*row-(leading?.49:.892)*brake
    const bend=mix(1.217,high?.761:.947,sweep)+.291*fold+.463*row+.63*brake
    const sa=Math.sin(spread),ca=Math.cos(spread),sb=Math.sin(reach),cb=Math.cos(reach)
    const lift=.124+(high?.19:.085)*sweep-.096*row-.178*brake
    const advance=-.016-.136*sweep+.174*row-.179*brake
    const shoulder=p.shoulder(i,advance,lift)
    const arm=p.arms.get(i)!
    const radius=Math.sqrt(arm.a*arm.a+arm.b*arm.b+2*arm.a*arm.b*Math.cos(bend))
    const wrist=v(i*sa*cb,sb,-ca*cb).multiplyScalar(radius).add(shoulder)
    const normal=p.local(v(0,1,0))
    const wristGap=depth+wrist.dot(normal)
    const surface=trim*(c.wallFace?.at(wrist.x+shift,height+wrist.y,.098,.164,.167)??0)
    if(wristGap<surface+.183)wrist.addScaledVector(normal,surface+.183-wristGap)
    const pole=v(i*ca,0,sa).addScaledVector(v(i*sa*sb,-cb,-ca*sb),.518+.552*fold+.823*row)
    const hand=p.hands.get(i)!
    const palm=hand.frame(v(-i*.146,.986,.027),v(0,0,1))
    p.arm(i,wrist,pole,{grip:'open',gripFrom:'brace',gripProgress:sweep,
      fingerLag:.168,lift,protract:advance,roll:i*(.312-.207*sweep),
      catchFrame:palm,catchWeight:.846*(1-.63*brake)*(1-smooth(-.014,k.drive+.062,t))})
  }
  p.base.set(shift,height,depth-gap)
  p.orientation.copy(lean)
}

/** Spin only once. The same trick clock drives the tumble and all
 * follow-on tricks. Fade the end of the push into its moving limbs while
 * retaining the early pitch generated by the grounded foot. */
export function wallKick(p:Pose,s:MotionState,c:Clock) {
  const k=s.wallKick!,n=k.normal
  const phase=s.mode==='trick'?s.phase:0
  const roll=k.choice.form==='star'?k.choice.spin:0
  const arc=.458*smooth(-.008,k.drive+.079,k.age-k.load)*(1-smooth(.128,.551,phase))
  const lean=turn(roll?-.27*arc:-arc,0,roll*arc)
  const join=smooth(0,.354,phase)
  if(join<1)step(p,s,c,k,lean,roll)
  if(join>0){
    const prior=join<1?Array.from(p.joints.values(),j=>q().copy(j.local)):undefined
    const base=v().copy(p.base)
    tumble(p,s)
    if(prior){
      let at=0
      for(const j of p.joints.values())j.bend(prior[at++].slerp(j.local,join))
      p.base.lerp(base,1-join)
    }
    p.orientation.premultiply(lean)
    // Spot the line of flight with the eyes before the body turns away.
    const cross=k.exit.x*n.z-k.exit.z*n.x
    const look=(Math.abs(cross)>.7?Math.sign(cross):-k.side)*pulse(.604,.815,1,phase)
    if(look)for(const name of ['neck01','neck02','neck03','head']){
      const j=p.at(name)
      j.bend(compose(turn(0,.128*look),j.local))
    }
  }
  // Follow the moving shin on the free side. Only the foot under load
  // keeps its orientation against the glass as the knee drives upwards.
  const unweight=smooth(.32*k.drive,k.drive+.012,k.age-k.load)
  const foot=p.legs.get(k.side)!.end
  const planted=unweight<1?q().copy(foot.local):undefined
  flightAnkles(p)
  if(planted){
    foot.bend(planted.slerp(foot.local,unweight))
    const toe=p.at('toe'+suffix(k.side))
    toe.bend(toe.local)
  }
  const angle=Math.atan2(-n.x,n.z)-c.heading
  const frame=turn(0,Math.atan2(Math.sin(angle),Math.cos(angle))*(1-smooth(.542,.778,phase)))
  p.base.applyQuaternion(frame)
  p.orientation.premultiply(frame)
}
