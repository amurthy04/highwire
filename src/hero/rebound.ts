import type { MotionState } from '../motion/types'
import { standOff } from '../motion/rebound'
import type { Clock } from './movement'
import { type Pose, PI, SIDES, blend, compose, inverse, mix, pulse, q, rotated, smooth, sub, turn, v } from './pose'

/**
 * Twin-line wall catch and rebound. Use one wall frame from the last part
 * of the pull through toe-off, even as the camera and travel heading turn.
 */
export function rebound(p:Pose,s:MotionState,c:Clock) {
  const target=s.pointTarget!,n=target.normal!
  const zip=s.mode==='zip',spring=s.mode==='spring'
  const age=spring?s.age:0
  const t=zip?-s.wallArrival!:spring?(s.pointHold??.107)+age:s.age
  const carry=s.pointCarry??0
  const side=target.id%2===0?1:-1
  const delta=sub(s.pos,target.pos)
  const across=n.z*delta.x-n.x*delta.z,away=n.dot(delta)
  const distance=delta.length()
  const yaw=Math.atan2(-n.x,n.z)-c.heading

  // Fold the trailing leg last. Let the shoulders carry on towards the
  // glass after contact, then settle over the opposite, higher knee.
  const gather=smooth(-.025,-.222,t)
  const load=smooth(-.018,.093-.022*carry,t)
  const recoil=pulse(.082,.21,.417,t)
  const drive=smooth(0,.107,age)
  const rest=smooth(.13,.427,t)*(1-drive)
  const breath=rest*Math.sin(2.53*c.time)
  const sway=rest*Math.sin(1.37*c.time)
  const look=rest*(.298*Math.sin(1.71*c.time)+.117*Math.sin(2.35*c.time))
  const wind=smooth(0,.061,(s.pointDrive??0)+age)
  const leave=age+.24*(s.pointDrive??0)
  const kick=pulse(.024,.172,.402,age)
  const free=smooth(.049,.247,age)
  const settle=smooth(.21,.415,age)
  const shift=side*(.008+.051*load-.023*recoil-.026*rest+.019*sway-.053*wind)*(1-drive)
  const height=mix(1.018-.123*load+.096*recoil+.081*rest+.012*breath+.046*wind,1.024,drive)-.083*settle
  // Sampling the original patch beneath a pushing hand avoids following
  // every passing window jamb as the pelvis moves away from the wall.
  const contact=smooth(.129,.028,age)
  const trim=smooth(.767,.214,away)*contact
  const lowPalm=trim*(c.wallFace?.at(side*.355-across,1.436-delta.y,.087,.133,.176)??0)
  const highPalm=trim*(c.wallFace?.at(-side*.305-across,1.679-delta.y,.087,.133,.176)??0)
  const stand=Math.max(Math.min(.155,c.wallDepth??0)*trim,.89*Math.min(lowPalm,highPalm))
  const depth=mix(.574+stand-.1*gather-(.101+.023*carry)*load+.092*recoil+.044*rest+
    .012*breath+.038*wind,standOff+.021,drive)

  // A shallow exit can spend the whole turn beside a projecting fin.
  // Carry its depth until the moving body has actually cleared the wall.
  const trimExit=Math.min(.245,1.45*(c.wallDepth??0))*smooth(.619,.198,away)*smooth(.024,.091,age)

  // Measure the exit angle once in the surface frame. Looking over the
  // shoulder starts the turn, followed by ribs, pelvis and trailing foot.
  const exit=s.wallExit??s.vel
  const tangent=n.z*exit.x-n.x*exit.z
  const out=n.dot(exit)
  const spin=Math.abs(tangent)<.001?side:Math.sign(tangent)
  const angle=spin*(PI-Math.atan2(Math.abs(tangent),out))
  const rise=Math.atan2(exit.y,Math.hypot(exit.x,exit.z))
  const pivot=smooth(.056,.345,age)
  const close=smooth(.872,.084,away)
  const lean=(1.23-.817*rise)*pulse(.072,.225,.487,age)
  const hips=angle*(smooth(.078,.361,age)-pivot)
  const chest=angle*(smooth(.026,.285,age)-pivot)
  const eyes=angle*(smooth(.008,.224,age)-pivot)
  const bank=spin*.219*kick
  const turnOut=compose(turn(0,angle*pivot),turn(lean,0,bank))
  const normal=v(0,0,1).applyQuaternion(inverse(turnOut))
  const counter=side*(.106+.107*load-.151*recoil+.046*sway)*(1-free)
  // Rotate the support plane upright after solving pad and toe contacts.
  p.body(v(shift,depth,-height),turn(PI*.5),
    turn(.107-.348*gather+.078*kick,hips+counter,.083*side*load*(1-drive)),
    turn(.142+.126*load-.086*wind-.468*gather-.245*kick,
      chest-.72*counter+.86*side*(lowPalm-highPalm),-.089*side*(1-free)+.078*sway),
    turn(.114+.071*load-.072*recoil-.296*wind-.16*gather-.73*lean-.043*breath,
      eyes+(look-.198*side)*(1-drive),-.073*side*(1-drive)-.67*bank))

  const grip=spring?smooth(.024,0,age):0
  for(const i of SIDES) {
    const highFoot=i===side
    const rear=i===spin
    // Drag the hand contacts down relative to the rising body until the
    // wrists unload. The two elbows row past the ribs at different times.
    const cast=smooth(highFoot?-.013:-.026,-.181,t)
    const pull=smooth(highFoot?.017:.028,highFoot?.169:.156,leave)
    const handFree=cast+pull
    const x=i*(highFoot?.355:.305)-across*grip
    const y=(highFoot?1.36:1.603)-delta.y*grip
    const relief=highFoot?lowPalm:highPalm
    const lift=(highFoot?.064:.227)+.081*load+pull*(rear?-.19:.266)-.134*settle
    const protract=.207+.094*load+pull*(rear?-.517:.137)+.87*(stand-relief)
    const elbow=v(i*.964,highFoot?-.284:-.476,.62)
    p.base.y-=relief-away*grip
    p.plantHand(i,x,-y,i*(highFoot?.344:.176),elbow,protract,lift)
    p.base.y+=relief-away*grip
    if(handFree>0) {
      const arm=p.arms.get(i)!,hand=p.hands.get(i)!
      const planted=q().copy(arm.end.rotation)
      const knuckles=handFree<1?hand.digits.map(d=>q().copy(d.bones[0].local)):undefined
      const axis=sub(arm.end.position,arm.upper.position)
      const spread=zip?.307:rear?2.52-.996*settle:.382+.829*settle+.153*close
      const liftArm=zip?.081:rear?-.437+.22*settle:.721-.965*settle+.304*close
      const a=mix(Math.atan2(i*axis.x,-axis.z),spread,handFree)
      const b=mix(Math.atan2(axis.y,Math.hypot(axis.x,axis.z)),liftArm,handFree)
      const sa=Math.sin(a),ca=Math.cos(a),sb=Math.sin(b),cb=Math.cos(b)
      const flex=zip?1.318:rear?1.237-.694*settle:.644+.15*settle+.556*close
      const r=Math.sqrt(arm.a*arm.a+arm.b*arm.b+2*arm.a*arm.b*Math.cos(flex))
      const wrist=v(i*sa*cb,sb,-ca*cb).multiplyScalar(mix(axis.length(),r,handFree)).add(arm.upper.position)
      // Lift the whole glove off its pads before the fingers straighten
      // into the reach, especially on a launch parallel to the facade.
      let surface=relief
      if(spring&&c.wallFace) {
        const reach=rotated(wrist,turnOut)
        surface=Math.max(surface,c.wallFace.at(shift+reach.x,height+reach.y,.153,.159,.14)-trimExit)
      }
      const clearance=depth+away-surface+wrist.dot(normal)
      const push=.112+.096*Math.tanh(3.36*handFree)-clearance
      const soft=.083*smooth(0,.564,handFree)
      if(push>-soft)wrist.addScaledVector(normal,push>soft?push:(push+soft)**2/(4*soft))
      const pole=v(i*ca,0,sa).addScaledVector(v(i*sa*sb,-cb,-ca*sb),rear&&!zip?1.82:.716)
      p.arm(i,wrist,elbow.lerp(pole,handFree),{lift,protract,roll:i*(.37+.176*kick),
        gripFrom:'brace',grip:zip?'grasp':'open',gripProgress:handFree,fingerLag:.18,
        catchFrame:planted,catchWeight:1-handFree})
      if(knuckles)for(const [j,d] of hand.digits.entries()){
        d.bones[0].bend(knuckles[j].slerp(d.bones[0].local,handFree))
        d.bones[1].bend(d.bones[1].local)
        d.bones[2].bend(d.bones[2].local)
      }
    }

    // The ankle stays over the same patch until the boot rolls off its
    // toe. Release the higher foot first and carry that knee into flight.
    const stretch=highFoot?.051:.063
    const lock=spring&&distance>0?(1-smooth(.043,.136,age))*
      stretch*Math.tanh(distance/stretch)/distance:0
    const toe=.374*smooth(0,.061,leave)
    const splay=i*(highFoot?.346:.204)
    const heel=(highFoot?.632:.558)+toe
    const footX=i*(highFoot?.274:.213)-across*lock+.143*toe*Math.sin(splay)
    const footY=(highFoot?.665:.362)-delta.y*lock+.143*toe*Math.cos(splay)
    const tread=trim*(c.wallFace?.at(footX-across*(1-lock),footY+.046-delta.y*(1-lock),.082,.166,.19)??0)
    const knee=v(i*(highFoot?1.06:.793),.276,-.419)
    const seat=-.0018+.00094*smooth(.71,1.041,heel)
    p.plant(i,footX,-footY,splay,heel,knee,seat,undefined,tread-away*lock)
    const unfold=zip?smooth(highFoot?-.048:-.015,-.234,t):
      smooth(highFoot?.021:.047,highFoot?.165:.157,leave)
    if(unfold>0){
      const leg=p.legs.get(i)!
      const arc=zip?(highFoot?-.38:.546):highFoot?-.695+.71*settle:.617-.238*settle
      const bend=zip?(highFoot?1.894:.85):highFoot?2.109-1.148*settle:.525+.494*settle
      const reach=Math.sqrt(leg.a*leg.a+leg.b*leg.b+2*leg.a*leg.b*Math.cos(bend))
      const axis=v(i*(.124+.11*kick),-Math.cos(arc),Math.sin(arc)).normalize()
      const ankle=sub(leg.end.position,leg.upper.position)
      const r=ankle.length()
      const start=r<.794?r:.794+.098*Math.tanh((r-.794)/.098)
      ankle.normalize().lerp(axis,unfold).setLength(mix(start,reach,unfold)).add(leg.upper.position)
      if(highFoot&&spring)ankle.z+=.105*pulse(.021,.072,.165,leave)
      const boot=turn(.37+.47*bend+arc,i*(.18+.126*settle),i*.108)
      p.leg(i,ankle,knee.lerp(v(i*.364,.16,-1),unfold),blend(leg.end.rotation,boot,unfold),heel*.86*(1-unfold))
    }
  }

  p.orientation.copy(turnOut).premultiply(turn(0,yaw))
  p.base.set(shift,height,depth+trimExit-standOff).applyQuaternion(turn(0,yaw))
}
