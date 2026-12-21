import {loadPulse} from '../motion/cast'
import type {StreetContact} from '../street/events'
import { PerspectiveCamera, Vector3, Quaternion, MathUtils } from 'three'
import type { Hit,MotionState,MotionWorld } from '../motion'
import { raycast } from '../motion'
import { sweep } from '../motion/geometry'
import type { CombatState,Enemy } from '../combat/types'
import type { Control } from './input'
import {WallTurn} from './wallTurn'
import {CameraRelief} from './cameraRelief'

const {clamp,smoothstep,lerp}=MathUtils
const rate=(decay:number,dt:number)=>1-Math.exp(-decay*dt)
const shortest=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a))
const angle=(v:Vector3)=>Math.atan2(v.x,-v.z)
const onWater=(m:MotionState)=>m.onSurface || m.mode==='skim'
const up=new Vector3(0,1,0)
const drift=new Vector3(),futureChest=new Vector3()
const fromArm=new Vector3(),toArm=new Vector3()
const sidesteps=[.143,.28,.49,.72,.98,1.23,1.47,1.60,1.69]
const dir=new Vector3(),side=new Vector3(),eye=new Vector3(),pivot=new Vector3()
const chest=new Vector3(),away=new Vector3(),forward=new Vector3(),destination=new Vector3()
export const heading=(yaw:number,out:Vector3,pitch=0)=>out.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch))

/** Separates steering intent from chase interpolation, camera shake and
 * wall obstruction. Lateral swinging never steers the next web by accident. */
