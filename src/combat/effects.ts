import { Vector3 } from 'three'
import type { Object3D } from 'three'
import type { Arena } from './arena'
import type { Fighter, Effect, Projectile } from './actors'
import { clamp, v3 } from './actors'
import type { Rig } from './rigs'
import { ParticleLayer } from './particles'
import { Restraint, shot as webShot } from './restraint'
import { armorPatches } from './adhesion'
import type { Wrist } from './types'
import { POWERS } from './types'

const TAU = 2*Math.PI
const SILK = 0xe0f1ff
const WARNING = 0xff3018
const CYAN = 0x57d8ff
const GREEN = 0x3bff84
const AXIS_Y = v3(0,1,0)
const AXIS_X = v3(1,0,0)
const AXIS_Z = v3(0,0,1)

interface Burst extends Effect {
  life: number
  age: number
  seed: number
}
interface Spark {
  p: Vector3
  velocity: Vector3
  life: number
  age: number
  radius: number
  color: number
  smoke: boolean
  debris: boolean
}

function sine(x:number) {
  const a = Math.sin(x * 12.9898 + .141) * 43758.5453
  return a - Math.floor(a)
}
function axes(axis: Vector3) {
  const a = v3().crossVectors(axis, Math.abs(axis.y) > .91 ? AXIS_X : AXIS_Y).normalize()
  const b = v3().crossVectors(axis, a).normalize()
  return [a,b]
}

/** Local, depth-tested combat marks. All emissions share two instanced draws. */
export class Effects {
  private readonly light: ParticleLayer
  private readonly surface: ParticleLayer
  private readonly binding = new Restraint()
  private readonly bursts: Burst[] = []
  private readonly sparks: Spark[] = Array.from({length:370},()=>({
    p:v3(), velocity:v3(), life:0, age:0, radius:0, color:0, smoke:false, debris:false,
  }))
  private activeSparks = 0
  private readonly trail = v3()
  private time = 0
  private sequence = 123

  constructor(parent: Object3D) {
    this.light = new ParticleLayer(parent, 4096)
    this.surface = new ParticleLayer(parent, 4096, false)
  }

  clear(keepWreckage = false) {
    if (keepWreckage) {
      for (let i=this.bursts.length-1; i>=0; --i)
        if (this.bursts[i].kind !== 'blast') this.bursts.splice(i,1)
      for (let i=this.activeSparks-1; i>=0; --i) {
        const s = this.sparks[i]
        if (s.debris) continue
        this.sparks[i]=this.sparks[--this.activeSparks]
        this.sparks[this.activeSparks]=s
      }
    } else this.bursts.length = this.activeSparks = 0
    this.light.begin(AXIS_X)
    this.surface.begin(AXIS_X)
    this.light.finish()
    this.surface.finish()
  }

  dispose() {
    this.light.dispose()
    this.surface.dispose()
  }

  emit(event: Effect) {
    if (this.bursts.length >= 48) this.bursts.shift()
    const { kind, point, color, strength } = event
    const life = kind === 'hit' ? .14 : kind === 'wind' && event.to ? .21 :
      kind === 'wave' ? .78 : kind === 'surge' ? .63 : kind === 'rift' ? .64 :
      kind === 'lightning' || kind === 'blast' || kind === 'shatter' ? .43 :
      kind === 'wind' || kind === 'perfect' || kind === 'shield' ? .46 : .24
    const seed = ++this.sequence * 1941.34
    this.bursts.push({ ...event, life, age: 0, seed })
    const powerful = kind === 'shatter' || kind === 'blast' || kind === 'surge' || kind === 'lightning' || kind === 'rift'
    const minor = kind === 'hit' || kind === 'block' || kind === 'hurt' || kind === 'perfect'
    if (!powerful && !minor) return
    const count = Math.ceil((powerful ? 26 : kind === 'hit' ? 9 : 13) * strength)
    const heat = kind === 'blast' || kind === 'hit'
    for (let i = 0; i < count && this.activeSparks < this.sparks.length; i++) {
      const spark = this.sparks[this.activeSparks++]
      const s = seed + i*11
      const angle = TAU * sine(s)
      const smoke = powerful && i%4===0
      spark.p.copy(point)
      spark.velocity.set(Math.sin(angle), sine(s+1)*1.8 - .53, Math.cos(angle))
        .multiplyScalar((smoke ? 1.6 : powerful ? 12 : 7) * (.28 + sine(s+2)))
      if (kind === 'hit' && event.to) spark.velocity.addScaledVector(event.to,.32)
      spark.smoke = smoke
      spark.debris = kind === 'blast'
      // Sub-frame emission times prevent every spark from covering exactly
      // the same pixel at impact, especially during overlapping strikes.
      spark.age = smoke ? 0 : .005 + .008*sine(s+6)
      spark.p.addScaledVector(spark.velocity,spark.age)
      spark.color = smoke ? heat ? 0x4b4946 : 0x41796c : heat && i%2===0 ? 0xffc070 : color
      spark.radius = smoke ? .31 + .56*sine(s+3) : .009+.014*sine(s+4)
      spark.life = (smoke ? .81 : powerful ? .61 : .27) * (.54 + .71*sine(s+5))
    }
  }

