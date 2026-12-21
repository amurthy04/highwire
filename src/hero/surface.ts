import type { MotionState } from '../motion/types'
import type { Clock } from './movement'
import { type Pose, SIDES, TAU, mix, pulse, rotated, smooth, sub, turn, v } from './pose'

// One front crawl cycle, sampled in the horizontal water frame. Bearing is
// measured forward from the side. Swing the flexed elbow around the
// shoulder-to-wrist axis so it never snaps through the forearm as the
// fingers pass the hip on recovery.
const crawl=[
  // bearing, depth angle, flexion, elbow plane, collar lift
  [ 1.45, .22, .40, 1.03,.302],  // entry
  [ 1.33, .52, .85,  .76,.235],
  [ 1.08,1.15,1.21,  .88,.078],  // catch
  [-.87,1.20,1.24, -.32,.012],
  [-1.37, .43, .66, -.94,.014],  // push past the hip
  [-1.16, .12,1.34, -.48,.069],
  [ -.16, .09,1.83, -.08,.209],  // lead with the elbow
  [ 1.02,-.17,1.12,  .36,.284]
]
function stroke(phase:number,channel:number){
  const u=phase*crawl.length,i=Math.floor(u),f=u-i
  const at=(offset:number)=>crawl[(i+offset+crawl.length)%crawl.length][channel]
  const a=at(-1),b=at(0),c=at(1),d=at(2)
  return mix(b,c,f*f*(3-2*f))+.5*f*(1-f)*((1-f)*(c-a)-f*(d-b))
}

// Speed can cross the entire swimming range in a few frames. Let the body
// settle onto its buoyancy after braking, without delaying user steering.
interface WaterMotion { time:number; age:number; speed:number; swimming:number; planing:number; phase:number }
const history=new WeakMap<Pose,WaterMotion>()
function buoyancy(p:Pose,s:MotionState,c:Clock){
  const speed=Math.hypot(s.vel.x,s.vel.z)
  const swimming=smooth(.09,2.37,speed),planing=smooth(2.57,11.9,speed)
  const rate=.65+.265*swimming+.18*planing
  let h=history.get(p)
  const dt=c.time-(h?.time??c.time)
  if(h&&dt===0&&h.age===s.age&&h.speed===speed)return h
  if(!h||dt<=0||dt>.25||s.age<h.age&&s.mode!=='charge'){
    h={time:c.time,age:s.age,speed,swimming,planing,phase:(c.time*rate)%1}
    history.set(p,h)
  } else {
    const ease=1-Math.exp(-9.8*dt)
    h.swimming=mix(h.swimming,swimming,ease)
    h.planing=mix(h.planing,planing,ease)
    h.phase=(h.phase+dt*rate)%1
    h.time=c.time
    h.age=s.age
    h.speed=speed
  }
  return h
}

function extension(a:number,b:number,bend:number) {
  return Math.sqrt(a*a+b*b+2*a*b*Math.cos(bend))
}

/** The collision origin stays on the river. Lower the suit around it so
 * the neck, wrists and ankles can each break the surface independently. */
