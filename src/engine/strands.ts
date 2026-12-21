import {castTime, pullRelease} from '../motion/cast'
import {CHEST} from '../motion/cable'
import {raycast} from '../motion/geometry'
import {wristTurns} from '../motion/wrap'
import * as T from 'three'
import type {Hero} from '../hero'
import type {MotionState,MotionAnchor,MotionWorld} from '../motion'
import {fibres,silkMaterial} from './silk'
import {SilkClearance} from './silkClearance'
import {SilkContact} from './silkContact'

const N=320,TIP=42,TAU=2*Math.PI,REEL_PITCH=1.42
const tangent=new T.Vector3(),sideways=new T.Vector3(),vertical=new T.Vector3()
const worldUp=new T.Vector3(0,1,0),worldRight=new T.Vector3(1,0,0)
const anchorOffset=new T.Vector3(),tmp=new T.Vector3()
const stepVelocity=new T.Vector3(),deltaVelocity=new T.Vector3()
const {clamp,smoothstep}=T.MathUtils
type State=MotionState & {readonly world?:MotionWorld,readonly reelSpeed?:number}
const flightTime=(a:MotionAnchor)=>a.flight||(a.windup??0)+castTime(a.length)

/**
 * First two transverse modes of a string with fixed ends. The hand moves,
 * the wall doesn't. Project the hand impulse, distributed air resistance
 * and gravity onto sin(n pi s), then integrate each damped oscillator
 * analytically. The curve is independent of ribbon tessellation and stays
 * stable through a dropped frame or a fast pull on a very short line.
 */
class Mode {
  private position=new T.Vector3()
  private velocity=new T.Vector3()
  readonly offset=new T.Vector3()
  constructor(private n:1|2){}
  reset(){
    this.position.set(0,0,0)
    this.velocity.set(0,0,0)
  }
  step(dt:number,axis:T.Vector3,wind:T.Vector3,dv:T.Vector3,omega:number,limit:number) {
    const q=this.position,v=this.velocity,k=this.n*Math.PI
    const drag=2/k-(this.n===1?8/k**3:0)
    const w=this.n*omega,decay=w*(this.n===1?.47:.38)
    const frequency=Math.sqrt(w*w-decay*decay),loss=Math.exp(-decay*dt)
    const c=loss*Math.cos(frequency*dt),s=loss*Math.sin(frequency*dt)/frequency
    const rest=tmp.copy(wind).multiplyScalar(-drag*.116*wind.length())
    if(this.n===1)rest.y-=4*9.81/k
    rest.projectOnPlane(axis).multiplyScalar(1/(w*w))
    q.projectOnPlane(axis).sub(rest)
    v.addScaledVector(dv,-2/k).projectOnPlane(axis)
    this.offset.copy(q).multiplyScalar(c+decay*s).addScaledVector(v,s)
    v.multiplyScalar(c-decay*s).addScaledVector(q,-w*w*s)
    q.addVectors(this.offset,rest)
    // Limit excursions without a hard stop in either position or velocity.
    this.offset.copy(q).multiplyScalar(limit/Math.hypot(limit,q.length()))
  }
}

/** Each shot unwinds from a hand and contracts toward its support.
 * A transported frame places the physical fibres around the solver path. */
