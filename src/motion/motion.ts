import { Vector3 } from 'three'
import {trickChoice,type TrickChoice,type TrickForm} from './tricks'
import { diveArc,diveTangent,openArc,openBearing,recoveryZone,roomToDive } from './arc'
import {findPull,pinPair,samplePull,type PullPath} from './points'
import { clearShot, drawSecond, transferGrip, transferLoad, transferTarget, TRANSFER_OVERLAP, TRANSFER_REACH } from './transfer'
import { castTime, castWindup } from './cast'
import { CHEST, constrain, pickAnchors, safeLength } from './cable'
import { raycast, roofAt, surfaceHeight, sweep } from './geometry'
import { baseOf } from './roof'
import { facades, type Facade } from './facades'
import { routeCable } from './wrap'
import {WallStroke} from './wallStroke'
import {planWallKick,supportsKick,wallChoice} from './wallKick'
import {reserveRotation,rotationalDrive} from './launchRoom'
import {reboundVelocity,standOff,wallStillThere} from './rebound'
import { findRoll, rollingSpeed } from './rollout'
import { AirRoll, ROLL_TIME } from './airRoll'
import { LaunchPulse } from './launchPulse'
import { StreetTravel } from './street'
import {blockedPull} from './pullStreet'
import { FLARE_DURATION, flyWing, thermal, flareWing, flarePressure, brakeDemand, brakePressure, airBrake } from './flight'
import { carryVault, springElevation, upwardDrive, vaultExit, VAULT_TIME } from './vault'
import type {
  Hit, MotionAnchor, MotionBuilding, MotionController, MotionEvent, MotionEventName, MotionInput,
  MotionMode, MotionWorld, PointTarget, WallKick,
} from './types'

const SPRING_TIME=.415
const PUSH_TIME=.1
const CATCH_TIME=1/30
const WEB_DRAW=17/120
const INVERT_EXIT=.884
const G = 9.81
const RADIUS = 0.4
const HEIGHT = 1.85
// Fingers reach beyond the head on the high stroke. Keep this extra
// clearance local to wall travel so ordinary doors still fit.
const WALL_REACH = 2.06
const EVADE_TIME = 0.34
const BURST_TIME = 0.5
const LAND_TIME = 0.23
const clamp=(a:number,min:number,max:number) => Math.max(min,Math.min(max,a))
const damp=(a:number,b:number,k:number,dt:number) => b+(a-b)*Math.exp(-k*dt)
const approach=(a:number,b:number,delta:number) => a+clamp(b-a,-delta,delta)
const planar=(v:Vector3) => Math.hypot(v.x,v.z)
const turnAngle=(a:Vector3,b:Vector3) =>
  Math.atan2(a.x*b.z-a.z*b.x,a.x*b.x+a.z*b.z)

/** Average of the velocity ramp over this substep. The toe starts from
 * rest, drives through the ground, and unloads without a force jump. */
function driveStep(elapsed:number,dt:number,span=PUSH_TIME){
  const integral=(t:number)=>t<1?t*t*t*(1-.5*t):t-.5
  return (integral(Math.max(0,elapsed)/span)-integral(Math.max(0,elapsed-dt)/span))*span/dt
}
function turn(v:Vector3,radians:number) {
  const x=v.x, z=v.z, c=Math.cos(radians), s=Math.sin(radians)
  v.x=x*c-z*s
  v.z=x*s+z*c
}

function direction(out:Vector3,v:Vector3,fallback:Vector3) {
  const d=planar(v)
  return d>0.0001 ? out.set(v.x/d,0,v.z/d) : out.copy(fallback)
}

/**
 * Third-person traversal at metre scale. Physics uses 120 Hz or smaller
 * substeps. No camera transforms or render objects are needed to simulate.
 */
export class Motion implements MotionController {
  readonly pos=new Vector3()
  readonly vel=new Vector3()
  readonly forward=new Vector3(0,0,-1)
  readonly wallNormal=new Vector3()
  readonly anchors:MotionAnchor[]=[]
  mode:MotionMode='idle'
  arrivalId=0
  age=0
  phase=0
  roll=0
  trickAxis:'forward'|'back'|'left'|'right'='forward'
  trickForm:TrickForm='tuck'
  trickSpin:-1|0|1=0
  trickChain=0
  trickName=''
  private trickDuration=1
  private nextTrick?:TrickChoice
  private queueLife=0
  private chainLife=0
  /** Only a new press can request a wall rebound. A held aerial combo
   * cannot invent a kick when it happens to run into the next tower. */
  private kickPress=0
  wallKick?:WallKick
  pointTarget?:PointTarget
  nextPoint?:PointTarget
  get wallArrival(){
    return this.pull?.target.kind==='wall'&&this.mode==='zip'?Math.max(0,this.pull.duration-this.age):undefined
  }
  private wallPush=false
  get wallExit(){
    if(this.wallPush&&this.mode==='jump'&&this.jumpTime>0&&this.wallLock>0)return this.pushVelocity
    if(this.wallKick&&this.wallKick.age>=this.wallKick.load)return this.wallKick.exit
    return this.mode==='spring'&&this.pointTarget?.kind==='wall'?this.pushVelocity:undefined
  }
  get pointGrounded(){return !!this.pull&&!this.pull.airborne}
  get pointHop(){return this.mode==='zip'?this.pull?.hop:undefined}
  pointWindow=false
  pointPerfect=false
  pointPrimed=false
  get pointTrick(){return this.pointPrimed?this.nextTrick?.label:undefined}
  get pointBusy(){return this.armedZip>0?Math.max(0,this.trickTime):0}
  pointMiss=0
  switchMiss=0
  switchWindow=0
  private switchDown=false
  private queuedSwitch=0
  private cornerWait=0
  private blockedSwitch=false
  private waitingSwitch?:MotionAnchor
  get switchPending(){ return !!this.waitingSwitch||this.cornerWait>0||this.queuedSwitch>0 }
  get switchBlocked(){ return this.switchMiss>0&&this.blockedSwitch }
  canSwing?:boolean
  nextGrip?:MotionAnchor
  reachLead=0
  private previewProbe=0
  private predictedTime=0
  private readonly previewPos=new Vector3()
  private readonly previewVel=new Vector3()
  private pull?:PullPath
  private pointProbe=0
  private swingProbe=0
  private zipDown=false
  private zipWalk=-1
  private springTime=0
  private readonly pushVelocity=new Vector3()
  private windupStart=0
  pointDrive=0
  pointCarry=0
  pointHold=0
  takeoff?:{origin:Vector3;age:number;dive:boolean}
  private armedZip=0
  private retryCast=0
  braced=false
  braceGap=0
  private impactWall=false
  private readonly braceNormal=new Vector3()
  private readonly braceEnd=new Vector3()
  get swingHeld(){return this.swingDown}
  grounded=true
  impact=0
  charge=0
  boostCooldown=0
  private launchNotice=0
  get launchWait(){return this.launchNotice>0?this.boostCooldown:0}
  evadeCooldown=0
  evadeAge=Infinity
  invulnerable=false
  level=1

  private readonly street=new StreetTravel()
  private readonly incoming=new Vector3()
  private readonly launchPulse=new LaunchPulse()
  get hurdle(){return this.street.active}
  get sidestep(){return this.street.dodge}
  get streetBank(){return this.mode==='swing'?this.street.lean:0}
  rollout?:MotionController['rollout']
  landingWall?:MotionController['landingWall']
  private readonly aim=new Vector3(0,0,-1)
  private readonly look=new Vector3(0,0,-1)
  private readonly target=new Vector3()
  private readonly destination=new Vector3()
  private readonly chest=new Vector3()

  private move=0
  private pitch=0
  private perched=false
  private onWater=false
  get onSurface(){return this.onWater&&this.grounded}
  private climbing=false
  private wallTop=0
  private wallBase=0
  private palmVault=false
  private finishingGrip=false
  private readonly rimStart=new Vector3()
  get mantleGap(){
    if(this.clinging&&this.mode==='wallrun'&&!this.overhang||this.mode==='vault'&&this.palmVault)
      return this.wallTop-this.pos.y
  }
  get mantleOut(){
    if(this.mantleGap===undefined)return
    if(this.mode==='wallrun')return RADIUS
    return RADIUS+(this.pos.x-this.rimStart.x)*this.wallNormal.x+(this.pos.z-this.rimStart.z)*this.wallNormal.z
  }
  private overhang:MotionBuilding|null=null
  private overhangTime=0
  private wallProbe=0
  private wallLock=0
  private readonly stroke=new WallStroke()
  private wallBoost=0
  private wallAge=0
  private charging=false
  private split=false
  private gliding=false
  private diving=false
  private diveGrace=0
  private recover=false
  private caughtRise=false
  private catchProbe=0
  private longArc=0
  lineExit=2
  private correction=0
  private readonly castAim=new Vector3()
  /** Remains true through a complete dive catch, including the rising half. */
  get extended(){return !!(this.anchors.length&&this.longArc>.5)}
  get lowCatch(){return this.recover}
  get waitingCatch(){
    const line=this.anchors[0]
    return this.recover&&!this.caughtRise&&!this.grounded&&!this.climbing&&
      (!line||line.age<(line.flight??0))
  }
  private flareTime=0
  private resumeProbe=0
  get flare(){
    const a=this.anchors[0]
    return this.gliding?flarePressure(this.flareTime):a?.airBrake?a.airBrake*brakePressure(a.age,a.flight??0):0
  }
  private unanchored=0
  private lineSearch=0
  /** Sun factor provided by the shared daylight and storm cycle. */
  solarLift=1
  manualSwing=false
  private thermalProbe=0
  private targetLift=0
  private lift=0
  clinging=false
  private winchRate=0
  get reelSpeed(){return this.winchRate}
  /** Only advertise the on-line stunt if it has room to develop before
   * the next roof, corner or automatic release. A press can still queue. */
  get canInvert(){
    const line=this.anchors[0],v=this.vel
    if(!this.reeling||!line||this.anchors.length!==1||line.age<(line.flight??0)||
        line.bends?.length||this.drawAge||this.switchPending)return false
    if(!this.manualSwing){
      // Leave time to read the invitation, tap and turn. Project the
      // closing tangent against the same release plane as a loaded pull.
      const t=.86,h=planar(v),p=this.pos
      if(v.dot(this.look)<=9||line.age+t>=3.5+this.longArc*4.7||
          this.move>.35&&this.aim.dot(this.look)<.75)return false
      const passed=((p.x-line.point.x)*v.x+(p.z-line.point.z)*v.z)/h
      const rise=line.point.y-p.y-CHEST
      if(passed+h*t>(rise-v.y*t)*Math.tan(INVERT_EXIT))return false
    }
    return this.inversionRoom(line,0)
  }
  private inversionRoom(line:MotionAnchor,loaded:number){
    const v=this.vel
    if(line.length<20||v.lengthSq()<144)return false
    const start=this.pos,end=this.destination.copy(start).addScaledVector(v,.72)
    end.y-=2.54
    // The hips are already turning under load. Reserve the remaining
    // vertical travel, keeping the full sweep ahead for walls and roofs.
    const t=Math.max(.18,.72-loaded)
    const climb=Math.max(0,v.y*t-.5*G*t*t)
    if(line.point.y-start.y-climb<Math.max(loaded?8:10,.228*line.length))return false
    const height=this.world.floor(end.x,end.z)
    if(end.y<height+5)return false
    const obstacles=this.world.query((start.x+end.x)*.5,(start.z+end.z)*.5,.84+.5*Math.hypot(end.x-start.x,end.z-start.z))
    if(sweep(obstacles,start,end,.71,1.5,1.91))return false
    end.y+=CHEST
    const corner=raycast(this.world,end,line.point)
    return !corner||corner.point.distanceToSquared(line.point)<.012
  }
  get reeling(){return this.mode==='swing'&&this.glideDown&&!this.feed}
  get feeding(){return this.feed&&this.mode==='swing'}
  get lineRoom(){
    const line=this.anchors[0]
    if(this.mode!=='swing'||!line||line.age<(line.flight??0))return
    const floor=this.world.floor(this.pos.x,this.pos.z)
    return Math.max(0,safeLength(line.point.y,floor)-line.length+(line.stretch??0))
  }
  invertReel=false
  private inversionWait=0
  private secondPress=0
  private pickupTime=0
  private inversionLoad=0
  private pickupLimit=0
  private glideDown=false
  private reelCarry=0
  private feed=false
  private lastHand:-1|0|1=0
  private lastBuilding:number|null=null
  private coyote=0
  private jumpBuffer=0
  private drawAge=0
  private drawStart=0
  private lastGrip=0
  get webDraw(){return Math.min(1,this.drawAge/WEB_DRAW)}
  private driveEffort=0
  private kickedFor=0
  private earlyRecast=0
  get kickMiss(){return this.earlyRecast>0&&this.mode==='fall'&&this.swingHeld&&!this.anchors.length&&this.canSwing===false}
  get kickResult(){
    if(this.kickedFor<=0)return
    return this.driveEffort>=.8?'timed' as const:'web' as const
  }
  /** A useful kick comes when the cable is already bearing weight and
   * the player is about to swing through the low point or just rising.
   * Use speed ratios so that long and short arcs need the same gesture. */
  private get leverage(){
    const a=this.anchors[0],v=this.vel
    if(this.mode!=='swing'||!a||this.anchors.length!==1||!a.carried||this.drawAge||
      a.age<(a.flight??0)+.1||a.bends?.length||this.invertReel||this.switchPending)return 0
    const speed=v.length()
    if(speed<14||a.point.y-this.pos.y-CHEST<Math.max(5,.52*a.length))return 0
    const pitch=v.y/speed
    return clamp(Math.min((pitch+.18)*10,(.46-pitch)*10,(a.tension-.12)*8),0,1)
  }
  get kickReady(){return this.leverage>=.8}
  get kickQueued(){return this.jumpBuffer>0&&this.mode==='swing'&&this.anchors.length>0&&!this.lastGrip}
  private autoJumpDelay=0
  private jumpTime=0
  private vaultTime=0
  private exitPitch=0
  get vaultRise(){return this.vaultTime>0?upwardDrive(this.exitPitch):0}
  private trickTime=0
  private landTime=0
  private landSpan=LAND_TIME
  private planted=false
  skid?:{normal:Vector3;side:-1|1;gap:number;contact:number;speed:number}
  private rebound=0
  private burstTime=0
  private faceTime=0
  private combatTime=0
  private dodgeSide=1
  private readonly bankedRoll=new AirRoll()
  private evadeSpan=EVADE_TIME
  evadeSide?:-1|1
  airRollPitch?:number
  private jumpDown=false
  private dodgeDown=false
  private trickDown=false
  private lineTrick=false
  private swingDown=false

