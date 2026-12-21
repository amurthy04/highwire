import type { MotionState } from '../motion/types'
import type { Clock } from './movement'
import { type Pose, SIDES, blend, mix, pulse, q, rotated, saturate, smooth, sub, turn, v } from './pose'

/** A running speed vault. The far knee climbs first, then the leg below
 * it scissors through to take the first step out of the vault. */
export function hurdle(p:Pose,s:MotionState,c:Clock){
  const h=s.hurdle!,side=h.side
  const u=saturate(h.age/h.duration)
  const cs=Math.cos(c.heading),sn=Math.sin(c.heading)
  const pin=sub(h.palm,s.pos)
  pin.set(cs*pin.x+sn*pin.z,pin.y,cs*pin.z-sn*pin.x)
  const d=h.speed*(h.age-h.contact)
  const reach=pulse(0,.251,.569,u)
  const bank=pulse(.012,.461,.991,u)
  const tuck=pulse(.073,.448,.907,u)
  const drive=smooth(.252,.735,u)
  const push=pulse(.423,.686,.96,u)
  const step=smooth(.718,.996,u)
  // Short approaches need an earlier knee drive at the near edge and a
  // second tuck as the trailing boot swings past the far edge.
  const gather=smooth(3.05,2.09,h.speed*h.contact)*(pulse(.012,.235,.43,u)+pulse(.538,.755,.965,u))
  const shift=.531-side*pin.x
  p.body(v(-side*shift*bank,.902-.226*bank+.021*push+.07*gather,.027+.138*bank),
    turn(0,0,side*1.292*bank),
    turn(.19+.153*reach-.128*push,side*(.163-.327*drive),side*.051*bank),
    turn(.367+.324*reach-.171*bank,side*(-.261+.559*drive),side*.073*bank),
    turn(.058+.245*reach-.137*bank,side*(-.029+.165*reach+.091*push),-side*.53*bank))

  // Sweep the palm down and back in the street frame. Fit the pelvis
  // around that arc so the elbow has room to compress without stretching
  // the upper arm or sliding the fingertips across the support.
  const arm=p.arms.get(side)!,hand=p.hands.get(side)!
  const protract=.16+.145*reach-.343*drive,lift=.035-.119*bank
  const shoulder=p.shoulder(side,protract,lift)
  const swing=Math.tanh((h.age-h.contact)*(7.3+.65*h.speed))
  const angle=.045+.967*swing-.43*(1-bank)-.26*step
  const load=pulse(.295,.464,.616,u)
  const bend=1.88-1.10*bank+.18*load-.82*push-.31*step
  const length=Math.sqrt(arm.a**2+arm.b**2+2*arm.a*arm.b*Math.cos(bend))
  const spread=.02+.116*reach+.18*pulse(.513,.724,.988,u)+.36*step
  const path=v(side*spread,-Math.cos(angle),Math.sin(angle)).setLength(length)
  const wrist=p.local(path).add(shoulder)
  const yaw=side*.355
  // Place the index pad close to the marker. It can still carry the
  // glove on a 46 mm rail when the other fingertips hang over the edge.
  const fixed=v(pin.x-.023*side,pin.y+.112,pin.z+.157)
  // The fingertips carry the load for half a metre of travel. Ease the
  // wrist off the surface with zero velocity at either end of that span.
  const free=Math.max(0,Math.abs(d)-.265)
  fixed.z-=Math.sign(d)*(free-.21*Math.tanh(free/.21))
  fixed.y+=.184*Math.tanh((free/.38)**2)
  fixed.sub(rotated(wrist,p.orientation))
  const plant=smooth(.257,.085,Math.abs(u-.5))
  const height=mix(p.base.y,fixed.y,smooth(.99,.479,Math.abs(d)))
  p.base.lerp(fixed,plant)
  p.base.y=height
  const pole=p.local(v(side*(.266+.381*bank),Math.sin(angle),Math.cos(angle)))
  // Use the same pad plane as Pose.plantHand. Blend the rotation of the
  // glove separately so the forearm does not turn over on release.
  const flat=smooth(.097,.386,u)*smooth(.883,.58,u)
  const fingers=p.local(v(Math.sin(yaw)*Math.cos(.514),-Math.sin(.514),-Math.cos(yaw)*Math.cos(.514)))
  const normal=p.local(v(0,1,0)).applyAxisAngle(fingers,.096*side)
  p.arm(side,wrist,pole,{protract,lift,roll:(.147+.43*flat)*side,gripFrom:'hold',grip:'brace',gripProgress:flat})
  arm.end.aim(blend(arm.end.rotation,hand.frame(fingers,normal),flat))
  if(flat===1)hand.grip('brace','brace',1,true)
  else if(flat>0){
    const loose=hand.digits.map(d=>d.bones.map(b=>q().copy(b.local)))
    hand.grip('brace','brace',1,true)
    for(const [i,digit] of hand.digits.entries())
      for(const [j,joint] of digit.bones.entries())joint.bend(loose[i][j].slerp(joint.local,flat))
  }

  // Roll the last planted toe off the street, scissor the legs over the
  // support, then unfold into the forward footfall of the run cycle.
  const start=1-smooth(0,.243,u),land=smooth(.728,1,u)
  const stance=start+land,up=p.local(v(0,1,0))
  for(const i of SIDES){
    const near=i===side,leg=p.legs.get(i)!
    const arc=near?.26+.81*tuck+.55*push+.18*reach:.91+.80*tuck-.39*push
    const fold=near?1.05+1.04*tuck-.16*push:1.74-.48*tuck+.39*push
    const across=i*(.078+.064*tuck)-side*(.218*tuck+(near?.24:.129)*gather)
    const thigh=v(across,-Math.cos(arc),-Math.sin(arc)).normalize()
    const shin=v(i*.024-side*.141*tuck,-Math.cos(arc-fold),-Math.sin(arc-fold)).normalize()
    const ankle=v().copy(leg.upper.point()).addScaledVector(thigh,leg.a).addScaledVector(shin,leg.b)
    ankle.addScaledVector(up,near?.195*gather:.22*gather+.075*pulse(.717,.816,.983,u))
    const foot=turn(fold-arc+.278+.186*bank,i*(.08+.08*tuck),i*.082*tuck)
    if(stance){
      const heel=near?(land?-.126:.56):(land?1.357:.835)
      const z=near?(land?-.326:.337):(land?.425:-.196)
      p.plant(i,i*.101,z,.071*i,heel,v(.11*i,.26,-1),near?0:land?.42:.361)
      ankle.lerp(leg.end.position,stance)
      thigh.lerp(sub(leg.lower.position,leg.upper.position).normalize(),stance)
      foot.slerp(leg.end.rotation,stance)
    }
    p.leg(i,ankle,thigh,foot,near?.46*start:0)
  }

  const far=side>0?-1:1
  // The opposite arm opens into a counterweight and drives forward
  // again as the trailing foot comes underneath the hips.
  const counter=pulse(.025,.484,.919,u)
  const sweep=1.083-.79*drive-.877*step
  const fore=sweep-1.535+.868*counter-.435*step
  const sweepOut=1-smooth(.05,.30,u)
  const upper=v(far*(.184+1.32*counter+.19*sweepOut),-Math.cos(sweep),Math.sin(sweep)).normalize()
  const lower=v(far*(-.237+1.22*counter+.279*sweepOut),-Math.cos(fore),Math.sin(fore)).normalize()
  const other=p.arms.get(far)!
  const advance=-.154+.318*drive,raise=.021+.32*counter
  const end=v().copy(p.shoulder(far,advance,raise)).addScaledVector(upper,other.a).addScaledVector(lower,other.b)
  p.arm(far,end,upper,{protract:advance,lift:raise,roll:far*(.147+.42*counter),
    gripFrom:'hold',grip:'open',gripProgress:counter,fingerLag:.16})
}
