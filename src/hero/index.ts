import {ReleaseMotion} from './release'
import {DiveTurn} from './diveTurn'
import {Graze} from './graze'
import {Footing} from './footing'
import {AirBalance} from './balance'
import {WristValves} from './valve'
import {launchClearance} from './charge'
import {recoveryArc} from './recovery'
import {bearingHand,finishShot,transferGrip} from './transfer'
import { BodyDynamics } from './dynamics'
import {rollAxis} from './evade'
import {ROLL_TIME} from '../motion/airRoll'
import {trunkAxis,turnFraction} from './tumble'
import {SuitClearance} from './clearance'
import { installVisibility } from './cavity'
import {
  DetachedBindMode, Group, MeshStandardMaterial, Quaternion, SkinnedMesh, Texture, Vector3
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { landingPrep, lipPrep, runningWall, upperStorey, type HeroState } from './approach'
import {standOff} from '../motion/rebound'
import {pullRelease} from '../motion/cast'
import {sweep} from '../motion/geometry'
import type { Hero, HeroCombat } from './types'
import { cadence, lineDirection, movement, onRebound, wall as onWall, toFacing, trackThreat, trackAttention } from './movement'
import { action } from './action'
import { SuitHistory } from './history'
import { SkinPalette } from './skinning'
import type { Clock } from './movement'
import { Pose, q, resetScratch, saturate, smooth, sub, webSocket, gripContact } from './pose'
import type { Side } from './pose'

export type { Hero, HeroAction, HeroCombat, HeroSocialAction } from './types'

import { textile } from './fabric'
import { fitCurvedSuit } from './refine'
import { fitSuit } from './fit'
import { installCrouch } from './crouch'
import { installLift } from './lift'
import { ContactShade } from './occlusion'
import { applyDetail } from './detail'
import { Wings } from './wings'

const neutral=new Quaternion()
const minDiveLead=.39

/** Leave the dive with some angular momentum, then taper the rotation
 * while the strand is in flight. A cross-body cast needs the full early
 * shoulder turn to keep the sleeve outside the mask. */
function diveRecovery(t:number,windup:number,flight:number,ease:number,plunge=0){
  const finish=windup+ease*Math.min(.073,(.82+.18*plunge)*(flight-windup))
  const u=saturate(t/finish)
  // Spend more of a short payout turning through a steep dive. The
  // first lift comes from the shoulder and the hip turn continues below.
  const slow=.6-.18*plunge
  return u+ease*u*(1-u)*((1+slow)*u-slow)
}

export class Player implements Hero {
  readonly root = new Group()
  private readonly frame = new Group()
  private readonly pose:Pose
  private readonly balance:AirBalance
  private readonly releaseMotion:ReleaseMotion
  private readonly valves:WristValves
  private readonly wings:Wings
  private readonly mesh:SkinnedMesh
  private readonly skin:SkinPalette
  private readonly weave:Texture
  private readonly shade:ContactShade
  private readonly clock:Clock={time:0,stride:0,heading:0,bank:0,previousSide:1,response:new BodyDynamics()}
  private readonly previousBase = new Vector3()
  private readonly previousAxis = new Quaternion()
  private readonly targetAxis = new Quaternion()
  private readonly grip = new Vector3()
  private leftGrip=0
  private rightGrip=0
  private releaseGrip=0
  private transferSide?:Side
  private changingSupport?:Side
  private rebase=false
  private reelRecovery=0
  private rollFromWeb=false
  private readonly releaseTrunk=new Vector3()
  private recoveringCast?:'bank'|'dive'
  private readonly diveTurn=new DiveTurn()
  private readonly graze=new Graze()
  private castEase=0
  private lastTrickPhase=0
  private pullTime=0
  private easedTime=0
  private lastLineAge=0
  private previousCrouch=0
  private previousHipFit=0
  private mode=''
  private arrivalId?:number
  private vaultSide?:Side
  private transition=0
  private span=0
  private dropGrip=false
  private priorBrace=0
  private readonly clearance=new SuitClearance()
  private readonly footing=new Footing()
  get inversion(){return this.clock.curl??0}
  get inverted(){
    if(this.mode!=='swing'||this.inversion<.32)return false
    const {head,pelvis}=this.pose
    const h=head.node.matrixWorld.elements,p=pelvis.node.matrixWorld.elements
    const up=this.frame.matrix.elements
    return up[1]*(h[12]-p[12])+up[5]*(h[13]-p[13])+up[9]*(h[14]-p[14])<-.054
  }
  get poseTiming():NonNullable<Hero['poseTiming']>{return this.clock}

  constructor(private readonly rig:Group,detail?:ArrayBuffer,visibility?:ArrayBuffer,crouch?:ArrayBuffer,lift?:ArrayBuffer,cinematic=false){
    const mesh=rig.getObjectByName('SpiderSuit')
    if(!(mesh instanceof SkinnedMesh))throw new Error('The hero asset does not contain a skinned suit')
    this.mesh=mesh
    installVisibility(mesh.geometry,visibility)
    if(detail&&!cinematic)applyDetail(mesh,detail)
    installCrouch(mesh.geometry,crouch)
    installLift(mesh.geometry,lift)
    // AO and level-of-detail sidecars both validate the original vertex
    // positions. Fit after validation, preserving order and all UV splits.
    const {position,normal}=mesh.geometry.attributes
    if(normal)fitSuit(position.array as Float32Array,normal.array as Float32Array)
    if(cinematic)fitCurvedSuit(mesh)
    this.pose=new Pose(this.mesh.skeleton)
    this.releaseMotion=new ReleaseMotion(this.pose,this.frame)
    this.skin=new SkinPalette(this.mesh.skeleton)
    this.balance=new AirBalance(this.mesh.skeleton)
    this.mesh.customDepthMaterial=this.skin.depth
    this.shade=new ContactShade(this.mesh.skeleton)
    this.wings=new Wings(this.shade.aperture)
    this.weave=textile(this.mesh.material as MeshStandardMaterial,this.skin,this.shade)
    // Keep the armature at the origin. Even hundreds of kilometres from
    // Manhattan the GPU gets metre-sized skin matrices, preserving the
    // fingers, lens rims and raised embroidery against float precision loss.
    this.mesh.bindMode=DetachedBindMode
    this.mesh.frustumCulled=false
    this.mesh.castShadow=true
    this.mesh.receiveShadow=true
    this.mesh.position.copy(this.pose.center).negate()
    this.wings.mesh.position.copy(this.mesh.position)
    this.frame.add(this.mesh,this.wings.mesh)
    this.valves=new WristValves(this.pose,this.frame)
    this.root.name='Hero'
    this.root.add(this.frame)
  }

  update(dt:number,s:HeroState,combat?:HeroCombat|null,heading?:number,threat?:Vector3,attention?:Vector3) {
    const p=this.pose,c=this.clock
    resetScratch()
    const snap=!this.mode||this.arrivalId!==s.arrivalId||this.root.position.distanceToSquared(s.pos)>100*100
    this.arrivalId=s.arrivalId
    const arrival=snap||s.mode==='idle'&&this.mode==='idle'&&s.age===0
    const target=heading??Math.atan2(s.forward.x,-s.forward.z)
    const delta=target-c.heading
    c.heading=snap?target:c.heading+Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-(s.mode==='zip'?39:22)*dt))
    c.bank=snap?s.roll:c.bank+(s.roll-c.bank)*(1-Math.exp(-8*dt))
    c.time+=dt
    const physical=s
    s=this.graze.advance(s,c.heading,dt,snap||!!combat?.action)
    c.response!.advance(s,c.heading,dt,snap)
    c.footing=this.footing.update(s,c.heading,dt,snap)
    // Travel places the model before the arena acquires its first target.
    // The second update still has age zero and should arrive already set.
    trackThreat(c,s,threat,dt,arrival)
    trackAttention(c,s,attention,dt,snap)
    const wall=s.mode==='wallrun'
    const speed=wall?s.vel.length():Math.hypot(s.vel.x,s.vel.z)
    c.stride=(c.stride+dt*(cadence(speed)+(wall?1.04*smooth(9,35,speed):0)))%1
    // Let the leg that cleared the obstacle meet the ground first.
    if(!snap&&this.vaultSide&&!s.hurdle&&!s.rollout&&s.mode==='run')
      c.stride=((this.vaultSide===1?0:.5)+dt*cadence(speed))%1
    if(!snap&&this.mode==='touchdown'&&s.mode==='run')c.stride=(.85+dt*cadence(speed))%1
    this.vaultSide=s.hurdle?.side??s.rollout?.side
    const prep=landingPrep(s)
    // Do not allow a rooftop edge entering or leaving the probe to turn
    // the entire character in one frame. Ease out if the player redirects.
    const old=c.prep??0
    c.prep=snap||s.grounded?prep:old+Math.max(-dt*3.4,Math.min(dt*5.6,prep-old))
    const lip=lipPrep(s),push=c.push??0
    c.push=snap||!wall?lip:push+Math.max(-dt*6,Math.min(dt*7,lip-push))
    if(wall||s.mantleGap!==undefined){
      // Treat each contact normal as a direction in world space. At a
      // building corner the collision surface can change by 90° at once.
      const goal=Math.atan2(-s.wallNormal.x,s.wallNormal.z)
      const prev=c.wallHeading??goal
      const error=Math.atan2(Math.sin(goal-prev),Math.cos(goal-prev))
      c.wallHeading=snap?goal:prev+Math.min(13*dt,Math.max(-13*dt,error*(1-Math.exp(-dt*26))))
    }else c.wallHeading=undefined
    c.release=wall&&c.push>.34?.19:Math.max(0,(c.release??0)-dt)
    // Different time constants for the shoulder catch and the mass of the
    // legs. The difference persists briefly after releasing a taut cable.
    const bearing=bearingHand(s)
    const load=bearing?.tension??0
    c.load=snap?load:load+((c.load??0)-load)*Math.exp(-dt*(load>0?19:7))
    c.trail=snap?load:c.load+((c.trail??0)-c.load)*Math.exp(-dt*6)
    const transfer=upperStorey(s)
    const cling=!!transfer||s.mode==='wallrun'&&s.clinging
    if(cling) {
      const tangent=toFacing(s.vel,Math.atan2(-s.wallNormal.x,s.wallNormal.z))
      const travel=Math.hypot(tangent.x,tangent.y)
      const entering=snap||this.mode!=='cling'
      if(entering){c.wallPhase=.18;c.wallX=0;c.wallY=1}
      if(travel>.005) {
        const a=entering?1:1-Math.exp(-dt*18)
        c.wallX=(1-a)*(c.wallX??0)+a*tangent.x/travel
        c.wallY=(1-a)*(c.wallY??1)+a*tangent.y/travel
        c.wallPhase=((c.wallPhase??0)+travel*dt/.944)%1
      }
    }
    if(bearing&&!s.braced)c.previousSide=bearing.side
    this.root.position.copy(s.pos)
    this.root.rotation.y=-c.heading
    const approach=!combat?.action&&(!s.takeoff||s.takeoff.age>.042)?runningWall(s):undefined
    const next=combat?.action??(s.wallKick?'wallKick':onRebound(s)?'rebound':approach?'stepUp':s.hurdle?'hurdle':s.rollout?'rollout':
      s.mode==='land'&&s.skid?'skid':s.mode==='land'&&s.impact>=13?'touchdown':s.takeoff?'takeoff':
      s.braced&&(s.mode==='fall'||s.mode==='charge')?'brace':cling?'cling':s.mode==='charge'&&s.onSurface?'waterCharge':s.mode)
    const landing=next==='land'||next==='skid'
    const balancing=next==='trick'||next==='evade'&&s.airRollPitch!==undefined
    const curl=snap?0:c.curl??0
    if(next==='dive'){
      const intent=s.nextGrip?s.reachLead??0:0
      if(s.nextGrip)c.reachHand=s.nextGrip.side
      const offset=intent-(c.reach??0)
      c.reach=snap?intent:(c.reach??0)+Math.min(3.7*dt,Math.max(-3.7*dt,offset))
    }else if(next!=='swing')c.reach=0
    if(next==='swing'){
      if(this.mode!=='swing'||snap) {
        c.diveCatch=this.mode==='dive'&&!snap?Math.max(minDiveLead,c.reach??0):0
      }else if(c.diveCatch){
        // The arm loads before the legs swing below the new pivot.
        const resistance=.65+.69*load+.29*Math.min(1,Math.abs(s.vel.y)/44)
        c.diveCatch=Math.max(0,c.diveCatch-dt*resistance*2.48)
      }
    }else c.diveCatch=0
    // A release may pass through fall for one simulation frame before
    // gliding. Carry the remaining unroll time over that second change.
    this.reelRecovery=snap||s.grounded||next==='swing'?0:Math.max(0,this.reelRecovery-dt)
    if(next!=='swing'&&curl>0&&!s.grounded)this.reelRecovery=.18+.226*curl
    // A held launch can land, leave a ledge or lose the lines without
    // changing mode. Blend the change of support from the visible pose.
    const shift=next==='charge'&&c.charge&&
      (s.grounded!==c.charge.grounded||(s.anchors.length===2)!==c.charge.paired)
    const incoming=next==='swing'?s.anchors[1]:undefined
    const exchange=next==='swing'&&this.mode==='swing'&&incoming?.side!==this.transferSide
    // Jump and fall use the same uninterrupted ballistic pose. Crossing
    // the end of the jump timer must not restart a transition from rest.
    if(!snap&&this.mode==='jump'&&next==='fall')this.mode=next
    if(snap||next!==this.mode||shift||exchange) {
      this.changingSupport=exchange&&!snap?incoming?.side??this.transferSide:undefined
      this.transferSide=incoming?.side
      this.rebase=false
      if(next==='evade')c.evadeSide=s.evadeSide??(c.bank<0?-1:1)
      this.clearance.unconstrained(this.previousBase.copy(this.frame.position))
      // The sliding pose is measured from the glass. Preserve its hand
      // and toe depth when the controller finishes closing the gap.
      if(!snap&&wall&&this.mode==='brace'&&this.priorBrace>.4)
        this.previousBase.addScaledVector(toFacing(s.wallNormal,c.heading),Math.min(.4,this.priorBrace-.4))
      this.previousAxis.copy(this.frame.quaternion)
      if(balancing)this.balance.begin(this.previousBase,p.center,this.frame,this.root.quaternion,snap)
      this.previousCrouch=this.skin.crouch.value
      this.previousHipFit=this.skin.hipFit
      p.snapshot()
      const launch=c.release>0&&(this.mode==='vault'||this.mode==='wallrun')
      this.span=combat?.action?(next==='wave'||next==='selfie'?.19:launch?.142:.064):
        next==='dive'?.266:next==='vault'?.109:
        landing||next==='evade'?.059:next==='swing'||next==='jump'||next==='trick'?.117:next==='idle'?.238:.174
      if(next==='stepUp')this.span=(approach?.seconds??.14)+.023
      if(next==='wallrun'&&this.mode==='stepUp')this.span=.047
      if(next==='cling'&&this.mode==='stepUp')this.span=.116
      if(transfer)this.span=transfer.seconds
      if(next==='evade'&&s.airRollPitch!==undefined)this.span=.111
      if(next==='takeoff')this.span=.048
      if(next==='hurdle'||this.mode==='hurdle'&&next==='run')this.span=.09
      if(next==='rollout')this.span=.073
      if(this.mode==='rollout'&&(next==='run'||next==='idle'))this.span=next==='run'?.042:.185
      if(this.mode==='takeoff'&&!approach)this.span=next==='dive'?.207:.145
      if(next==='brace'){
        // The new pose has the remaining closing time plus this frame.
        // Get the palm ahead of the face before the elbows take the load.
        const closing=-s.wallNormal.dot(s.vel)
        this.span=closing>6?Math.max(.041,Math.min(.085,dt+((s.braceGap??.4)-1.236)/closing)):.085
      }else if(this.mode==='brace'||landing&&(this.mode==='skid'||this.mode==='land')){
        // Losing the wall during compression changes which hand carries
        // the weight. Start that turn from the pose actually on screen.
        this.span=.139
      }
      if(next==='touchdown')this.span=this.mode==='brace'?.095:.072
      if(this.mode==='touchdown'&&next==='run')this.span=.08
      // The leading glove needs its aim before the valve opens. A long
      // pre-turn can spend more of the approach raising both arms.
      if(next==='zip')this.span=Math.max(.06,Math.min(.121,
        s.anchors[0]?.windup??.077,s.anchors[1]?.windup??.077)-.003)
      if(next==='zip'&&s.pointHop)this.span=.057
      if(next==='rebound')this.span=.176
      if(next==='wallKick')this.span=.021+.6*s.wallKick!.load
      if(next==='charge'&&s.anchors.length===2)this.span=.126
      if(next==='burst')this.span=.102
      if(next==='plant')this.span=.052
      if(next==='vault'&&s.mantleGap!==undefined&&this.mode==='cling')this.span=.001
      if(next==='spring')this.span=s.pointDrive?.001:.049
      if(next==='waterCharge'||this.mode==='waterCharge')this.span=.215
      if(next==='skim'||this.mode==='skim')this.span=next==='skim'?.215:.228
      if(next==='swing'&&(this.mode==='dive'||this.mode==='fall'&&s.vel.y< -14))
        this.span=this.mode==='dive'?.155:.226
      if(next==='swing'&&this.mode!=='dive'){
        const arm=s.anchors[0]?.windup
        if(arm)this.span=Math.min(this.span,arm+.01)
      }
      this.recoveringCast=undefined
      this.castEase=0
      c.plunge=0
      if(next==='swing'&&this.mode!=='swing'&&!snap){
        const windup=s.anchors[0]?.windup??0
        if(s.evadeAge<ROLL_TIME+.088&&Math.abs(this.previousAxis.z)>.28){
          // A wall can arrest a bank halfway round. Keep even one frame
          // of contact and aim ahead of the unwinding ribs.
          this.recoveringCast='bank'
          this.span=Math.max(.14,windup)
        }else if(this.mode==='dive'&&(c.reach??0)<minDiveLead&&windup>.1){
          // A late catch can pick up a corner as the arm rises. Preserve
          // a prepared reach, but let an unprepared shoulder track the bend.
          this.recoveringCast='dive'
          this.span=Math.max(.132,windup)
          const line=s.anchors[0]
          if((line.flight??0)>this.span){
            // A steep, unannounced catch starts with the heels overhead.
            // The throwing shoulder can lead into a wide shot on its own
            // side. Give a cross-body shot the full early turn instead.
            const up=1-2*(this.previousAxis.x**2+this.previousAxis.z**2)
            const dive=smooth(-.55,-.91,up)*smooth(20,42,-s.vel.y)
            const d=lineDirection(s,line,c.heading)
            const outside=smooth(.24,.45,line.side*d.x)*smooth(-.18,.12,-d.z)
            // A high lateral hook needs the chest facing up sooner.
            // The heels can still trail behind the throwing shoulder.
            const turn=.26+smooth(.90,.52,d.y)*(.42+.32*smooth(.07,.47,-d.z))
            this.castEase=Math.max(outside*dive*turn,smooth(.46,.76,-d.z))
            c.plunge=Math.max(this.castEase,outside)*dive
          }
        }
      }
      // A change of support can start from either a stacked or a free
      // hand. Release from the actual pose, including an interrupted cast.
      if(exchange){
        this.span=incoming?.213:.241
        this.releaseGrip=s.anchors[0]?.side===1?this.leftGrip:this.rightGrip
      }
      if(this.mode==='swing'&&(next==='jump'||next==='fall')){
        // Allow a loaded body to keep turning under the old pivot as
        // the fingers come off. The wrists travel through a longer arc
        // after an intentional draw than after an open-handed coast.
        this.span=(next==='jump'?.216:.179)+.046*(c.handover??0)
      }
      if(next==='glide')this.span=s.vel.y< -20&&s.swingHeld?.226:.317
      if(this.mode==='glide'&&(next==='fall'||next==='jump'))this.span=.243
      if(next==='jump'||next==='glide'||next==='fall'||next==='dive')
        this.span=Math.max(this.span,this.reelRecovery)
      this.rollFromWeb=next==='trick'&&(this.mode==='swing'||this.reelRecovery>.056)&&!snap
      if(this.rollFromWeb){
        this.span=.213
        if(this.reelRecovery>.056)this.releaseTrunk.set(0,0,0)
        else this.releaseTrunk.copy(trunkAxis(p,s))
      }
      this.releaseMotion.change(next==='swing',this.mode==='swing'&&this.reelRecovery<.056&&
        this.lastLineAge>.32&&(next==='jump'||next==='fall'),snap)
      this.dropGrip=this.mode==='swing'&&next!=='swing'||this.mode==='charge'&&next==='burst'
      this.transition=snap?this.span:0
      this.mode=next
    }
    // Keep the cast and the reel motor separate. Only the deliberate pull
    // on a single loaded web can rotate the body under the gripping hands.
    this.priorBrace=s.braced?s.braceGap??0:0
    const rope=s.anchors[0]
    let pull=false
    const motor=(s as HeroState & {reelSpeed?:number}).reelSpeed??0
    const pulling=next==='swing' && motor>4 && rope?.age>.16
    c.pullIntent=next==='swing'?Math.min(1,Math.max(0,(c.pullIntent??0)+(pulling?dt*2.5:-dt*3.4))):0
    if(!pulling&&!c.pullIntent||snap||rope&&rope.age<this.lastLineAge)c.stroke=0
    else c.stroke=(c.stroke??0)+dt*(4.35+.135*Math.max(0,motor)+.96*c.load)
    if(s.invertReel&&next==='swing' && !s.grounded && s.anchors.length===1 && motor>4 &&
      // Enough force to lift the hips is required to start. Once turning,
      // keep the angular momentum through the brief unload at dead centre.
      rope.age>Math.max(.27,rope.flight??0) && rope.length>9 && c.load>(curl>.045?.086:.205) &&
      rope.point.y-s.pos.y>Math.max(8,.23*rope.length,5+.38*s.vel.y) && s.vel.lengthSq()>12*12) {
      pull=true
      if(s.world) {
        const start=s.pos,end=this.grip.copy(start).addScaledVector(s.vel,.441)
        end.y-=.86
        const solids=s.world.query((start.x+end.x)*.5,(start.z+end.z)*.5,.67+.5*Math.hypot(end.x-start.x,end.z-start.z))
        pull=end.y>s.world.floor(end.x,end.z)+4 && !sweep(solids,start,end,.58,1.3,1.86)
      }
    }
    // A power pull is a finite athletic action. It shortens the line for
    // as long as the button is held, without leaving the actor hanging
    // upside down. The feet extend into the exit, even with the reel on.
    if(!rope||next!=='swing'||snap||rope.age<this.lastLineAge) {
      this.pullTime=this.easedTime=0
    }
    this.lastLineAge=rope?.age??0
    if(this.pullTime>.846&&s.invertReel){
      // The same held request cannot start a second inversion when an
      // unloaded line catches up again farther down the arc.
      this.pullTime=Math.min(1.5,this.pullTime+dt)
    }else if(!pull){
      this.easedTime+=dt
      if(this.easedTime>.173&&curl<.37)this.pullTime=0
    }else{
      this.easedTime=0
      this.pullTime+=dt
    }
    const finish=this.pullTime>.846
    c.reelKick=smooth(.408,.895,this.pullTime)*smooth(1.43,.965,this.pullTime)
    c.curl=next!=='swing'?0:pull&&!finish?Math.min(1,curl+dt/.54):
      Math.max(0,curl-dt/(finish?.53:.394))
    // Read the rendered bay at the player's height before solving the
    // arms and legs. A palm on a pier and a palm on its recessed glass
    // need different targets even when their surface normal is identical.
    const pins=next==='rebound'?s.pointTarget:undefined
    const kick=s.wallKick
    const gap=kick ? .4001+kick.normal.dot(sub(s.pos,kick.origin)) : pins?.normal?
      standOff+pins.normal.dot(sub(s.pos,pins.pos)):
      transfer?.gap??s.mantleOut??(wall?.4:s.braced?s.braceGap??.4:Infinity)
    c.wallFace=gap<(s.braced?1.38:1.19)?s.world?.relief?.(s.pos,kick?.normal??pins?.normal??transfer?.normal??s.wallNormal,gap):undefined
    const depth=c.wallFace?.at(0,.974,.371,.782,.308)??0
    const settle=snap?0:Math.exp(-dt*18)
    c.wallDepth=gap<1.04?settle*(c.wallDepth??0)+(1-settle)*depth*(cling?.591:.675):0
    if(combat?.action)action(p,s,c,combat)
    else if(transfer)onWall(p,s,c,transfer.normal,true)
    else if(approach)onWall(p,s,c,approach.normal)
    else movement(p,s,c)
    if(next==='fall')this.graze.pose(p,c.heading,dt)
    this.transition+=dt
    const f=smooth(0,this.span,this.transition)
    this.skin.crouch.value=this.previousCrouch*(1-f)+(next==='perch'?f:next==='takeoff'?f*(1-smooth(0,.083,s.takeoff?.age??0)):0)
    const fighting=combat?.action&&next!=='wave'&&next!=='selfie'&&next!=='down'
    const fit=next==='swing'||fighting?1:next==='idle'?c.guard??0:0
    this.skin.hipFit=this.previousHipFit*(1-f)+fit*f
    const flight=rope?.flight??.1
    // A wall approach can change the body pose while both pins are still
    // loaded. Keep the pinch until Strands actually starts the release.
    const release=s.mode==='zip'&&rope?pullRelease(rope.age,s.phase,flight):1
    const zipHold=s.phase>release?smooth(.98,release,s.phase):next==='rebound'?1:f
    const grip=rope&&this.changingSupport===rope.side?transferGrip(rope):
      s.mode==='zip'?smooth(flight,flight+.092,rope?.age??0)*zipHold:
      s.mode==='swing'?smooth(flight,flight+.094,rope?.age??0)*(this.changingSupport?1:f):0
    // A hand can leave a stacked grip, or lose either web in mid-cast.
    // Only its own line can move the origin from wrist to closed glove.
    let free=incoming?transferGrip(incoming):grip
    if(this.changingSupport)free+=(this.releaseGrip-free)*smooth(.107,0,this.transition)
    this.leftGrip=rope?.side===1?free:grip
    this.rightGrip=rope?.side===-1?free:grip
    const throwing=next==='zip'&&(this.transition<this.span+.032||!!s.pointHop&&s.age<flight)
    const pushing=next==='rebound'||next==='wallKick'&&kick!.age<.173||next==='brace'&&this.transition<.116
    const rate=throwing?44:pushing?36:next==='rollout'?34:next==='touchdown'?31:
      cling&&c.wallFace?20.4+18.9*smooth(.56,3.2,speed):20.4
    // The trailing shoulder may be behind the ribs as the second line
    // takes the load. Near a half-turn, rebase on the visible reach so
    // the releasing arm cannot reverse halfway through its recovery.
    if(f<1&&this.changingSupport&&!incoming&&rope){
      const arm=p.arms.get(rope.side===1?-1:1)!.upper
      this.targetAxis.slerpQuaternions(arm.from,arm.local,f)
      if(this.targetAxis.angleTo(arm.node.quaternion)>rate*dt)this.rebase=true
    }
    let blend=f
    if((next==='zip'||this.rebase)&&f<1){
      const old=smooth(0,this.span,this.transition-dt)
      p.snapshot()
      blend=(f-old)/(1-old)
    }
    const armBefore=this.recoveringCast&&rope&&grip<1?q().copy(p.arms.get(rope.side)!.upper.node.quaternion):undefined
    p.apply(blend,arrival||fighting?Infinity:dt,this.dropGrip?smooth(-.011,.059,this.transition):blend,rate,
      landing||next==='wallrun'?recoveryArc:undefined,this.releaseMotion.advance(this.transition,this.span))
    this.rig.updateMatrixWorld(true)
    this.frame.position.lerpVectors(this.previousBase,p.base,f)
    // Complete each authored revolution even if the previous pose is
    // inverted or its unwinding transition lasts beyond the half rotation.
    if(next==='trick'){
      // A held combo stays in trick mode when the next revolution starts.
      // The inherited orientation belongs only to the first rotation.
      if(this.mode==='trick'&&this.lastTrickPhase>s.phase+.45)this.rollFromWeb=false
      this.lastTrickPhase=s.phase
    }else this.lastTrickPhase=0
    // Include the last part of the roll as the limbs settle into the dive.
    if(next==='dive')this.diveTurn.record(this.frame.quaternion,dt,!snap&&this.transition<this.span+.07)
    if(this.recoveringCast==='dive'&&dt>0&&this.transition===dt)
      this.diveTurn.begin(this.previousAxis,p.orientation,this.span,flight)
    const braking=this.recoveringCast==='dive'&&this.diveTurn.active
    if(next==='trick'&&this.rollFromWeb){
      // Carry the swing angle through the first revolution. Straightening
      // the body as quickly as the fingers open can reverse a backflip.
      const roll=s.trickAxis==='left'||s.trickAxis==='right'
      const arc=turnFraction(s)
      const unwind=roll?.69*smooth(0,.745,s.phase)+.31*arc:arc
      this.targetAxis.copy(this.previousAxis).slerp(neutral,unwind).premultiply(p.orientation)
      if(this.releaseTrunk.lengthSq()){
        // A tuck draws the chest forward as the hips come through. Let
        // the pelvis take most of the fold, leaving more chest lead on
        // a front flip. An inverted reel has already gathered the hips.
        const share=s.trickAxis==='forward'?.55:.8
        const fold=q().setFromUnitVectors(trunkAxis(p,s),this.releaseTrunk)
        this.targetAxis.multiply(fold.slerp(neutral,1-share*(1-arc)))
      }
    }else if(next==='trick')this.targetAxis.copy(this.previousAxis).slerp(neutral,f).multiply(p.orientation)
    else if(next==='evade'){
      // Apply the bank independently from any tilt inherited at launch.
      // Shortest-path interpolation directly to a rotating pose can
      // reverse halfway through a roll from an inverted grip.
      const axis=rollAxis(s)
      const unwind=smooth(0,s.airRollPitch!==undefined?.63:.39,s.phase)
      this.targetAxis.copy(this.previousAxis).slerp(axis,unwind)
        .premultiply(axis.invert()).premultiply(p.orientation)
    }else if(braking&&this.transition<flight){
      this.diveTurn.orient(this.targetAxis,this.previousAxis,p.orientation,this.transition)
    }else if(this.castEase&&this.transition<flight){
      // The arm and fingers still arrive at the original valve time.
      // Solve the rest of the turn from the latest displayed orientation.
      const before=diveRecovery(this.transition-dt,this.span,flight,this.castEase,c.plunge)
      const after=diveRecovery(this.transition,this.span,flight,this.castEase,c.plunge)
      const remaining=before<1?(after-before)/(1-before):1
      this.targetAxis.slerpQuaternions(this.frame.quaternion,p.orientation,remaining)
      if(c.plunge){
        // The hips are still moving as the shot lands. Track that
        // rotation all the way through the transition.
        const carry=q().slerpQuaternions(this.previousAxis,p.orientation,after)
        this.targetAxis.slerp(carry,c.plunge)
      }
    }else if(this.recoveringCast&&f<1){
      // Recompute the remaining arc from the visible pose. A moving
      // target can cross 180 degrees from the original inverted frame.
      const remaining=this.span-this.transition+dt
      this.targetAxis.slerpQuaternions(this.frame.quaternion,p.orientation,dt/remaining)
    }else this.targetAxis.slerpQuaternions(this.previousAxis,p.orientation,f)
    this.releaseMotion.orient(this.targetAxis)
    if(arrival||fighting)this.frame.quaternion.copy(this.targetAxis)
    else this.frame.quaternion.rotateTowards(this.targetAxis,dt*(next==='zip'?34:next==='evade'?31:next==='rollout'||next==='rebound'?26:next==='trick'||next==='wallKick'?25:17.5))
    if(armBefore){
      // Let the elbow clear the mask. When the chest trails the cast,
      // start aiming sooner and let the shoulder take up the last few
      // degrees on its own before the web fires.
      const valve=rope.windup??0,diving=this.recoveringCast==='dive'
      const lead=braking?0:diving?.05-.025*this.castEase-.064*(c.plunge??0):Math.max(-.015,valve-.185)
      const sight=smooth(lead,valve,rope.age)*smooth(flight+.044,valve+.028,rope.age)
      const speed=braking?25.5:diving?rate+1.2*this.castEase:24
      finishShot(p,s,c.heading,this.frame,1-sight,armBefore,speed*dt)
    }else if(rope&&this.changingSupport===rope.side&&grip<1)finishShot(p,s,c.heading,this.frame,grip)
    this.releaseMotion.finish(dt,next==='swing')
    if(f===1&&grip===1)this.changingSupport=undefined
    if(balancing)this.balance.place(this.frame,p.center,this.root.quaternion,dt)
    const brake=next==='swing'&&!!rope?.airBrake&&(s.flare??0)>0
    this.wings.update(p,next==='glide'||brake,dt,c.time,s.vel.length(),c.bank,s.flare,brake)
    this.skin.update(dt,s,c,snap)
    if(next==='charge'||next==='burst')launchClearance(s,c,this.frame,p.center,this.skin)
    this.clearance.fit(physical,c.heading,dt,snap,this.frame,p.center,this.skin)
    this.shade.aperture.update(s.world,s.pos,dt,snap)
    this.shade.update(this.root.quaternion,this.frame.quaternion)
    this.valves.update(p.center,s.anchors,this.hold(-1),this.hold(1),this.payout)
    this.root.updateMatrixWorld(true)
  }

  wrist(side:Side,out:Vector3){
    return this.payout(side,this.hold(side),out).applyMatrix4(this.mesh.matrixWorld)
  }

  private hold(side:Side){
    return this.mode==='charge'&&this.clock.charge?
      (side<0?this.clock.charge.left:this.clock.charge.right):
      side<0?this.leftGrip:this.rightGrip
  }

  private payout=(side:Side,hold:number,out:Vector3)=>{
    const end=this.pose.arms.get(side)!.end.node
    webSocket(side,out)
    // The lerp below supplies the remaining (1-hold) factor. Carry the
    // line over the thumb pad until the fingers close on it.
    if(hold>0&&hold<1){
      const hand=this.pose.hands.get(side)!
      out.addScaledVector(hand.gripArc,4*hold).addScaledVector(hand.gripSweep,4*hold*(hold-.5))
        .addScaledVector(hand.gripLead,hold*smooth(.25,.01,hold))
    }
    out.applyMatrix4(end.matrixWorld)
    if(hold){
      // Shoot from the wrist, then draw the cable through the closed
      // glove. In a shared grip it passes through the lower hand first.
      this.palm(side,this.grip)
      out.lerp(this.grip,hold)
    }
    return out
  }

  private palm(side:Side,out:Vector3){
    const center=this.pose.hands.get(side)!.digits[2].bones
    const mid=center[1].node.matrixWorld.elements
    out.setFromMatrixPosition(center[0].node.matrixWorld)
    return out.set((1-gripContact)*out.x+gripContact*mid[12],
      (1-gripContact)*out.y+gripContact*mid[13],(1-gripContact)*out.z+gripContact*mid[14])
  }

  flow(){return new SuitHistory(this.mesh,this.skin)}

  dispose(){
    this.root.removeFromParent()
    this.weave.dispose()
    this.wings.dispose()
    this.valves.dispose()
    this.mesh.skeleton.dispose()
    this.skin.depth.dispose()
    this.mesh.geometry.dispose()
    const material=this.mesh.material as MeshStandardMaterial
    const textures=new Set<Texture>()
    for(const value of Object.values(material))if(value instanceof Texture)textures.add(value)
    for(const map of textures) {
      if(typeof map.image?.close==='function')map.image.close()
      map.dispose()
    }
    material.dispose()
  }
}

export async function createHero(cinematic=false):Promise<Hero> {
  const [asset,detail,visibility,crouch,lift]=await Promise.all([
    new GLTFLoader().loadAsync('/hero/suit.glb'),
    fetch('/hero/suit.lod').then(r=>r.ok?r.arrayBuffer():undefined).catch(()=>undefined),
    fetch('/hero/suit.ao').then(r=>r.ok?r.arrayBuffer():undefined).catch(()=>undefined),
    fetch(new URL('./crouch.bin',import.meta.url)).then(r=>r.ok?r.arrayBuffer():undefined).catch(()=>undefined),
    fetch(new URL('./lift.bin',import.meta.url)).then(r=>r.ok?r.arrayBuffer():undefined).catch(()=>undefined)
  ])
  return new Player(asset.scene,detail,visibility,crouch,lift,cinematic)
}