  private hoop(center: Vector3, radius: number, color: number, width: number, opacity: number,
               axis = AXIS_Y, count = 34, fraction = 1, rotation = 0, intensity = 1.9) {
    if (radius <= .001 || opacity <= 0) return
    const [a,b] = axes(axis)
    const step = fraction * TAU / count
    const start = center.clone().addScaledVector(a,radius*Math.cos(rotation)).addScaledVector(b,radius*Math.sin(rotation))
    const next = v3()
    for (let i=1;i<=count;i++) {
      const phi = rotation + step*i
      next.copy(center).addScaledVector(a,radius*Math.cos(phi)).addScaledVector(b,radius*Math.sin(phi))
      this.light.line(start,next,color,width,opacity,intensity)
      start.copy(next)
    }
  }

  private arc(start: Vector3, end: Vector3, color: number, jitter: number, width: number, alpha: number, seed: number, steps = 11) {
    if (alpha < .01) return
    const previous = start.clone(), next = v3()
    const k = seed + Math.floor(this.time*23)*1.712
    for(let i=1; i<=steps; i++) {
      const f=i/steps
      const amp=Math.sin(Math.PI*f)*jitter
      next.lerpVectors(start,end,f)
      next.x+=(sine(k+i*7)-.5)*amp
      next.y+=(sine(k+i*7+1)-.5)*amp
      next.z+=(sine(k+i*7+2)-.5)*amp
      this.light.line(previous,next,color,width*2.81,alpha*.24,2.8)
      this.light.line(previous,next,color,width,alpha,4.6)
      previous.copy(next)
    }
  }

  private web(start: Vector3, end: Vector3, radius: number, alpha: number, tension: number) {
    webShot(this.surface,start,end,radius,alpha,tension,this.time)
  }

  private net(e: Fighter,rig: Rig) {
    this.binding.draw(this.surface,e,rig)
  }

  private sigil(center: Vector3, radius: number, color: number, opacity: number, axis = AXIS_Y) {
    const t=this.time
    const [a,b]=axes(axis)
    this.hoop(center,radius,color,radius*.016,opacity,axis,44)
    this.hoop(center,radius*.94,color,radius*.009,opacity*.56,axis,44)
    this.hoop(center,radius*.746,color,radius*.013,opacity*.89,axis,32)
    // An engraved radial pattern with alternating bars and diamond glyphs.
    const sample = (angle:number,scale:number) =>
      center.clone().addScaledVector(a,Math.cos(angle)*radius*scale).addScaledVector(b,Math.sin(angle)*radius*scale)
    for(let j=0;j<16;j++) {
      const phi=j*TAU/16+t*.29
      const p=sample(phi,.924), q=sample(phi,.763)
      if (j%2) {
        this.light.line(p,q,color,radius*.012,opacity,2.4)
      } else {
        const left=sample(phi-.114,.846), right=sample(phi+.114,.846)
        for(const x of [p,q]) for(const y of [left,right]) this.light.line(x,y,color,radius*.011,opacity,2.1)
      }
    }
    for(let j=0;j<6;j++) {
      const phi=j*TAU/6-t*.43
      this.light.line(sample(phi,.74),sample(phi+TAU/3,.74),color,radius*.011,opacity*.77,1.82)
    }
  }

