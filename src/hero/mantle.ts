import type { Quaternion } from 'three'
import { roofAt } from '../motion/geometry'
import type { HeroState } from './approach'
import type {WallRelief} from '../motion/types'
import { type Clock, wall } from './movement'
import { type Pose, type Side, PI, SIDES, blend, inverse, mix, pulse, q, saturate, smooth, sub, turn, v } from './pose'

/** A round collision body can catch a corner with the shoulders outside
 * it. Intersect the roof footprint just behind the rim with the wall
 * tangent, including any courtyards, and centre the contacts on that span. */
function rimSupport(s:HeroState,gap:number,out:number,lead:Side,u:number){
  if(!s.world)return
  const n=s.wallNormal
  const x=s.pos.x-n.x*(out+.074),z=s.pos.z-n.z*(out+.074)
  const top=s.pos.y+gap
  for(const b of s.world.query(x,z,.09)){
    const rise=roofAt(b,x,z)-top
    if(Math.abs(rise)>.09)continue
    const p=b.points
    let left=-Infinity,right=Infinity
    for(let ring=0,first=0;ring<=(b.holes?.length??0);ring++){
      const end=b.holes?.[ring]!==undefined?b.holes[ring]*2:p.length
      for(let i=first,j=end-2;i<end;j=i,i+=2){
        const ax=p[j]-x,az=p[j+1]-z,bx=p[i]-x,bz=p[i+1]-z
        const a=ax*n.x+az*n.z,d=bx*n.x+bz*n.z
        if((a>0)===(d>0))continue
        const along=mix(ax*n.z-az*n.x,bx*n.z-bz*n.x,a/(a-d))
        if(along<0)left=Math.max(left,along)
        else right=Math.min(right,along)
      }
      first=end
    }
    // The corners of a pitched roof narrow as the fingers reach inward.
    const slope=Math.atan(Math.max(-.45,Math.min(.45,rise/.074)))
    const inset=smooth(.005,.128,Math.abs(slope))*.31
    const step=smooth(.46,.88,u)
    const lo=left+mix(lead<0?.61:.449,.255,step)+inset*(1-step)
    const hi=right-mix(lead>0?.61:.449,.255,step)-inset*(1-step)
    const shift=lo>hi?(lo+hi)/2:Math.max(lo,Math.min(hi,0))
    // A foot stepping over a hip or ridge can land on a different
    // facet. Re-sample near the two soles in the pitched contact frame.
    const drop=(across:number,depth:number)=>{
      const d=depth*Math.cos(slope)-.074
      const y=roofAt(b,x+n.z*(shift+across)-n.x*d,z-n.x*(shift+across)-n.z*d)
      return Number.isFinite(y)?Math.max(-.35,Math.min(0,y-top-depth*Math.sin(slope)))*Math.cos(slope):0
    }
    const stepOff=slope>0?smooth(.565,.881,u):0
    const front=stepOff?drop(.246*lead,.631)*stepOff:0
    const back=stepOff?drop(-.117*lead,1.018)*stepOff:0
    return {shift,slope,front,back}
  }
}

/** Roll each hand from the vertical face to the horizontal roof, then
 * push away. Keep the settled palm and all five pads in the roof frame. */
