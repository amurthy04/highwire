import type {MotionState} from '../motion/types'
import {rollingSpeed} from '../motion/rollout'
import type {Clock} from './movement'
import {type Pose,SIDES,TAU,compose,mix,pulse,q,rotated,saturate,smooth,sub,turn,v} from './pose'

// Nonuniform cubic Hermite interpolation. Share each interval and
// its tangents across all the channels of one movement.
function profile(keys:number[][],t:number) {
  let k=0
  while(k<keys.length-2&&t>keys[k+1][0])k++
  const a=keys[k],b=keys[k+1],h=b[0]-a[0]
  const before=keys[Math.max(k-1,0)],after=keys[Math.min(k+2,keys.length-1)]
  const u=(t-a[0])/h,blend=u*u*(3-2*u)
  const start=h*u*(1-u)*(1-u)/(b[0]-before[0])
  const end=h*u*u*(1-u)/(after[0]-a[0])
  return (j:number)=>mix(a[j],b[j],blend)+start*(b[j]-before[j])-end*(after[j]-a[j])
}

// Phase, hip pitch in radians, height and fore-aft offset in metres.
// The support radius changes from the deltoid to the back and sacrum.
// Heights follow those points on the deformed suit, including the seams.
const path=[
  [0,.125,.83,-.014],[.075,.394,.567,.048],[.134,.748,.442,.101],
  [.18,1.16,.483,.131],[.225,1.61,.512,.164],[.265,2.02,.561,.172],[.284,2.221,.576,.155],
  [.312,2.52,.561,.111],[.342,2.846,.503,.05],[.36,3.04,.47,.013],[.41,3.58,.341,-.078],
  [.445,3.945,.23,-.121],[.46,4.1,.177,-.13],[.486,4.39,.122,-.148],[.513,4.66,.111,-.153],
  [.573,5.2,.106,-.119],[.612,5.52,.12,-.078],[.642,5.76,.139,-.05],[.69,6.04,.201,.006],
  [.75,6.275,.313,.07],[.815,6.47,.54,.115],[.885,6.56,.766,.09],[.946,6.516,.883,.048],[1,6.463,.927,.021]
]
const bootIn=[
  // x, lift, z, pitch in the ground frame
  [.526,.183,.209,-.511,.284],[.605,.192,.122,-.586,.218],
  [.683,.172,.059,-.52,.176],[.766,.121,.046,-.381,.398],
  [.82,.106,.069,-.259,.579],[.875,.121,.06,-.308,.428],
  [.923,.109,.025,-.372,.137],[.967,.095,.006,-.374,-.061],[1,.092,0,-.35,-.126]
]

// Phase, shoulder-to-elbow and elbow-to-wrist vectors in the travel
// frame. Their lengths control the interpolating arc. Normalize after
// interpolation and use the actual bones for reach. The rolling elbow
// passes inside the knee while the opposite arm stays outside it.
const rollingArm=[
  [0,.593,-.835,.663,.117,-.823,-1.046],
  [.08,.728,-.855,-.097,-.396,-.499,-.465],
  [.15,.273,-.881,-.024,-.609,-.237,.401],
  [.193,.251,-.489,.368,-.74,.203,.226],
  [.235,.601,-.287,.905,-1.312,.229,-.149],
  [.297,.772,-.087,1.049,-.765,.34,.094],
  [.365,.3,.442,.551,-.49,.45,-.012],
  [.458,-.076,.727,-.188,-.764,.818,-.588],
  [.552,-.208,.592,-.401,-.705,.782,-.522],
  [.644,.275,-.067,-.795,-.765,-.552,-.916],
  [.72,1.048,-.066,-.818,-.115,-1.038,-.676],
  [.792,.693,.014,-.378,.169,-1.001,-.511],
  [.862,.65,-.241,.139,.014,-1.165,-.642],
  [.931,.459,-.474,.673,-.112,-.96,-.487],
  [1,.344,-.544,1.13,-.106,-1.11,-.465]
]
const braceArm=[
  [0,.512,-.519,.449,.089,-1.011,-.77],
  [.103,.821,-1.003,-.061,.054,-1.022,-.76],
  [.17,.659,-.728,-.017,.063,-.532,-.377],
  [.221,.718,-.371,.275,.13,-.983,-.89],
  [.289,.592,.413,.367,.208,-.802,.058],
  [.363,1.096,.73,.054,-.131,-.104,.665],
  [.44,1.032,.437,-.446,-.174,.765,.331],
  [.542,1.148,.215,-.631,-.184,.833,-.797],
  [.642,.956,.484,-.717,-.252,.061,-1.304],
  [.762,.791,.034,-.472,-.199,.018,-.686],
  [.89,.495,-.85,-.318,-.217,.252,-.821],
  [1,.232,-1.083,-.655,-.21,.718,-.502]
]

