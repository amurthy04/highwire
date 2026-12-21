import {Quaternion,Vector3} from 'three'
import type {MotionState} from '../motion'
import {Skim} from './skim'
import {CornerLoad} from './corner'
import {inverse,rotated,smooth,v,type Side} from './pose'

const limit=(a:number)=>Math.min(1,Math.max(-1,a))

/** Driven, damped joint response. The same load reaches the leading
 * clavicle first, then the ribs, pelvis and finally each trailing boot. */
class Response {
  x=0
  speed=0
  advance(target:number,omega:number,damping:number,dt:number){
    if(dt===0){this.x=target;this.speed=0;return}
    const count=Math.ceil(dt*144)
    for(let i=0;i<count;i++){
      const h=dt/count
      this.speed=(this.speed+(target-this.x)*omega*omega*h)/(1+2*omega*damping*h)
      this.x+=h*this.speed
    }
  }
}

/** This is intentionally a per-character state, never a shared pose cache.
 * Drive the chain from acceleration relative to free fall (m/s²), the
 * projected air stream, the actual cable radius and the active grip. */
export class BodyDynamics {
  readonly corner=new CornerLoad()
  readonly skim=new Skim()
  private velocity=new Vector3()
  private previousHeading=0
  private readonly shoulder=new Response()
  private readonly ribs=new Response()
  private readonly core=new Response()
  private readonly sideForce=new Response()
  private readonly gaze=new Response()
  private readonly sway=new Response()
  private readonly speedPressure=new Response()
  private readonly pitchForce=new Response()
  private readonly transfer=new Response()
  private readonly follow=new Response()
  private readonly spool=new Response()
  private readonly sweep=new Response()
  private readonly scissor=new Response()
  private readonly freeArm=new Response()
  private readonly drag=[new Response(),new Response()]
  private readonly flex=[new Response(),new Response()]
  private readonly flare=[new Response(),new Response()]
  private readonly boots=[new Response(),new Response()]
  private readonly flow=new Vector3()
  private readonly inertial=new Vector3()
  private phase=0
  private active=false
  private previousAge=0
  private direction:Side=1
  dt=0
  force=0
  rib=0
  hip=0
  twist=0
  look=0
  lag=0
  wind=0
  lean=0
  wave=0
  kick=0
  pump=0
  curl=0
  pedal=0
  counter=0
  /** Lateral span taking the body's weight, hip exchange and open glove. */
  cross=0
  drive=0
  detach=0
  payout=0
  travel=0
  private feedTime=0
  /** The initial brace has yielded to bearing the line at arm's length. */
  extended=0
  advance(s:MotionState,heading:number,dt:number,snap:boolean){
    const reset=snap||dt>.14||!(dt>0)
    this.dt=reset?0:dt
    this.corner.advance(s,this.dt,reset)
    this.skim.advance(s,heading,this.dt)
    const vel=s.vel, speed=vel.length(),line=s.anchors[0]&&this.corner.read(s.anchors[0])
    const cs=Math.cos(heading),sn=Math.sin(heading)
    const facing=(out:Vector3,x:number,y:number,z:number)=>out.set(cs*x+sn*z,y,cs*z-sn*x)
    const turn=reset?0:Math.atan2(Math.sin(heading-this.previousHeading),Math.cos(heading-this.previousHeading))/dt
    const a=this.inertial
    if(reset)a.set(0,0,0)
    else {
      a.subVectors(vel,this.velocity).multiplyScalar(1/dt)
      a.y+=9.81
      facing(a,a.x,a.y,a.z).clampLength(0,102)
    }
    this.velocity.copy(vel)
    this.previousHeading=heading
    facing(this.flow,-vel.x,-vel.y,-vel.z).multiplyScalar(speed/2450).clampLength(0,1.65)
    // A sustained fast arc is a very different load from a split-second
    // impact. The latter drags the legs through before the player can brace.
    const inAir=!s.grounded&&s.mode!=='wallrun'
    const support=s.mode==='swing'?line?.tension??0:0
    const g=inAir?Math.min(1,a.length()/61):0
    const pressure=inAir?smooth(5,58,speed):0
    const force=.55*g+.45*support
    const lateral=limit(.018*a.x+.18*turn+.17*s.roll)
    this.shoulder.advance(force,27,.65,this.dt)
    this.ribs.advance(this.shoulder.x,17,.62,this.dt)
    this.core.advance(this.ribs.x,11,.59,this.dt)
    this.sideForce.advance(inAir?lateral:0,15,.8,this.dt)
    this.sway.advance(this.sideForce.x,8,.59,this.dt)
    this.speedPressure.advance(pressure,10,.77,this.dt)
    this.pitchForce.advance(inAir?limit(a.y/68-.01*a.z):0,12,.69,this.dt)
    this.force=this.shoulder.x
    this.rib=this.ribs.x
    this.hip=this.core.x
    this.twist=this.sideForce.x
    this.gaze.advance(limit(.58*turn+.53*s.roll-.018*this.flow.x),28,.83,this.dt)
    this.look=this.gaze.x
    this.lag=this.sway.x
    this.wind=this.speedPressure.x
    this.lean=this.pitchForce.x
    this.kick=limit(1.6*(this.force-this.hip))
    if(!line||s.mode!=='swing') {
      this.active=false
      this.cross=this.drive=this.detach=0
      this.pump=this.pedal=this.counter=this.payout=this.travel=this.feedTime=this.extended=0
      return
    }
    const fresh=reset||!this.active||line.age<this.previousAge-.00001||this.direction!==line.side
    this.previousAge=line.age
    this.direction=line.side
    this.active=true
    // A deliberate payout changes the posture with the amount of line
    // that has actually run through the hands. Ease the release through
    // the chest first and let the boot springs retain their own motion.
    const released=Math.max(0,-(s.reelSpeed??0))
    const pay=Math.max(s.feeding?.7:0,Math.min(1,released/7.8))
    this.spool.advance(pay,14.75,.82,fresh?0:this.dt)
    this.payout=Math.max(0,Math.min(1,this.spool.x))
    if(fresh||pay===0&&this.payout<.021)this.travel=this.feedTime=0
    this.travel+=released*this.dt
    this.feedTime+=this.dt*this.payout
    // Line speed varies with the support and the available clearance.
    // Even with a stopped clutch the body has to respond to the wind.
    this.extended=Math.max(smooth(9.6,16.4,this.travel),smooth(1.46,2.76,this.feedTime))
    const axis=v().subVectors(line.point,s.pos)
    axis.y-=1.32
    axis.normalize()
    const rate=Math.sqrt(Math.max(0,speed*speed-vel.dot(axis)**2))/Math.max(3,line.length)
    const along=-axis.x*sn+axis.z*cs
    const arc=Math.atan2(along,Math.max(.06,axis.y))
    // On a long, low diagonal the height may barely change while the
    // crosswind and tension double. The outside leg falls away first.
    // As the web swings out to the side the other knee drives ahead.
    const flank=Math.abs(axis.x*cs+axis.z*sn)
    const shoulder=smooth(.24,.69,flank)*smooth(.68,.27,Math.abs(vel.y)/Math.max(1,speed))
    const entry=smooth(.67,1.44,line.age)*smooth(30,51,speed)*smooth(24,74,line.length)
    const step=fresh?0:this.dt
    this.sweep.advance(shoulder*entry,10,.95,step)
    this.cross=limit(this.sweep.x)
    const pull=.49*smooth(.32,.96,support)+.26*smooth(43,69,speed)+.25*smooth(-.67,.05,along)
    this.scissor.advance(smooth(.16,.87,pull),8.6,.78,step)
    this.drive=limit(this.scissor.x)
    // Release the supporting hand as the line runs out. During the
    // heel exchange it sweeps down for balance, then returns to brake.
    // Heavy support and winching still need a two-handed hold.
    const slack=smooth(.18,.043,support)*smooth(1.35,1.87,line.age)*smooth(13,35,speed)
    const leave=smooth(.87,.092,s.lineExit??2)*(1-.46*smooth(.58,.94,support))
    // The slower pump follows the sweep of the radius. Shoulder loading,
    // arc speed and the rate of turn change the timing on every catch.
    if(fresh)this.phase=.24+Math.min(1,line.age)*2.23
    else this.phase+=this.dt*(1.56+.91*pressure+Math.min(1.4,rate)*.98+.38*this.rib)
    const pump=smooth(.08,.58,line.age)*(.09+.47*pressure+.30*support+.14*g)
    // The new radius can deliver its full radial impulse in a substep.
    // Let the chest and boots take that load over the turn of the grip.
    this.pump=line===s.anchors[0]?pump:this.pump+Math.max(-4*dt,Math.min(4*dt,pump-this.pump))
    this.wave=this.pump*(.69*Math.sin(this.phase+.68*arc)+.31*Math.sin(1.65*this.phase-.6*arc))
    this.curl=this.pump*(.58*Math.cos(.87*this.phase-.75)+.42*Math.cos(this.phase+arc))
    // A swing uses a scissoring kick. Take the first beat from the arm
    // load and the sweep of the anchor. Acceleration along the tangent
    // checks that beat on the rise. Hips and ribs counter-rotate in turn.
    const tangent=limit((a.x*(vel.x*cs+vel.z*sn)+a.y*vel.y+a.z*(vel.z*cs-vel.x*sn))/
      (Math.max(3,speed)*26))
    const trough=Math.atan2(vel.y,Math.max(.1,Math.hypot(vel.x,vel.z)))
    const beat=this.phase+.38*arc-.46*trough+.254*this.hip
    const drive=Math.tanh(1.33*Math.cos(beat)-.46*tangent+.38*this.kick)
    this.transfer.advance(drive,15,.7,fresh?0:this.dt)
    this.follow.advance(this.transfer.x,8.7,.68,fresh?0:this.dt)
    this.pedal=this.transfer.x
    this.counter=this.follow.x
    const balance=this.extended*this.payout*smooth(.88,.38,support)*smooth(14,35,speed)
    const open=balance*smooth(.46,-.57,this.pedal-.23*this.counter)
    const free=s.invertReel||s.reeling?0:Math.max(open,
      s.lineExit===undefined?0:Math.max(leave,.85*slack)*smooth(.44,1.16,line.age))
    this.freeArm.advance(free,free>this.freeArm.x?10:15,.96,step)
    this.detach=Math.max(0,limit(this.freeArm.x))
    if(fresh)for(let i=0;i<2;i++){
      this.drag[i].advance(0,0,0,0)
      this.flex[i].advance(0,0,0,0)
      this.flare[i].advance(0,0,0,0)
      this.boots[i].advance(0,0,0,0)
    }
  }