export function surface(p:Pose,s:MotionState,c:Clock){
  const h=buoyancy(p,s,c)
  const charge=s.mode==='charge'?smooth(.01,.92,s.charge):0
  const swim=h.swimming*(1-charge),plane=h.planing*(1-charge)
  const tread=1-swim,strokeWeight=swim-plane
  const cycle=TAU*h.phase,t=c.time
  const heave=Math.sin(cycle*2-.45),sway=Math.sin(cycle+.27)
  const carve=.48*Math.sin(2.37*t)+.52*Math.sin(3.67*t+.58)
  const lead=c.previousSide
  const entry=s.mode==='skim'?smooth(3,28,s.impact):0
  const dip=entry*pulse(.014,.206,.44,s.age)
  const rebound=entry*pulse(.286,.508,.91,s.age)
  const pitch=.187*tread+1.309*strokeWeight+1.285*plane+.023*heave+
    .069*charge+.103*dip-.047*rebound
  const roll=-Math.cos(cycle-.72)*strokeWeight
  const bank=c.bank*swim+.047*carve*plane
  const breath=pulse(.51,.73,.974,h.phase)*strokeWeight
  const height=.233*tread+.143*strokeWeight+.254*plane+.025*heave*tread+
    .016*Math.sin(2.17*t)+.024*breath-.092*dip+.046*rebound-.102*charge
  p.body(v(.025*sway*tread+.031*carve*plane,0,.112+.066*swim),turn(pitch,0,.32*bank),
    turn(.077+.134*charge,.171*roll+.067*sway*tread-.097*lead*plane,.04*sway),
    turn(.097*tread-.139*strokeWeight-.218*plane,.45*roll-.11*lead*plane+.26*bank-.07*sway*tread,.044*carve),
    turn(-.846*pitch+.106*strokeWeight-.091*charge+.03*heave,
      .135*Math.sin(t*1.47)*tread+.464*breath+.19*bank,-.12*bank-.172*breath))
  // Compensate for the actual bent spine and neck, keeping the mask clear
  // even halfway between vertical treading and a horizontal stroke.
  p.base.y=height-rotated(p.head.position,p.orientation).y

  for(const i of SIDES){
    const phase=(h.phase+(i<0?.5:0))%1
    const ahead=i===lead
    const scull=cycle+.185*i
    const sweep=Math.sin(scull),press=Math.cos(scull)
    const bearing=tread*(.812+.478*sweep+.237*charge)+strokeWeight*stroke(phase,0)+
      plane*((ahead?1.02:-.82)+.12*carve-.211*bank*i)
    const depth=tread*(.142+.125*press-.064*charge)+strokeWeight*stroke(phase,1)+
      plane*((ahead?.175:.266)+.067*carve*i+.147*bank*i)
    const flex=tread*(1.29+.233*press+.447*charge)+strokeWeight*stroke(phase,2)+
      plane*((ahead?.471:.695)+.115*carve*i)
    const angle=tread*(1.85-.157*sweep)+strokeWeight*stroke(phase,3)+
      plane*(ahead?1.1:-.932)
    const lift=.04*tread+strokeWeight*stroke(phase,4)+plane*(ahead?.214:.028)
    const cs=Math.cos(bearing),sn=Math.sin(bearing)
    const protract=.078*tread+.17*sn*swim+.131*charge
    const arm=p.arms.get(i)!
    const shoulder=p.shoulder(i,protract,lift)
    const wrist=v().copy(shoulder)
    const anchor=s.anchors.find(line=>line.side===i)
    if(anchor){
      const d=sub(anchor.point,s.pos)
      const x=Math.cos(c.heading),z=Math.sin(c.heading)
      d.set(x*d.x+z*d.z,d.y,x*d.z-z*d.x).sub(p.base)
      const line=sub(p.local(d),shoulder).normalize()
      wrist.addScaledVector(line,extension(arm.a,arm.b,.34+.74*charge))
      p.arm(i,wrist,p.local(v(.83*i,-.93,.41)),{grip:'grasp',roll:.39*i,protract,lift})
    } else {
      const dir=v(i*cs*Math.cos(depth),-Math.sin(depth),-sn*Math.cos(depth))
      const pole=v(i*cs*Math.sin(depth),Math.cos(depth),-sn*Math.sin(depth))
        .multiplyScalar(Math.cos(angle)).addScaledVector(v(i*sn,0,cs),Math.sin(angle))
      wrist.addScaledVector(p.local(dir),extension(arm.a,arm.b,flex))
      const fingers=p.local(dir.add(v(.055*i,-.27*swim+.045*tread,-.211*tread)).normalize())
      p.arm(i,wrist,p.local(pole),{gripFrom:'rest',grip:'hold',gripProgress:charge,
        protract,lift,roll:i*(.241*press*tread+.217*plane),fingers,fingerStrength:.47+.18*tread})
    }

    // Alternating circular kicks support the shoulders at rest. Straighten
    // into a six-beat flutter, keeping the heels submerged as the chest
    // tips down on entry and the feet rise behind it.
    const kick=i*Math.sin(cycle*3+.62)
    const knee=tread*(1.22+.43*sway*i+.53*charge)+strokeWeight*(.412+.223*kick)+
      plane*((ahead?.691:.357)+.104*carve*i)
    const arc=tread*(.039+.242*i*Math.cos(cycle)-.365*charge)+strokeWeight*(-.034+.123*kick)+
      plane*((ahead?.05:.038)+.045*carve*i)-.086*swim*dip
    const spread=tread*(.221+.15*sway*i)+.03*strokeWeight+plane*(ahead?.176:.052)
    const leg=p.legs.get(i)!
    const shaft=v(i*Math.sin(spread),-Math.cos(spread)*Math.cos(arc),Math.cos(spread)*Math.sin(arc))
    const ankle=v().copy(leg.upper.point()).addScaledVector(shaft,extension(leg.a,leg.b,knee))
    const toe=.122*tread+.907*swim+arc+.49*knee
    p.leg(i,ankle,v(i*(.149+.603*tread+.157*plane),.16,-1),
      turn(toe,i*(.417*tread+.096*swim),i*(.135*tread+.06*swim)))
  }
}