  constructor(
    readonly world:MotionWorld,
    private readonly onEvent?:(event:MotionEvent)=>void,
  ) {}

  private emit(type:MotionEventName,strength=1) {
    this.onEvent?.({type,strength:clamp(strength,0,1)})
  }

  teleport(pos:Vector3,forward:Vector3,perch=false):void {
    this.arrivalId++
    this.stroke.reset()
    this.kickPress=0
    this.wallKick=undefined
    this.street.reset()
    this.rollout=this.landingWall=undefined
    this.launchNotice=0
    this.forgetPoint()
    this.pointProbe=this.swingProbe=this.pointMiss=0
    this.zipDown=this.switchDown=false
    this.switchMiss=this.switchWindow=this.queuedSwitch=this.cornerWait=0
    this.waitingSwitch=undefined
    this.zipWalk=-1
    this.canSwing=this.nextGrip=undefined
    this.reachLead=this.previewProbe=0
    this.pos.copy(pos)
    // A surveyed arrival can sit within the collision radius of a wall.
    // Resolve this once before advancing along its tangent, where there
    // is no inbound velocity for the usual sweep to catch.
    const planes:Facade[]=[]
    const count=facades(this.world,this.pos,planes,RADIUS)
    const offset=this.target.set(0,0,0)
    for(let pass=0;pass<2;pass++)for(let i=0;i<count;i++){
      const p=planes[i]
      if(p.top<=.43||p.bottom>=HEIGHT)continue
      const amount=RADIUS-p.gap-offset.dot(p.normal)
      if(amount>1e-5)offset.addScaledVector(p.normal,amount+.0001)
    }
    if(offset.lengthSq()>.000001){
      const trial=this.destination.copy(pos).add(offset.clampLength(0,.563))
      const roof=surfaceHeight(this.world,trial.x,trial.z,pos.y+.08,RADIUS)
      const near=this.world.query(trial.x,trial.z,.61)
      if((!perch||roof>=pos.y-.08)&&!sweep(near,pos,trial,.001,0,HEIGHT))
        this.pos.copy(trial)
    }
    this.vel.set(0,0,0)
    direction(this.forward,forward,this.forward)
    const floor=surfaceHeight(this.world,this.pos.x,this.pos.z,pos.y+0.08,RADIUS)
    this.grounded=perch || pos.y<=floor+0.04
    if (pos.y<floor || this.grounded&&!perch) this.pos.y=floor
    this.perched=perch
    this.onWater=this.grounded && this.world.water(this.pos.x,this.pos.z) && this.pos.y<=this.world.floor(this.pos.x,this.pos.z)+0.03
    this.mode=perch ? 'perch' : this.onWater ? 'skim' : this.grounded ? 'idle' : 'fall'
    this.age=this.phase=this.roll=this.impact=this.rebound=0
    this.wallNormal.set(0,0,0)
    this.braced=this.impactWall=false
    this.skid=undefined
    this.braceGap=this.retryCast=0
    this.anchors.length=0
    this.drawAge=this.lastGrip=this.driveEffort=this.kickedFor=this.earlyRecast=0
    this.climbing=this.charging=this.split=this.gliding=this.diving=false
    this.palmVault=this.finishingGrip=false
    this.wallPush=false
    this.wallBoost=this.wallAge=this.wallLock=this.wallProbe=this.wallTop=this.charge=this.boostCooldown=0
    this.evadeCooldown=this.unanchored=this.lineSearch=this.winchRate=0
    this.clinging=this.recover=this.caughtRise=false
    this.lineExit=2
    this.longArc=this.diveGrace=this.catchProbe=this.flareTime=this.resumeProbe=0
    this.lift=this.targetLift=this.thermalProbe=0
    this.jumpBuffer=this.autoJumpDelay=this.jumpTime=this.vaultTime=this.trickTime=this.landTime=0
    this.overhang=null
    this.burstTime=this.faceTime=this.combatTime=0
    this.coyote=this.grounded ? 0.11 : 0
    this.evadeAge=Infinity
    this.evadeSpan=EVADE_TIME
    this.evadeSide=this.airRollPitch=undefined
    this.invulnerable=false
    this.lastHand=0
    this.lastBuilding=null
    this.nextTrick=undefined
    this.queueLife=this.chainLife=this.trickChain=0
    this.trickName=''
    this.trickForm='tuck'
    this.trickSpin=0
    this.jumpDown=this.dodgeDown=this.trickDown=this.lineTrick=this.swingDown=false
    this.inversionWait=this.inversionLoad=this.pickupTime=0
    this.invertReel=this.glideDown=false
    this.reelCarry=0
    this.secondPress=0
  }

  /** Face an aim point for a combat overlay without changing momentum. */
  face(v:Vector3,seconds=0.13):void {
    direction(this.forward,v,this.forward)
    this.faceTime=Math.max(0,seconds)
  }

  private forgetPoint(){
    this.takeoff=undefined
    this.nextGrip=this.nextPoint=this.pull=this.pointTarget=undefined
    this.reachLead=this.previewProbe=0
    this.pointWindow=this.pointPrimed=this.pointPerfect=false
    this.windupStart=this.pointHold=this.pointCarry=this.pointDrive=this.springTime=this.pointProbe=this.armedZip=0
  }

  private free() {
    this.stroke.reset()
    this.wallKick=undefined
    this.kickPress=0
    this.street.reset()
    this.forgetPoint()
    this.perched=this.climbing=this.charging=this.split=false
    this.palmVault=this.finishingGrip=false
    this.nextTrick=undefined
    this.queueLife=this.chainLife=this.trickChain=0
    this.overhang=null
    this.charge=this.rebound=0
    this.rollout=this.landingWall=undefined
    this.braced=false
    this.skid=undefined
    this.jumpTime=this.trickTime=this.vaultTime=this.burstTime=this.landTime=0
    this.detach(0.18)
    this.drawAge=this.lastGrip=this.driveEffort=this.kickedFor=this.earlyRecast=0
  }

  setVelocity(v:Vector3,breakLine=true):void {
    this.vel.copy(v)
    if (breakLine) this.free()
    this.perched=false
    if (this.vel.y>0) this.grounded=false
  }

  impulse(delta:Vector3,breakLine=true):void {
    this.vel.add(delta)
    this.setVelocity(this.vel,breakLine)
  }

  combatControl(seconds:number,velocity:Vector3,facing:Vector3):void {
    if (this.evadeAge<this.evadeSpan) return
    this.setVelocity(velocity)
    this.face(facing,seconds)
    this.combatTime=Math.max(0,seconds)
  }

  update(dt:number,input:MotionInput):void {
    if (!(dt>0) || !Number.isFinite(dt)) return
    direction(this.look,input.forward,this.forward)
    this.pitch=clamp(input.forward.y,-1,1)
    this.move=clamp(planar(input.move),0,1)
    if (this.move<0.03) this.move=0
    direction(this.aim,this.move ? input.move : this.look,this.look)
    // Pulling back lets out line. Keep the next cast and steering aimed
    // forward, even when one render frame contains several physics steps.
    this.feed=!!input.swing && (!input.dive || this.recover) && this.move>0 && this.aim.dot(this.look)<-.68
    // A single hold should always winch the body toward the anchor.
    // Reserve the upside-down move for a second, deliberate press.
    // The camera reserves the stick for trick selection while T is down.
    // Check the raw axes too, so a directional air trick still wins.
    const seeking=!this.anchors.length&&(this.mode==='glide'||this.mode==='fall'||this.mode==='jump')&&
      this.move<.35&&Math.abs(input.horizontal??0)<=.39&&Math.abs(input.vertical??0)<=.35&&
      !this.braced&&!input.dive&&!input.evade&&!input.jump&&!input.zip&&!input.boost
    this.secondPress=Math.max(0,this.secondPress-dt)
    if(!input.swing||this.feed||this.grounded||this.climbing){
      this.secondPress=0
      this.invertReel=false
    }else if(input.glide&&!this.glideDown){
      this.invertReel=this.secondPress>0
      this.secondPress=this.invertReel?0:.37
    }else if(!input.glide)this.invertReel=false
    // T during a reel asks for a trick on the web. Consume that press
    // through automatic release so it cannot also queue an unwanted flip.
    // Letting go of swing explicitly returns T to airborne chaining.
    if(!input.trick||!input.swing)this.lineTrick=false
    else if(!this.trickDown&&input.glide&&!this.feed&&
        (this.mode==='swing'&&this.anchors.length===1||seeking)){
      this.lineTrick=this.invertReel=true
      this.nextTrick=undefined
      this.inversionWait=this.secondPress=this.kickPress=0
      if(seeking){
        // The reel and trick can arrive just before the cast. A neutral
        // tap asks for the next grip. Directional taps still pick flips.
        this.lineSearch=0
        if(!this.manualSwing&&this.mode==='glide'&&this.unanchored&&this.gripBelow())
          this.reelCarry=.8
      }
    }
    // Stop waiting once the pilot steers or the nearby facades have
    // passed. A later, unrelated catch must start in its regular grip.
    if(this.invertReel&&!this.anchors.length&&(!seeking||(this.inversionWait+=dt)>1.8)){
      this.invertReel=false
      this.reelCarry=0
    }
    if(!this.invertReel)this.inversionWait=this.inversionLoad=this.pickupTime=0
    this.glideDown=!!input.glide
    this.reelCarry=input.glide&&input.swing?Math.max(0,this.reelCarry-dt):0

    // A tap zips even on a roof. Holding Z on foot still gives fine walk
    // control. The controller chord and touch button have no walk conflict.
    if(input.zip&&!this.zipDown){
      this.retryCast=0
      if(input.walk&&this.grounded&&!this.perched&&!this.pull)this.zipWalk=0
      else this.armedZip=.22+Math.max(0,this.trickTime)
    }
    if(!input.zip&&this.zipDown&&this.zipWalk>=0){
      if(this.zipWalk<=.205)this.armedZip=.19+Math.max(0,this.trickTime)
      this.zipWalk=-1
    }
    if(this.zipWalk>=0)this.zipWalk+=Math.min(dt,.5)
    this.zipDown=!!input.zip
    if(input.switchWeb&&!this.switchDown&&input.swing&&this.mode==='swing'&&this.anchors.length===1&&!this.cornerWait){
      this.switchWindow=this.switchMiss=0
      this.blockedSwitch=false
      this.queuedSwitch=.52
    }
    this.switchDown=!!input.switchWeb
    if(!input.swing||input.zip||input.boost||input.evade||input.jump||this.invertReel)
      this.queuedSwitch=this.cornerWait=0
    if (input.jump && !this.jumpDown) {
      this.jumpBuffer=.16
      // A press during the coast between assisted swings requests the
      // next grip early. Recast from the moving wrist and wait for a
      // real attachment before drawing. The old line has gone slack.
      if(input.swing&&this.swingDown&&this.mode==='fall'&&!this.anchors.length&&
        this.lineSearch>0&&!this.manualSwing&&!input.dive&&!input.zip&&
        !input.trick&&!input.evade&&!input.boost&&!this.braced&&!this.kickedFor){
        this.earlyRecast=.91
        this.lineSearch=0
        this.lastGrip=0
      }
    }
    if (input.evade && !this.dodgeDown && this.evadeCooldown<=0) this.dodge()
    if(input.trick&&!this.lineTrick&&!this.trickDown&&(!this.charging||!input.boost)&&this.evadeAge>=this.evadeSpan) {
      // An R release and T press frequently arrive together. Keep a quick
      // tap until the spring has fired, including the launch's hard lock.
      this.kickPress=this.trickTime<=0&&!this.charging&&this.burstTime<=0?.281:0
      this.queueLife=.31+(this.charging?BURST_TIME:Math.max(0,this.burstTime))
      this.nextTrick=trickChoice(input,this.trickChain)
    }
    if(this.feed)this.aim.copy(this.look)
    // A deliberate re-press overrides the automatic wait through the arc.
    if (input.swing && !this.swingDown) this.lineSearch=0
    this.swingDown=!!input.swing
    this.jumpDown=!!input.jump
    this.dodgeDown=!!input.evade
    this.trickDown=!!input.trick

    // Avoid simulating several minutes after a background-tab resume.
    const elapsed=Math.min(dt,0.5)
    const steps=Math.max(1,Math.ceil(elapsed*120-1e-9))
    for (let i=0;i<steps;i++) this.step(elapsed/steps,input)
  }

