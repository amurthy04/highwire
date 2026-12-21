import type { MotionState } from '../motion/types'
import { pullRelease } from '../motion/cast'
import { liftOff } from '../motion/pullStreet'
import type { Clock } from './movement'
import { type Pose, SIDES, blend, mix, pulse, saturate, smooth, sub, turn, v } from './pose'

// Foot centre (x,z), yaw, heel rise and knee pole in the source stance.
// The perched right knee starts against the roof, then comes off it.
const idleFeet=[
  [-.157,-.098,-.158,0,-.208,.08,-1],
  [.166,.144,.404,0,.352,.1,-1]
] as const
const perchFeet=[
  [-.261,-.095,-.498,.245,-.746,.392,-.969],
  [.089,.347,1.014,1.114,.978,-.203,-.055]
] as const

/**
 * A single contact pose joins the last frame on the two strands to the
 * first frame on the object. Keep the boots at the same coordinates as
 * the legs compress. The front knee then drives past the opposite wrist.
 */
export function pointPose(p:Pose,s:MotionState,c:Clock){
  const target=s.pointTarget
  const rail=target?.kind==='rail',fixture=target?.kind==='fixture'
  const lead=(target?.id??0)%2===0?1:-1
  const zip=s.mode==='zip',spring=s.mode==='spring'
  const pre=s.pointDrive??0,drivePose=s.pointDrive!==undefined&&!zip
  const t=zip?saturate(s.phase):1
  // Carry compression through the plant/spring state boundary rather than
  // starting a second dip after the centre of mass has already lifted off.
  const u=saturate((pre+(spring?.415*s.phase:0))/(.415+pre))
  // The line can be in flight for several frames before the body moves.
  // Brace in the standing footprints until both strands have reached the rim.
  const flight=s.anchors[0]?.flight??.063
  const first=s.anchors.find(line=>line.side===lead)?.windup
  const fire=zip&&first!==undefined?s.age-first:1
  // The leading shoulder reaches a beat before its partner. The chest
  // opens as both hands take the load, keeping the toes in their prints.
  const aimTurn=lead*(.086*pulse(-.12,-.031,.019,fire)-.074*pulse(.008,.055,.162,fire))
  // A van masking the shot calls for a short leg drive before the cast.
  // Keep the rear toe over its print while the first knee rises clear.
  const hop=zip?s.pointHop??0:0
  const sink=hop?pulse(-.004,.03,.146,s.age):0
  const liftKnee=hop?pulse(.017,.149,.391,s.age):0
  const raised=hop?liftOff(hop,Math.min(s.age,flight)):0
  // Keep the toe planted for the first 7 cm of rise, then roll it free
  // before the knee can lock straight at the end of the drive.
  const takeoff=smooth(.157,.071,s.age)*(raised<.072?raised:.072+.047*Math.tanh((raised-.072)/.047))
  const tuck=hop?smooth(-.014,-.106,fire):0
  // Lean away from the obstacle in street coordinates. The player can
  // still be facing the other way as the planted foot begins to pivot.
  const back=v()
  if(tuck&&target){
    const d=sub(s.pos,target.pos).setY(0).setLength(.13*tuck)
    const cs=Math.cos(c.heading),sn=Math.sin(c.heading)
    back.set(cs*d.x+sn*d.z,0,cs*d.z-sn*d.x)
  }
  const stance=hop?smooth(.158,.043,s.age):zip&&s.pointGrounded?1-smooth(flight,flight+.148,s.age):0
  // Match the source pose during the shoulder windup. A perched launch
  // keeps the back heel high and rises over the same two toe contacts.
  const perched=stance>0&&c.flightSource==='perch'
  const windup=stance*(1-smooth(.056,flight+(perched?.12:.025),s.age))
  const crouch=perched?windup:0,stand=c.flightSource==='idle'?windup:0
  // Short casts need the entire arc. On a long crossing, save the tuck
  // for the last half second, as the boots clear the edge of the roof.
  const duration=zip&&t>0?s.age/t:0
  const active=zip?saturate((s.age-flight)/Math.max(.001,duration-flight)):1
  const long=smooth(.48,1.31,duration)
  const land=1-saturate((1-t)*Math.max(1,duration/1.08))
  const letGo=pullRelease(s.age,t,flight)
  // The renderer reels the strands back from the palms at letGo. Allow
  // just enough time for the knuckles to open on the shortest approach.
  const uncoil=Math.min(letGo*duration,.987*duration-.126)
  const close=active<.4
  const grip=close?saturate((s.age-flight+.028)/.12):zip?saturate((s.age-uncoil)/.126):1
  const approach=1-smooth(.52,.997,land)
  const rise=smooth(0,.447,u)
  const contact=1-approach-rise
  const load=zip?0:spring?(pre?.965:.924):smooth(0,s.pointPrimed?.426:.715,s.phase)*(1-.156*smooth(.124,.397,s.age))
  const rest=s.mode==='plant'?smooth(.178,.644,s.age):0
  const brace=contact*load
  // Continue carrying the chest across the support while the forefeet
  // stay planted. A late launch comes from a balanced squat instead.
  const energy=s.pointCarry??0
  const footTime=zip?-.001:spring?(s.pointHold??.107)+s.age:s.age
  const transfer=energy*(zip?smooth(.69,.997,land):1-smooth(.109,.302,footTime))
  const pushThrough=transfer*smooth(-.017,.105,footTime)
  const track=.113*transfer-.194*pushThrough+.054*pushThrough*smooth(.013,.058,spring?s.age:0)
  const breathe=Math.sin(c.time*2.07)*rest
  const watch=rest*(.224*Math.sin(c.time*1.72)+.078*Math.sin(c.time*2.83))
  const pull=pulse(0,.313,.677,active)
  const follow=long*pulse(.31,.538,.754,active)
  const stream=smooth(.014,.435,active)*(1-.19*smooth(.49,.81,t))*(1-smooth(.47,.894,land))
  const gather=pulse(.346,.646,.99,land)
  const sweep=pulse(mix(.393,.719,long),mix(.745,.902,long),.998,land)
  const lift=pulse(0,.372,.99,u)
  const drive=pulse(.042,.49,1.18,u)
  const kneeLift=1-smooth(.434,1.12,u)
  const open=smooth(.471,1,u)
  const perfect=s.pointPerfect?drive:0
  const bank=c.bank*(approach+.56*rise)
  const slope=Math.atan2(s.vel.y,Math.max(spring?.01:6,Math.hypot(s.vel.x,s.vel.z)))
  // Carry the incoming inclination until the lines catch. Straightening
  // the whole body during the wrist flick would throw the boots forwards.
  const float=zip&&!hop&&!s.pointGrounded?smooth(flight+.138,.03,s.age):0
  const upward=target?smooth(.074,.581,(target.pos.y-s.pos.y)/Math.max(1,target.distance)):0
  const entry=c.flightSource==='dive'?1.663-.479*upward:c.flightSource==='glide'?.829:
    c.flightSource==='fall'?.197+.455*smooth(-4,-31,s.vel.y):0
  const lean=float*entry+approach*(1-.8*tuck)*(.219+.9*stream-.42*slope*stream)*(1-.47*stance)*(1-stand-crouch)+
    rise*(.884-.46*slope+.14*perfect-.514*open)
  const scan=zip?smooth(.39,.74,t)*(1-smooth(.72,1,land)):0
  const glance=brace*(s.pointPrimed?-.055:0)
  const yaw=lead*(.174*approach+.213*contact+.112*gather-.161*follow+.42*drive-.075*open)
  const height=.944*approach+(.675-.234*load+.008*breathe)*contact+
    (.944+.058*lift)*rise-.043*pull-.087*stance-.435*crouch+.096*stand-.218*sink+.047*liftKnee
  p.body(v(lead*(.048*brace+.021*pull-.038*drive)+.012*crouch-.059*stand+back.x,
      height,.032+.082*brace-.084*lift+.081*crouch+.01*stand+track+back.z),
    turn(lean,0,.48*bank-.144*lead*drive),
    turn(.126+.17*pull+.312*brace+.146*drive+.367*crouch-.047*stand+.097*sink,
      mix(yaw,perched?.074:.124,crouch+stand),.074*lead*brace-.027*crouch+.04*stand),
    turn(.095*approach+.512*contact+.593*brace-.126*rise-.157*pull+.119*pushThrough+.71*crouch+.236*sink-.106*liftKnee,
      mix(-yaw,.123,crouch)+.071*watch-aimTurn,.228*crouch-lead*(.162*brace+.103*stream+.061*drive)),
    turn(-.78*lean+.221*contact-.172*brace+.351*scan-.19*pull-.081*lift+glance-.034*breathe,
      -.073*lead+.127*bank+watch+.176*crouch,.065*lead*brace-.21*bank))

  for(const i of SIDES){
    const front=i===lead,side=front?1:-1
    const arm=p.arms.get(i)!,leg=p.legs.get(i)!
    // A narrow traffic light cap admits two forefeet. On a roof there is
    // room to stagger the stance and take the load over a longer distance.
    const source=(perched?perchFeet:idleFeet)[i<0?0:1]
    const footHold=hop?smooth(front?.142:.158,front?.023:.051,s.age):stance
    const x=mix(i*(rail?.093:fixture?.174:.219),source[0],footHold)
    const z=mix(rail?.044:fixture?.058-.117*side:.068-.189*side,source[1],footHold)
    const footYaw=mix(i*(rail?.127:front?.32:.48),source[2],footHold)
    const heel=mix(rail?(front?.29:.538):front?.221:.718,source[3],footHold)+(hop?.86*smooth(.008,.095,s.age)*footHold:0)
    const knee=v(i*(front?.794:rail?1.32:1.08),.23,-1)
    if(perched||stand)knee.lerp(v(source[4],source[5],source[6]),perched?stance:stand)
    let offset=0,up=-takeoff,footOffset=0
    if(spring&&drivePose&&target&&s.age<.103){
      const dx=s.pos.x-target.pos.x,dz=s.pos.z-target.pos.z
      const cs=Math.cos(c.heading),sn=Math.sin(c.heading)
      offset=-(cs*dz-sn*dx)
      footOffset=-(cs*dx+sn*dz)
      up=-(s.pos.y-target.pos.y)
      const delta=Math.hypot(offset,up,footOffset)
      const cap=front?.11:.080
      const amount=delta<=.048?1:(.048+cap*Math.tanh((delta-.048)/cap))/delta*
        (1-smooth(front?.022:.032,front?.075:.086,s.age))
      offset*=amount;up*=amount;footOffset*=amount
    }
    p.plant(i,x+footOffset,z+offset,footYaw,heel,knee,(front?-.0009:-.0016)*(1-stance)+up)

    // Fold the nearer leg first. Delay the toe leaving the support on the
    // pushing leg so the final extension leads the flight of the pelvis.
    const free=zip?(1-footHold)*(1-smooth(front?.51:.59,front?.967:.995,land)):
      drivePose?(front?smooth(.047,.354,u):spring?smooth(.023,.131,s.age):0):
      smooth(front?.003:.037,front?.389:.473,u)
    if(free>0){
      const arc=zip?(front?.09-.423*pull-.304*gather+.075*follow-(.805-.23*tuck)*liftKnee:.334+.158*stream-.096*follow+.196*liftKnee):
        (front?.135-.691*kneeLift:.41+.143*lift)-.086*open
      const bend=zip?(front?1.03+.691*pull+.493*gather+1.102*liftKnee:.728-.214*stream+.225*gather+.452*follow-.261*liftKnee):
        (front?.831+1.137*kneeLift:.863-.49*lift)
      const reach=Math.sqrt(leg.a*leg.a+leg.b*leg.b+2*leg.a*leg.b*Math.cos(bend))
      const axis=v(i*(.064+.136*gather+.104*open),-Math.cos(arc),Math.sin(arc)).normalize()
      const ankle=v().copy(leg.upper.position).addScaledVector(axis,reach)
      ankle.lerp(leg.end.position,1-free)
      if((drivePose||hop)&&s.age<.148){
        // The lifted knee goes forwards before the toe folds. A straight
        // ankle blend would cut a chord through the support. Lift along
        // the world normal, allowing the toe to roll off separately.
        const normal=p.local(v(0,1,0))
        const dy=sub(ankle,leg.end.position).dot(normal)
        const space=(front?.33:.103)*free*(1-smooth(.52,1,free))
        const lifted=hop||spring?smooth(.032,.094,s.age):0
        if(dy<space)ankle.addScaledVector(normal,(space-dy)*(1-lifted))
        const d=sub(ankle,leg.upper.position),r=d.length(),max=leg.a+leg.b-.0018
        const band=.245
        if(!hop&&r>max-band){
          const capped=max-band+band*Math.tanh((r-max+band)/band)
          d.setLength(mix(capped,r,spring?smooth(.048,.148,s.age):0))
          ankle.copy(leg.upper.position).add(d)
        }
      }
      const boot=turn(.41+.47*bend+arc+.17*stream+.14*lift,i*(.16+.082*open),i*.112)
      const foot=blend(leg.end.rotation,boot,free)
      p.leg(i,ankle,knee.lerp(v(i*(.318+.137*gather-.175*tuck),.187,-1),free),foot,heel*.86*(1-free))
    }

    // Resolve each cable independently in the facing frame. Near contact
    // let the trailing arm sweep out around the knee, keeping the elbow
    // plane perpendicular to the reach even when aiming straight down.
    const line=s.anchors.find(a=>a.side===i)
    const cast=!zip?0:!active?1:1-smooth(letGo-(front?.281:.188)*(1-long),front?.989:.999,t)
    const release=smooth(front?.098:.008,front?.495:.571,u)
    const poised=1-cast-release
    // Reach again under load, then row both elbows past the ribs just as
    // the leading knee comes forward. Stagger the two grips by a beat.
    const delay=front?0:.038
    const haul=pulse(delay,.362-.063*long+delay,mix(.766,.518,long),active)+
      long*pulse(.518,.731+delay,.957,active)
    // Open each elbow from its own firing deadline. The two sockets
    // sight the pins before the hands close around the returning strands.
    const shot=zip&&line?.windup!==undefined?s.age-line.windup:1
    const set=smooth(-.002,-.074,shot)
    // A nearby windscreen can still be between the elbows and the pins.
    // Keep the hands at the ribs until the upward drive clears it.
    const guard=hop?smooth(-.009,-.094,shot):0
    const recoil=pulse(.011,.053,.128,shot)
    const nozzle=zip?smooth(flight+.043,flight-.021,s.age):0
    const liftArm=.18*cast-.032*poised+release*(front?.062:.173)+.073*set+.042*recoil-.217*guard
    const advance=cast*(.19-.368*haul)+poised*(front?-.16:.227)+release*(front?-.18:.153)
      -.142*set-.047*recoil-.117*guard
    const shoulder=p.shoulder(i,advance,liftArm)
    let aim=0,spread=0
    const end=line?.point??target?.pos
    if(cast&&end){
      const d=sub(end,s.pos),cs=Math.cos(c.heading),sn=Math.sin(c.heading)
      d.set(cs*d.x+sn*d.z,d.y,cs*d.z-sn*d.x).sub(p.base)
      d.sub(v().copy(shoulder).applyQuaternion(p.orientation))
      // Keep a stable elevation as the character turns to aim sideways.
      const forward=Math.max(.135,-d.z,.68*Math.hypot(d.x,d.z))
      aim=Math.atan2(d.y,forward)
      spread=Math.max(-.242,Math.min(.75,Math.atan2(i*d.x,Math.hypot(d.y,forward))))
    }
    // On a broad surface the open fingertips just brush the top at full
    // compression. A rail has no support for that hand. Leave it free.
    const sight=active?cast*(1-smooth(letGo-.38*(1-long),.807+.16*long,t)):cast
    // The suit's webSocket sits inboard and above the wrist axis. Aim
    // that offset during payout, then bring the cable into the palm.
    const angle=mix(sight*aim-.0075*nozzle-.172*set+poised*(front?-1.763-1.178*load:-.93-(rail?.182:fixture?.367:.389)*load)+
      release*(front?-2.867-.268*drive+.573*open:.081+.364*drive-.913*open),-1.731,guard)
    const out=mix(sight*spread+cast*(.061+.076*haul)-.0166*nozzle+.169*set+poised*(front?.742+.128*load:.118-.43*load)+
      release*(front?.716+.469*open:.131+.963*open)+(front?.343:.15)*sweep,.067,guard)
    const plane=mix(cast*(.679-.261*haul)+.113*set+poised*(front?.54:rail?-.977:fixture?-.587:-.163)+
      release*(front?.867:.648),1.291,guard)
    const flex=mix(cast*(.413+1.53*haul)+.047*set+.026*recoil+poised*(front?1.065-.237*load:1.16-.527*load)+
      release*(front?.727:.382+.397*open),1.872,guard)
    const sn=Math.sin(angle),cs=Math.cos(angle),lateral=Math.sin(out),along=Math.cos(out)
    const direction=v(i*lateral,sn*along,-cs*along)
    const pole=v(i*along,-sn*lateral,cs*lateral).multiplyScalar(Math.cos(plane))
      .addScaledVector(v(0,-cs,-sn),Math.sin(plane))
    const reach=Math.sqrt(arm.a*arm.a+arm.b*arm.b+2*arm.a*arm.b*Math.cos(flex))
    const wrist=v().copy(shoulder).addScaledVector(p.local(direction),reach)
    const fingers=p.local(direction.add(v(i*.054,-.133*poised,-.18*poised)).normalize())
    p.arm(i,wrist,p.local(pole),{lift:liftArm,protract:advance,
      roll:i*(.194+.337*cast-.267*haul+.216*open),
      fingers,fingerStrength:.182+.241*poised,
      castExtension:zip?smooth(flight+.092,flight,s.age):0,
      gripFrom:close?'cast':'grasp',grip:close?'grasp':'open',
      gripProgress:grip,fingerLag:.138})
  }
}
