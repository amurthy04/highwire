import { STRIKES, type Strike } from '../combat/strikes'
import type { MotionState } from '../motion/types'
import type { HeroCombat } from './types'
import { Pose, SIDES, inverse, pulse, q, smooth, turn, v, type Side } from './pose'
import { idle, toFacing } from './movement'
import type { Clock } from './movement'

/** The strike window used by combat/pilot.ts. Plant, wind up, transfer
 * momentum into the hit at phase 0.4, follow through, then recover. */
export function action(p:Pose,s:MotionState,c:Clock,event:HeroCombat) {
  const kind=event.action
  const t=event.actionPhase
  const aim=event.aim?toFacing(v().copy(event.aim),c.heading):v(0,0,-1)
  if(aim.lengthSq()<.0001)aim.set(0,0,-1)
  aim.normalize()
  const yaw=Math.max(-.72,Math.min(.72,Math.atan2(aim.x,-aim.z)))
  const pitch=-Math.asin(Math.max(-.84,Math.min(.84,aim.y)))
  const air=!s.grounded

  if(kind==='wave'||kind==='selfie'){
    idle(p,c,{yaw,pitch,phase:t,selfie:kind==='selfie'})
    return
  }
  if(kind==='down'){
    const drop=smooth(.025,.774,t)
    p.body(v(0,.92-.568*drop,.125),q(),turn(.178,.18,-.067),
      turn(.16+.939*drop,-.186,.212*drop),turn(.135+1.218*drop,.056,.171*drop))
    for(const i of SIDES){
      p.plant(i,i*.196,.091+.237*i*drop,.31*i,i===1?.797*drop:.067,v(i*.364,-.06,-1))
      p.arm(i,v(.217*i,.091-.352*drop,-.21-.349*drop),v(.797*i,.157,.759),
        {grip:'brace',back:v(.18*i,1,0),fingers:v(.188*i,-.28,-1)})
    }
    return
  }
  if(kind==='hurt'||kind==='dodge'||kind==='block'){
    const guard=kind==='block'
    const recoil=guard?.63:pulse(-.084,.321,1,t)
    const dodge=kind==='dodge'
    p.body(v(.102*recoil,.88-.135*recoil,.215*recoil),q(),turn(.16,.114,-.11),
      turn(.16+(guard?.258:-.394)*recoil,-.613*recoil,(dodge?.688:-.204)*recoil),
      turn((guard?.38:-.48)*recoil,.29*recoil,.185*recoil))
    for(const i of SIDES){
      if(air)p.leg(i,v(i*.17,-.488-.252*i,-.256),v(.243*i,.15,-1),turn(.731,.05*i))
      else p.plant(i,.233*i,.201*i,.31*i,0,v(.371*i,.18,-1))
      p.arm(i,guard?v(-i*.06,.498,-.321):v(i*(.24+.267*recoil),.317,.112*recoil-.069),
        guard?v(i*.67,-.61,.711):v(i*.435,.287,.91),{grip:guard?'fist':'relax',protract:guard?.27:0,back:v(i,0,-.132)})
    }
    return
  }
  if(kind&&kind in STRIKES){
    strike(p,s,c,event,kind as Strike,yaw)
    return
  }

  const load=pulse(-.08,.144,.336,t)
  if(kind==='surge'){
    const release=smooth(.195,.410,t)*smooth(.90,.66,t)
    const expand=pulse(.15,.493,.983,t)
    p.body(v(0,.884-.154*load+.081*expand,.067),q(),
      turn(.11+.21*load,.08),turn(.24+.36*load-.46*release,0),
      turn(.11+.28*pitch+.23*load,.347*yaw))
    for(const i of SIDES){
      if(air)p.leg(i,v(i*(.206+.109*release),-.55+.166*i+.209*load-.14*expand,-.136-.142*i+.316*expand),
        v(.51*i,.136,-1),turn(.69,.26*i))
      else p.plant(i,i*.273,i*.171,.448*i,.13*expand,v(i*.41,.35,-1))
      p.arm(i,v(i*(.119+.614*release),.356+.205*release,-.426+.251*release),
        v(.81*i,-.433,.276),{lift:.137,protract:.28*(1-release),grip:'open',
          back:v(.026*i,.12,1),fingers:v(.195*i,1,-.055)})
    }
    return
  }

  // A closing web pulls the left shoulder ahead of the trailing feet.
  const extend=smooth(.063,.337,t)*smooth(.981,.671,t)
  const tow=air?smooth(12,43,s.vel.length())*extend:0
  const twist=.37*load-.635*extend
  p.body(v(-.093*extend,.884-.104*load,.018-.068*extend),q(),
    turn(.127+.11*load+.52*tow,-.53*twist,.071*extend),
    turn(.164+.241*load+.194*extend+.407*pitch*extend+.42*tow,
      -twist+.39*yaw,.135*extend),turn(.047+.77*pitch,.65*yaw,.076*extend))
  for(const i of SIDES){
    const active=i===-1
    if(air)p.leg(i,v(.211*i,active?-.652+.27*tow:-.51+.14*tow,active?.125+.56*tow:-.392+.65*tow),
      v(i*.294,.081,-1),turn((active?.901:.66)+.31*tow,i*.26))
    else p.plant(i,.182*i,active?.177:-.151,.31*i,active?.31*extend:0,v(.317*i,.163,-1))
    if(!active){
      p.arm(i,v(i*(.153+.095*extend),.437-.151*extend,-.379+.247*extend+.36*tow),
        v(.78*i,-.78,.411),{grip:'fist',protract:.194-.31*extend,back:v(.841*i,.062,-.469)})
      continue
    }
    const lift=.065+.124*extend,protract=.047-.235*load+.318*extend
    const shoulder=p.shoulder(i,protract,lift)
    const aimed=v().copy(aim)
    aimed.x-=.127*i
    aimed.normalize()
    const hand=v(.243*i,.349-.18*load,-.234+.273*load)
      .lerp(v().copy(shoulder).addScaledVector(aimed,.539),extend)
    p.arm(i,hand,v(.811*i,-.738,.51),{lift,protract,grip:'cast',
      back:v(i*.13,-.97,.059),fingers:v(aimed.x,.29+aimed.y,aimed.z)})
  }
}