  private forecast(e: Fighter) {
    if(e.behavior!=='charge' || !e.threat || e.distance>112 || !e.visible) return
    const t=e.elapsed, k=e.charge, power=.19+.73*k
    const p=e.position, target=e.aim, c=e.spec.color
    if(e.threat==='wave'){
      const plane=p.clone()
      plane.y-=.12
      this.hoop(plane,e.radius+.85+(1-k)*1.5,WARNING,.049,power)
      this.hoop(plane,e.radius+.52,c,.024,power,AXIS_Y,24,.66,t*6)
    } else if(e.threat==='rift' || e.threat==='lightning') {
      const caster=e.threat==='rift'
      const r=caster?6:4.45
      const base=target.clone()
      base.y-=.965
      this.hoop(base,r,WARNING,.063,power)
      this.hoop(base,r*(1-k),WARNING,.05,power*.82)
      if(caster) this.sigil(base,r*.9,c,power*.79)
      else {
        for (let j=0;j<8;j++) {
          const a=TAU*j/8+.31*t
          const pt=v3(Math.cos(a)*r,0,Math.sin(a)*r).add(base)
          this.light.line(pt,pt.clone().addScaledVector(AXIS_Y,.62+1.7*k),WARNING,.043,power*.7,1.8,3)
        }
        this.arc(target,target.clone().addScaledVector(AXIS_Y,4+k*7),c,.72,.031,Math.max(0,k-.41),54,10)
      }
    } else if(e.threat==='ram') {
      const side=v3().subVectors(target,p).cross(AXIS_Y).normalize()
      for(const sign of [-1,1]) {
        const left=side.clone().multiplyScalar(sign*e.radius)
        const start=p.clone().add(left)
        const end=target.clone().add(left)
        this.light.line(start,end,WARNING,.041,power,2)
        this.light.line(start,end,WARNING,.174,power*.29,1.4)
      }
      this.hoop(target,1.4,WARNING,.039,power,AXIS_Y,24)
    } else if(e.threat==='summon'){
      this.hoop(p,(1-k)*2.4+e.radius,c,.046,power,AXIS_Y,28,.8,t*4.5)
    } else {
      if(e.distance>3.8) {
        this.light.line(p,target,WARNING,.021,power*.72,1.81)
        const f=(this.time*2.19)%1
        const cursor=p.clone().lerp(target,f)
        this.light.glow(cursor,WARNING,.183,power,1.6)
        const axis=v3().subVectors(p,target).normalize()
        this.hoop(target,1.14-k*.42,WARNING,.019,power*.63,axis,24,.74,t*3)
      }
      this.light.glow(p,c,e.radius+1.2,power*.28,1.86)
    }
  }