  /** Solve a controlled kick against drag and inertia. Rest length and the
   * knee plane remain the responsibility of the anatomical two-bone solver.
   * Positive z trails the direction of travel in the facing frame. */
  leg(i:Side,body:Quaternion,ankle:Vector3,knee:Vector3,fold:number) {
    const lead=i===this.direction,idx=lead?0:1
    const local=inverse(body)
    const flow=rotated(this.flow,local)
    const force=rotated(this.inertial,local)
    const q=lead?1:-1
    const phase=this.phase-(lead?0:.46)
    const bend=this.pump*(.65*q*Math.sin(phase+.17)+.35*q*this.curl+.23*Math.sin(.7*phase+.76*q))
    const beat=this.pump*Math.cos(phase+.56*q)
    const side=limit(flow.x*.5-force.x*.014-.19*this.lag)
    const vertical=limit(flow.y*.72-.015*force.y)
    const fore=limit(.86*flow.z-.013*force.z)
    // The free leg has less stiffness than the driving leg. An impact
    // ripples through to the toes after the pelvis has changed direction.
    this.drag[idx].advance(.254*fore+.203*bend-.068*beat+.054*this.kick,lead?11.3:8.1,.57,this.dt)
    this.flex[idx].advance(.106*vertical-.148*bend+.084*beat-.084*this.hip,lead?12.6:9.7,.64,this.dt)
    this.flare[idx].advance(.123*side+i*(.057*beat+.029*this.hip),9.2,.72,this.dt)
    const pitch=.203*fore+.221*bend+.11*beat-.47*this.drag[idx].speed
    this.boots[idx].advance(Math.max(-.51,Math.min(.51,pitch)),11,.56,this.dt)
    const scale=(1-.69*fold)
    ankle.x=i*Math.max(.109,Math.min(.422,i*(ankle.x+scale*this.flare[idx].x)))
    ankle.y=Math.max(-.887,Math.min(-.228,ankle.y+scale*this.flex[idx].x))
    ankle.z+=scale*this.drag[idx].x
    knee.x+=.81*scale*this.flare[idx].x+.116*i*beat*scale
    knee.y+=.31*scale*this.flex[idx].x
    return this.boots[idx].x*scale
  }
}