export class ChaseCamera {
  readonly lens=new PerspectiveCamera(61,1,.112,6500)
  yaw=0
  private pitch=-.05
  private landmark=false
  private fight=0
  private locked=false
  private fightOrbit=0
  private frameYaw=0
  private framePitch=0
  private distance=2.3
  private height=.84
  private shoulder=.79
  private roll=0
  private fx=0
  private zoom=1
  private clock=0
  private free=0
  private readonly kick:WallTurn
  private readonly relief=new CameraRelief()
  private zipHeld=false
  private watchDrop=false
  private impact=0
  private compression=0
  private landingLift=0
  private descent=0
  private lastY=0
  private strideY=0
  private streetStep=false
  private wallBrake?:{normal:Vector3;plane:number;speed:number;time:number;span:number;weight:number}
  private hardStop=0
  private settleTime=0
  private followTime=0
  private followPoint=new Vector3()
  private clip=1
  private around=0
  private raise=0
  private orbitRate=0
  private boomRate=0
  private travelGrace=0
  private finishing=false
  private finishYaw=0
  private targetYaw=0
  private targetPitch=0
  private targetDistance=0
  private original=new Quaternion()
  private photoPan=0
  private photoSide=0
  private photoPivot=new Vector3()
  photoRoll=0
  photoFov=46
  smoothMotion=true
  tiltEnabled=true
  fov=62
  constructor(private world:MotionWorld) {
    this.kick=new WallTurn(world)
    this.lens.rotation.order='YXZ'
  }
  resize(w:number,h:number) {this.lens.aspect=w/h;this.lens.updateProjectionMatrix()}
  reset(m:MotionState,viewPitch?:number){
    this.kick.reset()
    this.zipHeld=false
    this.yaw=angle(m.forward)
    this.landmark=viewPitch!=null
    this.pitch=viewPitch??(m.mode==='perch'?-.058:-.14)
    this.watchDrop=false
    this.free=this.fx=this.followTime=this.impact=this.roll=0
    this.compression=this.landingLift=this.descent=this.settleTime=this.hardStop=0
    this.zoom=1
    this.fightOrbit=this.frameYaw=this.framePitch=this.fight=0
    this.locked=false
    this.clip=1
    this.around=this.raise=0
    this.orbitRate=this.boomRate=this.travelGrace=0
    this.finishing=false
    this.update(1,m,undefined,true)
  }
  hit(amount:number){this.fx=Math.min(.24,this.fx+amount*.12)}
  land(strength:number){this.impact=Math.max(this.impact,strength)}
  follow(p:{x:number;z:number},secs=1.85){
    this.followPoint.set(p.x,0,p.z)
    this.followTime=secs
    this.free=0
  }
  private lockTarget(m:MotionState,combat?:CombatState):Enemy|null{
    if(!combat?.active)return null
    const e=combat.target
    if(!e||e.distance>90||e.hp<=0)return null
    return e
  }
  /** Follow the player's chosen heading. A fast crossing past an enemy must
   * never turn into an involuntary orbit around that enemy. */
  steer(dt:number,m:MotionState,f:Control,combat?:CombatState) {
    const manual=Math.abs(f.yaw)+Math.abs(f.pitch)>1e-5
    const perch=m.mode==='perch'
    const speed=Math.hypot(m.vel.x,m.vel.z)
    const boost=f.boost || m.mode==='charge'
    const choosing=f.trick && !m.grounded && !m.clinging && !perch
    const stunt=choosing||m.mode==='trick'
    const travel=!!(stunt||f.zip||m.mode==='zip'||m.mode==='plant'||m.mode==='spring'||f.swing||f.glide||f.dive||boost||m.mode==='swing'||m.mode==='glide'||m.mode==='dive')
    const fighting=f.strike||f.snare&&!f.switchWeb||f.surge
    if(manual||travel||fighting||Math.abs(f.horizontal)+Math.abs(f.vertical)>.05||!m.grounded||speed>.25||this.followTime>0||combat?.active)this.landmark=false
    this.free=Math.max(0,this.free-dt)
    this.fight=fighting ? 0.58 : Math.max(0,this.fight-dt)
    this.followTime=Math.max(0,this.followTime-dt)
    this.zoom=clamp(this.zoom+f.zoom*.25,.64,1.9)
    if(manual) {
      this.followTime=0
      this.free=1.54
      this.yaw+=f.yaw
      this.pitch=clamp(this.pitch+f.pitch,-1.315,1.05)
    }
    // A player looking down the drop needs to keep the street in sight
    // all the way to the catch, including long falls past roof level.
    const flyingFree=!m.grounded && !m.anchors.length && !m.clinging &&
      (m.mode==='fall'||m.mode==='dive'||m.mode==='trick'||m.mode==='jump')
    if(f.pitch>1e-5 || fighting || (!flyingFree && !perch))this.watchDrop=false
    else if(f.pitch< -1e-5 && this.pitch<-.55)this.watchDrop=true
    const lookingDown=this.watchDrop && flyingFree && m.vel.y<=0
    // End a guidance turn at the waypoint. Crossing it at speed should not
    // rotate the camera and swing direction through 180 degrees.
    if(this.followTime>0 && Math.hypot(this.followPoint.x-m.pos.x,this.followPoint.z-m.pos.z)<8)
      this.followTime=0
    const target=this.lockTarget(m,combat)
    // Near the apex, or in a straight dive, horizontal speed alone looks
    // like standing still. Keep a stunt on course past airborne sentries.
    this.travelGrace=travel?.6:Math.max(0,this.travelGrace-dt)
    const pursuing=this.fight>0 || (!this.travelGrace && m.vel.lengthSq()<16*16 && !perch)
    const lock=!manual && !lookingDown && pursuing && (this.free<=.12||fighting) ? target : null
    this.locked=!!lock && !this.followTime
    if(this.followTime>0) {
      const a=Math.atan2(this.followPoint.x-m.pos.x,m.pos.z-this.followPoint.z)
      this.yaw+=clamp(shortest(this.yaw,a)*rate(7.6,dt),-dt*3.85,dt*3.85)
    } else if(lock) {
      away.subVectors(lock.position,m.pos)
      const dir=angle(away)
      const n=Math.hypot(away.x,away.z)
      const turn=shortest(this.yaw,dir)*rate(this.fight>0?8:4.3,dt)*smoothstep(n,1.35,2.76)
      this.yaw+=clamp(turn,-dt*3.5,dt*3.5)
      const aim=clamp(Math.atan2(away.y-1.5,n+5)*.78-.115,-.67,.72)
      this.pitch=lerp(this.pitch,aim,rate(5,dt))
    } else if(this.free===0 && !lookingDown && !perch && !boost && !this.landmark) {
      const incline=clamp(Math.atan2(m.vel.y,speed+1),-1.35,1.05)
      let pitch=-.127
      if(onWater(m))pitch=-.068-.065*smoothstep(speed,2.4,14)
      else if(!m.grounded) {
        if(m.mode==='dive')pitch=-.73
        else if(m.mode==='wallrun')pitch=clamp(incline*.28,-.48,.32)
        else if(m.mode==='glide')pitch=-.165
        else if(m.mode==='fall'||m.mode==='trick')pitch=clamp(-.11+.42*incline,-.81,.14)
        else if(m.mode==='zip'||m.mode==='spring')pitch=clamp(-.14+.54*incline,-.75,.37)
        else if(m.mode==='swing')pitch=-.135+(m.extended?.42:.34)*incline
        else pitch=-.14+incline*.112
      }
      this.pitch+=clamp((pitch-this.pitch)*rate(3.9,dt),-1.62*dt,1.62*dt)
    }
    // While choosing a trick the stick selects the move. Leave the raw
    // axes available to Motion without also steering into the next wall.
    const steer=choosing?0:f.horizontal,move=choosing?0:f.vertical
    // Choosing a trick still requests the exit view, including when
    // the trick selector has reserved both movement axes.
    const follow=!!(stunt||move>.12||Math.abs(steer)>.12||f.swing||f.glide||f.dive)
    // Holding the original zip through its plant is not a new aim request.
    const newZip=f.zip&&!this.zipHeld
    this.zipHeld=!!f.zip
    this.yaw=this.kick.update(dt,m,this.yaw,follow,
      !!(manual||this.followTime||lock||f.evade||fighting||newZip||boost||move<-.12))
    if(!this.kick.guiding && !lock && !manual && !this.followTime && !f.evade && !m.clinging) {
      if(m.grounded && move>.38)this.yaw+=steer*dt*1.66
      else if(!m.grounded && steer!==0) {
        // The same lateral acceleration limits as the traversal integrator.
        // Stick steering looks slightly into the turn without ever getting a
        // half revolution ahead of a high-speed glide. Mouse aim remains free.
        let turnRate=1.36
        const coasting=m.mode==='fall'||m.mode==='jump'||m.mode==='burst'
        if((travel||coasting) && !boost && speed>5 && m.mode!=='wallrun') {
          const lateral=m.mode==='swing'?38:m.mode==='glide'?30:m.mode==='dive'?19:14
          const available=m.mode==='burst'?Math.min(.65,38/speed):lateral/speed
          const lead=Math.sign(steer)*shortest(angle(m.vel),this.yaw)
          if(travel)turnRate=clamp(available+(.11-lead)*2.47,.075,1.62)
          // After release, a side key aims 90 degrees off the camera.
          // Keep the initial tap, then ease toward a 14° lead so that
          // aim cannot swing to the other side and reverse the turn.
          else if(available<turnRate)turnRate=clamp(available+(.24-lead)*10,.075,turnRate)
        }
        this.yaw+=steer*dt*turnRate
      }
      if(this.free===0 && m.mode==='wallrun' && move>.1 && Math.abs(steer)<.1) {
        // The runner leans into lateral velocity. Tracking that lean would
        // turn a small sideways slip into more steering on the next tick.
        const intoWall=Math.atan2(-m.wallNormal.x,m.wallNormal.z)
        this.yaw+=clamp(shortest(this.yaw,intoWall)*rate(2.71,dt),-dt*1.43,dt*1.43)
      }
    }

    // In transit the lens can show a threat in front without moving the
    // navigation heading, the next attachment, or the launch aim.
    let frameX=0,frameY=0
    if(m.mode==='zip'&&m.pointTarget&&!lock&&!this.free&&!this.followTime){
      // Reveal a steep destination before the two strands tighten. The
      // lens may dip toward a roof but the player's aiming pitch, spring
      // trajectory and next web search stay under their control.
      away.subVectors(m.pointTarget.pin??m.pointTarget.pos,m.pos)
      const range=Math.hypot(away.x,away.z)
      const reveal=smoothstep(range,3,17)*(1-smoothstep(m.phase,.68,.94))
      const pitchOff=Math.atan2(away.y-1.1,range+1.35)-this.pitch
      const yawOff=shortest(this.yaw,angle(away))
      frameX=clamp(yawOff*.42,-.29,.29)*reveal
      frameY=clamp(pitchOff*.82,-.75,.56)*reveal
    }else if(target && !lock && !perch && !boost && !stunt && !lookingDown && !this.free && !this.followTime) {
      away.subVectors(target.position,m.pos)
      const yaw=shortest(this.yaw,angle(away))
      const n=Math.hypot(away.x,away.z)
      const attention=this.travelGrace?.26:1
      const strength=attention*(1-smoothstep(Math.abs(yaw),.61,1.24))*smoothstep(n,3,11)
      frameX=clamp(yaw*.38,-.123,.123)*strength
      frameY=clamp((Math.atan2(away.y-1.6,n+5)-this.pitch)*.54,-.18,.24)*strength
    }
    this.frameYaw=lerp(this.frameYaw,frameX,rate(6.5,dt))
    this.framePitch+=clamp((frameY-this.framePitch)*rate(6.5,dt),-2.17*dt,2.17*dt)
    const bearing=this.kick.guiding?this.kick.aim:this.yaw
    heading(bearing,f.forward,this.pitch)
    const ahead=travel && Math.abs(steer)>.04 && Math.abs(move)<.12 ? .84 : move
    heading(bearing,f.move).multiplyScalar(ahead)
    side.set(Math.cos(bearing),0,Math.sin(bearing))
    // Left/right chosen at the wall already contributed to the jump.
    // Let the same held stick take over again as the view faces the exit.
    const lateral=1-smoothstep(Math.abs(bearing-this.yaw),.07,1.22)
    f.move.addScaledVector(side,lateral*steer*(travel?.65:1)).clampLength(0,1)
    if(m.mode==='wallrun' && f.glide && !f.swing) {
      const n=m.wallNormal
      f.move.set(n.z*steer-n.x*move,0,-n.x*steer-n.z*move).clampLength(0,1)
    }
    // The lens, radar and any manual takeover share the visible angle.
    // Apply its last few degrees of easing after resolving movement and aim.
    this.yaw+=this.kick.viewOffset
  }