  private sovereign(e: Fighter, rig: Rig) {
    const t=e.elapsed
    const origin=e.position
    const finale=e.behavior==='finisher'
    if(e.echo>0 && !finale){
      const center=e.echoPoint.clone().addScaledVector(AXIS_Y,-.94)
      this.hoop(center,4,WARNING,.048,.8)
      this.hoop(center,4*e.echo/(e.phase===3?.93:1.16),WARNING,.038,.78)
      this.sigil(center,3.7,e.spec.color,.39)
      this.arc(center,e.echoPoint,e.spec.color,.28,.016,.64,189)
    }
    const fade=finale?1-clamp((e.age-1.29)*1.75):1
    const charge=e.charge
    const c=e.spec.color
    const front=v3(Math.sin(e.yaw),0,Math.cos(e.yaw))
    if(e.shield) {
      const base=origin.clone().addScaledVector(AXIS_Y,-1.195)
      if(e.distance<35) this.sigil(base,.816,c,.33+.21*e.shield)
      else this.hoop(base,.88,c,.026,.5)
      this.hoop(origin.clone().addScaledVector(AXIS_Y,-.172+.13*Math.cos(2.8*t)),
        1.171,c,.015,.36*e.shield,AXIS_Y,32,.5,t*.85)
    }
    for(const socket of rig.emitters) {
      if(socket.role!=='palm') continue
      const p=socket.at.clone().addScaledVector(front,.073+charge*.08)
      const r=.065+.134*charge
      this.light.glow(p,c,r*3.2,(.16+.15*charge)*fade,1.2)
      this.light.glow(p,c,r*1.25,.71*fade,3.2)
      this.light.glow(p,0xcffff0,r*.47,.68*fade,1.89)
      if(e.distance<42){
        this.hoop(p,r*1.28,c,.013,.67*fade,v3(Math.sin(2.7*t),.63,Math.cos(2.7*t)).normalize(),17,.82,t*2)
        for(let i=0;i<3;i++){
          const a=i*2.094+t*3.2
          const q=v3(Math.cos(a),.38*Math.sin(a*1.9),Math.sin(a)).multiplyScalar(r*1.62).add(p)
          this.arc(p,q,c,r,.008,.76*fade,i,4)
        }
        if(charge>.35) this.sigil(p,r*2.45,c,(charge-.35)*.76,front)
      }
    }
    // Wind-borne emerald vapor around the cape hem and boots.
    const count=e.distance<42?16:7
    for(let i=0;i<count;i++){
      const a=i*2.4+t*.33
      const f=(i*.247+t*.37)%1
      const q=origin.clone().add(v3(Math.cos(a)*(.53+f*.51),-1.5+1.81*f,Math.sin(a)*(.48+f*.43)))
      q.addScaledVector(front,-.39)
      this.surface.glow(q,0x43896a,.23+.48*f,.22*Math.sin(f*Math.PI)*fade,.82,2)
      this.light.glow(q,GREEN,.38+.4*f,.115*Math.sin(f*Math.PI)*fade,.94)
    }
    if(finale){
      const k=clamp(e.age/1.22)
      const center=origin.clone().addScaledVector(front,-.46)
      this.sigil(center,1.76-.43*k,c,.26+.44*k,front)
      for(let i=0;i<8;i++){
        const a=i*TAU/8-t*3
        const q=origin.clone().add(v3(Math.cos(a),Math.sin(a),Math.sin(a*2)*.58).multiplyScalar(.8+1.1*(1-k)))
        this.arc(origin,q,c,.37,.014,k*.53,i,7)
      }
    }
  }

  private machine(e: Fighter, rig: Rig) {
    const t=e.elapsed, charge=e.charge, color=e.spec.color
    const posts: Vector3[]=[]
    for(const socket of rig.emitters) {
      const { role, at, radius }=socket
      if(role==='rod'||role==='electric') posts.push(at)
      if(role==='jet') {
        const u=v3(0,-1,0).applyAxisAngle(AXIS_Z,e.bank)
        const len=radius*(2.61+.48*Math.sin(19*t+at.x)+charge)
        this.light.line(at,at.clone().addScaledVector(u,len),color,.82*radius,.79,2.49,3)
        this.light.glow(at,color,radius*1.88,.61,1.94)
      } else {
        const pulse=.53+.17*Math.sin(t*4+at.y)+charge*.39
        this.light.glow(at,color,radius*2.1,pulse,1.56)
        if(role==='core'||role==='eye'&&radius>.09) this.light.glow(at,color,radius*1.65,pulse*.78,1.98,4)
        if(role==='palm'&&charge>.2) this.light.glow(at,color,radius*3,charge*.87,2.11)
      }
    }
    if(e.distance>72)return
    if(e.kind==='tempest'&&posts.length>=6) {
      for(const [a,b] of [[0,1],[3,4],[0,3],[1,2],[4,5]]) {
        this.arc(posts[a],posts[b],color,.29+charge*.62,.023+.022*charge,.51+.27*charge,a*11+b)
      }
    } else if(e.kind==='switchback'&&posts.length>=2) {
      this.arc(posts[0],posts[1],color,.34,.018+.018*charge,.38+.48*charge,911)
    } else if(e.kind==='murmuration'&&charge>.28){
      for(const socket of rig.emitters){
        if(socket.radius===.081)this.arc(e.position,socket.at,color,.18,.009,.31*charge,socket.at.y,7)
      }
    }
  }