  private step(dt:number,input:MotionInput) {
    this.boostCooldown=Math.max(0,this.boostCooldown-dt)
    this.launchNotice=this.boostCooldown<=0?0:input.boost?.36:Math.max(0,this.launchNotice-dt)
    this.evadeCooldown=Math.max(0,this.evadeCooldown-dt)
    this.evadeAge+=dt
    if(this.evadeAge>=this.evadeSpan)this.evadeSide=this.airRollPitch=undefined
    this.invulnerable=this.evadeAge<0.265
    this.lineSearch-=dt
    this.wallLock-=dt
    this.kickPress=Math.max(0,this.kickPress-dt)
    this.faceTime-=dt
    this.vaultTime-=dt
    this.jumpTime-=dt
    this.kickedFor=Math.max(0,this.kickedFor-dt)
    this.earlyRecast=input.swing&&!this.anchors.length&&!this.grounded?Math.max(0,this.earlyRecast-dt):0
    this.lastGrip=Math.max(0,this.lastGrip-dt)
    this.burstTime-=dt
    this.landTime-=dt
    if(this.planted&&this.landTime>0&&this.move)this.landTime-=dt*.83
    if(this.skid&&(!this.grounded||this.landTime<=0))this.skid=undefined
    if(this.rollout&&(!this.grounded||this.landTime<=0))this.rollout=undefined
    if(this.springTime>0&&(this.springTime-=dt)<=0)this.forgetPoint()
    this.pointMiss=Math.max(0,this.pointMiss-dt)
    this.queuedSwitch=Math.max(0,this.queuedSwitch-dt)
    this.switchMiss=Math.max(0,this.switchMiss-dt)
    this.switchWindow=Math.max(0,this.switchWindow-dt)
    // Finish the spin before resolving a queued cast. A ready pull
    // inherits this pose with no unrelated free-fall frame in between.
    const completed=this.trickTime>0&&(this.trickTime-=dt)<=1e-8
    if(completed) {
      this.trickTime=0
      this.wallKick=undefined
      this.boostCooldown=Math.max(0,this.boostCooldown-.5)
      this.chainLife=1.33
      this.emit('trick')
      if(input.trick&&!this.lineTrick&&!this.nextTrick)this.nextTrick=trickChoice(input,this.trickChain)
    }
    if(this.pull||this.armedZip>0||input.zip!==undefined){
      if(this.pointStep(dt,input))return
    }
    if(!this.trickTime&&(this.chainLife-=dt)<=0)this.trickChain=0
    // A held action is continuous intent. The first opportunity can be
    // blocked by a parapet, burst, or small dive recovery. If that happens,
    // catch the next safe window without a second keypress.
    if(input.trick&&!this.lineTrick&&!this.nextTrick&&!this.grounded&&!this.climbing&&
        !this.trickTime&&!this.charging&&this.burstTime<=0&&this.evadeAge>=this.evadeSpan){
      this.nextTrick=trickChoice(input,this.trickChain)
      this.queueLife=.08
    }
    if(this.nextTrick){
      if(this.trickTime<=0&&!this.wallKick&&this.armedZip<=0&&
         (this.startWallKick(this.nextTrick)||this.flip(this.nextTrick))){
        this.kickPress=0
        this.nextTrick=undefined
      }
      else if((this.queueLife-=dt)<=0)this.nextTrick=undefined
    }
    this.autoJumpDelay-=dt
    this.jumpBuffer-=dt
    this.coyote-=dt
    if(!this.gliding||!input.swing||input.glide||this.manualSwing)this.flareTime=this.resumeProbe=0
    this.diving=this.gliding=false
    this.diveGrace=Math.max(0,this.diveGrace-dt)
    if(!input.dive||!input.swing||this.manualSwing)this.recover=this.caughtRise=false
    if (this.perched) {
      if (!(this.move || input.swing || input.jump || input.boost || input.glide || input.dive)) {
        this.age+=dt
        return
      }
      this.perched=false
      if (input.dive) {
        this.grounded=false
        this.vel.copy(this.aim).multiplyScalar(18.5)
        this.vel.y=2
      }else if(!input.boost&&(input.swing||input.jump||input.glide)){
        this.jump(false)
      }
      if(!this.grounded&&!input.boost){
        this.takeoff={origin:this.pos.clone(),age:0,dive:!!input.dive}
        if(input.swing&&!input.dive){
          // Reserve the visible facade immediately so steering during
          // the push cannot steal a valid shot. The arm fires after lift.
          this.seekLine(dt,true)
          for(const line of this.anchors){
            line.windup=(line.windup??0)+PUSH_TIME
            line.flight=(line.flight??0)+PUSH_TIME
          }
        }
        this.pushVelocity.copy(this.vel)
      }
    }
    const wasGrounded=this.grounded
    this.incoming.copy(this.vel)
    if (this.evadeAge<this.evadeSpan) {
      if(this.airRollPitch!==undefined)this.bankedRoll.bank(this.vel,this.evadeAge,dt)
      this.vel.y-=G*dt
    } else if (this.combatTime>0) {
      this.combatTime-=dt
    } else {
      if (input.boost && this.boostCooldown<=0 && !this.charging) this.beginCharge()
      if (this.charging && !input.boost) this.launch()
      if (this.charging) this.windUp(dt)
      else this.travel(dt,input)
    }
    const impactSpeed=-this.vel.y
    if(!this.grounded&&!this.climbing&&!this.anchors.length&&!this.charging&&
      this.wallLock<=0&&!this.wallKick&&!this.diving&&this.evadeAge>=this.evadeSpan&&
      this.combatTime<=0&&this.trickTime<=0&&this.burstTime<=0&&this.vaultTime<=0&&
      (this.braced||this.gliding||this.stroke.loading||this.jumpTime>0))
      this.stroke.absorb(this.world,this.pos,this.vel,this.forward,dt)
    else if(!this.manualSwing&&this.anchors[0]?.airBrake&&this.anchors[0].carried&&
      this.anchors[0].age<1.65&&this.vel.y>0)
      this.stroke.absorb(this.world,this.pos,this.vel,this.forward,dt,true)
    else this.stroke.reset()
    // A loaded swing can round a trunk on the way down. A free dive,
    // manual cable or targeted pull keeps its chosen line of travel.
    if(input.swing&&!input.zip&&!this.manualSwing&&this.anchors[0]?.carried&&
      !this.grounded&&!this.climbing&&!this.takeoff&&!this.charging&&!this.stroke.loading&&
      this.evadeAge>=this.evadeSpan&&this.combatTime<=0)
      this.street.bank(this.world,this.pos,this.vel,this.incoming,dt)
    else this.street.resetBank()
    this.collide(dt,input)
    if(this.airRollPitch!==undefined&&(this.grounded||this.impactWall)){
      // The surface takes over. Never keep turning a velocity which has
      // already been resolved against a real wall or roof.
      this.evadeAge=this.evadeSpan
      this.invulnerable=false
      this.evadeSide=this.airRollPitch=undefined
    }
    this.stroke.settle(this.vel)
    const kick=this.wallKick
    if(kick){
      if(this.grounded||this.impactWall&&kick.age>kick.load)this.wallKick=undefined
      else if(kick.age>=kick.load+kick.drive&&kick.age-dt<kick.load+kick.drive)this.vel.copy(kick.exit)
    }
    if (this.grounded) {
      this.coyote=0.11
      if (!wasGrounded) {
        this.land(impactSpeed,input)
        // If the ground arrives before the line, plant for one stride.
        // Spread the leg compression over a few frames, then redirect
        // part of the lost vertical energy through the next takeoff.
        const h=planar(this.vel)
        if(input.swing&&!this.manualSwing&&!this.onWater&&!this.charging&&
          !this.impactWall&&impactSpeed>10&&Math.hypot(impactSpeed,h)>21){
          this.rebound=Math.min(53,Math.hypot(h,.83*impactSpeed))
          this.autoJumpDelay=clamp(.105-.00185*h,.036,.102)
        }
      }
    }
    if (this.anchors.length) {
      this.chest.copy(this.pos).y+=CHEST
      if(this.anchors.length===2&&!this.charging){
        // Validate both paths, independently. Only a fired line can
        // take over if a corner has cut off the previous pivot.
        const [before,after]=this.anchors
        const oldPath=routeCable(this.world,this.chest,before)
        const fired=after.age>=(after.windup??0)
        const inFlight=after.age<(after.flight??0)
        const newPath=inFlight?clearShot(this.world,this.chest,after):routeCable(this.world,this.chest,after)
        if(!oldPath&&(!fired||!newPath))this.detach(.06)
        else if(!newPath||after.age>=(after.flight??0)+TRANSFER_OVERLAP||!oldPath){
          this.endSwitch(newPath)
        }
      }else for(const line of this.anchors) {
        if(routeCable(this.world,this.chest,line))continue
        // Losing a load path while charging removes the dual-web bonus.
        this.split=false
        this.detach(.06)
        break
      }
    }
    if(this.waitingSwitch){
      const kept=this.waitingSwitch
      if(this.anchors[0]!==kept)this.waitingSwitch=undefined
      else if(kept.age>=(kept.flight??0)&&kept.carried){
        this.waitingSwitch=undefined
        this.switchWindow=.65
      }
    }
    this.clinging=this.climbing && !this.wallKick && !!input.glide && !input.swing && this.burstTime<=0
    if(this.rollout&&(!this.grounded||this.impactWall||this.onWater))this.rollout=undefined
    const slide=this.skid
    if(slide){
      if(!this.grounded||this.landTime<=0||this.charging)this.skid=undefined
      else if(slide.contact>0){
        // A turn or the end of the building releases the hand. There is
        // no physical force toward the wall during the recovery.
        const start=this.chest.copy(this.pos)
        start.y+=.81
        const end=this.braceEnd.copy(start).addScaledVector(slide.normal,-.76)
        const wall=raycast(this.world,start,end)
        if(wall&&wall.normal.dot(slide.normal)>.99)slide.gap=wall.distance
        const away=this.vel.dot(slide.normal)>2.5
        if(!wall||away||wall.normal.dot(slide.normal)<.99||slide.gap>.56||slide.contact<1)
          slide.contact=Math.max(0,slide.contact-8*dt)
        if(this.move&&this.vel.length()<11.5)this.landTime-=.85*dt
      }
    }
    if(this.grounded&&this.landTime>0&&!this.rollout&&!this.skid&&this.impact>=13&&!this.onWater)
      this.touchWall(dt)
    else this.landingWall=undefined
    this.pose(dt)
    this.braceContact()
  }

  /** Keep one point of support after the feet stop sliding down glass.
   * Re-query while turning so the glove can release at the building edge. */
  private touchWall(dt:number){
    const a=this.chest.copy(this.pos)
    a.y+=.84
    const b=this.braceEnd.copy(a).addScaledVector(this.forward,.97)
    const hit=raycast(this.world,a,b)
    const before=this.landingWall
    const face=hit?-hit.normal.dot(this.forward):0
    if(hit&&hit.normal.y===0&&face>.69&&hit.distance*face<.762){
      const gap=hit.distance*face
      const goal=clamp((.741-gap)/.25,0,1)
      const hold=this.landingWall??={normal:hit.normal.clone(),gap,contact:goal}
      hold.gap=gap
      hold.normal.copy(hit.normal)
      hold.contact=approach(hold.contact,goal,dt*12)
      // A fast collision near the floor may stop the last horizontal
      // step. Keep the landing weight without reversing the pose clock.
      if(this.landSpan<.36&&planar(this.vel)<7){
        const duration=clamp(.25+(this.impact-13)*.0107,.36,.63)
        this.planted=true
        this.landTime*=duration/this.landSpan
        this.landSpan=duration
      }
    }else if(before){
      before.contact=Math.max(0,before.contact-dt*12)
      if(!before.contact)this.landingWall=undefined
    }
  }

  /** A slow slide along glass is neither an outward dive nor a wall run.
   * Anticipate a frontal collision and stay braced as long as the same
   * facade remains within reach. A gap or a kick frees the body instantly. */
  private braceContact() {
    const was=this.braced
    this.braced=false
    if(this.grounded||this.wallLock>0||this.anchors.length&&this.mode!=='charge'||this.mode!=='fall'&&this.mode!=='charge')return
    const start=this.chest.copy(this.pos)
    start.y+=.92
    const speed=planar(this.vel),n=this.braceNormal
    const reach=clamp(.87+speed*.077,.87,3.85)
    const end=this.braceEnd.copy(start)
    if(this.impactWall||was)end.addScaledVector(n,-Math.max(1.06,reach))
    else if(speed>2.5&&this.vel.dot(this.forward)>.22*speed){
      end.x+=this.vel.x*reach/speed
      end.z+=this.vel.z*reach/speed
    }else end.addScaledVector(this.forward,.91)
    const hit=raycast(this.world,start,end)
    if(!hit||hit.normal.y!==0||hit.normal.dot(this.forward)>.15)return
    const gap=-hit.normal.dot(end.sub(start))*hit.t
    if(gap>.89+.076*Math.max(0,-hit.normal.dot(this.vel))||hit.normal.dot(this.vel)>3.2)return
    this.braced=true
    this.braceGap=gap
    this.wallNormal.copy(hit.normal)
    n.copy(hit.normal)
  }

  private aimLine(){
    const horizontal=planar(this.vel)
    const clearance=this.pos.y-this.world.floor(this.pos.x,this.pos.z)
    const dive=!this.manualSwing&&(this.diveGrace>0||this.vel.y< -27)&&this.vel.y< -11
    // A slow fall close to the pavement still needs the recovery turn,
    // but chasing a high dive anchor would waste the remaining flight.
    const deep=dive||!this.manualSwing&&this.recover&&this.vel.y< -11
    const entry=dive?diveArc(horizontal,-this.vel.y,clearance):undefined
    const candidate=pickAnchors(this.world,this.pos,this.aim,horizontal,
      this.lastHand,this.lastBuilding,false,entry)[0]
    this.canSwing=!!candidate
    this.swingProbe=.139
    return {candidate,deep}
  }

  /** Briefly fold the wings for a requested grip below the current
   * glide path only when the descent is clear and a real hook is ahead. */
  private gripBelow(){
    const t=1.25,p=this.pos,v=this.vel
    const end=this.destination.copy(p).addScaledVector(v,t)
    end.y-=.5*G*t*t
    if(end.y>=p.y||end.y<this.world.floor(end.x,end.z)+8||
        p.y-surfaceHeight(this.world,p.x,p.z,p.y+.1,.75)<5)return false
    const speed=planar(v)
    const near=this.world.query((p.x+end.x)*.5,(p.z+end.z)*.5,.5*speed*t+1)
    if(sweep(near,p,end,.75,5,1.9))return false
    return !!pickAnchors(this.world,end,this.aim,speed,this.lastHand,this.lastBuilding).length
  }

  private leavePlant(wall:Vector3,id:number,input:MotionInput) {
    this.destination.copy(this.pos).addScaledVector(wall,-.94)
    this.destination.y+=1
    const hit=raycast(this.world,this.pos,this.destination)
    this.forgetPoint()
    if(!hit||hit.building.id!==id||hit.normal.dot(wall)<.98)return
    if(input.boost){
      this.braced=true;this.braceGap=standOff
      this.braceNormal.copy(wall)
    }else if(!input.dive&&!this.feed&&this.aim.dot(wall)<.36&&(!input.swing||this.move||input.glide)){
      this.enterWall(hit,12,input)
    }else{
      this.wallLock=.219
      this.vel.copy(wall).multiplyScalar(input.dive?5.7:8.5)
      this.vel.y=input.dive?-5.5:4.6
    }
  }

