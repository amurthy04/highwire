import type { MotionState } from '../motion/types'
import type { Clock } from './movement'
import { type Pose, PI, SIDES, mix, q, smooth, sub, turn, v } from './pose'

/** Slide down the glass on four points. Work on the support plane with
 * its normal up, so the boot roll and the individual pads of each glove
 * use the same contact geometry as a rooftop. Rotate it upright at the end. */
export function brace(p:Pose,s:MotionState,c:Clock){
  const n=s.wallNormal,gap=s.braceGap??.4
  const yaw=Math.atan2(-n.x,n.z)
  const along=s.vel.x*n.z-s.vel.z*n.x
  const drift=Math.tanh(along/13)
  const drop=smooth(1,39,-s.vel.y)
  const draw=s.mode==='charge'?smooth(0,.96,s.charge):0
  const reach=smooth(.37,.82,gap)
  // Reach with one glove first, then take the load on both palms and
  // soles as the hips close in. Only an incoming slide needs this reach.
  const closing=-s.vel.dot(n)
  const incoming=smooth(3,14,closing)
  const catchReach=incoming*smooth(2.29,1.241,gap)
  const extend=catchReach*smooth(.535,1.142,gap)
  const trailing=catchReach*smooth(.795,1.147,gap)
  const breath=Math.sin(c.time*2.57)
  const gather=(c.prep??0)*(1-draw)
  // As the palms skid, load one shoulder, then push back with the
  // opposite boot a little later. Keep all four contacts on the glass.
  const drag=smooth(.6,17,Math.hypot(s.vel.y,along))*(1-draw)*(1-gather)
  const phase=c.time*6.34
  const slip=Math.sin(phase)*drag
  const sweep=Math.cos(phase)*drag
  const push=Math.sin(phase-.97)*drag
  const side=c.previousSide
  const twist=.117*side*(1-.69*drift*drift)+.229*drift+.114*slip
  const shift=.029*side+.043*drift+.048*push
  const height=.948+.043*drop-.117*draw+.011*breath+.031*sweep-.18*gather
  const stand=c.wallDepth??0
  // Bring the shoulder forward and keep the hips back during the reach.
  // The bent elbow and the knee then have room to absorb the approach.
  const depth=stand+.525+.088*reach-.029*draw+.017*drop+.008*breath+.013*sweep+.123*gather+.197*extend
  p.body(v(shift,depth,-height),turn(PI*.5),
    turn(.09+.14*reach+.108*draw+.15*gather+.08*extend,-.73*twist,.072*drift+.068*push),
    turn(.18+.137*reach-.088*draw+.227*gather+.08*extend,twist,.188*drift-.096*side-.135*slip),
    turn(.169+.331*drop-.57*draw+.036*breath+.385*gather,
      .63*drift+side*(.207+.23*draw)+.072*Math.sin(1.69*c.time),-.051*side))

  for(const i of SIDES){
    const lead=i*side
    // As the street approaches, drop the trailing hand to chest height
    // while the high hand takes the last push away from the wall.
    const handX=shift+i*(.337+.023*drop+.027*draw+.013*slip+.044*gather-.044*extend)+.062*drift-.05*slip
    const handY=1.501+.126*lead+.067*drop-.053*draw+.035*i*slip+.066*sweep-(.334-.072*lead)*gather-.064*extend
    const elbow=v(i*.946,-.34+.14*i*slip,.63)
    const lift=.161+.091*lead+.063*drop+.072*i*slip-.109*gather
    const protract=.189+.073*reach+.057*gather+.15*extend
    const relief=c.wallFace?.at(handX,handY+.076,.087,.133,.176)??0
    const pad=relief+(lead<0?.124*trailing:0)
    p.base.y-=pad
    p.plantHand(i,handX,-handY,i*.243-.174*drift,elbow,protract,lift)
    p.base.y+=pad

    // During a split launch the wrists lift off the wall and gather the
    // two strands while the legs stay loaded against the same toe pads.
    const line=s.anchors.find(a=>a.side===i)
    if(line){
      const release=smooth(0,.226,line.age)
      const arm=p.arms.get(i)!,hand=p.hands.get(i)!
      const planted=q().copy(arm.end.rotation)
      const knuckles=release<1?hand.digits.map(d=>q().copy(d.bones[0].local)):undefined
      const a=sub(line.point,s.pos)
      const u=v(a.x*n.z-a.z*n.x-shift,a.y-height,a.dot(n)+gap-depth)
        .sub(arm.upper.position).normalize()
      // A very oblique view can put an anchor across the body. Keep the
      // elbow outside the ribcage and the forearm clear of the mask.
      u.x=i*Math.max(.445,i*u.x)
      u.y=Math.max(.18,u.y)
      u.z=Math.max(-.21,Math.min(.34,u.z))
      u.normalize()
      // Swing around the shoulder. A straight path to a lateral anchor
      // would fold the forearm across the biceps halfway through the draw.
      const axis=sub(arm.end.position,arm.upper.position)
      const radius=mix(axis.length(),.513-.093*draw,release)
      const arc=4*release*(1-release)
      axis.normalize().lerp(u,release).add(v(i*.29*arc,.11*arc,0)).normalize()
      const wrist=v().copy(arm.upper.position).addScaledVector(axis,radius)
      // Lift the finger pads clear before the glove closes on its line.
      wrist.z=Math.max(wrist.z,.112-depth+.083*arc)
      const pole=elbow.lerp(v(i*.53,-.64,.68),release)
      p.arm(i,wrist,pole,{lift,protract,gripFrom:'brace',grip:'grasp',gripProgress:release,
        roll:.34*i,fingers:u,fingerStrength:.38,catchFrame:planted,catchWeight:1-release})
      if(knuckles)for(const [j,d] of hand.digits.entries()){
        d.bones[0].bend(knuckles[j].slerp(d.bones[0].local,release))
        d.bones[1].bend(d.bones[1].local)
        d.bones[2].bend(d.bones[2].local)
      }
    }

    const footX=i*(.254+.049*drop+.042*draw-.035*sweep)+.058*drift-.052*push
    const footY=.434-.112*lead+.067*draw+.064*drop-.038*i*push+.056*slip-.131*gather
    const heel=.608+.061*lead+.076*draw
    const tread=c.wallFace?.at(footX,footY+.046,.082,.166,.19)??0
    p.plant(i,footX,-footY,i*(.21+.096*draw),heel,v(i*1.04,.277,-.377),-.0018,undefined,tread+(lead<0?.168:.247)*trailing)
  }
  // A glancing catch needs less forward lean while the shoulders turn.
  // Measure it from the current hip depth so extending the arms cannot
  // also propel the whole body towards the glass.
  p.orientation.copy(turn(0,yaw-c.heading))
  const standOff=.076*smooth(.8,.96,gap)+.082*smooth(.96,2.4,gap)
  const square=smooth(.70,.99,-s.forward.dot(n))
  const lean=mix(-.064,mix(.054,.232,square),smooth(3.2,1.17,gap))
  // Ease through the last few centimetres of free reach, then pin the
  // contact plane exactly as the palm takes the weight.
  const free=depth+lean,remaining=free-gap,soft=.026
  const first=remaining>=soft?gap:remaining<=-soft?free:gap-(soft-remaining)**2/(4*soft)
  const plane=mix(Math.min(.8,gap)-standOff,first,incoming)
  p.base.set(shift,height,depth-plane).applyQuaternion(p.orientation)
}