  private shot(s: Projectile) {
    const p=s.position, dir=s.velocity.clone().normalize()
    const r=s.radius, color=s.owner.spec.color
    const length=Math.min(s.age*s.velocity.length(),r*7.75)
    const tail=p.clone().addScaledVector(dir,-length)
    this.light.line(p,tail,color,r*.88,.8,2.2,3)
    this.light.line(p,tail,0xfff9ee,r*.26,.79,2.1,3)
    this.light.glow(p,color,r*2.56,.84,2.53)
    this.light.glow(p,0xfff4d4,r*.84,.97,3.2)
    if(s.threat==='hex')this.arc(p,tail,color,.76,.028,.84,s.age*5,7)
  }

  private hero(arena: Arena, wrist?: Wrist) {
    const { action, state, player }=arena
    const hand=(side:-1|1) => wrist ? wrist(side,v3()) : player.clone().add(v3(side*.27,.14,0))
    if(state.finisher && state.finisher.phase<.53) {
      const enemy=state.finisher.enemy
      const axis=v3().subVectors(enemy.position,player).cross(AXIS_Y).normalize()
      for(const side of [-1,1] as const) {
        const target=enemy.position.clone().addScaledVector(axis,side*.27)
        target.y+=.31
        this.web(hand(side),target,.017,clamp((.53-state.finisher.phase)*17),.94)
      }
    } else if(action) {
      const target=action.target
      if(target && (action.kind==='snare'||action.age<action.travel+.086&&action.travel>.016)){
        const p=hand(-1)
        const q=target.position.clone()
        const cast=action.kind==='snare'
        if(cast) q.lerp(p,1-clamp(action.age/.15))
        this.web(p,q,cast?.022:.017,.95,cast?.8:.97)
        if(cast&&action.age>.145)this.light.glow(q,SILK,.15,.22,1.12)
      } else if(action.kind==='surge'){
        for(const side of [-1,1] as const){
          const p=hand(side)
          const k=1-clamp(action.age/action.duration)
          this.light.glow(p,CYAN,.63,k,2.7)
          if(!action.hit)this.arc(p,player,CYAN,.36,.02,.8,side,8)
        }
      } else if(action.counter||action.finisher){
        const alpha=Math.sin(Math.PI*clamp(state.hero.actionPhase))
        const target=player.clone().addScaledVector(action.aim,.61)
        this.hoop(target,.59,CYAN,.034,alpha,action.aim,22,.56,arena.time*16)
      }
    }
    if(state.counterTime>0){
      const k=clamp(state.counterTime*2)
      for(const s of [-1,1] as const)this.light.glow(hand(s),CYAN,.38,.6*k,1.85)
    }
  }