  /** The point is a surface, not an airborne jump target. The feet finish
   * the actual approach before either a buffered or a late push is allowed. */
  private pointStep(dt:number,input:MotionInput) {
    const idle=this.evadeAge>=this.evadeSpan&&this.combatTime<=0
    if(!this.pull&&this.springTime<=0&&idle){
      if(this.anchors.length)this.canSwing=true
      else if((this.swingProbe-=dt)<=0&&!input.swing)this.aimLine()
      if((this.pointProbe-=dt)<=0&&!this.armedZip) {
        this.pointProbe=planar(this.vel)>18?.097:.153
        this.pointTarget=findPull(this.world,this.pos,this.vel,this.grounded,this.look,this.pitch,this.pointTarget,this.forward,true)?.target
      }
    }
    if(this.pull?.target.normal){
      const contact=this.mode==='plant'
      const verify=contact?this.pointProbe<=dt||this.pointPrimed||this.jumpBuffer>0:
        (this.pointProbe-=dt)<=0||this.age+dt>=this.pull.duration
      if(verify){
        if(!wallStillThere(this.world,this.pull.target)){
          this.detach(.07)
          this.forgetPoint()
          return false
        }
        if(!contact)this.pointProbe=.108
      }
    }
    if(this.mode==='plant'&&this.pull&&(this.pointProbe-=dt)<=0) {
      this.pointProbe=.135
      this.nextPoint=findPull(this.world,this.pos,this.vel,true,this.look,this.pitch,this.nextPoint,this.forward,true)?.target
    }
    // A fresh press while a web is completing can be buffered to chain.
    if(this.armedZip>0){
      this.armedZip-=dt
      this.retryCast-=dt
      // A zip requested during a spin starts when both palms can aim.
      // Credit the completed trick and resolve a safe point at that pose.
      if(this.retryCast<=0&&idle&&this.trickTime<=0&&this.burstTime<=.24&&this.springTime<.30&&
        (!this.pull||this.mode==='plant'&&this.age>=.108)){
        const pull=findPull(this.world,this.pos,this.vel,this.grounded,this.look,this.pitch,this.nextPoint??this.pointTarget,this.forward,true)
        if(pull) {
          this.free()
          this.grounded=this.onWater=this.clinging=this.gliding=this.diving=false
          this.recover=this.caughtRise=false
          this.pointMiss=this.faceTime=this.wallLock=this.wallBoost=this.diveGrace=this.longArc=0
          this.lineSearch=this.winchRate=this.coyote=this.unanchored=0
          this.pull=pull
          this.pointTarget=pull.target
          if(pull.target.normal)this.wallNormal.copy(pull.target.normal)
          this.nextGrip=this.nextPoint=undefined
          this.reachLead=0
          this.mode='zip'
          this.age=this.phase=0
          this.anchors.push(...pinPair(pull))
        }else{
          // A fast turn can carry the crosshair between two real rims in
          // one frame. Keep a moving tap alive for the next safe contact.
          if(this.vel.lengthSq()>9&&this.armedZip>.038)this.retryCast=.035
          else {
            this.pointMiss=1.13
            this.armedZip=0
          }
          this.nextPoint=undefined
          if(!this.pull&&!this.springTime)this.pointTarget=undefined
        }
      }
    }
    const path=this.pull
    if(!path)return false
    const onTop=this.mode==='plant',wall=path.target.normal
    this.pointWindow=onTop?this.age<.168:path.duration-this.age<=.194
    // Treat a held action as continuing intent. A released tap before
    // the hook sticks belongs to the preceding flight. Once attached,
    // latch the chosen direction through the entire haul and knee bend.
    // A second tap on contact can upgrade the launch, just like Space.
    const stuck=onTop||this.age+dt>=path.flight
    const fresh=this.nextTrick&&this.kickPress>0
    const held=input.trick&&!this.lineTrick&&!this.pointTrick
    if(stuck&&(fresh||held)){
      if(onTop&&!this.pointPrimed)this.windupStart=this.age
      const choice=this.nextTrick??trickChoice(input,this.trickChain)
      this.nextTrick=wall?wallChoice(choice):choice
      this.queueLife=.31
      this.pointPrimed=true
      this.pointPerfect ||= this.pointWindow
      this.kickPress=0
    }else if(!stuck&&!input.trick){
      this.kickPress=0
      this.nextTrick=undefined
    }
    if(this.jumpBuffer>0){
      if(onTop&&!this.pointPrimed)this.windupStart=this.age
      this.pointPrimed=true
      this.pointPerfect ||= this.pointWindow
      this.jumpBuffer=0
    }
    this.age+=dt
    if(onTop){
      this.phase=Math.min(1,this.age/.16)
      // A fast approach compresses the planted leg more quickly. Keep
      // the same interval for the heel to lift before the final toe push.
      const contact=.107-.031*this.pointCarry
      if(this.pointPrimed){
        this.pointDrive=clamp(this.age-Math.max(this.windupStart,contact-.061),0,.062)
      }
      if(this.pointPrimed&&this.age>=contact){
        // Let a forward push keep its approach speed. A deliberate heading
        // change costs a little momentum; a timed plant gives it back.
        const launch=this.target.copy(this.move?this.aim:this.look)
        const align=clamp(launch.dot(path.heading),-1,1)
        launch.lerp(path.heading,align<-.62?.06:.24).normalize()
        const speed=clamp(path.exitSpeed*(.89+.11*align)+(this.pointPerfect?10:1),32,76)
        const aimY=clamp(.344+.46*this.pitch+(this.pointPerfect?.075:0),.23,.776)
        // The chest starts moving while the toes still bear the load.
        // Apply the push over the next foot extension. A single frame
        // at full speed would carry a crouched body 2 m off the object.
        if(wall){
          reboundVelocity(this.world,this.pos,wall,this.move?this.aim:this.look,
            path.heading,speed,this.pitch,this.pushVelocity,this.nextTrick,this.move>0)
          this.wallLock=.228
        }else{
          const y=springElevation(this.world,this.pos,launch,speed,aimY)
          this.pushVelocity.copy(launch).multiplyScalar(speed*Math.sqrt(1-y*y))
          this.pushVelocity.y=speed*y
          if(this.nextTrick)reserveRotation(this.world,this.pos,this.pushVelocity,this.nextTrick,this.move>0?this.aim:undefined)
        }
        this.vel.set(0,0,0)
        this.nextPoint=undefined
        this.pointHold=this.age
        this.springTime=SPRING_TIME
        this.grounded=false
        this.mode='spring'
        this.phase=this.age=0
        this.pull=undefined
        this.pointWindow=this.pointPrimed=false
        this.coyote=this.lineSearch=0
        this.emit('spring',speed/76)
        return true
      }
      if(this.age>.227&&(this.move||input.boost||input.dive||input.glide||input.swing)){
        if(wall){
          this.leavePlant(wall,path.target.id,input)
          return false
        }
        const rail=path.target.kind==='rail'
        this.forgetPoint()
        this.coyote=.12
        if(rail&&!input.boost&&!input.glide&&!input.swing){
          this.vel.copy(this.aim).multiplyScalar(input.dive?15:5.5)
          this.grounded=false
        }
        return false
      }
      return true
    }
    this.phase=Math.min(1,this.age/path.duration)
    const windup=Math.min(this.anchors[0]?.windup??0,this.anchors[1]?.windup??0)
    if(this.age>=windup&&this.age-dt<windup)this.emit('zip',path.target.distance/124)
    const dst=samplePull(path,this.age,this.destination)
    const obstacles=this.world.query((dst.x+this.pos.x)*.5,(dst.z+this.pos.z)*.5,
        .5*this.pos.distanceTo(dst)+RADIUS+.015)
    const hit=sweep(obstacles,this.pos,dst,RADIUS,0,HEIGHT)
    const intended=hit&&this.phase===1&&hit.t>=.999&&hit.normal.y>0&&hit.building.id===path.target.id
    if((hit&&!intended)||dst.y+.04<this.world.floor(dst.x,dst.z)||blockedPull(this.world,this.pos,dst)){
      // A streamed obstacle can appear between preview and touchdown.
      // Give control to the existing collision solver; never snap through.
      this.detach(.07)
      this.forgetPoint()
      return false
    }
    this.vel.subVectors(dst,this.pos).multiplyScalar(1/dt)
    this.pointCarry=Math.max(this.pointCarry,clamp((this.vel.length()-24)/32,0,1))
    this.pos.copy(dst)
    const bearing=wall?this.target.copy(path.heading).lerp(this.chest.copy(wall).negate(),
      clamp((.51-(path.duration-this.age))/.31,0,1)).normalize():path.heading
    const rate=clamp(turnAngle(this.forward,bearing)*21,-12,12)
    turn(this.forward,rate*dt)
    this.roll=damp(this.roll,.05*rate,9.5,dt)
    this.chest.copy(this.pos).y+=CHEST
    for(const line of this.anchors){
      line.age=this.age
      line.length=this.chest.distanceTo(line.point)
      line.tension=clamp((line.age-path.flight)/.125,0,1)*clamp((.94-this.phase)/.19,0,1)
    }
    if(this.phase>=1){
      this.mode='plant'
      this.impact=Math.max(0,wall?-this.vel.dot(wall):-this.vel.y)
      this.vel.set(0,0,0)
      this.anchors.length=0
      this.grounded=!wall
      this.age=this.phase=this.roll=0
      this.pointWindow=true
      this.pointProbe=0
      this.emit('plant',clamp(.28+this.impact/17,.25,.95))
    }
    return true
  }

  /**
   * A diver who has already requested a catch can look and reach before
   * firing. Predict the same clearance test as the live solver. A forecast
   * never starts a cast, changes the physical trajectory or locks the aim.
   */
  private anticipate(dt:number) {
    const p=this.previewPos,v=this.previewVel
    this.predictedTime-=dt
    if((this.previewProbe-=dt)<=0){
      const predict=(t:number)=>{
        p.copy(this.pos).addScaledVector(this.vel,t)
        p.y-=4.905*t*t
        v.copy(this.vel)
        v.y-=9.81*t
        return recoveryZone(this.world,p,v,this.destination,true)
      }
      // While turning across the flight path, wait one more probe before
      // choosing a shoulder. Keep enough time for the full reach.
      const turning=!this.reachLead&&this.aim.dot(this.forward)<.98
      let lo=0,hi=turning?.44:.535
      this.previewProbe=.057
      if(predict(hi)){
        for(let i=0;i<5;i++){
          const mid=.5*(lo+hi)
          if(predict(mid))hi=mid
          else lo=mid
        }
        predict(hi)
        const h=planar(v)
        const entry=v.y< -11?diveArc(h,-v.y,p.y-this.world.floor(p.x,p.z)):undefined
        const bearing=diveTangent(this.world,p,v,this.aim,this.destination)
        const next=pickAnchors(this.world,p,bearing,h,this.lastHand,this.lastBuilding,false,entry)[0]
        if(next){
          // Keep the shoulder, knees and glove on one stroke as the camera
          // turns. A new forecast can change its timing mid-reach. The
          // live solver still selects the actual hand and facade below.
          if(!this.nextGrip||!this.reachLead)this.nextGrip=next
          this.predictedTime=hi
          this.canSwing=true
        }else this.predictedTime=.65
      }else this.predictedTime=.65
    }
    const target=this.nextGrip?clamp((.5-this.predictedTime)/.39,0,1):0
    this.reachLead=approach(this.reachLead,target,dt*3.12)
    if(this.reachLead<=0&&target===0)this.nextGrip=undefined
  }