  /**
   * The feet stop immediately on landing. The lens instead follows a
   * symmetric moving average of that piecewise-linear path. Before impact
   * estimate contact by sweeping along the falling body's trajectory.
   * After impact use the last airborne speed and fractional time of contact.
   * A constant-velocity flight sees no lag and manual look remains direct.
   */
  private cushion(m:MotionState,dt:number,instant:boolean) {
    const down=Math.max(0,-m.vel.y)
    if(instant||!this.smoothMotion) {
      this.landingLift=this.compression=this.settleTime=0
    } else {
      const horizon=(speed:number)=>Math.min(.135,4.3/Math.max(1,speed))
      let lift=0
      // A foot can touch the last few centimetres of a roof and leave it
      // between renders. The dive still lost its downward speed, so finish
      // the same landing curve even if neither frame reports grounded.
      const roofTouch=this.landingLift>.01 && Math.abs(m.vel.y)<2 &&
        (m.mode==='dive'||m.mode==='fall')
      if((m.grounded||roofTouch) && this.descent>5) {
        this.hardStop=this.descent
        const after=clamp(dt-(this.lastY-m.pos.y)/this.descent,0,dt)
        this.settleTime=horizon(this.hardStop)-after
      } else this.settleTime-=dt
      if(this.settleTime>0) {
        lift=.25*this.hardStop*this.settleTime**2/horizon(this.hardStop)
      } else if(down>5 && !m.grounded && m.mode!=='wallrun') {
        const window=horizon(down)
        destination.copy(m.pos).addScaledVector(m.vel,window)
        const ground=this.world.floor(destination.x,destination.z)
        const near=this.world.query(m.pos.x,m.pos.z,Math.hypot(m.vel.x,m.vel.z)*window+.45)
        const hit=sweep(near,m.pos,destination,.4,0,1.85)
        const time=Math.min(hit && hit.normal.y>0?hit.t*window:window,(m.pos.y-ground)/down)
        lift=.25*down*window*(1-clamp(time/window,0,1))**2
      }
      this.landingLift=Math.max(lift,this.landingLift*Math.exp(-28*dt))
      this.compression=lerp(this.compression,this.impact,rate(16,dt))
    }
    const stepping=m.grounded&&(m.mode==='run'||m.mode==='idle')
    // Preserve the true target height on a launch. Absorb a small discontinuity
    // between the street and the sidewalk over several frames of a stride.
    const rise=m.pos.y-this.lastY
    const follow=stepping&&this.streetStep&&Math.abs(rise)<.248
    this.strideY=instant||!this.smoothMotion?0:
      clamp(this.strideY-(follow?rise:0),-.196,.196)*Math.exp(-(stepping?15:23)*dt)
    this.streetStep=stepping
    this.descent=down
    this.lastY=m.pos.y
  }