function strike(p:Pose,s:MotionState,c:Clock,event:HeroCombat,kind:Strike,yaw:number) {
  const spec=STRIKES[kind],t=event.actionPhase,air=!s.grounded
  const load=pulse(-.095,.127,.362,t)
  const drive=smooth(.119,.39,t)
  const follow=pulse(.377,.558,.84,t)
  const recover=smooth(.525,.962,t)
  const transfer=drive*(1-recover)
  // Align the striking frame as the root catches up with a new target.
  // Only let the actual contact steer the final few centimetres of the
  // stroke. Before that, the opponent may still be several storeys away.
  const frame=turn(0,yaw*smooth(-.03,.31,t)*(1-recover))
  const point=v(0,spec.height,-spec.reach)
  if(event.contact){
    const offset=toFacing(v().copy(event.contact).sub(s.pos),c.heading)
      .applyQuaternion(inverse(frame)).sub(point)
    const lock=smooth(.285,.38,t)*smooth(.533,.44,t)
    point.addScaledVector(offset,lock*(1-smooth(.05,.23,offset.length())))
  }

  if(kind==='kick'){
    // Chamber across the body, pivot the hips, then draw the heel back
    // under the knee before dropping into the next low stance.
    const chamber=smooth(.003,.21,t)*(1-smooth(.73,.97,t))
    const snap=smooth(.203,.385,t)*(1-smooth(.534,.78,t))
    const pivot=smooth(.086,.409,t)*(1-smooth(.62,.974,t))
    const base=v(-.056*pivot,.872-.082*load+.101*transfer,.071+.082*load-.046*transfer)
    const boot=point.sub(base).sub(v(-.004,.108,-.115))
    p.body(base.applyQuaternion(frame),frame,
      turn(.081,-1.04*pivot+.211*load,.288*pivot),
      turn(.136+.201*load-.591*transfer,.319*pivot,-.37*transfer),
      turn(.087+.092*transfer,-.046*pivot,-.092*transfer))
    if(air)p.leg(-1,v(-.192-.182*pivot,-.593+.237*chamber,.218+.246*transfer),
      v(-.51,.12,-1),turn(.867+.211*pivot,-.39))
    else p.plant(-1,-.147,.113,-.234-.791*pivot,.17*pivot,v(-.566,.12,-1))
    const ankle=v(.19,-.586,.046).lerp(v(.175,-.216,-.378),chamber).lerp(boot,snap)
    ankle.x-=.213*pulse(.439,.605,.84,t)
    ankle.y+=.045*pulse(.455,.592,.84,t)
    p.leg(1,ankle,v(.534,.884,-.634),turn(.707-2.094*snap,-.145*snap,.363*snap))
    p.arm(-1,v(-.194+.116*transfer,.413+.116*load,-.301-.119*transfer),
      v(-.741,-.823,.421),{grip:'fist',back:v(-1,.11,.072)})
    p.arm(1,v(.216+.268*pivot,.412-.261*pivot,-.27+.656*pivot),
      v(.91,-.343,.62),{grip:'relax',protract:-.18*pivot,roll:.19})
    return
  }

  if(kind==='slam'){
    const wind=pulse(-.047,.166,.361,t)
    const hammer=smooth(.195,.394,t)*(1-smooth(.631,.943,t))
    const base=v(.047*wind,.925+.044*wind-.108*transfer-.067*follow,.025+.098*wind-.063*transfer)
    point.sub(base)
    p.body(base.applyQuaternion(frame),frame,
      turn(.115-.243*wind+.275*transfer,.167*wind),
      turn(.217-.671*wind+.33*transfer+.213*follow,.172*wind),
      turn(.288+.327*transfer,.093*wind))
    for(const i of SIDES){
      if(air)p.leg(i,v(i*(.188+.087*transfer),-.524+.121*wind+.094*i+.135*transfer,
        -.143*i+.613*transfer+.166*wind),v(i*.527,.131,-1),turn(.836+.286*transfer,.29*i))
      else p.plant(i,i*.231,i*.154,.412*i,.158*wind,v(i*.41,.35,-1))
      const fist=v(i*.211,.411,-.311).lerp(v(i*.112,.948,.073),wind)
        .lerp(v().copy(point).add(v(i*.081,.107-.071*follow,.016+.038*follow)),hammer)
      fist.z-=.173*pulse(.138,.291,.395,t)
      p.arm(i,fist,v(i*.41,.895-.793*wind,-.216+.939*wind),{lift:.069+.299*wind,
        protract:.224*hammer,grip:'fist',back:v(i,.114,-.111)})
    }
    return
  }

  const upper=kind==='uppercut',cross=kind==='punchL'
  const lead:Side=cross?-1:1
  const gather=pulse(.513,.804,1.047,t)
  const coil=(cross?.61:.396)*load-(upper?.546:cross?.844:.658)*transfer-.167*follow
  const liftOff=upper?smooth(.373,.613,t)*(1-smooth(.68,.972,t)):0
  const base=v(lead*(.062*transfer-.078*load+.049*gather),
    .887-(upper?.152:.104)*load+(upper?-.137:.031)*transfer+.195*liftOff+(air?(cross?.062:-.064)*gather:0),
    .042+.093*load-(upper?.067:.154)*transfer-.039*follow)
  if(!air)base.y=Math.min(base.y,.946)
  point.sub(base)
  p.body(base.applyQuaternion(frame),frame,
    turn(.121+.117*load,.61*coil*lead,-.132*lead*transfer+.142*gather),
    turn(.171+.295*load+(upper?.073:cross?.201:.155)*transfer-.51*liftOff+(cross?-.184:.241)*gather,
      coil*lead,lead*(-.192*transfer+.152*load+.195*liftOff+.147*gather)),
    turn(.056+.11*load-.158*liftOff,-.088*lead*transfer,-.081*lead*transfer))
  for(const i of SIDES){
    const active=i===lead
    if(air){
      // Scissor the legs against the shoulder turn. Finish with the
      // opposite knee loaded for the next cross or the high kick.
      const step=smooth(.093,.523,t)
      const front=v(.23*i,-.359-.09*load,-.266)
      const trail=v(.184*i,-.495+(upper?0:cross?-.061:.19)*transfer,.374+(upper?.186:cross?.086:.294)*transfer)
      const foot=active?front.lerp(trail,step):trail.lerp(front,step)
      foot.y+=.094*transfer-.238*liftOff
      if(cross&&!active)foot.y+=.119*gather
      foot.x+=i*(.085*follow+.066*load)
      if(upper)foot.z+=.154*liftOff
      p.leg(i,foot,v(.452*i,.112,-1),turn(.713+(active?step:1-step)*.406,i*.289))
    }else p.plant(i,.19*i,active?.177:-.151,.31*i,active?.328*transfer:0,v(.323*i,.166,-1))
    if(!active){
      p.arm(i,v(i*(.159+.076*transfer+.053*gather),.474-.079*transfer-.171*liftOff+(cross?-.174:.087)*gather,
        -.372-.128*load+.139*transfer+.257*liftOff+(cross?.226:-.065)*gather),v(.7*i,-.943,.227),
        {grip:'fist',protract:.198-.311*transfer,back:v(.841*i,.062,-.469)})
      continue
    }
    const lift=.061+.089*transfer+.207*liftOff
    const protract=.056-.242*load+.273*transfer
    const shoulder=p.shoulder(i,protract,lift)
    const line=upper?v(-.16,.613,-.776).normalize():v().copy(point).sub(shoulder).normalize()
    const contact=v().copy(point).addScaledVector(line,-.112)
    const through=smooth(upper?.426:.41,.609,t)
    contact.x-=(cross?.118:.061)*i*through
    contact.y+=upper?.536*through:.033*through
    contact.z+=upper?.146*through:-.023*through
    if(upper)line.lerp(v(-.114,.961,-.241),through*.632).normalize()
    const extension=smooth(upper?.2:.096,.387,t)*(1-smooth(.531,.901,t))
    const hand=v(i*(.181+(cross?.073:.129)*gather),.443+(cross?.079:-.189)*gather,-.308+(cross?-.115:.188)*gather)
      .lerp(v(.304*i,upper?.063:.253,upper?-.17:-.093),load)
      .lerp(contact,extension)
    p.arm(i,hand,v((upper?.287:.688)*i,-.921,.411),{lift,protract,grip:'fist',
      roll:upper?-i*(.413+.57*transfer):undefined,back:v(i*(1-.86*extension),.92*extension,.253),
      fingerStrength:extension,fingers:line})
  }
}