  private travel(dt:number,input:MotionInput) {
    if(this.wallKick&&this.extendKick(this.wallKick,dt))return
    const launch=this.grounded
    const vault=this.hurdle
    if(vault){
      // Space as the glove bears weight turns the pass into a spring.
      // A fresh web or wing input takes over without waiting to land.
      if(this.jumpBuffer>0){
        this.street.cancel()
        this.jump(false)
        const timing=Math.abs(vault.age-vault.contact)
        this.vel.y+=4.2*clamp(1-timing/.144,0,1)
        this.vel.addScaledVector(vault.direction,2.3)
      }else if(input.swing||input.glide||input.dive||this.climbing){
        this.street.cancel()
      }else{
        this.street.advance(this.pos,this.vel,dt)
        return
      }
    }
    if(this.takeoff){
      const t=this.takeoff
      if(t.age>=PUSH_TIME-1e-8||this.grounded||this.climbing||this.combatTime>0){
        this.takeoff=undefined
      }else{
        this.diving=t.dive
        this.diveGrace=t.dive?.68:0
        t.age+=dt
        this.vel.copy(this.pushVelocity).multiplyScalar(driveStep(t.age,dt))
        if(!input.swing||t.dive)this.detach(0)
        else for(const line of this.anchors){
          line.age+=dt
          this.chest.copy(this.pos).addScaledVector(this.vel,dt).y+=CHEST
          line.length=this.chest.distanceTo(line.point)
        }
        return
      }
    }
    if(this.rebound){
      if(!input.swing||this.onWater||this.manualSwing||this.climbing||!this.grounded&&!this.coyote)
        this.rebound=0
      else if(this.autoJumpDelay<=0||this.jumpBuffer>0||!this.grounded){
        const speed=this.rebound
        const h=planar(this.vel)
        const up=Math.max(11.8,Math.min(speed*.51,22))
        const along=Math.max(h,Math.sqrt(Math.max(0,speed*speed-up*up)))
        // Ordinary jumps get a running start. Here the leg has already
        // stored the impact, so adding that kick again would supply energy
        // when the player turns the camera around on the landing frame.
        this.target.copy(this.vel).setY(0)
        if(h<2)this.target.copy(this.aim)
        this.jump(false)
        this.vel.copy(this.target).setLength(along).setY(up)
        this.rebound=0
      }
    }
    // Still holding the grip after climbing a ledge means step onto it.
    // Releasing the grip, jumping or walking off the roof frees the wings.
    if(this.finishingGrip&&(!input.glide||input.swing||input.jump||
        !this.grounded&&this.vaultTime<=0&&this.pos.y-surfaceHeight(this.world,this.pos.x,this.pos.z,this.pos.y+.17,.4)>.63))
      this.finishingGrip=false
    // Holding the two buttons arms a catch. Dive by itself is a freefall.
    // Hold the catch through the entire rise. A held pair can start a
    // fresh drop at the crest when the player has room for another one.
    const armed=!!input.swing && !!input.dive && !this.manualSwing
    if(armed&&this.recover) {
      if(this.vel.y>7&&!this.climbing&&this.anchors.length)this.caughtRise=true
      if(this.caughtRise&&!this.anchors.length&&!this.climbing&&!this.grounded&&
          this.vel.y<-.5&&this.pos.y-this.world.floor(this.pos.x,this.pos.z)>31){
        this.caughtRise=this.recover=false
      }
      // After steering past a low roof, the catch can miss every face.
      // Resume a held dive as the membranes lose pressure. Require a
      // clear arc as well as vertical room above the highest nearby roof.
      // A real web always finishes its upswing before we pitch down.
      if(!this.caughtRise&&!this.anchors.length&&!this.climbing&&!this.grounded&&
          this.unanchored>0&&this.mode==='glide'&&this.flareTime>=FLARE_DURATION-.14&&
          (this.resumeProbe-=dt)<=0){
        this.resumeProbe=.058
        if(roomToDive(this.world,this.pos,this.vel,this.move?this.aim.dot(this.forward):1,this.destination)){
          this.recover=false
          this.flareTime=this.resumeProbe=0
          this.catchProbe=.024
        }
      }
    }
    if(armed&&!this.recover && (this.grounded||
      (this.catchProbe-=dt)<=0 && recoveryZone(this.world,this.pos,this.vel,this.destination,true,
        this.mode==='dive'&&this.move?this.aim:undefined))){
      this.recover=true
      this.lineSearch=0
    }
    if(armed&&!this.recover&&this.vel.y< -9&&!this.grounded&&!this.climbing)this.anticipate(dt)
    else if(!(input.swing&&this.mode==='dive')){
      // Releasing the trigger in a dive reverses the existing reach.
      // Keep its direction until the arm is back in the slipstream.
      this.previewProbe=0
      this.reachLead=this.mode==='dive'&&input.dive?approach(this.reachLead,0,dt*3.12):0
      if(!this.reachLead)this.nextGrip=undefined
    }
    const plunging=input.dive&&!this.recover
    if(!armed||this.recover)this.catchProbe=0
    else if(this.catchProbe<=0)this.catchProbe=.024
    if(plunging&&!this.climbing&&!this.grounded) {
      this.diveGrace=.68
      this.lineSearch=0
    }
    if(this.braced&&this.braceGap<.65&&this.wallLock<=0&&!plunging){
      if(this.jumpBuffer>0||input.glide&&!input.swing){
        this.destination.copy(this.pos).addScaledVector(this.wallNormal,-.88)
        const wall=raycast(this.world,this.pos,this.destination)
        if(wall&&wall.normal.y===0){
          this.climbing=true
          this.wallBase=baseOf(wall.building)
          this.wallTop=roofAt(wall.building,wall.point.x,wall.point.z,.01)
          this.wallProbe=0
          this.wallAge=this.wallBoost=0
          this.braced=false
        }
      }else if(!input.swing&&!this.move&&this.vel.y< -6.7)
        this.vel.y=approach(this.vel.y,-6.7,dt*28)
    }
    if((this.jumpBuffer>0||this.drawAge>0)&&this.anchors.length&&!this.climbing&&!this.grounded){
      const line=this.anchors[0]
      if(line.age<(line.flight??0)){
        // Space during an opening cast is an early pull request. There
        // is no support to push from until the tip has actually landed.
        // A re-press just after a loaded release can still use that grip.
        if(!this.lastGrip){
          if(input.swing&&!plunging)this.jumpBuffer=Math.max(this.jumpBuffer,dt+.028)
          else this.jumpBuffer=0
          if(this.jumpBuffer>0){this.swing(dt,input);return}
        }
      }else{
        if(!this.drawAge){
          this.driveEffort=this.leverage
          this.kickedFor=0
          this.drawStart=this.winchRate
          this.jumpBuffer=this.queuedSwitch=this.cornerWait=0
        }
        this.drawAge+=dt
        this.swing(dt,input)
        if(this.drawAge>=WEB_DRAW-1e-8)this.jump(true)
        return
      }
    }
    if (this.jumpBuffer>0 && (this.climbing || this.anchors.length || this.grounded || this.coyote>0)) {
      this.jump(this.climbing || this.anchors.length>0)
    } else if (this.grounded && (input.swing || input.glide&&!this.finishingGrip) && !plunging && this.autoJumpDelay<=0) {
      this.jump(false)
    }

    if(this.rebound&&this.grounded){
      this.vel.y=-G*dt
      return
    }
    const drive=this.burstTime>0?this.launchPulse.step(this.vel,dt):1
    if (this.climbing && this.wallRun(dt,input)) return
    if (this.grounded) {
      const max=this.onWater ? input.walk?2.35:14.5 : input.walk?1.82:10.5
      if(this.onWater){
        const speed=planar(this.vel)
        const drag=speed>max?Math.min(48,(speed-max)*.98):0
        // Small kicks start the swim. Excess entry speed bleeds away
        // through the wake. Bound acceleration in any compass direction.
        const change=this.target.copy(this.aim).multiplyScalar(max*this.move)
        change.x-=this.vel.x;change.z-=this.vel.z;change.y=0
        const a=(this.move?input.walk?11:17:12)+drag
        this.vel.add(change.clampLength(0,a*dt))
        this.vel.y=-G*dt
        return
      }
      if(this.rollout){
        const roll=this.rollout,phase=1-this.landTime/roll.duration
        // Carry momentum across the shoulder. Steer under the hips on
        // exit, with direct control over a jump, web or dodge throughout.
        const speed=planar(this.vel)
        if(speed>.16){
          const alignment=clamp(this.vel.dot(this.aim)/speed,0,1)
          const desired=max*this.move*alignment
          roll.exit=approach(roll.exit,desired,dt*76)
          if(this.move&&phase>.54)this.steer(dt,Math.min(2.7,(phase-.54)*6),22)
          const pace=rollingSpeed(roll,phase)
          this.vel.x*=pace/speed;this.vel.z*=pace/speed;this.vel.y=-G*dt
          return
        }
        this.rollout=undefined
        this.landTime=0
      }
      // A crouched three-point landing needs a brief weight transfer.
      // Keep the supporting hand in place until the front boot takes over.
      const plant=this.planted&&this.landTime>0
      const stride=plant?clamp((1-this.landTime/this.landSpan-.4)*3.4,0,1):1
      const response=dt*(input.walk&&planar(this.vel)<2.25?(this.move?8.4:12):this.move?44:61)
      // Limit the vector, not the individual axes. Independent braking
      // turned a straight slide up to 45 degrees on a diagonal street.
      const change=this.target.copy(this.aim).multiplyScalar(max*this.move*stride)
      if(this.street.plan(this.world,this.pos,this.vel,change,dt,!input.walk&&!input.dive&&this.landTime<=0)){
        this.grounded=false
        this.landTime=this.coyote=0
        this.street.advance(this.pos,this.vel,dt)
        this.emit('vault',.45)
        return
      }
      change.x-=this.vel.x;change.z-=this.vel.z;change.y=0
      this.vel.add(change.clampLength(0,response))
      this.vel.y=-G*dt
      return
    }

    const special=this.springTime>.232 || this.burstTime>0 || this.trickTime>0 || this.vaultTime>0
    const wantSwing=!!input.swing && !plunging && !special
    if (this.anchors.length && !wantSwing) this.detach(0.05)
    if(wantSwing&&(this.recover&&!this.caughtRise&&this.vel.y<0||this.feed&&!this.manualSwing)){
      // A payout can begin just as the dive button is released. Keep
      // looking along the glass for a hook through the bottom of the arc.
      // Re-read the stick for each physics slice. Looking out from the
      // wall or clearing its edge immediately restores ordinary steering.
      direction(this.aim,this.move&&!this.feed?input.move:this.look,this.look)
      this.aim.copy(diveTangent(this.world,this.pos,this.vel,this.aim,this.destination))
    }
    if (wantSwing) this.seekLine(dt,launch)
    else this.unanchored=0

    if(this.springTime>SPRING_TIME-PUSH_TIME){
      // Integrate a smooth acceleration pulse. Using the analytic average
      // over each physics step keeps displacement stable at any input rate.
      const elapsed=SPRING_TIME-this.springTime
      this.vel.copy(this.pushVelocity).multiplyScalar(driveStep(elapsed,dt))
      return
    }
    if(this.springTime>0&&this.springTime+dt>SPRING_TIME-PUSH_TIME)
      this.vel.copy(this.pushVelocity)
    if(this.vaultTime>0&&this.palmVault) {
      this.vel.y-=G*dt
    } else if (this.vaultTime>0) {
      carryVault(dt,this.vaultTime+dt,this.wallNormal,this.vel,this.exitPitch)
    } else if (this.anchors.length) this.swing(dt,input)
    else if (this.burstTime>0) {
      // Brief acceleration window. Steering is deliberately limited at launch.
      if (this.move) this.steer(dt,0.65,38)
      this.vel.y-=G*dt*.8*drive
    } else if (plunging && !special) this.dive(dt)
    else if(wantSwing&&!this.manualSwing&&!input.glide&&this.unanchored>0&&
      (this.flareTime>0&&this.flareTime<FLARE_DURATION||
       !this.flareTime&&this.vel.y< -12&&(this.recover||
        (this.diveGrace>0||this.vel.y< -24)&&recoveryZone(this.world,this.pos,this.vel,this.destination)))) {
      // A rooftop may arrive before any facade can carry the line.
      // Open the membranes here, so that even a late assisted catch has
      // a visible and load-dependent way to start turning the trajectory.
      if(!this.flareTime)this.emit('glide',this.vel.length()/45)
      this.flareTime+=dt
      this.gliding=true
      this.steer(dt,1.5,18)
      flareWing(this.vel,this.aim,dt,this.flare)
    } else if (!special && !this.finishingGrip && !this.reelCarry && !(this.wallLock>0 && this.jumpTime>0) &&
        (input.glide || !this.manualSwing && this.unanchored>.6 &&
          (this.vel.y<1 || this.recover&&this.mode==='glide'))) {
      // Once deployed for a missed catch, keep the panels open through
      // the lift from an approaching facade. Repeatedly crossing 1 m/s
      // must not fold both arms and play the opening cue on every crest.
      this.glide(dt,!!input.glide)
    } else {
      if (!this.move && wantSwing) this.steer(dt,1.6,16)
      this.air(dt)
    }
  }

  private jump(kick:boolean) {
    this.rollout=undefined
    this.jumpBuffer=this.coyote=this.landTime=this.trickTime=0
    this.grounded=false
    this.jumpTime=0.31
    this.autoJumpDelay=0.14
    this.wallPush=this.climbing
    if (this.climbing) {
      this.pointMiss=0
      this.leaveWall(14.7)
      this.lineSearch=0.35
      this.vel.y=Math.max(14.1,this.vel.y+4.5)
      this.pushVelocity.copy(this.vel)
    } else if (this.anchors.length) {
      if(this.drawAge&&this.anchors.some(a=>a.carried&&a.tension>.12))this.kickedFor=.68
      if(!this.drawAge&&this.lastGrip){
        // A late press still catches the tail of the previous release.
        // Never grant a second kick from re-firing an unseated web.
        this.vel.y+=clamp(Math.min(48-this.vel.y,Math.max(7,10.5-this.vel.y)),0,11.5)
        this.vel.addScaledVector(this.aim,3.2)
      }
      this.detach(.41)
      this.lastGrip=0
    } else {
      this.vel.y=11.8
      if (this.move || this.unanchored || !this.jumpDown) {
        const kickSpeed=Math.max(0,(this.jumpDown ? 8.4 : 14)-this.vel.dot(this.aim))
        this.vel.addScaledVector(this.aim,kickSpeed)
      }
    }
    this.emit(kick ? 'kick' : 'jump',kick ? 1 : 0.72)
  }

  private land(speed:number,input:MotionInput) {
    this.wallKick=undefined
    this.kickPress=0
    this.rollout=undefined
    this.planted=false
    this.nextTrick=undefined
    this.rebound=this.trickChain=this.chainLife=0
    this.impact=Math.max(0,speed)
    this.trickTime=this.jumpTime=this.burstTime=this.vaultTime=0
    this.nextTrick=undefined
    this.queueLife=0
    if (!this.charging) this.detach(0.11)
    this.climbing=false
    this.skid=undefined
    if (speed>3) {
      this.landSpan=LAND_TIME
      const n=this.wallNormal
      const along=this.vel.x*n.z-this.vel.z*n.x
      if(!this.onWater&&this.braced&&this.braceGap<.61&&Math.abs(along)>7.5){
        this.skid={normal:n.clone(),side:along>0?-1:1,gap:this.braceGap,contact:1,speed:Math.abs(along)}
        this.landSpan=clamp(Math.abs(along)/61+.145,.36,.65)
      }else if(!this.onWater&&!input.swing&&!input.glide&&!this.charging&&this.combatTime<=0&&
          this.jumpBuffer<=0&&this.evadeAge>=this.evadeSpan&&speed>=13){
        const h=planar(this.vel)
        const exit=(input.walk?1.82:10.5)*this.move*clamp(this.vel.dot(this.aim)/Math.max(1,h),0,1)
        const side=this.roll>.034?1:this.roll<-.034?-1:this.lastHand===1?-1:1
        this.rollout=findRoll(this.world,this.pos,this.vel,speed,exit,side)
        if(this.rollout)this.landSpan=this.rollout.duration
        else if(h<9){
          this.planted=h<5.2
          this.landSpan=clamp(.25+(speed-13)*.0107,.25,this.planted?.63:.32)
        }
      }
      this.landTime=this.landSpan
      this.emit(this.onWater ? 'splash' : 'land',speed/35)
    }
  }

  private dodge() {
    // A launch push or a combat lunge has its own cancel window.
    // Otherwise the suit banks through the air on its existing velocity.
    const air=!this.grounded&&!this.climbing&&this.combatTime<=0&&
      !(this.burstTime>0&&this.vel.lengthSq()<16)
    this.free()
    this.combatTime=0
    this.evadeCooldown=0.81
    this.evadeAge=0
    this.invulnerable=true
    this.jumpBuffer=this.faceTime=0
    this.evadeSpan=air?ROLL_TIME:EVADE_TIME
    if(air){
      const roll=this.bankedRoll
      roll.begin(this.world,this.pos,this.vel,this.look,this.aim,-this.dodgeSide)
      this.dodgeSide=this.evadeSide=roll.side
      this.airRollPitch=roll.pitch
      this.diving=this.gliding=false
      this.flareTime=0
      this.emit('evade')
      return
    }
    const speed=Math.max(18,planar(this.vel)*0.85)
    if (this.move) this.target.copy(this.aim)
    else {
      this.dodgeSide*=-1
      this.target.set(-this.look.z*this.dodgeSide,0,this.look.x*this.dodgeSide)
    }
    this.evadeSide=this.forward.x*this.target.z-this.forward.z*this.target.x<0?-1:1
    this.vel.set(this.target.x*speed,Math.max(this.vel.y*0.35,1.7),this.target.z*speed)
    this.grounded=false
    this.emit('evade')
  }

  private startWallKick(choice:TrickChoice) {
    if(this.kickPress<=0||this.jumpBuffer>0||this.wallLock>0||this.overhang||this.charging||
       this.burstTime>0||this.combatTime>0||this.evadeAge<this.evadeSpan||
       !this.climbing&&!(this.braced&&this.braceGap<.444))return false
    const pressure=this.climbing?this.wallBoost*clamp(1-this.wallAge*2.8,0,1):0
    const k=planWallKick(this.world,this.pos,this.wallNormal,this.vel,pressure,choice)
    if(!k)return false
    this.wallKick=k
    this.braced=this.clinging=this.grounded=false
    this.climbing=true
    this.faceTime=this.pointMiss=this.coyote=this.jumpBuffer=this.rebound=0
    return true
  }