  /** Ease into a wall run without slowing travel along the facade. The
   * normal component follows a constant deceleration across contact. Keep
   * the incoming speed once the hands start absorbing the impact. */
  private cushionWall(m:MotionState,hit:Hit|null,yaw:number,pitch:number,dt:number,instant:boolean) {
    if(instant||!this.smoothMotion){
      this.wallBrake=undefined
      return
    }
    if(this.wallBrake){
      this.wallBrake.time-=dt
      if(this.wallBrake.time<=-this.wallBrake.span)this.wallBrake=undefined
    }
    const overhang=hit&&hit.normal.y<0&&m.mode==='wallrun'
    if(!this.wallBrake&&hit&&(overhang||hit.normal.y===0)&&m.mode!=='zip'&&!this.kick.turning){
      // A projecting cornice stops both the climb and the stride along
      // the wall until the hands reach the next face.
      const normal=overhang?m.vel.clone().normalize().negate():hit.normal
      const speed=-m.vel.dot(normal)
      const span=Math.min(.115,3.2/Math.max(1,speed))
      const time=hit.distance/Math.max(1,m.vel.length())
      if(speed>14&&time<span){
        const headOn=-heading(yaw,dir,pitch).dot(normal)
        const weight=smoothstep(speed,14,28)*smoothstep(headOn,.5,.93)
        if(weight)this.wallBrake={normal,plane:normal.dot(hit.point),speed,time,span,weight}
      }
    }
    if(!this.wallBrake)return
    const {normal,plane,speed,time,span,weight}=this.wallBrake
    // Subtract the distance the body still has left, including any
    // braking by the arms. Cap the added travel at speed * span / 4.
    const gap=Math.max(0,speed*time,normal.dot(m.pos)-plane)
    const desired=speed*(span+time)**2/(4*span)
    pivot.addScaledVector(normal,Math.max(0,desired-gap)*weight)
  }

  private adjust(desired:Vector3,from:Vector3,dt:number,instant:boolean){
    const ray=away.subVectors(desired,from)
    const length=ray.length()
    const obstruction=raycast(this.world,from,desired,.145)
    const allowed=obstruction?clamp((obstruction.distance-.17)/Math.max(.001,length),.24/length,1):1
    this.clip=instant?allowed:Math.min(allowed,lerp(this.clip,allowed,rate(11,dt)))
    const cam=this.lens
    cam.position.copy(from).addScaledVector(ray,this.clip)
    cam.position.y=Math.max(this.world.floor(cam.position.x,cam.position.z)+.225,cam.position.y)
  }