function hand(p:Pose,i:Side,lead:boolean,forward:number,grip:number,u:number,h:number,flat:Quaternion,face?:WallRelief,stand=0,raised=0){
  const arm=p.arms.get(i)!,glove=p.hands.get(i)!
  const release=smooth(lead?0:.057,lead?.562:.691,u)
  const hold=grip*(1-release)
  const x=i*(lead?.478:.317),z=lead?-.12:-.188
  const lift=mix(.172,-.087,grip)+.215*release
  const protract=.167+.088*grip-.237*release
  const clear=lead?1.72*pulse(1.24,.811,.438,h)+.396*pulse(1.82,1.545,1.232,h):
    .334*pulse(1.801,1.515,1.221,h)+.945*pulse(0,.359,.899,u)
  const pole=v(i*.94,-.44+.115*grip+clear,.55+.274*grip-.624*pulse(0,.317,.81,u))
  if(hold===1){
    p.plantHand(i,x,z,.246*i,pole,protract,lift)
    return
  }
  const wrist=v(i*.306,Math.min(-.209,1.49-h),.038)
  const support=face?(face.at(wrist.x,h+wrist.y+.063+raised,.081,.112,.15)-stand):0
  wrist.z+=support
  const palm=glove.frame(v(i*.23,1,-.045).normalize(),v(0,0,1))
  if(forward<1){
    wrist.lerp(arm.end.position,1-forward)
    const brace=lead?0:smooth(2.05,1.893,h)
    wrist.z=mix(wrist.z,.038+support,brace)
    palm.slerp(arm.end.rotation,(1-forward)*(1-brace))
  }
  wrist.applyQuaternion(flat)
  palm.premultiply(flat)
  const arc=4*grip*(1-grip)
  const clearance=lead?.184:.11+.065*(1-grip)**3
  wrist.lerp(v(x,.112,z),grip).add(v(i*.046*arc,(lead?.119:.148)*arc,clearance*arc))
  const target=wrist.sub(p.base)
  const reach=lead?v(i*.379,.127,-.469):v(i*.319,.151,.027+.182*smooth(.55,.99,u))
  target.lerp(reach,release)
  const sweep=4*release*(1-release)
  target.y+=.104*sweep
  if(!lead)target.add(v(i*.155*sweep,.118*sweep,-.164*sweep))
  const fingers=v(Math.sin(.246*i)*Math.cos(.514),-Math.sin(.514),-Math.cos(.246)*Math.cos(.514))
  const normal=v(0,1,0).applyAxisAngle(fingers,.096*i)
  palm.slerp(glove.frame(fingers,normal),grip)
  p.arm(i,target,pole,{lift,protract,gripFrom:'brace',grip:'relax',gripProgress:release,
    roll:i*.213*release,catchFrame:palm,catchWeight:1-release})
  if(!release)glove.spreadThumb()
  if(hold>0){
    const loose=glove.digits.map(d=>d.bones.map(b=>q().copy(b.local)))
    glove.grip('brace','brace',1,true)
    for(const [j,d] of glove.digits.entries()){
      for(const [k,b] of d.bones.entries())b.bend(loose[j][k].slerp(b.local,hold))
    }
  }
}

/**
 * Work in metres relative to the rim. Transform the wall targets at
 * z=0 into the roof frame so the planted glove pads lie on y=0.
 * Height along the facade drives the pull so releasing the climb input
 * halfway through a transfer leaves real weight on the other contacts.
 */