  /** The runner keeps moving until the leg bears weight. Integrate the
   * outward push with substep averages instead of reversing velocity on
   * the frame T was pressed. The rotation starts when the toes are clear. */
  private extendKick(k:WallKick,dt:number) {
    const start=k.age
    k.age+=dt
    if(start<k.load&&k.age>=k.load){
      if(!supportsKick(this.world,k)){
        this.wallKick=undefined
        this.leaveWall(.45)
        return false
      }
      this.leaveWall(0)
      this.wallLock=.269
      this.startTrick(k.choice)
      this.trickTime+=k.load+k.drive-k.age
      this.emit('kick',clamp(k.exit.length()/34,.55,1))
    }
    if(start>=k.load+k.drive)return false
    this.vel.copy(k.incoming).lerp(k.exit,driveStep(k.age-k.load,dt,k.drive))
    return true
  }

  /** Beginner guidance uses the actual clearance test. Leave enough
   * room for a diagonal twist, even if the stick moves after the hint. */
  get trickRoom(){
    return !this.anchors.length&&!this.trickChain&&!this.lowCatch&&!this.diveGrace&&
      (!!this.kickResult||this.mode==='fall'&&this.age>.14&&this.age<1.45&&
        (!this.swingHeld||this.lineSearch>.4))&&this.clearForFlip(.826)
  }
  private clearForFlip(duration:number) {
    if(this.hurdle||this.springTime>.232||this.braced&&this.braceGap<.6)return false
    if(this.grounded||this.climbing||this.combatTime>0||this.charging||this.vaultTime>.07||
      this.evadeAge<this.evadeSpan||this.trickTime>0||this.burstTime>0)return false
    // A held trick must not cancel an imminent safety catch. Forecast the
    // tumbling body, not just the foot position on the current tile.
    const t=duration+.055
    const dst=this.destination.copy(this.pos).addScaledVector(this.vel,t)
    dst.y-=.5*G*t*t
    if(dst.y<this.world.floor(dst.x,dst.z)+.6)return false
    const obstacles=this.world.query((dst.x+this.pos.x)*.5,(dst.z+this.pos.z)*.5,.5*planar(this.vel)*t+.93)
    return !sweep(obstacles,this.pos,dst,.49,.04,1.84)
  }
  private flip(choice:TrickChoice) {
    if(!this.clearForFlip(choice.duration))return false
    if(this.springTime>0)this.forgetPoint()
    this.startTrick(choice)
    return true
  }

  private startTrick(choice:TrickChoice) {
    this.trickAxis=choice.axis
    this.trickForm=choice.form
    this.trickSpin=choice.spin
    this.trickName=choice.label
    this.trickChain++
    this.trickTime=this.trickDuration=choice.duration
    this.jumpBuffer=0
    this.detach(.12)
  }

  private beginCharge() {
    this.free()
    this.charging=true
    if (this.level>=2) {
      this.anchors.push(...pickAnchors(this.world,this.pos,this.look,planar(this.vel),0,null,true))
      for(const a of this.anchors) {
        a.tension=0
        a.windup=(this.braced?.226:.133)+(a.side<0?0:.032)
        a.flight=a.windup+castTime(a.length)
      }
    }
    this.split=this.anchors.length===2
    this.emit('charge',this.split ? 1 : 0.5)
  }

  private windUp(dt:number) {
    this.charge=Math.min(1,this.charge+dt/0.84)
    const supported=this.braced&&this.braceGap<.51
    // Each cartridge fires separately. Don't grant a load path, play a
    // second shot or arrest a fall if the player let go before contact.
    let support=0
    for (const line of this.anchors) {
      const windup=line.windup??0
      if(line.age<windup&&line.age+dt>=windup)
        this.onEvent?.({type:'split',side:line.side,strength:clamp(line.length/105,0,1)})
      line.age+=dt
      const engaged=clamp((line.age-(line.flight??0))/.108,0,1)
      line.tension=engaged*(.34+.66*this.charge)
      support+=.5*engaged
      line.length=Math.hypot(line.point.x-this.pos.x,line.point.y-this.pos.y-CHEST,line.point.z-this.pos.z)
    }
    this.vel.multiplyScalar(Math.exp(-(supported?15.5:1.45+1.85*support)*dt))
    if(!supported)this.vel.y-=G*dt*(.58-.4*support)
  }

  private launch() {
    const power=this.charge
    const single=this.level>=3?87:74
    const taut=this.split?Math.min(...this.anchors.map(a=>a.tension))/(.34+.66*power):0
    const ceiling=single+(105-single)*taut
    const speed=Math.max(this.vel.length(),34+(ceiling-34)*power)
    const pitch=clamp(this.pitch+0.18,this.grounded ? 0.35 : 0.09,0.88)
    const horizontal=speed*Math.sqrt(1-pitch*pitch)
    const exit=this.target.set(this.look.x*horizontal,Math.max(8,pitch*speed),this.look.z*horizontal)
    const planted=this.grounded
    this.boostCooldown=this.level>=3 ? 2.9 : 4.2
    this.grounded=this.charging=this.split=false
    this.charge=this.coyote=0
    this.anchors.length=0
    this.burstTime=BURST_TIME
    // Drive up the wall if the camera is still pointed into the glass.
    // Preserve the sideways aim. Looking out from the wall still gives
    // the normal free-air launch in the chosen direction.
    const n=this.wallNormal,into=-exit.dot(n)
    if(this.braced&&this.braceGap<.61&&into>0){
      exit.addScaledVector(n,into)
      exit.y=Math.hypot(exit.y,into)
      this.destination.copy(this.pos).addScaledVector(n,-.8)
      const grip=raycast(this.world,this.pos,this.destination)
      if(grip&&grip.normal.y===0){
        this.climbing=true
        this.wallAge=this.wallProbe=0
        this.wallBoost=exit.y
        this.wallBase=baseOf(grip.building)
        this.wallTop=roofAt(grip.building,grip.point.x,grip.point.z,.01)
      }
    }
    const room=planted?0:this.pos.y-surfaceHeight(this.world,this.pos.x,this.pos.z,this.pos.y+.01,RADIUS)
    this.launchPulse.begin(this.vel,exit,planted,this.braced&&this.braceGap<.61,taut,room)
    this.emit('burst',speed/90)
  }

  private endSwitch(success:boolean){
    const removed=this.anchors.splice(success?0:1,1)[0]
    const kept=this.anchors[0]
    if(success){
      this.lastHand=kept.side
      this.lastBuilding=kept.buildingId
      this.winchRate=this.inversionLoad=this.pickupTime=this.correction=0
      // If a corner caught the departing line early, the second tip
      // may still be in the air. Only confirm when it carries weight.
      this.waitingSwitch=kept
      this.switchMiss=0
    }else this.switchMiss=.86
    if(removed.age>=(removed.windup??0))
      this.onEvent?.({type:'release',side:removed.side,strength:clamp(this.vel.length()/45,0,1)})
  }

  private seekLine(dt:number,launch:boolean) {
    this.lineExit=2
    if (this.anchors.length) {
      // A web switch borrows the free hand without losing the current
      // swing or overruling an intentional kick, flip or release.
      if(this.anchors.length===2)return
      const line=this.anchors[0], a=line.point
      const retry=this.cornerWait>0&&this.cornerWait<=dt
      this.cornerWait=Math.max(0,this.cornerWait-dt)
      if((this.queuedSwitch>0||retry)&&line.age>=(line.flight??0)&&!this.invertReel){
        this.queuedSwitch=0
        const target=transferTarget(this.world,this.pos,this.vel,this.forward,this.aim,line,retry)
        if(target){
          this.anchors.push(target)
          return
        }
        // A turning rider can clear a corner before the palm could
        // have opened. Buffer one tap on this rope and recheck once.
        // A missing facade or a straight approach fails immediately.
        const turning=Math.abs(this.aim.z*this.forward.x-this.aim.x*this.forward.z)>.12
        if(target===null&&!retry&&(line.bends?.length||turning))this.cornerWait=TRANSFER_REACH
        else {
          this.blockedSwitch=target===null
          this.switchMiss=.86
        }
      }
      const dx=a.x-this.pos.x, dz=a.z-this.pos.z, rise=a.y-this.pos.y-CHEST
      const along=(this.vel.x*dx+this.vel.z*dz)/Math.max(1,planar(this.vel))
      if(this.manualSwing||line.age<.23)return
      const v=this.vel
      // Preserve the pendulum's climb. For a committed drop, take the
      // release angle much farther round the circle and release at the
      // tangent, or when forward travel has almost run out.
      const full=this.longArc
      const passed=-along
      const crest=Math.atan2(passed,Math.max(.01,rise))
      const normal=clamp(Math.atan2(clamp(.43*rise,10,34),Math.max(.1,rise)),.28,.78)
      const exit=normal+(1.19-normal)*full
      const going=v.x*this.look.x+v.z*this.look.z
      // Project the closing tangent onto the same release plane used by
      // the controller. The free arm can unstack and counterbalance before
      // we leave the line. This estimate never unhooks the web itself.
      const deadline=3.5+full*4.7-line.age
      if(!this.glideDown&&!this.feed&&!line.bends?.length){
        const h=planar(v),c=Math.cos(exit),s=Math.sin(exit)
        const rate=c*h+s*v.y
        const meet=v.y>1&&rate>2?Math.max((s*rise-c*passed)/rate,(7-passed)/Math.max(1,h)):2
        const top=v.y>1?(rise-1.35)/v.y:2
        this.lineExit=clamp(Math.min(deadline,meet,top),0,2)
      }
      const apex=passed>5&&v.y>0&&going<5&&line.tension>.15
      const over=crest>exit && v.y>1 && passed>7
      const low=rise<1.35&&v.y>=0
      const stall=passed>Math.max(17,rise*.75)&&v.y<=1
      // A shallow side hook can swing the travel vector round a corner.
      // Use the direction the player is asking for, even if the web has
      // already turned the body so far that the hook still appears ahead.
      // Drop the cable on a useful tangent, keeping the entire velocity.
      const f=this.aim
      const lead=dx*f.x+dz*f.z
      const side=dz*f.x-dx*f.z
      const drift=v.z*f.x-v.x*f.z
      const pullAcross=!line.bends?.length&&rise<34&&lead<Math.min(3,.09*Math.abs(side))&&
        Math.abs(side)>Math.max(7,1.08*rise)&&
        side*drift>0&&Math.abs(drift)>(.205+.23*full)*Math.max(12,v.dot(f))&&
        line.tension>.16&&v.y>1.45&&line.age>.44
      // The usual early exit can cut off a requested inversion just
      // as the hands first feel the weight. Give the hips time to rise
      // on a clear, loaded arc. A kick, release or impending obstruction
      // always wins. Do not extend a stall or lead the player backwards.
      const turning=over&&this.invertReel&&this.glideDown&&this.inversionLoad<.685&&
        this.pickupTime<1.25&&line.tension>.16&&crest<INVERT_EXIT&&going>9&&
        (this.move<=.35||this.aim.dot(this.look)>=.75)&&
        !line.bends?.length&&this.inversionRoom(line,this.inversionLoad)
      if (over&&!turning||apex||low||stall||pullAcross||deadline<0) {
        const riseTime=Math.max(0,v.y/G)
        const clearance=this.pos.y-this.world.floor(this.pos.x,this.pos.z)
        this.detach(clamp(.25+riseTime*clamp(clearance/23,0,1.23),.25,2.15+full*2.6))
      }
      return
    }
    if (this.lineSearch>0) return
    const {candidate,deep}=this.aimLine()
    if (candidate) {
      if(this.springTime>0)this.forgetPoint()
      // An unexpected catch needs time for the wrist to turn out of a
      // headfirst dive. Prepared catches are already aiming at the facade.
      let reach=0
      if(this.nextGrip?.side===candidate.side){
        // Steering or an obstruction can put a different facade on the
        // same side. Allow the wrist to turn before the strand leaves.
        this.chest.copy(this.pos).y+=CHEST
        const prepared=this.previewPos.subVectors(this.nextGrip.point,this.chest).normalize()
        const actual=this.previewVel.subVectors(candidate.point,this.chest).normalize()
        // The camera may have turned almost all the way around while
        // the torso is still facing down the original street.
        const lateral=actual.z*this.forward.x-actual.x*this.forward.z
        if(lateral*candidate.side>-.41&&prepared.dot(actual)>Math.cos(.21))reach=this.reachLead
      }
      candidate.windup=castWindup(this.mode,this.vel.y,reach,candidate.side)
      candidate.flight=castTime(candidate.length)+(candidate.windup??0)
      candidate.tension=0
      this.longArc=deep ? 1 : 0
      if(deep){
        candidate.opening=this.recover?'recovery':'dive'
        const brake=brakeDemand(this.world,this.pos,this.vel,candidate.flight)
        if(brake>.03){
          candidate.airBrake=brake
          if(!this.flareTime)this.emit('glide',brake)
        }
      }
      this.correction=candidate.opening==='recovery'?openBearing(this.world,this.pos,this.vel,this.aim):0
      this.castAim.copy(this.aim)
      this.diveGrace=0
      this.anchors.push(candidate)
      this.switchWindow=this.switchMiss=0
      this.lastHand=candidate.side
      this.lastBuilding=candidate.buildingId
      this.unanchored=0
      this.winchRate=0
      if(!candidate.windup)this.emit('attach',candidate.length/105)
    } else {
      // No false sky hooks above the skyline. Launch out from the ledge,
      // then bank into a controlled descent until real facades are in reach.
      if (launch && this.pos.y-this.world.floor(this.pos.x,this.pos.z)>28) {
        this.vel.y=Math.min(this.vel.y,6.7)
        this.vel.addScaledVector(this.aim,Math.max(0,21-this.vel.dot(this.aim)))
      }
      this.unanchored+=Math.max(dt,.12)
      this.lineSearch=0.12
    }
  }

  private detach(delay:number) {
    this.drawAge=0
    this.inversionWait=this.inversionLoad=0
    this.invertReel=false
    if (!this.anchors.length) return
    this.lastGrip=this.anchors.some(a=>a.carried&&a.tension>.12)&&!this.grounded?.078:0
    this.waitingSwitch=undefined
    this.switchWindow=this.queuedSwitch=this.cornerWait=0
    const fired=this.anchors.some(a=>a.age>=(a.windup??0))
    // Keep the recoil and tangent through an assisted release. Both
    // held buttons were asking for a reel. Only a new glide request or
    // releasing swing should unfurl the wings straight away.
    if(this.swingDown&&this.glideDown&&this.winchRate>1.2)
      this.reelCarry=clamp(.4+.042*this.vel.y,.38,.96)
    this.secondPress=0
    this.anchors.length=0
    this.winchRate=0
    this.lineSearch=delay
    this.lineExit=2
    this.unanchored=0
    if(fired)this.emit('release',this.vel.length()/45)
  }