class Line {
  mesh:T.Mesh<T.BufferGeometry,T.ShaderMaterial>
  private wrist=new T.Vector3()
  private pivots=[new T.Vector3(),new T.Vector3(),new T.Vector3()]
  private points:T.Vector3[]=[]
  private distances=new Float64Array(6)
  private clearance=new SilkClearance()
  private contact:SilkContact
  private physical=1
  private legs=1
  private bow=new Mode(1)
  private trail=new Mode(2)
  private sag=0
  private velocity=new T.Vector3()
  private previousWrist=new T.Vector3()
  private normal=new T.Vector3()
  private line?:MotionAnchor
  private relaxedLength=0
  private takeUp=0
  private rate=0
  private zip=false
  private deployed=0
  private life=0
  private load=0
  private strain=0
  private age=0
  private flight=0
  private windup=0
  private released=0
  private seed:number
  private response=0
  private rootRadial=new T.Vector3()
  private swayNormal=new T.Vector3()
  private radial=new T.BufferAttribute(new Float32Array((N+1)*2*3),3).setUsage(T.DynamicDrawUsage)
  private travel=new T.BufferAttribute(new Float32Array((N+1)*2*2),2).setUsage(T.DynamicDrawUsage)
  private verts=new T.BufferAttribute(new Float32Array((N+1)*2*3),3).setUsage(T.DynamicDrawUsage)
  private tangent=new T.BufferAttribute(new Float32Array((N+1)*2*3),3).setUsage(T.DynamicDrawUsage)
  constructor(private hand:-1|1){
    this.seed=hand>0?4.17:.8
    const uv=[],indices=[]
    for(let i=0;i<=N;i++){
      const v=i*2
      uv.push(0,i/N,1,i/N)
      // The loading pass submits the dormant mesh before the first shot.
      this.radial.setXYZ(v,1,0,0).setXYZ(v+1,1,0,0)
      this.tangent.setXYZ(v,0,1,0).setXYZ(v+1,0,1,0)
      if(i<N)indices.push(v,v+1,v+2,v+1,v+3,v+2)
    }
    const g=new T.InstancedBufferGeometry()
    const bundle=fibres()
    g.instanceCount=bundle.count
    g.setAttribute('fibre',bundle)
    g.setAttribute('radial',this.radial)
    g.setAttribute('travel',this.travel)
    g.setAttribute('position',this.verts)
    g.setAttribute('axis',this.tangent)
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setIndex(indices)
    const mat=silkMaterial()
    this.contact=new SilkContact(mat.uniforms.pinX.value,mat.uniforms.pinY.value)
    mat.uniforms.seed.value=this.seed
    mat.uniforms.pitch.value=REEL_PITCH
    this.mesh=new T.Mesh(g,mat)
    this.mesh.name=this.hand===1?'Right web':'Left web'
    this.mesh.userData.firstFlight=hand===1
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=6
    this.mesh.visible=false
  }
  /** Keep a copy of the original route through release. The glove still
   * moves during a cancelled cast and can slip past a corner on the way in. */
  private route(world:MotionWorld|undefined,a?:MotionAnchor,initial=false){
    if(a){
      this.pivots[0].copy(a.point)
      this.physical=1
      if(a.bends)for(const pivot of a.bends){
        if(this.physical===this.pivots.length)break
        this.pivots[this.physical++].copy(pivot)
      }
    }
    const first=initial||this.physical>1?this.pivots[0]:this.contact.point
    this.legs=world?wristTurns(world,this.wrist,first,this.points):0
    for(let i=0;i<this.physical;i++)this.points[this.legs++]=this.pivots[i]
  }
  reset(){
    this.life=0
    this.deployed=this.windup=0
    const u=this.mesh.material.uniforms
    u.life.value=u.deployed.value=u.contact.value=0
    this.line=undefined
    this.response=0
    this.load=this.strain=this.takeUp=this.rate=this.sag=0
    this.bow.reset()
    this.trail.reset()
    this.rootRadial.set(0,0,0)
    this.swayNormal.set(0,0,0)
    this.normal.set(0,0,0)
    this.mesh.visible=false
  }
  /** Establish the facing of the adhesive fibres once, at firing.
   * A corner added later changes the pull direction but never the landing. */
  private support(m:State,a:MotionAnchor){
    const u=this.mesh.material.uniforms
    const x:T.Vector3=u.pinX.value,y:T.Vector3=u.pinY.value
    x.set(0,0,0)
    y.set(0,0,0)
    u.lip.value=0
    const target=m.pointTarget
    if(this.zip&&target){
      const rail=target.kind==='rail'
      x.copy(target.edge).normalize().multiplyScalar(rail?.054:.136)
      y.set(0,rail?.034:.165,0)
      if(target.normal){
        this.normal.copy(target.normal)
        // The target edge orders the hands from the player's view. Orient
        // the separate glue frame so its Y cross X faces out of the wall.
        if(tmp.crossVectors(y,x).dot(this.normal)<0)x.negate()
      }
      else u.lip.value=1
    }else if(m.world){
      const hook=this.points[this.legs-1]
      const source=this.legs>1?this.points[this.legs-2]:this.wrist
      const hit=raycast(m.world,tmp.lerpVectors(hook,source,.06),hook)
      if(hit?.building.id!==a.buildingId||hit.point.distanceToSquared(hook)>.0025)return
      this.normal.copy(hit.normal)
      x.crossVectors(hit.normal,worldUp)
      if(x.lengthSq()<1e-6)x.copy(worldRight)
      x.setLength(.215)
      y.crossVectors(x,hit.normal).setLength(.244)
    }
  }
  private coastReel(dt:number){
    // Let the last moving ripple run out when the fingers open. Integrate
    // its remaining travel as the drive decays, even on a long frame.
    const decay=-Math.expm1(-34*dt)
    this.takeUp=(this.takeUp+REEL_PITCH*this.rate*decay/34)%TAU
    this.rate*=1-decay
  }
  private dynamics(dt:number,m:State,a:MotionAnchor,fresh:boolean) {
    const bent=this.legs>this.physical
    const distance=bent?a.point.distanceTo(this.wrist):this.distances[1]
    tangent.subVectors(a.point,this.wrist).normalize()
    const next=clamp(a.tension,0,1)
    const extension=Math.max(0,a.stretch??0)
    const strain=Math.min(1,extension/Math.min(1.55,.018*a.length+.16))
    const rateChange=Math.abs(next-this.load)+.42*Math.abs(strain-this.strain)
    this.response=fresh?0:Math.min(1,this.response*Math.exp(-11*dt)+rateChange)
    this.load=next
    this.strain=strain
    const loose=1-next
    // Motion constrains the chest. An arm reaching up to grab the strand
    // shortens the rendered span without paying any extra line out.
    const chest=tmp.copy(m.pos).addScaledVector(worldUp,CHEST)
    const span=chest.distanceToSquared(this.wrist)<5?chest.distanceTo(a.point):distance
    const slack=this.zip?0:Math.max(0,a.length-span-.012)
    // A parabola of height h adds approximately 8h²/(3L) to its chord.
    const sag=Math.min(2.25,.067*distance,Math.sqrt(.375*distance*slack))*loose**2
    this.sag=fresh?sag:T.MathUtils.lerp(this.sag,sag,1-Math.exp(-(sag>this.sag?11:33)*dt))

    // Include the fixed tail, so wrapping and unwrapping a corner does
    // not spin the reel. Positive motion draws silk into the glove.
    const rest=a.length-extension+(this.distances[this.legs]-this.distances[this.legs-this.physical+1])
    const wind=fresh||dt<=0?0:(this.relaxedLength-rest)/dt
    // During a switch only the original hand runs the powered reel.
    // The other clutch can take in slack even while that reel pays out.
    const powered=m.mode==='swing'&&m.anchors[0]===a
    const motor=powered?m.reelSpeed??0:0
    const target=this.age<this.flight?0:this.zip?clamp(wind*.45,0,12):
      clamp(Math.abs(motor)>.4?motor:wind*.47,-10,12)
    this.relaxedLength=rest
    if(this.zip&&this.life<1)this.coastReel(dt)
    else{
      // A kick lasts barely a tenth of a second. The clutch is already
      // accelerating, so follow the actual draw without a second ramp.
      if(powered&&m.webDraw&&!fresh&&dt>0)this.rate=clamp(wind,-10,28)
      else this.rate+=(target-this.rate)*(1-Math.exp(-19*dt))
      this.takeUp=(this.takeUp+REEL_PITCH*this.rate*dt)%TAU
    }

    // Resolve glove movement separately from character motion. Bound the
    // residual so a new animation pose cannot fling the cable across a roof.
    const v=stepVelocity.copy(m.vel)
    if(!fresh&&dt>0){
      tmp.subVectors(this.wrist,this.previousWrist).multiplyScalar(1/dt).sub(v)
      v.add(tmp.clampLength(0,7))
    }
    this.previousWrist.copy(this.wrist)
    if(fresh)this.velocity.copy(v)
    const dv=deltaVelocity.subVectors(v,this.velocity).multiplyScalar(1-Math.exp(-25*dt))
    this.velocity.add(dv)
    v.copy(this.velocity).projectOnPlane(tangent)
    const speed=114+147*Math.sqrt(next)+46*strain
    const omega=clamp(Math.PI*speed/Math.max(1,distance),6.6,37)
    const limit=Math.min(distance*.004+.008,.22)*(1+1.5*loose)
    this.bow.step(dt,tangent,v,dv,omega,limit)
    this.trail.step(dt,tangent,v,dv,omega,limit*.42)
  }
  replacedBy(a:MotionAnchor){
    return this.mesh.visible&&this.line!==a&&a.age<flightTime(a)
  }
  /** Keep each hand's scene object stable. The geometry and uniforms
   * belong to the individual cast, including its original adhesion plane. */
  swapWith(other:Line){
    const a=this.mesh,b=other.mesh
    this.mesh=b
    other.mesh=a
    const geometry=a.geometry,material=a.material
    a.geometry=b.geometry
    a.material=b.material
    b.geometry=geometry
    b.material=material
  }
  update(dt:number,m:State,arm:Hero,a:MotionAnchor|undefined,h:number,next?:MotionAnchor) {
    if(!a&&this.life<=0)return
    // The cast timer includes time spent lifting an unprepared arm. There
    // is nothing to recoil if the player lets go before the valve opens.
    if(a&&a.age<=(a.windup??0)){
      this.reset()
      arm.wrist(this.hand,this.mesh.position)
      return
    }
    if(this.zip&&!a&&(m.mode==='plant'||m.mode==='spring')){this.reset();return}
    const fresh=!!a&&(this.line!==a||a.age<this.age)
    if(fresh)this.reset()
    this.line=a
    if(a) {
      arm.wrist(this.hand,this.wrist)
      this.zip=m.mode==='zip'
      this.age=a.age
      const hook=a.bends?.at(-1)??a.point
      if(fresh){
        this.route(m.world,a,true)
        this.windup=a.windup??0
        this.flight=flightTime(a)
        this.support(m,a)
        this.contact.bind(m.world,hook,this.normal,this.zip?m.pointTarget:undefined)
      }
      this.contact.update(dt,m.world,hook,m.pos,fresh)
      // Raised trim can put the wrist's sightline across a nearer corner.
      if(!fresh||this.physical===1&&!this.contact.point.equals(hook))this.route(m.world,a)
      const shot=Math.min(1,(this.age-this.windup)/Math.max(.0001,this.flight-this.windup))
      this.deployed=shot*(1.32-.32*shot)
      const drop=this.zip?pullRelease(this.age,m.phase,this.flight):1
      this.life=this.zip&&m.phase>drop?1-smoothstep(m.phase,drop,.98):1
      this.released=0
    } else {
      if(this.deployed<1){
        arm.wrist(this.hand,this.wrist)
        this.route(m.world)
      }
      this.life=Math.max(0,this.life-dt*(4.35+1.63*this.load))
      // A missed tip has to be back inside the outlet by its next shot.
      if(this.deployed<1&&next)this.life=Math.min(this.life,
        next.windup?Math.max(0,1-next.age/next.windup):0)
      this.age+=dt
      this.released+=dt
      this.response*=Math.exp(-11*dt)
      this.coastReel(dt)
    }
    this.mesh.visible=this.life>0
    if(!this.mesh.visible){
      this.mesh.material.uniforms.life.value=0
      return
    }
    const start=this.wrist,d=this.distances
    let prev=start
    for(let i=0;i<this.legs;i++) {
      d[i+1]=d[i]+prev.distanceTo(this.points[i])
      prev=this.points[i]
    }
    const length=d[this.legs]
    if(length>280||length<.15){this.reset();return}
    if(a)this.dynamics(dt,m,a,fresh)
    // Before impact a cancelled shot gathers back into the wrist. Once
    // bonded, the free end whips away and the wall stays pinned instead.
    const caught=this.deployed>=1
    const recoil=1-this.life**1.32
    // Retract a released swing in metres. Retracting a fraction of the
    // span skips the entire visible stroke on a high, distant anchor.
    // A point pull already has a timed release during the approach.
    const free=caught&&!a&&!this.zip
    // A fast wrist carries the tail sideways first. Ease the initial
    // draw along the cable while that momentum is still visible.
    const speed=free&&this.legs===1?this.velocity.length():0
    const draw=(545+42*this.load)*(1-.56*smoothstep(speed,0,38))
    // The first handspan recoils from the stored strain before the tail
    // starts to curl. Under load, a moving glove can otherwise catch up
    // to its own end and appear to be pulling on an S-shaped loose line.
    const recoilEnergy=.36*this.load+.16*this.strain
    const springBack=free?recoilEnergy*-Math.expm1(-36*this.released):0
    const retreat=springBack+this.released*(2+draw*this.released)
    const from=free?Math.min(length,retreat):caught?length*recoil:0
    const to=caught?length:length*this.deployed*(1-recoil)
    // The loose end inherits the last wrist velocity. Let this motion
    // die out toward the hook, with no lateral drift around a corner.
    const coast=speed?Math.min(-Math.expm1(-11*this.released)/11,.23*length/speed):0
    this.mesh.position.copy(start)
    if(to-from<.00001){this.mesh.visible=false;return}
    // Bias samples toward the wrist for tight helices at arm's length, while
    // preserving every exposed contact including extremely short tail legs.
    const measure=Math.log1p(4*(to-from))
    const verts=this.verts,t=this.tangent
    const age=this.age-this.windup,elapsed=this.age-this.flight
    // An aborted cast can outlive its scheduled impact. Only a bonded
    // hook sends a pulse back, otherwise the loose coils simply damp.
    const returning=caught?Math.max(0,elapsed)/Math.min(.246,.084+.00131*length):0
    const castDecay=Math.exp(-4.2*(caught?Math.max(0,elapsed):this.released))
    const winding=Math.min(1,Math.abs(this.rate)/10)
    const clearGrip=free?smoothstep(retreat,0,.72):1
    // The loose end leaves approximately on the old tangent. As
    // tension runs out, the moving end gathers into a wider curl.
    const unfurl=free?smoothstep(retreat,.036,.79+1.15*this.load):1
    const whip=(this.zip?.34:1)*Math.sin(Math.PI*recoil)*unfurl
    // Give each exposed bend an exact ribbon vertex. Neither the cast nor
    // the release may shortcut from the wrist to a now-hidden anchor.
    let cursor=0
    for(let leg=0;leg<this.legs;leg++) {
      const a=leg===0?start:this.points[leg-1],b=leg===this.legs-1?this.contact.point:this.points[leg]
      const distance=d[leg+1]-d[leg]
      const lower=Math.max(from,d[leg]),upper=Math.min(to,d[leg+1])
      if(upper<=lower||distance<.00001)continue
      const first=Math.log1p(4*(lower-from)),last=Math.log1p(4*(upper-from))
      const endIndex=upper>=to?N:Math.max(cursor+1,Math.min(N-TIP-this.legs+leg+1,
        Math.round((N-TIP)*last/measure)))
      anchorOffset.subVectors(b,a)
      tangent.copy(anchorOffset).normalize()
      // Preserve the plane of the travelling wave when the hand crosses
      // directly under the hook, where a fresh world-up cross would flip.
      sideways.copy(this.swayNormal).addScaledVector(tangent,-this.swayNormal.dot(tangent))
      if(sideways.lengthSq()<1e-6)sideways.crossVectors(tangent,worldUp)
      if(sideways.lengthSq()<1e-6)sideways.crossVectors(tangent,worldRight)
      sideways.normalize()
      if(!leg)this.swayNormal.copy(sideways)
      vertical.crossVectors(tangent,sideways).normalize()
      // Even after a wrap, .02 m spacing lands exactly on both turns of
      // the surface web in silkMaterial. Shorter spans have no attachment.
      const tipSamples=endIndex===N?TIP:0
      const tipStart=upper-Math.min(tipSamples*.02,(upper-lower)*.85)
      const split=endIndex-tipSamples,shoulder=Math.log1p(4*(tipStart-from))
      const wall=this.legs===1&&this.normal.lengthSq()>.5
      // A grazing wrist can be closer to the wall than a projecting fin.
      const clearance=Math.min(0,anchorOffset.dot(this.normal))
      const sail=Math.min(.45,.045*distance)*(this.zip?.49:1)
      const stiffness=1-.48*this.load-.23*this.strain
      const gather=(.108*winding+.073*this.response)*(this.zip?.56:1)
      // Cover the two modes, opening pulse, reel and loose end. Only a
      // load-bearing turn has already damped the moving leg of the web.
      const confine=!leg&&m.world&&this.clearance.measure(m.world,a,b,distance,this.physical>1?.037:
        .013+this.bow.offset.length()+this.trail.offset.length()+this.sag+
        (returning<1.46?1.88*sail*castDecay:0)+gather+.39*whip+speed*coast)
      for(let i=cursor;i<=endIndex;i++) {
        const sample=i===cursor?lower:i===endIndex?upper:
          i>split?tipStart+(upper-tipStart)*(i-split)/tipSamples:
          from+.25*Math.expm1(first+(shoulder-first)*(i-cursor)/(split-cursor))
        const s=(sample-d[leg])/distance
        const boundary=Math.min(sample-lower,upper-sample)
        this.travel.setXY(2*i,sample,boundary)
        this.travel.setXY(2*i+1,sample,boundary)
        tmp.copy(a).sub(start).addScaledVector(anchorOffset,s)
        if(!leg&&sample>0&&sample<upper){
          // Keep the first hand's width straight through a shared grip.
          const pinch=smoothstep(sample,.16,.58)
          const grip=free?pinch+(1-pinch)*clearGrip:pinch
          const end=smoothstep(upper-sample,0,Math.min(1.64,.26*distance))
          const influence=grip*end
          const offset=stepVelocity.copy(this.bow.offset).multiplyScalar(Math.sin(s*Math.PI))
            .addScaledVector(this.trail.offset,Math.sin(s*TAU))
          offset.y-=4*s*(1-s)*this.sag
          const lag=returning+s-1
          let x=0,y=0
          if(lag<.46){
            // Opening coils have a short pitch at the nozzle. The hook
            // sends a single straightening pulse back along the paid line.
            const theta=this.seed+this.hand*(5.74*Math.log1p(.86*sample)+.058*sample-15*age)
            const radius=sail*castDecay*(1-Math.exp(-.34*sample))*(1-smoothstep(lag,-.28,.1))
            x+=radius*(.64*Math.cos(theta)+.18*Math.sin(.63*theta+this.seed))
            y+=radius*(.8+.17*Math.sin(.41*theta+this.seed))*Math.sin(theta)
            const pulse=clamp(56*lag*lag,0,18)
            x+=this.hand*sail*.73*Math.exp(-pulse)*castDecay
          }
          if(gather>.0001&&sample<34){
            const phase=REEL_PITCH*sample+this.takeUp+this.seed
            const radius=gather*stiffness*Math.exp(-.143*sample)*(.79+.21*Math.cos(phase))
            x+=radius*Math.cos(phase)
            y+=radius*.82*Math.sin(phase)
          }
          if(recoil>0){
            const curl=whip*Math.exp(-.40*(sample-from))
            const phase=1.87*(sample-from)-this.released*19+this.seed
            x+=curl*.39*Math.cos(phase)
            y+=curl*.29*Math.sin(phase)
          }
          offset.addScaledVector(sideways,x).addScaledVector(vertical,y).multiplyScalar(influence)
          if(coast)offset.addScaledVector(this.velocity,coast*(1-s))
          // Fixed legs always follow the collision solver exactly. Confine
          // the free span at wraps and keep coils in front of their facade.
          if(this.physical>1)offset.clampLength(0,.024)
          else if(wall){
            const gap=(s-1)*clearance
            const into=offset.dot(this.normal)+gap-Math.min(.012,.64*gap)
            if(into<0)offset.addScaledVector(this.normal,-into)
          }
          if(confine)this.clearance.confine(offset,sample)
          tmp.add(offset)
        }
        for(let j=i*2;j<=i*2+1;j++)verts.setXYZ(j,tmp.x,tmp.y,tmp.z)
      }
      cursor=endIndex
    }
    if(cursor!==N){this.reset();return}
    sideways.copy(this.rootRadial)
    for(let i=0;i<=N;i++) {
      const left=2*Math.max(0,i-1),right=2*Math.min(N,i+1)
      tangent.fromBufferAttribute(verts,right).sub(tmp.fromBufferAttribute(verts,left)).normalize()
      if(tangent.lengthSq()<.001)tangent.copy(worldUp)
      sideways.addScaledVector(tangent,-sideways.dot(tangent))
      if(sideways.lengthSq()<1.e-6){
        sideways.crossVectors(tangent,worldUp)
        if(sideways.lengthSq()<1.e-6)sideways.crossVectors(tangent,worldRight)
      }
      sideways.normalize()
      if(!i)this.rootRadial.copy(sideways)
      for(let j=i*2;j<=i*2+1;j++){
        t.setXYZ(j,tangent.x,tangent.y,tangent.z)
        this.radial.setXYZ(j,sideways.x,sideways.y,sideways.z)
      }
    }
    const u=this.mesh.material.uniforms
    u.life.value=Math.sqrt(this.life)
    u.width.value=1/Math.max(240,h)
    u.age.value=age
    u.impulse.value=this.response
    u.load.value=this.load*this.life
    u.strain.value=this.strain*this.life
    u.turn.value=this.takeUp
    u.reeling.value=winding
    u.deployed.value=to
    const tail=length-Math.max(from,d[this.legs-1])
    u.contact.value=caught?smoothstep(elapsed,0,.033)*smoothstep(tail,.99,1.2):0
    u.hook.value.subVectors(this.contact.point,start)
    u.shot.value=caught?1-smoothstep(elapsed,0,.105):1
    this.radial.needsUpdate=this.travel.needsUpdate=t.needsUpdate=verts.needsUpdate=true
  }
  dispose(){this.mesh.removeFromParent();this.mesh.material.dispose();this.mesh.geometry.dispose()}
}
/** A swing can become a twin pull before the previous line has recoiled.
 * Reuse one extra ribbon per hand only when those lifetimes overlap. */
