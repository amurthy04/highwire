import type { MotionState } from '../motion/types'
import { flightAnkles } from './ankle'
import type { Clock } from './movement'
import { compose, mix, pulse, saturate, SIDES, smooth, turn, v, type Pose } from './pose'

export interface WingLoad {
  age:number
  pressure:number
  chest:number
  heels:number
}

// Sample the air in metres. Shorter, crossing bands of pressure change
// direction with the broad patches of wind, even along a straight course.
function balance(x:number,z:number) {
  const a=(.8*x+.6*z)/34,b=(.8*z-.6*x)/27
  const u=patch(a),w=patch(b)
  const front=2.16*a+.68*w,back=1.72*b-.58*u
  return {wind:.56*u+.44*w,cross:.59*Math.sin(front)+.41*Math.sin(back),
    swell:.44*Math.cos(front)-.56*Math.cos(back)}
}

function patch(a:number) {
  const i=Math.floor(a)
  return mix(Math.sin(i*i),Math.sin((i+1)*(i+1)),smooth(i,i+1,a))
}

// A manual takeover can unload the assist in a single simulation step.
// Propagate that change from the silk through the ribs to the heels.
// Integrate the three damped stages over the actual frame interval.
function wingLoad(c:Clock,age:number,target:number) {
  const load=c.wingLoad,dt=c.response?.dt
  if(!dt||!load||age<load.age)return c.wingLoad={age,pressure:target,chest:target,heels:target}
  const t=20*dt,decay=Math.exp(-t)
  const pressure=load.pressure-target,chest=load.chest-target
  load.pressure=target+pressure*decay
  load.chest=target+(chest+t*pressure)*decay
  load.heels=target+(load.heels-target+t*(chest+.5*t*pressure))*decay
  load.age=age
  return load
}

/** Let the arms catch the air before the webbing pulls tight. The wrists
 * trail the elbows and the hand that held the line takes longer to open. */