export function mantle(p:Pose,s:HeroState,c:Clock){
  const gap=s.mantleGap??2.05,out=s.mantleOut??.4
  const u=s.mode==='vault'?saturate(s.phase):0
  const h=Math.max(0,gap)
  if(h>=2.05)return wall(p,s,c)
  const n=s.wallNormal
  const facing=turn(0,(c.wallHeading??Math.atan2(-n.x,n.z))-c.heading)
  const lead=c.previousSide
  const start=smooth(2.05,1.57,h)
  const rim=rimSupport(s,gap,out,lead,u)
  const tilt=(rim?.slope??0)*smooth(1.89,1.423,h)
  const roof=turn(-tilt),flat=inverse(roof)
  const incoming=start<1
  const previous=v()
  let releaseAt=2.029
  if(incoming){
    // Ease the last climbing stride into the reach. Reversing or pausing
    // on the wall samples the same transition from the other side.
    const distance=2.05-h
    const strideLag=(distance-.026*(1-Math.exp(-distance/.026)))*(c.wallY??1)
    const wallPhase=((c.wallPhase??0)+1-strideLag/.944)%1
    wall(p,s,{...c,wallPhase})
    previous.copy(p.base).applyQuaternion(inverse(p.orientation)).add(v(0,-gap,out))
    for(const i of SIDES){
      const pos=p.arms.get(i)!.end.position.add(previous)
      // If the other hand is mid-stride, let it reconnect before
      // lifting the lead palm. This also works when paused on the wall.
      if(i!==lead)releaseAt-=.136*smooth(.037,.061,pos.z)*smooth(1.57,1.69,h)
      p.legs.get(i)!.end.position.add(previous)
    }
  }
  const lift=smooth(1.59,.738,h)
  const over=smooth(.863,0,h)
  const drive=smooth(.02,.844,u)
  const settle=smooth(.244,.98,u)
  const shift=lead*(.025*lift+.021*over-.086*drive)
  const support=rim ? .44*(rim.front+rim.back)+.31*Math.min(rim.front,rim.back) : 0
  const y=support+.941-h-.328*lift-.323*over+.578*drive+.127*pulse(.94,.444,.02,h)
  const z=mix(.423-.10*lift-.249*over,out,smooth(0,.813,u))-.09*Math.sin(u*PI)
  const hips=turn(.193+.266*lift+.413*over-.677*settle,lead*(.051-.236*lift+.314*drive))
  const chest=turn(.208+tilt*.84*smooth(.453,1.44,h)+.37*lift+.553*over-.871*settle,lead*(-.081+.244*lift-.319*drive),-.085*lead*over)
  const head=turn(-.304+.535*lift-.312*drive,-.122*lead*over)
  // The pelvis follows the wall until enough weight is on the ledge.
  const raised=(c.wallFace?.lip(gap)??0)*smooth(2.05,1.56,h)*smooth(.886,.154,u)
  const stand=(c.wallDepth??0)*smooth(.11,1.105,h)
  const hipsAt=v(shift,y,z)
  hipsAt.lerp(v().copy(hipsAt).applyQuaternion(flat),smooth(.344,1.48,h))
  p.body(previous.lerp(hipsAt,start),q(),
    incoming?blend(p.pelvis.rotation,hips,start):hips,
    incoming?blend(p.chest.rotation,chest,start):chest,
    incoming?blend(p.head.rotation,head,start):head)

  for(const i of SIDES){
    const front=i===lead
    const grip=front?smooth(releaseAt,1.423,h):smooth(1.535,.781,h)*smooth(1.518,1.433,h)
    hand(p,i,front,start,grip,u,h,flat,c.wallFace,stand,raised)
    const leg=p.legs.get(i)!
    const knee=v(i*.936,.244,-.396+.68*over)
    const stride=smooth(1.693,1.28,h)
    const height=front?-.867:mix(-1.097,-.453,stride)
    const ankle=v(i*(front?.216:.267),height,.102+(front?0:.122*Math.sin(PI*stride)**2))
    ankle.z+=(c.wallFace?.at(ankle.x,h+height+.048+raised,.081,.159,.166)??0)-stand
    let foot=turn(-PI*.5,0,.168*i)
    if(incoming){
      ankle.lerp(leg.end.position,1-start)
      foot=blend(leg.end.rotation,foot,start)
    }
    ankle.applyQuaternion(flat)
    foot.premultiply(flat)
    if(front){
      // Lift the knee first and fold the shin behind it. Interpolate the
      // two bone directions so the bent knee rounds the corner.
      const hook=smooth(1.284,.569,h)
      const rest=smooth(.685,.345,h)
      if(rest<1){
        p.leg(i,sub(ankle,p.base),knee,foot)
        if(hook>0){
          const hip=leg.upper.position
          const rise=Math.min(.79,(.164+.08*pulse(1.12,.74,.48,h)-p.base.y-hip.y)/leg.a)
          const along=Math.sqrt(1-rise*rise)
          const pitch=.144+.924*smooth(.658,.916,h)
          const upper=v(i*Math.sin(pitch)*along,rise,-Math.cos(pitch)*along)
          const lower=v(i*.389,.25,.87)
          const thigh=sub(leg.lower.position,hip).normalize().lerp(upper,hook).setLength(leg.a)
          const shin=sub(leg.end.position,leg.lower.position).normalize()
          const rotate=q().setFromUnitVectors(shin,lower.normalize())
          shin.applyQuaternion(blend(q(),rotate,hook)).setLength(leg.b)
          const boot=blend(leg.end.rotation,turn(.992,i*.422,i*.117),hook)
          p.leg(i,v().copy(hip).add(thigh).add(shin),thigh,boot,hook*.84)
        }
      }
      if(rest>0){
        const old=v().copy(leg.end.position),pole=v().copy(leg.lower.position).sub(leg.upper.position)
        const rot=q().copy(leg.end.rotation)
        const press=smooth(.46,.957,u)
        const px=i*mix(.368,.182,press),pz=mix(.029,-.594,press),heel=1.047-.52*settle
        const pole2=v(i*.326,-.156,-1)
        const loft=(rim?.front??0)-.0008+.069*pulse(.459,.665,.952,u)
        p.plant(i,px,pz,i*.27,heel,pole2,loft)
        const unload=smooth(.083,.414,u)
        if(unload<1){
          const kneeY=mix(.066+.009*smooth(.106,.394,h),p.base.y+leg.lower.position.y,unload)
          p.plant(i,px,pz,i*.27,heel,pole2,loft,kneeY)
        }
        if(rest<1){
          old.lerp(leg.end.position,rest)
          pole.lerp(sub(leg.lower.position,leg.upper.position),rest)
          p.leg(i,old,pole,rot.slerp(leg.end.rotation,rest),mix(.84,heel*.86,rest))
        }
      }
    }else{
      const push=smooth(.036,.474,u),step=smooth(.268,.877,u)
      ankle.lerp(v(i*.34,.274,.253),push).lerp(v(i*.167,.095,-1.094),step)
      ankle.y+=rim?.back??0
      foot=blend(foot,turn(0,.093*i),smooth(.139,.838,u))
      p.leg(i,sub(ankle,p.base),knee.lerp(v(i*.673,.23,-1),push),foot)
    }
  }
  p.orientation.multiplyQuaternions(facing,roof)
  const offset=(rim?.shift??0)*smooth(2.05,1.423,h)
  p.base.applyQuaternion(roof).add(v(offset,gap+raised,-out+stand*start)).applyQuaternion(facing)
}