  /**
   * Keep the lens in the open space around the current wall. Probe a short
   * distance ahead on the player's path as well, so the shoulder can move
   * before the corner reaches the lens. All candidates share one world query.
   */
  private chase(m:MotionState,yaw:number,pitch:number,dt:number,instant:boolean) {
    const cam=this.lens
    const radius=clamp(cam.near*Math.tan(cam.fov*Math.PI/360)*Math.hypot(cam.aspect,1),.15,.255)
    // A perpendicular pass at 60 m/s leaves only three frames if we wait
    // until the corner is near the shoulder. Forecast in time, and watch the
    // whole volume swept between the current and predicted viewing rays.
    const lateral=m.vel.x*Math.cos(yaw)+m.vel.z*Math.sin(yaw)
    const span=.29+.26*smoothstep(Math.abs(lateral),1,7)
    drift.copy(m.vel).multiplyScalar(span).clampLength(0,38)
    const nearby=this.world.query(chest.x,chest.z,this.distance+Math.hypot(drift.x,drift.z)+1.3)
    let body:Hit|null=null
    if(drift.lengthSq()>.001 && nearby.length) {
      // Stop the forecast at the same foot or fingertip contact as Motion.
      // A chest-only sweep can sail past the edge and make the lens orbit
      // around a wall the rider never drops behind.
      const climbing=m.mode==='wallrun'
      if(!m.grounded&&(climbing||drift.y<0||this.smoothMotion&&m.vel.lengthSq()>14*14))
        body=sweep(nearby,m.pos,destination.copy(m.pos).add(drift),.4,0,climbing?2.06:1.85)
      const impact=body&&(body.normal.y>0&&drift.y<0||body.normal.y<0&&climbing) ? body
        : sweep(nearby,chest,futureChest.copy(chest).add(drift),.27)
      if(impact)drift.multiplyScalar(impact.t)
    }
    this.cushionWall(m,body,yaw,pitch,dt,instant)
    futureChest.copy(chest).add(drift)
    const predict=nearby.length>0 && drift.lengthSq()>.001
    const comfort=Math.min(this.distance*.95,2.68)
    let actualPitch=0
    // Place an orbit sample. If the ground would hide the whole character
    // when looking up, preserve an over-the-shoulder view above that ground.
    const sample=(turn:number,lift:number,plan:boolean)=>{
      const a=yaw+turn,b=clamp(pitch-lift,-1.55,1.18)
      const d=this.distance
      heading(a,dir,b)
      side.set(Math.cos(a),0,Math.sin(a))
      eye.copy(pivot).addScaledVector(dir,-d).addScaledVector(side,this.shoulder*(1-smoothstep(-b,1.32,1.55)))
      const ground=this.world.floor(eye.x,eye.z)+.235
      actualPitch=b
      if(eye.y<ground) {
        const gap=ground-eye.y
        const horizontal=Math.max(d*Math.cos(b),d*.71)
        eye.x=pivot.x-Math.sin(a)*horizontal+side.x*this.shoulder
        eye.z=pivot.z+Math.cos(a)*horizontal+side.z*this.shoulder
        eye.y=Math.max(ground,this.world.floor(eye.x,eye.z)+.235)
        actualPitch=Math.atan2(pivot.y-eye.y,horizontal)+Math.min(.104,gap*.13)
      }
      if(!nearby.length)return eye.distanceTo(chest)
      const pad=plan ? radius+.095 : radius
      const wall=sweep(nearby,chest,eye,pad)
      const clear=wall ? Math.max(.22,wall.distance-.135) : eye.distanceTo(chest)
      if(!plan||!predict)return clear
      const future=sweep(nearby,futureChest,destination.copy(eye).add(drift),pad)
      let available=future?Math.min(clear,Math.max(.22,future.distance-.135)):clear
      // A thin edge may be clear at both endpoints. Sweep points on the
      // boom through the entire interval. The final line of sight below is
      // always tested exactly, independent of the planning approximation.
      const length=eye.distanceTo(chest)
      const blocked=(d:number)=>{
        fromArm.lerpVectors(chest,eye,d/length)
        toArm.copy(fromArm).add(drift)
        return sweep(nearby,fromArm,toArm,pad)
      }
      for(let i=.55;i<available+.55;i+=.55){
        let d=Math.min(i,available)
        if(!blocked(d))continue
        for(let step=.275;step>.06;step*=.5)if(d>step && blocked(d-step))d-=step
        available=Math.max(.22,d-.19)
        break
      }
      return available
    }

    let turn=0,lift=0
    const room=sample(0,0,true)
    // A kick has already chosen its shoulder. If neither side is wide
    // enough, shorten the arm instead of adding a second, opposing orbit.
    if(room<comfort-.15 && !this.kick.turning) {
      let cost=(comfort-room)**2
      const test=(x:number,y:number)=>{
        const change=Math.abs(x-this.around)+Math.abs(y-this.raise)
        const opposite=x*this.around<-.055 ? .78 : 0
        const leading=x*lateral<0?smoothstep(Math.abs(lateral),1,9)*.48:0
        const penalty=.46*Math.abs(x)+.76*Math.abs(y)+opposite+leading+.28*change
        if(penalty>=cost)return
        const clearance=sample(x,y,true)
        const score=penalty+Math.max(0,comfort-clearance)**2
        if(score<cost){cost=score;turn=x;lift=y}
      }
      test(0,.24)
      test(0,.52)
      for(const step of sidesteps) {
        test(-step,0)
        test(step,0)
      }
      // Keep the camera on the side of the building it can already see.
      // In a tight inside corner, turning through the opposite shoulder
      // would carry the boom through the player.
      if(Math.abs(this.around)>1.24) {
        const side=Math.sign(this.around)
        test(1.92*side,0)
        test(2.23*side,0)
        test(2.56*side,0)
      }
      if(cost>1.04)test(0,clamp(pitch+1.32,0,1.17))
      // Behind a reversing player an inside corner can block both
      // shoulders. Rise above the suit before the arm collapses.
      if((m.grounded||m.mode==='wallrun') && cost>2 && room<1.15)test(0,pitch+1.55)
    }
    const overhead=lift>0 && pitch-lift< -1.4
    const ease=instant?1:rate(overhead?30:turn||lift ? 18 : 4.8,dt)
    let dx=(turn-this.around)*ease,dy=(lift-this.raise)*ease
    const change=Math.hypot(dx,dy)
    if(!instant && dt>0){
      // If the next wall closes off this shoulder, start crossing
      // to the free side while the arm still has room to rotate.
      const crossing=turn*this.around<-.06 && room<1.05
      // A landing after a dive is already pitching the lens back up.
      const speed=crossing || (overhead && pitch<-.2) ? 4.95 : turn||lift?3.8:2.7
      this.orbitRate=Math.min(clamp(speed,this.orbitRate-dt*4.8,this.orbitRate+dt*36),change/dt)
      const scale=this.orbitRate*dt/Math.max(1e-8,change)
      dx*=scale
      dy*=scale
    }
    if(!instant && (this.around||this.raise) && nearby.length && (dx||dy)){
      // A clear straight-back view may be on the far side of a corner.
      // Wait for the *arm* to clear the edge before unwinding the orbit.
      const current=sample(this.around,this.raise,true)
      if(sample(this.around+dx,this.raise+dy,true)<current-.13)dx=dy=this.orbitRate=0
    }
    this.around+=dx
    this.raise+=dy
    // Once back on axis, share the straight-arm forecast again.
    if(!turn && !lift && Math.abs(this.around)+Math.abs(this.raise)<1e-5)
      this.around=this.raise=this.orbitRate=0
    const space=sample(this.around,this.raise,false)
    const length=eye.distanceTo(chest)
    const clear=Math.min(1,space/length)
    let aim=clear
    if(predict) {
      // Ease in ahead of a narrowing passage instead of pulling the camera
      // the entire distance on the frame when the wall finally arrives.
      const forecast=this.around||this.raise?sample(this.around,this.raise,true):room
      aim=Math.min(aim,Math.max(2.22,forecast)/length)
    }
    if(instant)this.clip=clear
    else if(dt>0) {
      const gap=(aim-this.clip)*length
      const speed=clamp(gap*rate(gap<0?13:6.5,dt)/dt,-10,7)
      this.boomRate=clamp(speed,this.boomRate-dt*125,this.boomRate+dt*125)
      this.clip=clamp(this.clip+this.boomRate*dt/length,.22/length,clear)
    }
    cam.position.copy(chest).lerp(eye,this.clip)
    cam.rotation.set(actualPitch,-yaw-this.around,this.roll,'YXZ')
    this.relief.adjust(this.world,cam,chest,m.vel,radius,dt,instant)
  }