/** Feet onto the street, weight onto the rolling arm, diagonally from
 * that shoulder to the opposite hip, then back out over the far boot. */
export function rollout(p:Pose,s:MotionState,c:Clock) {
  const roll=s.rollout!,{side,speed,exit}=roll,t=saturate(s.phase)
  const force=smooth(11,48,s.impact),fast=smooth(6,23,speed)
  const run=smooth(.3,8,exit)
  const walk=smooth(.2,2,exit)
  const load=pulse(0,.105,.171,t)
  const coil=smooth(.013,.229,t)*smooth(.55,.34,t)
  const over=smooth(.162,.409,t)
  const sit=pulse(.382,.586,.87,t)
  const rise=smooth(.676,1,t)
  const take=smooth(.776,1,t)
  const relax=take*(1-run)
  const slip=(s.vel.x*Math.cos(c.heading)+s.vel.z*Math.sin(c.heading))/Math.max(4,Math.hypot(s.vel.x,s.vel.z))
  const steer=slip*pulse(.573,.742,.978,t)*(.48+.52*run)
  // Tuck the chin away from the loaded shoulder. As the far hip
  // comes through, spot the exit and return the remaining pitch to
  // the spine so the outside frame meets the next stride upright.
  const body=profile(path,t),spin=body(1)
  const settle=(spin-TAU)*take
  const fold=.233+.866*smooth(.01,.219,t)-.093*smooth(.36,.65,t)-.812*smooth(.704,1.025,t)-.05*take-.051*relax
  const twist=(-.27+.61*over)*coil-.196*sit+.271*run*rise
  const bank=-.634*coil+.173*sit
  const hips=compose(turn(settle-.059*relax),turn(0,side*(-.24*sit-.17*run*rise)+.087*relax,
    side*(.061*coil+.014*rise)+.186*c.bank*take))
  const chest=compose(turn(fold+settle),turn(0,side*twist+.168*relax+.215*steer,
    side*bank+.67*c.bank*take+.094*steer))
  const chin=smooth(.053,.251,t)*smooth(.79,.561,t)
  const head=compose(chest,turn(-.346+1.26*chin-.425*sit+.051*rise-.262*pulse(.578,.815,1,t),
    side*(-.55*coil+.18*sit-.222*run*rise)+.34*steer,side*(-.314*coil-.129*sit)-.41*c.bank*take))
  const h=body(2)+(.038-.048*force)*load-.038*rise*(1-run)+.022*relax*walk
  const shift=side*(.127*coil-.086*sit-.047*pulse(.584,.76,.941,t)+.008*run*take)-.04*relax*(1-walk)
  p.body(v(shift,h,body(3)),turn(spin-settle),hips,chest,head)

  // Peel off each planted toe in turn. Prescribing thigh and shin
  // directions during flight keeps the knee plane continuous as the
  // ankle crosses directly above the hip.
  for(const i of SIDES) {
    const near=i===side,leg=p.legs.get(i)!
    const gather=smooth(near?.222:.361,near?.482:.536,t)
    const swingOut=near?pulse(.38,.54,.683,t):0
    const arcUp=near?1.78+.039*gather-.13*swingOut:1.148+.658*gather
    const foldUp=near?2.27+.141*gather:1.72+.583*gather
    const thigh=v(i*(near?.526+.085*swingOut:.328),-Math.cos(arcUp),-Math.sin(arcUp)).normalize()
    const shin=v(-.053*i,-Math.cos(arcUp-foldUp),-Math.sin(arcUp-foldUp)).normalize()
    const ankle=v().copy(leg.upper.point()).addScaledVector(thigh,leg.a).addScaledVector(shin,leg.b)
    const boot=turn(foldUp-arcUp+.321,.132*i)
    const off=smooth(near?.163:.179,near?.325:.301,t)
    const on=smooth(near?.505:.475,near?.65:.625,t)
    let toe=0
    if(off<1) {
      const progress=smooth(-.037,near?.245:.204,t)
      const fore=near?-.246+(.615+.07*fast)*progress:.014+(.61+.056*fast)*progress
      const heel=near?.107+1.18*progress:.41+.843*progress
      toe=.86*heel*(1-off)
      p.plant(i,i*(.157+.084*progress),fore,.219*i,heel,v(.624*i,.324,-1))
      ankle.lerp(leg.end.position,1-off)
      thigh.lerp(sub(leg.lower.position,leg.upper.position).normalize(),1-off)
      boot.slerp(leg.end.rotation,1-off)
    }
    if(on) {
      // The free boot comes under the hips first. The rolling side
      // either leads the next stride or settles into a two-foot stop.
      if(near){
        const bootPath=profile(bootIn,Math.max(bootIn[0][0],t))
        const x=mix(bootPath(1),.158-.043*walk,relax)
        const lift=bootPath(2)*(1-smooth(.719,.875,t)*(1-run))
        const z=mix(bootPath(3),mix(.122*i+.021,-.312,walk),relax)
        const heel=mix(bootPath(4),.013,smooth(.753,.932,t)*(1-run))
        const swing=smooth(.592,.798,t)
        const knee=p.local(v(i*mix(.89,.11,rise)+.16*i*relax*(1-walk),.717-.446*swing,-.14-.86*swing))
        p.plant(i,x*i,z,i*mix(.465,.071,rise)+i*.13*relax*(1-walk),heel,knee,lift)
        toe=.86*Math.max(0,heel)*on*(1-smooth(.015,.18,lift))
      }else{
        const push=smooth(.614,.944,t),drive=smooth(.876,1,t)
        const z=-.412+mix(.412+.122*i+.021,.625,walk)*push+.209*smooth(.822,.984,t)*run
        const heel=-.35*(1-smooth(.63,.787,t))+1.36*smooth(.803,.985,t)*run
        toe=Math.max(0,.86*heel)*on*(1-smooth(.87,.936,t))
        const knee=p.local(v(i*mix(.615,.11,rise),.82-.559*smooth(.561,.757,t),-.311-.689*smooth(.532,.732,t)))
        const stance=relax*(1-walk)
        p.plant(i,i*(mix(.269,.102,rise)+.056*stance),z,i*(mix(.419,.071,rise)+.13*stance),heel,
          knee,.42*drive*run+.009*pulse(.501,.582,.643,t))
      }
      ankle.lerp(leg.end.position,on)
      thigh.lerp(sub(leg.lower.position,leg.upper.position).normalize(),on)
      boot.slerp(leg.end.rotation,on)
    }
    p.leg(i,ankle,thigh,boot,toe)
  }

  for(const i of SIDES) {
    const near=i===side,arm=p.arms.get(i)!
    const curve=profile(near?rollingArm:braceArm,t)
    const open=pulse(.464,.712,.925,t)
    const lift=.053+(near?.242:.032)*coil+.092*load+.228*open+(near?-.041:.005)*take-.084*relax
    const protract=.143+(near?.16:.13)*coil-(near?.294:-.008)*smooth(.777,.984,t)+(near?.146:-.103)*relax
    const shoulder=p.shoulder(i,protract,lift)
    const axis=(j:number)=>p.local(v(i*curve(j),curve(j+1),curve(j+2)).normalize())
    const upper=axis(1),lower=axis(4)
    const easy=smooth(.679,1,t)*(1-run)
    if(easy){
      // Give the rising knee room before both hands lower to rest.
      const clear=near?pulse(.697,.796,.935,t)*(1-run):0
      upper.lerp(p.local(v(i*(near?.57:.335),-.855,near?.247:-.053)),easy)
        .addScaledVector(p.local(v(i,.79,-.405)),.14*clear).normalize()
      lower.lerp(p.local(v(-i*.041,-.87,near?-.446:-.702)),easy).normalize()
    }
    const wrist=v().copy(shoulder).addScaledVector(upper,arm.a).addScaledVector(lower,arm.b)

    const grip=smooth(.641,.421,t)*smooth(.263,.435,t)
    const drive=smooth(.782,.989,t)*(.44+.56*run)
    if(near){
      // Turn the radius as the sleeve takes the load. The fingers
      // fold out of the other knee's path and open again on the rise.
      const sweep=smooth(.075,.17,t)*smooth(.255,.18,t)
      const wrap=pulse(.146,.233,.325,t)
      const fingers=v().copy(lower).add(p.local(v(0,.417*sweep,-.108*wrap))).normalize()
      p.arm(i,wrist,upper,{lift,protract,grip:'open',gripFrom:'hold',gripProgress:(1-.614*grip-.459*wrap)*(1-drive),
        fingerLag:.14,roll:i*(.143+.978*sweep),fingers})
    }else{
      // Hold the glove in the ground frame while the elbow yields.
      // The palm pitch, roll and pad heights match Pose.plantHand.
      const flat=smooth(.061,.159,t)*smooth(.329,.238,t)
      const hand=p.hands.get(i)!
      const yaw=.42*i
      const fingers=p.local(v(Math.sin(yaw)*Math.cos(.514),-Math.sin(.514),-Math.cos(yaw)*Math.cos(.514)))
      const palm=hand.frame(fingers,p.local(v(0,1,0)).applyAxisAngle(fingers,.096*i))
      const plant=smooth(.151,.175,t)*smooth(.253,.225,t)
      const planted=rotated(wrist,p.orientation)
      planted.y=mix(planted.y,.112-p.base.y,plant)
      wrist.copy(p.local(planted))
      p.arm(i,wrist,upper,{lift,protract,grip:'brace',gripFrom:'hold',
        gripProgress:mix((.788-.346*grip)*(1-drive),1,smooth(.036,.096,t)*smooth(.409,.308,t)),
        roll:i*(.143+.21*flat),
        catchFrame:palm,catchWeight:flat})
      const pressure=smooth(.41,1,flat)
      if(pressure){
        const loose=hand.digits.map(d=>q().copy(d.bones[0].local))
        hand.grip('brace','brace',1,true)
        for(const [k,d] of hand.digits.entries()){
          d.bones[0].bend(loose[k].slerp(d.bones[0].local,pressure))
          d.bones[1].bend(d.bones[1].local)
          d.bones[2].bend(d.bones[2].local)
        }
      }
    }
  }

  // The controller decelerates under the supporting palm. Integrate
  // travel about mid-contact, moving the whole body over that point.
  // Very fast entries let the glove skid instead of stalling the hips.
  const hold=smooth(.066,.174,t)*smooth(.344,.226,t)
  if(hold){
    const hand=side===1?-1:1
    const anchor=rotated(p.arms.get(hand)!.end.position,p.orientation).add(p.base)
    const distance=(t-.2)*roll.duration*rollingSpeed(roll,(.2+t)*.5)
    const error=distance-.263-anchor.z
    const slide=Math.max(0,Math.abs(error)-.052)
    p.base.z+=hold*Math.sign(error)*(Math.abs(error)-slide+.055*Math.tanh(slide/.055))
    p.base.x+=hold*(hand*.43-anchor.x)
  }
}