  private ageBursts(dt: number) {
    for(let i=this.bursts.length-1;i>=0;i--){
      const b=this.bursts[i]
      const {point:p,color:c,strength:k}=b
      const f=clamp(b.age/b.life), alpha=(1-f)**1.36
      switch(b.kind){
        case 'wave':
          this.hoop(p,26*f,WARNING,.132,.74*(1-f*.54),AXIS_Y,64)
          this.hoop(p,25.2*f,c,.17,.53*(1-f*.74),AXIS_Y,64)
          this.hoop(p,26*f,c,.077,alpha*.49,AXIS_Z,48)
          break
        case 'surge':
          for(let j=0;j<2;j++) {
            const axis=v3(.31*Math.cos(j*2.1),1,.31*Math.sin(j*2.1)).normalize()
            this.hoop(p,POWERS.surge.range*(1-(1-f)**2)*(.84+j*.16),c,.081,alpha*.66,axis,56)
          }
          this.light.glow(p,c,1.54,alpha*.25,1.22)
          break
        case 'lightning':
          if (b.to) {
            this.arc(p,b.to,c,3.8,.188,alpha,b.seed,47)
            this.arc(p,b.to,0xe4ffff,1.34,.104,alpha,b.seed+11,36)
            this.light.glow(b.to,c,5.8,alpha,2.27)
            this.hoop(b.to,4.51*f,c,.114,alpha)
          }
          break
        case 'snare':
          if(b.to)this.web(p,b.to,.027,alpha,.88)
          break
        case 'rift':
          this.sigil(p,(.8+f*4.63)*k,c,alpha,AXIS_Y)
          this.sigil(p,(.38+f*1.42)*k,c,alpha*.86,AXIS_Z)
          this.light.glow(p,c,2.18*alpha,.36,1.7)
          break
        case 'hit':
          // Concentrate the flash on the contact point. The directional
          // fragments carry the motion after the bright core is gone.
          this.light.glow(p,c,.37*k,alpha*.5,1.55)
          this.light.glow(p,0xffedc0,.154*k,alpha*alpha*.76,2.14)
          break
        case 'blast':
          this.light.glow(p,c,(.58+f*.93)*k,alpha*.44,1.61)
          this.light.glow(p,0xffdf95,.34*k,alpha*alpha*.71,2.1)
          break
        case 'shatter':
          this.light.glow(p,c,(1.04+f*1.49)*k,alpha*.65,1.96)
          this.light.glow(p,0xfffac7,.68*k,alpha*.84,2.6)
          this.hoop(p,k*(.41+f*2.8),c,.069,alpha*.65)
          break
        case 'wind':
          if (b.to) {
            // Two torn trails leave the impact along the approach vector.
            const center = this.trail.copy(p).addScaledVector(b.to,.12+f*.86)
            for (let j=0;j<2;j++)
              this.hoop(center,(.38+.58*f)*k,c,.019,alpha*.39,b.to,10,.196,b.seed+j*Math.PI+.43*f,1.36)
            break
          }
          // Phase changes still use the full telegraph.
        case 'shield':
        case 'perfect':
          this.hoop(p,(.48+1.5*f)*k,c,.043,alpha*.86)
          this.hoop(p,(.81+1.09*f)*k,c,.036,alpha*.73,AXIS_Z)
          this.light.glow(p,c,1.42*k,.48*alpha,1.39)
          break
        default:
          this.light.glow(p,c,.86*k,.84*alpha,2.45)
          this.light.glow(p,0xfff6cf,.37*k,.84*alpha,3.3)
          this.light.glow(p,c,.73*k,.91*alpha,1.83,4)
      }
      b.age+=dt
      if(b.age>=b.life)this.bursts.splice(i,1)
    }
    for(let i=this.activeSparks-1;i>=0;i--){
      const s=this.sparks[i]
      const f=s.age/s.life
      if(s.smoke) {
        this.surface.glow(s.p,s.color,s.radius*(.36+f*1.6),.49*Math.sin(f*Math.PI),.81,2)
      } else {
        const trail=this.trail.copy(s.p).addScaledVector(s.velocity,-Math.min(s.age*.68,.032))
        this.light.line(s.p,trail,s.color,s.radius,(1-f)*.77,1.86,3)
      }
      s.p.addScaledVector(s.velocity,dt)
      s.velocity.multiplyScalar(Math.exp(-dt*(s.smoke?2.9:1.48)))
      s.velocity.y+=dt*(s.smoke?1.48:-9.81)
      s.age+=dt
      if(s.age>=s.life){
        this.sparks[i]=this.sparks[--this.activeSparks]
        this.sparks[this.activeSparks]=s
      }
    }
  }

  draw(dt: number, arena: Arena, rigs: Iterable<Rig>, wrist?: Wrist) {
    this.time=arena.time
    this.light.begin(arena.player)
    this.surface.begin(arena.player)
    this.hero(arena,wrist)
    for(const rig of rigs) {
      const e=rig.fighter
      if(e.distance>164||!rig.root.visible)continue
      if(e.kind==='doom'){
        armorPatches(rig.root,true)
        this.sovereign(e,rig)
      }
      else this.machine(e,rig)
      this.forecast(e)
      if(e.web>0)this.net(e,rig)
    }
    for(const s of arena.shots)this.shot(s)
    this.ageBursts(clamp(dt,0,.15))
    this.light.finish(true)
    this.surface.finish(true)
  }
}