  update(dt:number,m:MotionState,combat?:CombatState,instant=false) {
    if(combat?.finisher) {
      this.wallBrake=undefined
      this.relief.reset()
      const {enemy,phase}=combat.finisher
      if(!this.finishing) {
        this.finishYaw=angle(away.subVectors(enemy.position,m.pos))+1.16
        this.finishing=true
      }
      const yaw=this.finishYaw-.66*phase
      pivot.copy(enemy.position).lerp(chest.copy(m.pos).addScaledVector(up,1.2),.39)
      const radius=clamp(m.pos.distanceTo(enemy.position)*.94,3.96,16)+1.4*(1-phase)
      eye.copy(pivot).addScaledVector(heading(yaw,forward),-radius)
      eye.y+=.5+.95*Math.cos(Math.PI*phase)
      this.adjust(eye,pivot,dt,true)
      this.lens.lookAt(pivot)
      this.lens.fov=lerp(53,39,smoothstep(phase,.06,.58))+13*smoothstep(phase,.61,1)
      this.lens.updateProjectionMatrix()
      this.lens.updateMatrixWorld()
      this.yaw=yaw
      return
    }
    const cam=this.lens
    this.finishing=false
    this.clock+=dt
    const initial=m.mode==='perch'
    const combatLock=this.locked ? this.lockTarget(m,combat) : null
    const sprint=smoothstep(m.vel.length(),9,55)
    const arc=m.mode==='zip'||m.mode==='spring'||m.mode==='swing'||m.mode==='trick'||m.mode==='dive'
    const rb=m.mode==='burst'?(1-m.phase):0
    const charging=m.mode==='charge'
    const moving=!m.grounded || m.vel.length()>2
    const portrait=clamp((1.35-cam.aspect)/.87,0,1)
    // The game steers from yaw. The camera can orbit about the player
    // independently so the opponent stays visible over the free shoulder.
    const duel=combatLock&&combatLock.kind!=='sentry'?combatLock:null
    let profile=0,orbit=0
    if(duel) {
      away.subVectors(duel.position,m.pos)
      const range=Math.hypot(away.x,away.z)
      const align=shortest(this.yaw,angle(away))
      const onAxis=1-smoothstep(Math.abs(align),.59,1.41)
      // Read the web pull in advance so the turn starts before contact.
      const closing=Math.max(0,(m.vel.x*away.x+m.vel.z*away.z)/Math.max(.1,range))
      const next=Math.max(.4*range,range-.1*closing,.85)
      profile=(1-smoothstep(next,3,24))*onAxis
      orbit=clamp(Math.atan2(1.94,next+.12)-align*.65,-.28,1.08)*onAxis*(1-portrait*.47)
    }
    const maxOrbitStep=instant?4:dt*(duel?4.06:3.18)
    this.fightOrbit+=clamp((orbit-this.fightOrbit)*(instant?1:rate(duel?13.5:7,dt)),-maxOrbitStep,maxOrbitStep)
    const swing=!!combatLock || combat?.hero.action
    const zoom=swing?Math.min(1.1,this.zoom):this.zoom
    let distance=initial?2.23:combatLock?5.3+smoothstep(combatLock.distance,5,40)*1.6:
      moving?(arc?3.71:3.69)+1.04*sprint:3.19
    // Give the strike a profile against the skyline and keep the opponent visible
    // through a close approach. Do not steer the player's next anchor.
    const flank=combatLock?1-smoothstep(combatLock.distance,6,34):0
    let sideSize=initial?.833:(swing?.68+.73*flank:.335)
    let focus=initial?.75:swing?1.49:m.grounded?1.45:1.20
    let fov=initial?59.5:swing?60:this.fov+sprint*6.2+rb*7
    // The motion origin stays at the waterline, with most of the body
    // below it while treading. Rise and pull back as the suit planes.
    const surface=onWater(m)
    if(surface&&!swing) {
      const plane=smoothstep(Math.hypot(m.vel.x,m.vel.z),2.4,14)
      distance=2.21+.86*plane
      focus=.5+.16*plane
      sideSize=.32
      fov=this.fov-2+6*plane
    }
    if(duel){
      distance=3.52+1.25*(1-profile)+.8*smoothstep(duel.distance,14,47)
      focus=1.27+.12*(1-profile)
      sideSize=.85+.05*(1-profile)
      fov=51.6+4*(1-profile)
    }
    const planted=m.grounded&&!surface&&!swing
    if(planted && m.mode==='idle')focus=1.17
    if(charging && planted){
      // Frame the loaded knee and rear boot above the launch meter. The
      // two-line brace stays taller while both hands reach out.
      const load=smoothstep(m.charge,0,.93)
      focus=(m.anchors.length?.93:.79)-.11*load
      sideSize=.54
      distance=3.02-.24*load
      fov-=3*load
    }else if(charging){distance-=.52*m.charge;fov-=m.charge*6}
    // Keep the two gloves and support in profile through the plant.
    if(m.mode==='zip'||m.mode==='plant'){
      const reach=m.mode==='zip'?1-smoothstep(m.phase,.65,.99):0
      sideSize=.61+.105*reach
      focus=.78+.36*reach
      distance=2.86+reach*(.76+.59*sprint)
    }
    if(m.mode==='dive'){distance+=.29;fov+=4}
    if(m.mode==='wallrun'){distance=4+.9*sprint;sideSize=.4;focus+=.55*smoothstep(m.vel.y,6,27)}
    if(this.smoothMotion&&m.mode==='swing'&&m.anchors[0]){
      const a=m.anchors[0],catchForce=loadPulse(a.age,a.length,a.tension,a.flight)
      distance+=.27*catchForce+.155*a.tension
      focus+=.11*catchForce
      sideSize+=a.side*(.145*a.tension+.086*catchForce)
      fov+=1.8*a.tension
    }
    distance*=zoom*(1+portrait*.28)
    sideSize*=1-portrait*.73
    fov+=portrait*9
    // The visible height scales with both zoom and the half-angle tangent.
    // Lower the pivot on close shots and ease the last part of the zoom
    // so a narrow field of view still leaves headroom.
    if(planted && (initial||m.mode==='idle'||charging)){
      const field=initial?1:Math.min(1,Math.tan(this.fov*Math.PI/360)/Math.tan(31*Math.PI/180))
      const room=Math.min(1,zoom*field)
      const fit=room+.8*(1-room)**2
      distance*=fit/room
      focus*=fit
    }
    // Let the suit unfold before pulling back to the high-speed view.
    const launch=m.mode==='burst' && !swing ? 1-smoothstep(m.age,0,.14) : 0
    const blend=instant?1:rate(initial?11:duel?10:6.55-3.4*launch,dt)
    this.height=lerp(this.height,focus,blend)
    this.shoulder=lerp(this.shoulder,sideSize,blend)
    this.distance=lerp(this.distance,distance,blend)
    // Roll approaches yaw when the lens points straight down.
    const bank=1-smoothstep(Math.abs(this.pitch),.59,1.06)
    this.roll=lerp(this.roll,this.tiltEnabled&&!initial?-.059*m.roll*bank:0,blend)
    cam.fov=lerp(cam.fov,fov,blend)
    cam.updateProjectionMatrix()
    this.fx*=Math.exp(-11*dt)
    this.impact*=Math.exp(-7*dt)
    const shake=this.smoothMotion?this.fx:0
    const yaw=this.yaw+this.frameYaw-this.fightOrbit+Math.sin(76*this.clock)*.38*shake
    const pitch=this.pitch+this.framePitch+Math.sin(51*this.clock)*.26*shake
    // Retract toward the crouched torso if a parapet cuts across the arm.
    const crouching=initial || charging&&planted
    chest.copy(m.pos).addScaledVector(up,surface?.22:crouching?.54:1.18)
    pivot.copy(m.pos)
    this.cushion(m,dt,instant)
    pivot.y+=this.height+this.strideY+this.landingLift-.18*this.compression
    this.chase(m,yaw,pitch,dt,instant)
    cam.updateMatrixWorld()
  }