  /**
   * Predict first contact along the player's own route, including a lower
   * roof rising into the arc or a corner in front of a more distant hook.
   * A powered web or a deployed wing can flare before impact. Rotate the
   * velocity vector, conserving speed and travel parallel to the facade.
   */
  private approachWall(dt:number) {
    const v=this.vel,h=planar(v)
    if(h<7)return 0
    const horizon=Math.min(1.32,67/h)
    const p=this.pos, end=this.destination.copy(p).addScaledVector(v,horizon)
    end.y-=.5*G*horizon*horizon
    const near=this.world.query((p.x+end.x)*.5,(p.z+end.z)*.5,.5*h*horizon+RADIUS+.1)
    const hit=sweep(near,p,end,RADIUS+.045,0,HEIGHT)
    if(!hit || hit.normal.y<0)return 0
    let into:number,nx:number,nz:number,arc:number,force:number
    if(hit.normal.y>0) {
      if(v.y>=-1)return 0
      into=h;nx=-v.x/h;nz=-v.z/h
      const speed=Math.hypot(h,v.y)
      // Level with a flat roof before reaching it. A circular flare
      // consumes R * (1 - cos(pitch)) of available vertical clearance.
      const drop=Math.max(.1,p.y-hit.point.y-.8)
      arc=-Math.atan2(v.y,h)
      force=speed*(speed-h)/drop
    } else {
      const n=hit.normal
      into=-v.dot(n)
      if(into<3.5)return 0
      nx=n.x;nz=n.z
      const distance=hit.t*horizon*into
      const speed=Math.hypot(into,v.y)
      const pitch=Math.atan2(v.y,into)
      const lip=roofAt(hit.building,hit.point.x,hit.point.z,RADIUS+.05)
      const rise=lip+1.3-p.y
      // The final tangent must clear the roof or meet the wall pointing
      // vertically. The chord's inclination bisects that change of angle.
      arc=Math.min(Math.PI*.5-pitch,Math.max(-pitch,2*(Math.atan2(rise,distance)-pitch)))
      if(arc<=0)return 0
      force=speed*speed*(Math.sin(pitch+arc)-Math.sin(pitch))/(distance+.08)
    }
    const speed=Math.hypot(into,v.y)
    const strength=clamp((force-9)*.052,0,1)
    if(strength<=0)return 0
    const angle=Math.min(arc,Math.min(108,(force*1.13+G)*strength)/speed*dt)
    const c=Math.cos(angle),s=Math.sin(angle)
    const newInto=into*c-v.y*s
    v.y=v.y*c+into*s
    v.x+=nx*(into-newInto)
    v.z+=nz*(into-newInto)
    return angle*speed/dt
  }

  /** Only an already aimed catch has time to ease in. Reserve the turn
   * from the incoming velocity, half the ramp and one physics step.
   * Check both the rider's path and the web at the projected low point. */
  private canEaseCatch(line:MotionAnchor){
    if(line.windup||line.length<=24||line.bends?.length||this.anchors.length!==1)return false
    const p=this.pos,v=this.vel,h=planar(v),speed=v.length()
    if(v.dot(this.aim)<=Math.max(2,.94*h))return false
    const reserve=7+.025*Math.max(0,-v.y)+speed*(speed-h)/68
    if(p.y-surfaceHeight(this.world,p.x,p.z,Infinity,1.25)<=reserve)return false
    const lead=(line.point.x-p.x)*this.aim.x+(line.point.z-p.z)*this.aim.z
    const reach=Math.max(1.9*speed,lead+line.length)
    const end=this.destination.copy(p).addScaledVector(this.aim,reach)
    if(p.y-this.world.floor(end.x,end.z)<=reserve)return false
    const near=this.world.query((p.x+end.x)*.5,(p.z+end.z)*.5,.5*reach+1.6)
    const drop=Math.max(reserve,p.y+CHEST+line.length-line.point.y+4)
    if(sweep(near,p,end,1.5,drop,HEIGHT))return false
    end.copy(p).addScaledVector(this.aim,lead)
    end.y=Math.max(this.world.floor(end.x,end.z)+4,line.point.y-line.length)
    return clearShot(this.world,end,line)
  }

  private swing(dt:number,input:MotionInput) {
    const speed=planar(this.vel)
    const manual=this.manualSwing
    const eased=this.longArc>0?Math.max(0,1-this.vel.length()/51)*.48:1
    const pump=manual?0:eased*Math.max(0,1-speed/45)*(this.move ? 13.5 : 10.8)
    if(this.correction&&(manual||Math.abs(input.horizontal??0)>.055||this.feed||
        this.castAim.dot(this.aim)<.996||this.vel.y>13||this.anchors[0].age>1.56))this.correction=0
    if(!manual)this.steer(dt,this.move ? 2.5 : 1.25,this.move ? 38 : 32,this.correction)
    else if(this.move&&!this.feed)this.steer(dt,.92,11)
    this.vel.addScaledVector(this.aim,pump*dt)
    this.vel.y-=G*dt
    this.vel.multiplyScalar(Math.exp(-0.00135*this.vel.length()*dt))
    const line=this.anchors[0]
    if(line.airBrake&&!manual){
      const sample=line.age+.5*dt,flight=line.flight??0
      airBrake(this.vel,this.aim,dt,line.airBrake*brakePressure(sample,flight),flight-sample)
    }
    // No cable can exert a force until its tip reaches the facade. Let the
    // spool pay out freely during flight, with no stored extension to snap.
    if(line.age<(line.flight??0)){
      this.chest.copy(this.pos).addScaledVector(this.vel,dt).y+=CHEST
      line.length=Math.max(4.5,this.chest.distanceTo(line.point))
      const timing=line.windup??0
      if(line.age<timing&&line.age+dt>=timing)this.emit('attach',line.length/105)
      line.age+=dt
      return
    }
    // Keep the full integration step for gravity and the spring. Ease only
    // the available impulse, so the clutch can slip as the load builds.
    const contact=line.age-(line.flight??0)
    let pressure=1
    if(!manual&&line.opening==='recovery'&&contact<CATCH_TIME){
      line.easeCatch??=!this.drawAge&&!input.glide&&!input.switchWeb&&this.canEaseCatch(line)
      if(line.easeCatch)pressure=driveStep(contact,dt,CATCH_TIME)
    }
    let pull=manual?0:this.approachWall(dt)
    const floor=this.world.floor(this.pos.x,this.pos.z)
    if(this.feed&&!manual&&line.length>14)this.longArc=approach(this.longArc,1,dt*2.6)
    // A long payout alone does not need a dive flare. A safety catch
    // must keep opening over the roof even if the rider releases dive
    // and lets the line out on the same web.
    if(!manual&&line.opening&&(!this.feed||line.opening==='recovery')&&this.vel.y<-.5) {
      const advance=(line.point.x-this.pos.x)*this.aim.x+(line.point.z-this.pos.z)*this.aim.z
      // On a very late catch the next roof can enter the forecast as
      // the street flare is already peaking. Both turns draw on the same
      // support. Give the obstruction first claim on the acceleration.
      const reserve=line.airBrake?Math.min(pressure,Math.max(0,114-pull)/102):pressure
      const turn=reserve*openArc(this.vel,this.aim,dt*reserve,this.pos.y-floor,advance)
      pull=line.airBrake?pull+turn:Math.max(pull,turn)
    }
    let want=input.glide?11:0
    if(this.feed){
      const rest=line.length-(line.stretch??0)
      const room=safeLength(line.point.y,floor)-rest
      let payout=clamp(room*3.8,0,8.5)
      if(!manual){
        // Let the rider draw out the web instead of piling up slack on
        // the approach. Ease out existing stretch, then slow with travel
        // so a full payout still carries a slower swing up the far side.
        const radius=this.chest.copy(this.pos).sub(line.point)
        radius.y+=CHEST
        const length=Math.max(.1,radius.length())
        const outward=radius.dot(this.vel)/length
        payout=Math.min(payout,.2*speed,Math.max(0,outward+3.8*(length-rest)))
      }
      want=-payout
    }
    let pickup=false
    let clutch=0
    if(this.invertReel&&want>0&&this.pickupTime<1.29){
      // On an approach the body may close on the hook faster than the
      // normal motor. Match that radial motion before the inverted draw.
      // Wind a little past taut, then ease back to the ordinary rate.
      const toHook=this.chest.copy(line.point).sub(this.pos)
      toHook.y-=CHEST
      const closing=toHook.dot(this.vel)/Math.max(.1,toHook.length())
      // Set the limit once. Following the new closing speed indefinitely
      // would turn the motor's own acceleration into a request for more.
      if(!this.pickupTime)this.pickupLimit=clamp(.78*(closing-want),0,11)
      const w=clamp((.92-this.pickupTime)/.46,0,1)
      const extra=clamp(closing+1.05-want,0,this.pickupLimit)
      want+=w*w*(3-2*w)*extra
      pickup=closing>this.winchRate+1.4&&extra>0
      this.pickupTime+=dt
      clutch=clamp((this.pickupTime-.093)/.17,0,1)*clamp((1.29-this.pickupTime)/.35,0,1)
    }
    const reversing=want*this.winchRate<0
    if(this.drawAge>0){
      // Space winds in the final span while the hand is still seated.
      // Accelerate the spool first, extend the legs on the back half,
      // and let the same elastic and clutch limits govern the release.
      const t=this.webDraw,press=t*t*(3-2*t)
      const radius=this.chest.copy(line.point).sub(this.pos)
      radius.y-=CHEST
      const closing=radius.dot(this.vel)/Math.max(.1,radius.length())
      const target=clamp(11.5+.82*Math.max(0,closing),11.5,28)
      this.winchRate=this.drawStart+(target-this.drawStart)*Math.sin(1.8*press)
      clutch=press
      if(!manual&&line.carried)this.vel.addScaledVector(this.aim,dt*(24+18*this.driveEffort)*Math.sin(Math.PI*t)**2)
    }else this.winchRate=approach(this.winchRate,want,dt*(reversing||pickup?85:48))
    // Shorten the radius into the trough to trade body work for speed.
    const downward=(line.point.y-this.pos.y-CHEST)/Math.max(1,line.length)
    const tuck=this.move && !this.feed ? clamp((downward-.79)*5,0,1)*line.tension*1.8 : 0
    const second=this.anchors[1]
    const share=second?transferLoad(second,dt):0
    if(second&&!manual&&!this.feed&&!input.glide&&!this.drawAge)
      pressure*=transferGrip(line,second,this.pos,this.vel)
    constrain(line,this.pos,this.vel,dt,floor,(manual||this.feed?0:.7)+tuck+this.winchRate,pull,!manual,clutch,(1-share)*pressure)
    if(this.invertReel&&this.winchRate>4&&line.tension>.18)this.inversionLoad+=dt
    if(second){
      if(second.age<(second.flight??0)){
        this.chest.copy(this.pos).addScaledVector(this.vel,dt).y+=CHEST
        second.length=Math.max(4.5,this.chest.distanceTo(second.point))
        const valve=second.windup??0
        if(second.age<valve&&second.age+dt>=valve)
          this.onEvent?.({type:'attach',side:second.side,strength:clamp(second.length/105,0,1)})
        second.age+=dt
      }else drawSecond(second,this.pos,this.vel,dt,floor,pull,!manual,share)
    }
  }

  /** Limit both the steering angle and the lateral acceleration. */
  private steer(dt:number,yawRate:number,lateral:number,bias=0) {
    const speed=planar(this.vel)
    if (speed<0.5) return
    const max=dt*Math.min(yawRate,lateral/speed)
    const delta=(turnAngle(this.vel,this.aim)+bias)*(1-Math.exp(-3.9*dt))
    turn(this.vel,clamp(delta,-max,max))
  }

  private air(dt:number) {
    this.vel.y-=G*dt
    // Until the camera follows a wall push, forward can still point
    // directly into the facade. Preserve the planned tumble in that case.
    if (this.move&&(!this.wallKick||this.aim.dot(this.wallKick.normal)>-.29)) {
      this.steer(dt,2.7,14)
      const forward=planar(this.vel)
      const drive=this.trickTime>0||this.springTime>0&&this.nextTrick?rotationalDrive(forward,this.vel.y):1
      this.vel.addScaledVector(this.aim,Math.max(0,1-forward/19)*9*dt*this.move*drive)
    }
    this.vel.multiplyScalar(Math.exp(-0.00185*this.vel.length()*dt))
  }

  private dive(dt:number) {
    this.diving=true
    this.steer(dt,1.8,19)
    // Tuck: rotate the existing velocity toward a steep nose-down path
    // before applying drag. Keep the original low-speed assisted push-off,
    // tapering to ordinary gravity once the dive is established.
    const horizontal=planar(this.vel),speed=this.vel.length()
    if(horizontal>.05 && speed>8) {
      const angle=Math.atan2(this.vel.y,horizontal)
      const turn=approach(angle,-1.17+.26*this.pitch,Math.min(.77,21/speed)*dt)
      const scale=speed*Math.cos(turn)/horizontal
      this.vel.x*=scale
      this.vel.z*=scale
      this.vel.y=speed*Math.sin(turn)
    }
    const push=clamp((36-speed)/17,0,1)
    this.vel.addScaledVector(this.aim,4.7*push*dt)
    this.vel.y-=(G+7.8*push)*dt
    this.vel.multiplyScalar(Math.exp(-.00115*this.vel.length()*dt))
  }

  private glide(dt:number,manual:boolean) {
    this.gliding=true
    if (this.mode!=='glide') this.emit('glide',this.vel.length()/45)
    const speed=planar(this.vel)
    this.steer(dt,1.86,30)
    // The span of a rooftop can be much wider than the distance needed
    // to skim it. Hold clearance above that surface until the edge, even
    // when the road is another hundred metres below the flight path.
    const clearance=this.pos.y-(!manual&&this.recover
      ?surfaceHeight(this.world,this.pos.x,this.pos.z,this.pos.y+.04,RADIUS)
      :this.world.floor(this.pos.x,this.pos.z))
    if(manual) {
      if(this.mode!=='glide')this.thermalProbe=this.lift=0
      if((this.thermalProbe-=dt)<=0) {
        this.targetLift=this.solarLift>0?thermal(this.world,this.pos):0
        this.thermalProbe=.1
      }
      this.lift=damp(this.lift,this.targetLift*this.solarLift,6.3,dt)
      flyWing(this.vel,this.aim,dt,clamp(this.pitch+.14,-.9,.95),this.roll,this.lift,clearance,this.level>=3)
      return
    }
    // Hold-to-traverse still provides assisted travel when no hook exists.
    const top=this.level>=3 ? 64 : 49
    if (speed<top) this.vel.addScaledVector(this.aim,(13+Math.max(0,-this.vel.y)*0.28)*dt)
    else {
      const drag=Math.max(top,speed-3.7*dt)/speed
      this.vel.x*=drag
      this.vel.z*=drag
    }
    const sink=Math.max(2.6,speed*0.085)
    let vertical=Math.min(-sink,-clamp((clearance-8)*0.19,0,27))
    if(this.recover&&clearance>5&&clearance<=31){
      // Follow the next drop once its edge is in reach. Retain enough
      // height to level out again at 16 m/s² if steering changes or a
      // second terrace appears beyond the edge of the first one.
      const {x,y,z}=this.pos
      if(y-surfaceHeight(this.world,x+.4*this.vel.x,z+.4*this.vel.z,Infinity,.5)>31){
        const room=y-this.world.floor(x,z)
        const limit=Math.sqrt(2*16*(clearance-3.2))
        vertical=Math.max(-limit,Math.min(-sink,-clamp((room-8)*.19,0,27)))
      }
    }
    if (clearance<5) vertical=Math.max(vertical,(3.2-clearance)*2.6)
    this.vel.y=approach(this.vel.y,vertical,dt*(this.vel.y<vertical ? 22 : 12))
    this.approachWall(dt)
  }