export function glidePose(p:Pose,s:MotionState,c:Clock) {
  const {age,vel,pos}=s,air=c.response
  const speed=vel.length(),horizontal=Math.hypot(vel.x,vel.z)
  const slope=Math.atan2(-vel.y,Math.max(3,horizontal))
  const open=c.prep??0,free=1-open,fold=4*open*free
  const spread=smooth(0,1,open),brake=4*spread*(1-spread)
  const pressure=saturate(air?.wind??smooth(5,58,speed))
  const lift=air?.lean??0,turning=air?.twist??0,trail=air?.lag??0,look=air?.look??0
  const fill=pulse(.116,.335,.667,age)*free
  // A pull-up catches the air on the chest and opens the wing even at
  // speed. Keep it wide through the first part of an assisted dive rescue.
  const climb=smooth(.02,.44,-slope),assist=s.flare??0
  const target=1-(1-assist)*(1-.74*climb)*(1-.72*smooth(.29,.57,lift))
  const {chest:flare,heels}=wingLoad(c,age,target)
  const track=.87*smooth(22,52,speed)+.13*smooth(46,78,speed)
  const drag=smooth(.29,1,pressure)
  const sweep=mix(track,drag,.27)*(1-.78*flare)*smooth(.27,.81,age)
  const stretch=mix(track,drag,.78)*(1-.83*heels)*smooth(.39,.98,age)
  const handSweep=mix(sweep,stretch,.42)
  const float=smooth(32,10,speed)
  const current=balance(pos.x,pos.z),wake=balance(pos.x-.19*vel.x,pos.z-.19*vel.z)
  const wind=pressure*current.wind,drift=pressure*wake.wind
  // Once the wing has filled, check its attitude with the shoulders.
  // A deliberate bank or a rescue flare takes priority over fine trim.
  const trim=pressure*smooth(1.05,1.86,age)*(1-.86*flare)*(1-.88*smooth(.08,.74,Math.abs(turning)))*free
  const cross=trim*current.cross,swell=trim*current.swell
  const slip=trim*wake.cross,settle=trim*wake.swell

  // The prone body rolls around its long axis (local Y). Positive steering
  // drops the right shoulder. The rib cage leads, the hips follow, and the
  // head looks into the bend while keeping the horizon in view.
  const bank=Math.atan(.58*c.bank+.38*s.roll+.186*turning+.062*wind+.102*cross)*free
  const pitch=(1.308+.184*sweep-.11*float+(.52+.17*track)*slope-.082*flare-.071*fill-.044*swell)*free
  const twist=(turning-trail)*free
  const hips=.072-.044*stretch+.098*heels+.044*fill+.031*settle
  const chest=-.164+.064*sweep-.065*flare-.058*fill-.049*swell
  // Looking across a banked wing would tip the mask away from the
  // turn. Roll it back about the sightline to keep the eyes level.
  const gaze=(.54*look+.064*wind+.126*cross)*free-.29*bank
  const chin=-1.063-.065*sweep-.06*flare+.16*float+.085*look*look+.083*settle
  p.body(v(.033*bank,.948-.115*open+.017*fill-.032*flare*free,.051*open),
    compose(turn(pitch,.054*look*free),turn(0,-bank)),
    turn(mix(hips,.19,open)+.29*fold,.03-.13*open+.18*bank+.135*twist+.044*drift*free,-.021-.041*bank),
    turn(mix(chest,.309,open)+.35*fold,(-.076*turning-.04*wind)*free,-.044-.071*open+.112*bank),
    turn(mix(chin,-.03,open)-.068*fold,bank+gaze,-.021+.89*gaze+.14*bank))

  for(const i of SIDES) {
    // The inside knee draws up under load. Both feet trail the turn, with
    // a short delay before the boots follow a reversal of the shoulders.
    const inside=i*turning,load=Math.max(0,inside)
    const delay=i===c.previousSide?.037:0
    const heel=pulse(.18+delay,.49+delay,.892+delay,age)
    const stagger=i*(.55*drift+.49*slip+c.previousSide*(.74*heel+.32*float))
    const width=.316-.191*stretch+.041*float+.069*heels+.038*heel+.041*load+.034*settle
    const ankle=v(i*width-.092*trail-.041*slip,-.862+.031*stagger,
      .241-.192*stretch+.083*stagger+.052*heel+.037*heels+.057*i*twist-.062*i*trail).lerp(v(i*.219,-.653,i*.224),spread)
    ankle.y+=(i>0?.182:.237)*brake
    ankle.z-=.231*brake
    const leg=p.legs.get(i)!,hip=leg.upper.point()
    const bend=.686-.457*stretch+.23*float+.168*stagger+.356*load+.24*heel+.183*heels+.083*settle
    // A boot already tucked for a turn has less travel left for braking.
    const tuck=(i>0?.85:1.04)*fold*(1-.26*smooth(.93,1.82,bend))
    const knee=mix(bend,1.34,open)+tuck
    const reach=Math.sqrt(leg.a**2+leg.b**2+2*leg.a*leg.b*Math.cos(knee))
    ankle.sub(hip).setLength(reach).add(hip)
    p.leg(i,ankle,v(i*(.34-.162*stretch+.19*open)-.163*trail*free,.05,-1),
      turn(mix(.951+.316*stretch-.157*load-.18*heels+.076*stagger,i>0?.42:.07,open),
        (.216-.158*stretch)*i-.117*trail*free,.14*i+.126*bank),(.078-.108*stretch)*free)

    const elbow=smooth(.052+delay,.302+delay,age)
    const reachHand=smooth(.102+delay,.386+delay,age)
    // Low-speed flight cups the air with bent elbows and wide legs. As
    // the body flattens the upper arms sweep back, then the wrists and boots
    // follow. Keep the loaded forearm outside the edge of the membrane.
    const rise=.065*lift+.074*fill+.061*flare-.062*inside+.031*i*wind
    // Cup the silk with the collarbone first. The wrists and fingertips
    // are still resisting the pressure from a little way up the flight path.
    const cup=.76*swell-.43*i*cross,tip=.76*settle-.43*i*slip
    const upper=v(i*mix(.69,.986,elbow),mix(-.54,-.159-.506*sweep,elbow)-.121*load+.047*i*wind+.071*cup,
      mix(.427,.21+.108*sweep,elbow)+rise+.047*cup)
    const lower=v(i*mix(.385,.956,reachHand),mix(.112,.198-.624*handSweep+.175*float-.195*inside+.097*flare,reachHand)+.12*tip,
      mix(-.665,-.178+.156*handSweep-.114*float,reachHand)+rise+.043*i*wind+.081*tip)
    // Fold into the landing flare while the arms are still spread. Preserve
    // elbow flexion as the hands sweep from the wing tips toward the ground.
    upper.lerp(i>0?v(.58,-.78,.36):v(-.673,-.583,.677),spread)
    lower.lerp(i>0?v(.25,-.55,-.789):v(-.317,-.673,-.178),spread)
    upper.x+=i*.108*brake
    upper.y+=.182*brake
    lower.x+=i*.067*brake
    lower.y+=.116*brake
    lower.z-=.257*brake
    upper.normalize()
    lower.normalize()
    const raise=mix(-.072+.206*elbow-.151*sweep-.088*inside+.052*fill+.075*flare+.052*cup,-.067,spread)+.127*brake
    const protract=mix(-.079+.096*elbow-.044*sweep+.078*inside-.057*lift-.044*cup,i>0?.035:-.091,spread)
    const arm=p.arms.get(i)!
    const wrist=v().copy(p.shoulder(i,protract,raise)).addScaledVector(upper,arm.a).addScaledVector(lower,arm.b)
    const fingers=v().copy(lower)
    fingers.y-=(.196+.204*handSweep+.078*load)*(1-spread)
    fingers.z+=(.044*i*wind-.065*flare+.081*tip)*(1-spread)
    p.arm(i,wrist,upper,{lift:raise,protract,fingers:fingers.normalize(),
      back:v(.12*i,.03+.137*inside+.156*sweep+.116*tip,1).lerp(v(.43*i,.787,.516),spread),
      grip:'open',gripFrom:'relax',gripProgress:reachHand*(1-.18*float-.18*load),fingerLag:.19})
  }
  flightAnkles(p)
}