  /** Bring two people into one shot without moving either actor or changing aim. */
  socialView(m:MotionState,contact:StreetContact,phase:number){
    const pose=contact.pose
    const t=smoothstep(phase,0,.38)*(1-smoothstep(phase,.76,1))
    if(t<.0001)return
    const cam=this.lens
    const dx=(pose?.x??contact.x)-m.pos.x,dz=(pose?.z??contact.z)-m.pos.z
    const gap=Math.hypot(dx,dz)
    if(gap<.12||gap>6.4)return
    const k=pose?.paired?.5:.47
    pivot.copy(m.pos).addScaledVector(up,pose?.paired?1.37:1.13)
    pivot.x+=dx*k;pivot.z+=dz*k
    let yaw=Math.atan2(dx,-dz)
    const side=Math.sin(this.yaw-yaw)>0?1:-1
    yaw+=side*1.26
    if(pose?.paired)yaw=Math.atan2(pivot.x-pose.phoneX,pose.phoneZ-pivot.z)
    const a=shortest(this.yaw,yaw)
    const d=lerp(cam.position.distanceTo(pivot),pose?.paired?1.84:2.41+.66*gap,t)
    const oldYaw=Math.atan2(pivot.x-cam.position.x,cam.position.z-pivot.z)
    const next=oldYaw+t*shortest(oldYaw,this.yaw+a)
    const incline=Math.asin(clamp((cam.position.y-pivot.y)/Math.max(.1,cam.position.distanceTo(pivot)),-1,1))
    eye.copy(pivot).addScaledVector(heading(next,dir,lerp(-incline,-.094,t)),-d)
    this.original.copy(cam.quaternion)
    const clip=this.clip
    this.adjust(eye,pivot,0,true)
    this.clip=clip
    cam.lookAt(pivot)
    cam.quaternion.slerp(this.original,1-t)
    cam.updateMatrixWorld()
  }
  beginPhoto(m:MotionState){
    this.photoPivot.copy(m.pos).addScaledVector(up,onWater(m)?.22:m.mode==='perch'?.66:1.04)
    const v=away.subVectors(this.photoPivot,this.lens.position)
    this.targetDistance=Math.max(1,v.length())
    this.targetYaw=angle(v)
    this.targetPitch=Math.asin(clamp(v.normalize().y,-1,1))
    this.photoRoll=0
    this.photoPan=this.photoSide=0
    this.photoFov=Math.min(51,this.lens.fov)
  }
  photo(dt:number,f:Control) {
    this.targetYaw+=f.yaw
    this.targetPitch=clamp(this.targetPitch+f.pitch,-1.51,1.46)
    this.targetDistance=clamp(this.targetDistance*Math.exp(f.zoom*.42),.63,140)
    const rate=(.6+this.targetDistance*.45)*dt
    this.photoPan=clamp(this.photoPan+f.vertical*rate,-37,37)
    this.photoSide=clamp(this.photoSide+f.horizontal*rate,-44,44)
    this.lens.fov=this.photoFov
    this.lens.updateProjectionMatrix()
    side.set(Math.cos(this.targetYaw),0,Math.sin(this.targetYaw))
    pivot.copy(this.photoPivot).addScaledVector(side,this.photoSide).addScaledVector(up,this.photoPan)
    eye.copy(pivot).addScaledVector(heading(this.targetYaw,dir,this.targetPitch),-this.targetDistance)
    this.adjust(eye,pivot,dt,true)
    this.lens.rotation.set(this.targetPitch,-this.targetYaw,this.photoRoll,'YXZ')
    this.lens.updateMatrixWorld()
    return this.lens.position.distanceTo(this.photoPivot)
  }
}