  private enterWall(hit:Hit,into:number,input:MotionInput) {
    // Arming the automatic catch must not turn a descending wall slide
    // into an ascent, or cancel a web while it is travelling to its hook.
    if (this.wallLock>0 || this.charging || this.combatTime>0 ||
      this.evadeAge<this.evadeSpan || input.dive&&!this.caughtRise) return
    // Pulling back aims the web forward. That aim cannot request a
    // climb or discard a flying strand when the body brushes the wall.
    if(this.feed&&this.burstTime<=0&&!this.kickPress&&this.jumpBuffer<=0)return
    const intent=-this.aim.dot(hit.normal)
    // Sliding a shoulder along the glass on the way out of a dive
    // leaves the web in charge. A blocked path or a kick can take over.
    if(this.anchors.length&&input.dive&&into<.54*planar(this.vel)&&!this.kickPress)return
    const wants=!!(this.move || input.swing || input.glide || this.burstTime>0)
    if ((!wants || intent<0.14 && into<8)&&!this.kickPress) return
    if (!this.climbing) {
      this.detach(0.13)
      this.emit('wallrun',into/35)
      // A glancing contact should slide, not bounce. Shoe traction is
      // integrated in wallRun even when the initial contact is descending.
      this.wallBoost=clamp(Math.hypot(into,Math.max(0,this.vel.y)),10,48)
      this.wallAge=0
      if(this.springTime>0)this.forgetPoint()
      this.vaultTime=this.trickTime=this.burstTime=0
      this.trickChain=this.chainLife=0
      this.wallKick=undefined
      if(!this.kickPress)this.nextTrick=undefined
      this.gliding=false
    }
    this.climbing=true
    this.wallBase=baseOf(hit.building)
    this.wallTop=roofAt(hit.building,hit.point.x,hit.point.z,RADIUS+0.001)
    this.wallNormal.copy(hit.normal)
    this.wallProbe=0.04
    this.grounded=false
  }

  private leaveWall(push:number) {
    this.climbing=false
    this.wallLock=push>0 ? 0.23 : 0
    this.overhang=null
    this.vel.addScaledVector(this.wallNormal,push)
  }

  private wallRun(dt:number,input:MotionInput):boolean {
    if(this.burstTime>0&&this.launchPulse.active)return true
    const grip=!!input.glide && !input.swing && this.burstTime<=0
    if (this.pos.y>=this.wallTop-0.001) {
      this.palmVault=grip&&this.vel.y<7.25
      this.finishingGrip=grip
      this.burstTime=0
      this.vaultTime=VAULT_TIME
      if(this.palmVault){
        // Both hands push on the rim. Fold the trailing foot just high
        // enough to clear the coping, then step onto the measured roof.
        this.rimStart.copy(this.pos)
        this.leaveWall(0)
        this.exitPitch=0
        this.vel.copy(this.wallNormal).multiplyScalar(-1.29/VAULT_TIME)
        this.vel.y=G*VAULT_TIME*.5
      }else{
        this.leaveWall(0)
        this.vel.y=Math.max(6.2,this.vel.y)
        this.exitPitch=vaultExit(this.world,this.pos,this.vel,this.wallNormal)
        carryVault(dt,this.vaultTime,this.wallNormal,this.vel,this.exitPitch)
        this.vaultTime-=dt
      }
      this.emit('vault',this.vel.y/19)
      return true
    }
    const n=this.wallNormal
    if (this.burstTime<=0&&(!(this.move || input.swing || input.glide) || this.feed ||
        (!grip && this.aim.dot(n)>0.35) || input.dive&&!this.recover)) {
      this.leaveWall(3.2)
      return false
    }
    if (this.overhang) {
      // Clear projecting trim before continuing the upward run. Without this
      // step a wider upper story can pin a climber against the underside.
      this.overhangTime+=dt
      if (this.overhangTime>0.75) {
        this.leaveWall(9)
        return false
      }
      if (roofAt(this.overhang,this.pos.x,this.pos.z,RADIUS+0.006)>this.pos.y) {
        this.vel.copy(n).multiplyScalar(6.5)
        return true
      }
      this.vel.set(0,grip?3.2:15,0)
      this.wallBase=baseOf(this.overhang)
      this.wallTop=this.overhang.height
      this.overhang=null
      this.wallProbe=0.042
    }
    // Re-evaluate the actual facade while moving sideways past windows, corners
    // and setbacks. Never continue climbing empty space beyond the building.
    this.wallProbe-=dt
    if (this.wallProbe<=0) {
      // A cornice meets the hands before it reaches the feet. Follow the
      // new face only where it overlaps this body's vertical reach. A
      // ray at the boots alone can hit the recessed story or miss both.
      this.chest.copy(this.pos)
      if(this.wallBase>=this.pos.y&&this.wallBase<this.pos.y+WALL_REACH+.001)
        this.chest.y=Math.min(this.wallTop-.0001,this.wallBase+.0001)
      this.destination.copy(this.chest).addScaledVector(n,-0.67)
      const contact=raycast(this.world,this.chest,this.destination)
      if (!contact || contact.normal.y!==0) {
        this.leaveWall(0.7)
        return false
      }
      this.wallBase=baseOf(contact.building)
      this.wallTop=roofAt(contact.building,contact.point.x,contact.point.z,0.001)
      n.copy(contact.normal)
      this.wallProbe=0.041
    }
    const lateral=this.aim.z*n.x-this.aim.x*n.z
    const tangent=this.vel.z*n.x-this.vel.x*n.z
    if(grip){
      // Hands and feet support the body against the plane. The approach
      // rates absorb the wall run progressively before a stationary hold.
      const across=approach(tangent,lateral*this.move*3.4,dt*42)
      this.vel.x=-across*n.z
      this.vel.z=across*n.x
      const climb=-this.aim.dot(n)*this.move
      this.vel.y=approach(this.vel.y,climb*(climb<0?3.75:3.2),dt*62)
      if(this.vel.y>0&&this.vel.y<7.25)this.vel.y=Math.min(this.vel.y,(this.wallTop-this.pos.y)/dt)
      if(this.vel.y<0 && this.pos.y+this.vel.y*dt<=this.world.floor(this.pos.x,this.pos.z)+.001){
        this.leaveWall(.4)
        this.autoJumpDelay=.3
      }
      return true
    }
    this.wallAge+=dt
    const along=approach(tangent,lateral*19,dt*30)
    this.vel.x=-along*n.z
    this.vel.z=along*n.x
    const up=Math.max(19-11*Math.abs(lateral),this.wallBoost*clamp(1.6-3*this.wallAge,0,1))
    const stop=this.vel.y<0 ? 95 : this.wallAge<.42 ? 69 : 16
    this.vel.y=approach(this.vel.y,up,dt*(this.vel.y>up ? G : stop))
    if(this.vel.y<0&&this.pos.y+this.vel.y*dt<=this.world.floor(this.pos.x,this.pos.z)+.001){
      this.vel.y=0
    }
    return true
  }

  private collide(dt:number,input:MotionInput) {
    const p=this.pos, v=this.vel
    this.impactWall=false
    this.street.begin(this.world,p,dt)
    const distance=planar(v)*dt
    const nearby=this.world.query(p.x,p.z,RADIUS+distance+0.025)
    const wasGrounded=this.grounded
    const clearance=this.climbing?WALL_REACH:HEIGHT
    this.grounded=false
    // A tile may become available while the player is already inside its
    // footprint. Recover at its roof, rather than trapping them in a solid.
    for (const b of nearby) {
      if (p.y>=b.height-0.001 || p.y+clearance<=baseOf(b)+0.001) continue
      const roof=roofAt(b,p.x,p.z)
      if (p.y<roof-0.001) {
        p.y=roof
        v.y=Math.max(0,v.y)
      }
    }
    let remaining=dt
    for (let pass=0;pass<5 && remaining>1e-7;pass++) {
      this.destination.copy(p).addScaledVector(v,remaining)
      const hit=sweep(nearby,p,this.destination,RADIUS,0,clearance)
      if (!hit) {
        p.copy(this.destination)
        break
      }
      const n=hit.normal
      p.copy(hit.point)
      remaining*=1-hit.t
      if (n.y===0) {
        // Survey patches are often separated by tiny curbs and seams.
        if (wasGrounded || this.grounded) {
          const top=roofAt(hit.building,p.x,p.z,RADIUS+0.001)
          if (top>p.y && top-p.y<0.43) {
            p.y=top
            v.y=0
            this.grounded=true
            continue
          }
        }
        this.impactWall=true
        this.braceNormal.copy(n)
        const normalSpeed=Math.max(0,-v.dot(n))
        const into=this.stroke.impact(hit,normalSpeed)
        // A last-moment shin catch on a roof edge is not a step on a
        // visible facade. Never resurrect an earlier airborne tap once
        // the player has dropped below the coping.
        if(this.kickPress>0&&!input.trick&&
           roofAt(hit.building,p.x,p.z,RADIUS+.001)<p.y+HEIGHT)this.kickPress=0
        if(into>6&&!this.kickPress){
          this.nextTrick=undefined
          this.queueLife=0
        }
        v.addScaledVector(n,normalSpeed)
        p.addScaledVector(n,0.0001)
        this.enterWall(hit,into,input)
      } else if (n.y>0) {
        // Advance along the tangent of a measured slope for the fraction of
        // the frame still left. The support check below removes vertical drift.
        const slope=-(v.x*n.x+v.z*n.z)/n.y
        v.y=clamp(slope,-35,35)
        if (v.y!==slope) {
          // Preserve the tangency on very steep skylights. Otherwise the
          // same zero-time crossing would repeat for every remaining pass.
          v.x*=v.y/slope
          v.z*=v.y/slope
        }
        this.grounded=true
      } else {
        p.y=baseOf(hit.building)-clearance-0.0001
        v.y=Math.min(0,v.y)
        if (this.climbing && this.overhang!==hit.building) {
          this.overhang=hit.building
          this.overhangTime=0
        }
      }
    }
    const floor=this.world.floor(p.x,p.z)
    const follow=(wasGrounded || this.grounded) && !this.climbing
    const tolerance=follow ? Math.min(0.65,0.04+distance*1.5) : 0.001
    let support=floor
    if (follow || v.y<=0) {
      for (const building of nearby) {
        if (building.height<=support) continue
        const top=roofAt(building,p.x,p.z,RADIUS)
        if (top<=p.y+tolerance && top>support) support=top
      }
    }
    if (this.grounded) v.y=0
    if (p.y<floor) p.y=floor
    // Stepping off a kerb is part of the stride even at walking speed.
    // Restrict this extra reach to street support, never to rooftop edges.
    const step=follow&&support===floor?Math.max(.175,tolerance):tolerance
    this.grounded=v.y<=0 && p.y<=support+step && !this.climbing
    if (this.grounded) {
      p.y=support
      v.y=0
    }
    if(this.impactWall||this.climbing)this.street.cancel()
    if(!this.climbing){
      this.grounded=this.street.contact(this.world,p,v,dt,this.grounded)
    }
    this.onWater=this.grounded && p.y<=floor+0.001 && this.world.water(p.x,p.z)
  }

  private pose(dt:number) {
    const speed=planar(this.vel)
    let mode:MotionMode, phase=0
    if (this.evadeAge<this.evadeSpan) {
      mode='evade'; phase=this.evadeAge/this.evadeSpan
    } else if (this.charging) {
      mode='charge'; phase=this.charge
    } else if (this.climbing) mode='wallrun'
    else if (this.anchors.length) mode='swing'
    else if(this.hurdle){
      mode='vault';phase=this.hurdle.age/this.hurdle.duration
    } else if (this.burstTime>0) {
      mode='burst'; phase=1-this.burstTime/BURST_TIME
    } else if (this.vaultTime>0) {
      mode='vault'; phase=1-this.vaultTime/VAULT_TIME
    } else if (this.trickTime>0) {
      mode='trick'; phase=1-this.trickTime/this.trickDuration
    } else if(this.springTime>0&&!this.grounded&&!this.gliding&&!this.diving) {
      mode='spring';phase=1-this.springTime/SPRING_TIME
    } else if (this.grounded) {
      if (this.onWater) mode='skim'
      else if (this.landTime>0) {
        mode='land'; phase=1-this.landTime/this.landSpan
      } else mode=speed<0.3 ? 'idle' : 'run'
    } else if (this.diving) mode='dive'
    else if (this.gliding) mode='glide'
    else if (this.jumpTime>0) mode='jump'
    else mode='fall'
    // Reaching a real wall resolves a missed zip. Its stale aim warning
    // must not obscure the grip and kick controls, or follow the next leap.
    if(mode==='wallrun'||this.mode==='wallrun')this.pointMiss=0
    this.age=mode===this.mode ? this.age+dt : 0
    this.mode=mode
    this.phase=clamp(phase,0,1)
    let rate=0
    if (this.faceTime<=0) {
      if(this.wallKick&&this.phase<.79) this.target.copy(this.wallKick.normal).negate()
      else if (this.climbing) {
        this.target.copy(this.vel)
        this.target.y=0
        this.target.addScaledVector(this.wallNormal,-12).normalize()
      } else if (this.charging) this.target.copy(this.look)
      else if (speed>0.35) direction(this.target,this.vel,this.forward)
      else this.target.copy(this.forward)
      const angle=turnAngle(this.forward,this.target)
      const max=this.grounded ? 13 : 7.8
      rate=clamp(angle*(this.grounded ? 17 : 11),-max,max)
      turn(this.forward,rate*dt)
    }
    const bank=clamp(rate*(mode==='glide' ? 0.38 : 0.15),-0.68,0.68)
    this.roll=damp(this.roll,bank,8.5,dt)
  }
}