class Hand {
  private active:Line
  private tail?:Line
  constructor(private side:-1|1,private scene:T.Scene){
    this.active=new Line(side)
    scene.add(this.active.mesh)
  }
  update(dt:number,m:State,hero:Hero,a:MotionAnchor|undefined,height:number){
    if(a&&this.active.replacedBy(a)){
      const next=this.tail??new Line(this.side)
      if(!this.tail){
        next.mesh.name+=' recoil'
        next.mesh.userData.firstFlight=false
        this.scene.add(next.mesh)
      }
      this.active.swapWith(next)
      this.tail=this.active
      this.active=next
      next.reset()
    }
    this.tail?.update(dt,m,hero,undefined,height,a)
    this.active.update(dt,m,hero,a,height)
  }
  reset(){this.active.reset();this.tail?.reset()}
  dispose(){this.active.dispose();this.tail?.dispose()}
}
export class Strands {
  private left:Hand
  private right:Hand
  constructor(scene:T.Scene){this.left=new Hand(-1,scene);this.right=new Hand(1,scene)}
  reset(){this.left.reset();this.right.reset()}
  update(dt:number,m:MotionState,hero:Hero,height:number) {
    const [a,b]=m.anchors
    this.left.update(dt,m,hero,a?.side===-1?a:b?.side===-1?b:undefined,height)
    this.right.update(dt,m,hero,a?.side===1?a:b?.side===1?b:undefined,height)
  }
  dispose(){this.left.dispose();this.right.dispose()}
}
