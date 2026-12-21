import { AcousticField, EarlyReturn, obstruction, soundSpeed, travelTime } from './acoustics'
import { Vector3 } from 'three'
import { Layers } from './layers'
import { isContact, type Contact, type Texture } from './textures'
import type { SoundFrame, SoundSettings } from './types'

export type Catalog=Record<string,readonly [start:number,length:number]>
export type Point={x:number;y:number;z:number}
type Group='effects'|'ambience'|'music'|'ui'

export interface Shot {
  group?:Group
  pan?:number
  /** Fade a close shot in progress or cancel it before scheduled playback. */
  signal?:AbortSignal
  /** Move a close transient between the hand and its projected target. */
  sweep?:{pan:number;seconds:number}
  rate?:number
  gain?:number
  delay?:number
  /** Seconds since a simulated impact, deducted from its acoustic delay. */
  elapsed?:number
  hz?:number
  at?:Point
  /** World-space emitter velocity and optional braking deceleration in m/s². */
  velocity?:Point
  brake?:number
  /** Distance in metres at which the direct sound is halved. */
  range?:number
  /** Deduplicate repeated simulation substeps by elapsed audio time. */
  repeat?:number
  key?:string
}

interface Emitter {
  at:Point
  height?:number
  velocity?:Point
  gain:number
  rate:number
  range:number
  hz:number
  seed:number
  group?:'effects'|'ambience'
}

interface Clip {
  data:AudioBuffer
  start:number
  duration:number
}
interface Voice {
  amp:GainNode
  unbind?:()=>void
  pan:StereoPannerNode|PannerNode
  filter:BiquadFilterNode
  source:AudioBufferSourceNode
  at:Vector3|null
  velocity?:Vector3
  brake:number
  lastPosition:number
  nextRay:number
  tracked?:boolean
  occlusion:ReturnType<typeof obstruction>
  rate:number
  gain:number
  range:number
  hz:number
}

export const clamp=(x:number,lo=0,hi=1)=>Number.isFinite(x)?Math.min(hi,Math.max(lo,x)):lo
export const rand=(a:number,b:number)=>a+Math.random()*(b-a)
/** Projection of the body's right side onto the player's stereo axis. */
export const handAxis=(forward:Point,right:Point)=>forward.x*right.z-forward.z*right.x
const groups=['ambience','music','effects','ui'] as const

// Don't write identical automation every animation frame. Tiny relative
// changes accumulate against the previous target until they are audible.
const targets=new WeakMap<AudioParam,number>()
function set(param:AudioParam,x:number,t:number,fade:number) {
  if(!Number.isFinite(x))return
  const previous=targets.get(param)
  if(previous!==undefined && Math.abs(previous-x)<=Math.abs(x)*0.00035)return
  targets.set(param,x)
  param.setTargetAtTime(x,t,fade)
}

// Early concrete reflections, then a diffuse tail. A fixed PRNG keeps every
// browser's response the same and avoids downloading an extra impulse file.
function reflections(ctx:BaseAudioContext) {
  let seed=0x7fa081a3
  const hz=ctx.sampleRate
  const ir=ctx.createBuffer(2,Math.ceil(hz*1.23),hz)
  for(let channel=0;channel<2;channel++) {
    const data=ir.getChannelData(channel)
    let smooth=0
    for(let i=0;i<data.length;i++) {
      seed=Math.imul(seed,1664525)+1013904223|0
      smooth+=0.36*(seed/2147483648-smooth)
      const time=i/hz-0.026
      if(time>0) data[i]=0.03*smooth*Math.exp(-time*5.9)*Math.min(1,26*time)
    }
    const offsets=channel===0 ? [0.023,0.046,0.067,0.128] : [0.029,0.041,0.076,0.107]
    for(let j=0;j<offsets.length;j++) data[Math.floor(hz*offsets[j])]+=0.26/(1+j*0.42)
  }
  return ir
}

/** Buses, distance filtering, binaural positioning and the sample-accurate clock. */
export class Mixer {
  private readonly master:GainNode
  private readonly buses={} as Record<Group,GainNode>
  private readonly duck={} as Record<Group,GainNode>
  readonly field=new AcousticField()
  handPan=1
  private readonly returns:EarlyReturn[]=[]
  private readonly send:GainNode
  private world?:SoundFrame['world']
  private rays=0
  private readonly positions:Voice[]=[]
  private readonly wet:GainNode
  private readonly reverb:ConvolverNode
  private readonly limiter:DynamicsCompressorNode
  private readonly sources=new Map<string,Clip>()
  private readonly layers:Layers
  private readonly loops=new Map<string,Voice>()
  private readonly tracking=new Map<string,{voice:Voice;frame:number}>()
  private frame=0
  private muted=false
  private readonly active=new Set<Voice>()
  private readonly cooldown=new Map<string,number>()
  private readonly position=new Vector3()
  private readonly delta=new Vector3()
  private readonly right=new Vector3(1,0,0)
  private readonly up=new Vector3(0,1,0)
  private readonly facing=new Vector3(0,0,-1)
  private readonly velocity=new Vector3()
  private readonly spatial=new Set<PannerNode>()
  private ready?:PannerNode|StereoPannerNode
  private headphones=true
  private nativeSpatial=true
  private scoreTime=0
  private paused=false
  private closed=false

  constructor(readonly ctx:AudioContext,settings:SoundSettings) {
    this.layers=new Layers(ctx)
    this.master=ctx.createGain()
    this.master.gain.value=0
    this.limiter=ctx.createDynamicsCompressor()
    this.limiter.threshold.value=-11
    this.limiter.knee.value=9
    this.limiter.ratio.value=6
    this.limiter.attack.value=0.003
    this.limiter.release.value=0.19
    this.limiter.connect(this.master).connect(ctx.destination)
    for (const name of groups) {
      const user=this.buses[name]=ctx.createGain()
      const mix=this.duck[name]=ctx.createGain()
      mix.connect(user).connect(this.limiter)
    }
    this.send=ctx.createGain()
    this.wet=ctx.createGain()
    this.wet.gain.value=0.29
    this.reverb=ctx.createConvolver()
    this.reverb.normalize=false
    this.reverb.buffer=reflections(ctx)
    this.reverb.connect(this.wet).connect(this.duck.effects)
    this.settings(settings)
    // Start the browser's asynchronous HRTF load before the first sound.
    // Offline contexts in particular must start it before rendering begins.
    if(this.headphones&&typeof ctx.createPanner==='function')this.ready=this.positioner()
  }

  settings(s:SoundSettings) {
    const t=this.ctx.currentTime
    this.muted=!!s.muted
    if(this.headphones!==(s.headphones!==false)) {
      this.headphones=s.headphones!==false
      for(const p of this.spatial) {
        try {p.panningModel=this.headphones?'HRTF':'equalpower'}
        catch {this.nativeSpatial=false}
      }
    }
    set(this.master.gain,s.muted ? 0 : clamp(s.master),t,0.014)
    for (const group of groups) {
      const value=group==='ui' ? s.effects : s[group]
      set(this.buses[group].gain,clamp(value),t,0.021)
    }
  }

  add(map:Catalog,data:AudioBuffer) {
    for (const [name,[offset,length]] of Object.entries(map)) {
      const start=offset/44100
      const duration=length/44100
      if (start+duration>data.duration+0.003 || duration<=0) continue
      this.sources.set(name,{data,start,duration})
    }
  }

  // Position sources in the camera's local basis. AudioListener stays at the
  // origin facing -Z, retaining metre precision even far upstate. The engine
  // supplies distance, Doppler and filtering independently of the browser.
  private positioner():PannerNode|StereoPannerNode {
    if(this.ready) {
      const p=this.ready
      this.ready=undefined
      return p
    }
    if(this.nativeSpatial&&this.spatial.size<12&&this.ctx.createPanner) {
      try {
        const p=this.ctx.createPanner()
        if(!p.positionX)throw new Error('No AudioParam panning')
        p.channelCount=1
        p.channelCountMode='explicit'
        p.rolloffFactor=0
        p.panningModel=this.headphones?'HRTF':'equalpower'
        this.spatial.add(p)
        return p
      } catch {
        this.nativeSpatial=false
      }
    }
    return this.ctx.createStereoPanner()
  }

  private build(group:Group,clip:Clip,positioned=false):Voice {
    const ctx=this.ctx
    const amp=ctx.createGain()
    const pan=positioned?this.positioner():ctx.createStereoPanner()
    const filter=ctx.createBiquadFilter()
    const source=ctx.createBufferSource()
    source.buffer=clip.data
    filter.type='lowpass'
    filter.Q.value=-2.8
    filter.frequency.value=Math.min(18400,ctx.sampleRate*0.47)
    source.connect(filter).connect(pan).connect(amp).connect(this.duck[group])
    if (group==='effects'){
      amp.connect(this.reverb)
      if(!positioned)amp.connect(this.send)
    }
    return {amp,pan,filter,source,at:null,brake:0,occlusion:null,nextRay:0,lastPosition:ctx.currentTime,rate:1,gain:1,hz:18400,range:12}
  }

  private finish(v:Voice) {
    this.active.delete(v)
    v.unbind?.()
    v.source.onended=null
    v.source.disconnect()
    v.filter.disconnect()
    if('positionX' in v.pan)this.spatial.delete(v.pan)
    v.pan.disconnect()
    v.amp.disconnect()
  }

  private place(v:Voice,initial=false) {
    if(!v.at)return
    const t=this.ctx.currentTime
    if(v.velocity&&!v.tracked) {
      const dt=Math.max(0,t-v.lastPosition)
      const speed=v.velocity.length()
      if(speed>0.001 && dt>0) {
        const next=Math.max(0,speed-v.brake*dt)
        const moving=v.brake>0 ? Math.min(dt,speed/v.brake) : dt
        v.at.addScaledVector(v.velocity,0.5*(speed+next)*moving/speed)
        v.velocity.multiplyScalar(next/speed)
      }
      v.lastPosition=Math.max(t,v.lastPosition)
    }
    if(this.world && this.rays>0 && t>=v.nextRay) {
      this.rays--
      v.occlusion=obstruction(this.world,this.position,v.at)
      v.nextRay=t+.104
    }else if(!this.world)v.occlusion=null
    const d=this.delta.subVectors(v.at,this.position)
    // Streamed positions are current simulation coordinates. For continuous
    // moving sources the audible location trails by one propagation interval.
    if(v.tracked&&v.velocity)d.addScaledVector(v.velocity,-Math.min(.35,d.length()/soundSpeed))
    const metres=Math.max(0.15,d.length())
    d.multiplyScalar(1/metres)
    const x=d.dot(this.right),y=d.dot(this.up),z=-d.dot(this.facing)
    const binaural='positionX' in v.pan&&v.pan.panningModel==='HRTF'
    // Speakers get a broad rear shadow. HRTF already includes the head and
    // pinna transfer functions, including sounds immediately overhead.
    const shadow=binaural?1:.78-.22*z
    const direct=1/(1+(metres/v.range)**1.25)
    const hz=clamp(Math.min(v.occlusion?.[3]??18400,v.hz)*shadow/(1+0.019*metres),460,18400)
    // Doppler ratio for source and listener moving through air at 20 °C.
    const from=soundSpeed+(v.velocity?d.dot(v.velocity):0)
    const doppler=clamp((soundSpeed+d.dot(this.velocity))/Math.max(200,from),0.76,1.26)
    const sensitivity=binaural?1.36-.15*Math.abs(x):1
    const volume=v.gain*direct*(v.occlusion?.[2]??1)*sensitivity
    const rate=v.rate*doppler
    const p=v.pan
    if('positionX' in p) {
      // Equal-power mode uses a planar arc. Leave some of each side in the
      // opposite speaker, including when the source is exactly at the ear.
      const px=binaural?x:Math.sin(x*1.41)
      const py=binaural?y:0
      const pz=binaural?z:-Math.cos(x*1.41)
      if(initial) {
        p.positionX.value=px
        p.positionY.value=py
        p.positionZ.value=pz
      } else {
        set(p.positionX,px,t,.019)
        set(p.positionY,py,t,.019)
        set(p.positionZ,pz,t,.019)
      }
    } else if(initial)p.pan.value=clamp(x*.96,-1,1)
    else set(p.pan,clamp(x*.96,-1,1),t,.032)
    if (initial) {
      v.filter.frequency.value=hz
      v.amp.gain.value=volume
      v.source.playbackRate.value=rate
    } else {
      set(v.filter.frequency,hz,t,0.052)
      set(v.amp.gain,volume,t,0.033)
      set(v.source.playbackRate,rate,t,0.058)
    }
  }

  private bounce(v:Voice,group:Group) {
    if(!v.at||!this.world||!this.ctx.createDelay)return
    const hit=this.field.image(this.position,v.at,this.right)
    if(!hit||hit.gain<.044)return
    // One fixed specular path at emission. Its short, independent delay
    // retains the same transient pitch and can ring out as the source ends.
    const delay=this.ctx.createDelay(.27)
    delay.channelCountMode='explicit'
    delay.channelCount=1
    delay.delayTime.setValueAtTime(hit.delay,this.ctx.currentTime)
    const filter=this.ctx.createBiquadFilter()
    filter.frequency.value=hit.cutoff
    filter.Q.value=-3
    const pan=this.ctx.createStereoPanner()
    pan.pan.value=hit.pan
    const gain=this.ctx.createGain()
    gain.gain.value=hit.gain
    v.amp.connect(delay).connect(filter).connect(pan).connect(gain).connect(this.duck[group])
  }

  /** False means the asset hasn't decoded yet. */
  shot(name:string,options:Shot={}):boolean {
    if(options.signal?.aborted)return true
    if(isContact(name)){
      this.contact(name,options)
      return true
    }
    const clip=this.sources.get(name)
    if(!clip)return false
    return this.trigger(name,clip,options)
  }

  contact(texture:Contact,options:Shot) {
    if(this.muted||this.closed)return
    const clip=this.layers.get(texture)
    if(clip)this.trigger(texture,clip,options)
  }

  private trigger(name:string,clip:Clip,options:Shot) {
    if(this.closed || this.active.size>=36)return true
    const group=options.group??'effects'
    if (this.paused && group!=='ui')return true
    const now=this.ctx.currentTime
    const key=options.key??name
    if ((this.cooldown.get(key)??-1)>now)return true
    this.cooldown.set(key,now+(options.repeat??0.045))
    const v=this.build(group,clip,!!options.at)
    let delay=clamp(options.delay??0,0,10)
    v.gain=clamp(options.gain??1,0,2)
    v.rate=clamp(options.rate??1,0.28,3)
    v.hz=clamp(options.hz??18400,200,18400)
    v.range=Math.max(1,options.range??12)
    if (options.at) {
      const p=options.at
      v.at=new Vector3(p.x,p.y,p.z)
      if(options.velocity) {
        const speed=options.velocity
        v.velocity=new Vector3(speed.x,speed.y,speed.z)
        v.brake=clamp(options.brake??0,0,30)
      }
      delay-=clamp(options.elapsed??0,0,.25)
      delay=Math.max(0,delay+travelTime(this.position,v.at,this.velocity,delay))
      v.lastPosition=now+delay
      this.place(v,true)
      if(clip.duration<=3.6)this.bounce(v,group)
    } else {
      v.amp.gain.value=v.gain
      if('pan' in v.pan){
        v.pan.pan.value=clamp(options.pan??0,-1,1)
        const sweep=options.sweep
        if(sweep)v.pan.pan.setTargetAtTime(clamp(sweep.pan,-1,1),now+delay+.012,clamp(sweep.seconds/3,.012,.15))
      }
      v.source.playbackRate.value=v.rate
      v.filter.frequency.value=v.hz
    }
    this.active.add(v)
    v.source.onended=()=>this.finish(v)
    const start=now+delay
    v.source.start(start,clip.start,clip.duration)
    const signal=options.signal
    if(signal){
      // A canceled cast can be near its loudest when the wrist recoils.
      // Ease out the jet so the much softer returning fibres stay audible.
      const cut=()=>{
        const t=this.ctx.currentTime
        if(start>=t)v.source.stop(t)
        else {
          set(v.amp.gain,0,t,.008)
          v.source.stop(t+.048)
        }
      }
      signal.addEventListener('abort',cut,{once:true})
      v.unbind=()=>signal.removeEventListener('abort',cut)
    }
    return true
  }

  /** Update before the next mixer tick. Missing IDs fade to silence and are
   * retired, so tile churn cannot leak loops. The actual vehicle simulation
   * owns motion and braking, including deliberate stops at red lights. */
  track(key:string,name:Texture,options:Emitter) {
    if(this.closed||this.muted||options.gain<.001)return
    let item=this.tracking.get(key)
    const {at,velocity}=options
    const t=this.ctx.currentTime
    const y=at.y+(options.height??0)
    if(!item) {
      if(this.tracking.size>=10)return
      const clip=this.layers.get(name)
      if(!clip)return
      const voice=this.build(options.group??'ambience',clip,true)
      item={voice,frame:this.frame}
      this.tracking.set(key,item)
      voice.tracked=true
      voice.at=new Vector3(at.x,y,at.z)
      voice.velocity=new Vector3()
      voice.amp.gain.value=0
      voice.source.loop=true
      voice.source.loopEnd=clip.duration
      voice.source.playbackRate.value=options.rate
      const offset=(Math.imul(options.seed^0x397fc8f1,0x79b9ad13)>>>0)/4294967296
      voice.source.start(t,clip.duration*offset)
    }
    const v=item.voice
    item.frame=this.frame
    const dt=t-v.lastPosition
    const vel=v.velocity!,p=v.at!
    if(velocity)vel.copy(velocity)
    else if(dt>1e-4&&dt<.23)vel.set(at.x-p.x,y-p.y,at.z-p.z).multiplyScalar(1/dt)
    else vel.set(0,0,0)
    if(vel.lengthSq()>85**2)vel.set(0,0,0)
    p.set(at.x,y,at.z)
    v.lastPosition=t
    v.gain=clamp(options.gain,0,1)
    v.rate=clamp(options.rate,.3,2)
    v.range=clamp(options.range,1,90)
    v.hz=clamp(options.hz,150,18400)
  }

  panAt(at:Point) {
    const d=this.delta.subVectors(at,this.position)
    return clamp(d.dot(this.right)/Math.max(.5,d.length()),-1,1)
  }

  loop(name:string,group:Group,gain:number,rate=1,hz=18400,pan=0,fade=0.14,voice=name) {
    if(this.closed)return
    let v=this.loops.get(voice)
    const t=this.ctx.currentTime
    if(!v) {
      if(gain<0.0001 && group!=='music')return
      const clip=name==='spool'?this.layers.get(name):this.sources.get(name)
      if(!clip)return
      v=this.build(group,clip)
      this.loops.set(voice,v)
      v.source.loop=true
      v.source.loopStart=clip.start
      v.source.loopEnd=clip.start+clip.duration
      v.source.playbackRate.value=rate
      v.amp.gain.value=0
      if('pan' in v.pan)v.pan.pan.value=clamp(pan,-1,1)
      v.filter.frequency.value=hz
      // The stems share one bank and begin at an identical hardware time.
      if(group==='music') {
        if(!this.scoreTime)this.scoreTime=t+0.075
        const offset=Math.max(0,t-this.scoreTime)%clip.duration
        v.source.start(Math.max(this.scoreTime,t),clip.start+offset)
      } else {
        v.source.start(t,clip.start+clip.duration*rand(0.03,0.87))
      }
    }
    set(v.amp.gain,clamp(gain,0,1.7),t,fade)
    if(group!=='music') {
      // Only the last ~70 ms of a kick have the reel at speed. Let the
      // teeth and the wrist change together before the line comes free.
      const spool=name==='spool'
      set(v.source.playbackRate,clamp(rate,0.3,2.2),t,spool?fade:.073)
      if('pan' in v.pan)set(v.pan.pan,clamp(pan,-1,1),t,spool||name==='fray'?fade:.075)
    }
    set(v.filter.frequency,clamp(hz,120,18400),t,Math.min(fade,0.25))
  }

  /** Sample the ear for short contacts between the slower mixer ticks.
   * Only update vectors here, never write to the Web Audio graph. */
  listen({motion,camera}:SoundFrame){
    this.position.copy(motion.pos)
    this.position.y+=1.34
    this.velocity.copy(motion.vel)
    this.right.set(1,0,0).applyQuaternion(camera.quaternion)
    this.handPan=handAxis(motion.forward,this.right)
    this.up.set(0,1,0).applyQuaternion(camera.quaternion)
    this.facing.set(0,0,-1).applyQuaternion(camera.quaternion)
  }

  update(frame:SoundFrame,urban:number,combat:number) {
    const t=this.ctx.currentTime
    this.listen(frame)
    this.world=frame.world
    this.rays=5
    if(this.field.update(this.world,this.position,this.right,t,this.velocity.length())) {
      if(this.world && !this.returns.length) {
        for(const _ of this.field.surfaces)this.returns.push(new EarlyReturn(this.ctx,this.send,this.duck.effects))
      }
      this.field.surfaces.forEach((surface,i)=>this.returns[i]?.update(surface,t))
    }
    // Spend a bounded query budget on the longest-waiting spatial voices.
    // A volley of newer sounds cannot starve an older car horn, or vice versa.
    for(const [key,item] of this.tracking) {
      const v=item.voice
      if(item.frame===this.frame)this.positions.push(v)
      else if(t-v.lastPosition<.24)set(v.amp.gain,0,t,.042)
      else {
        this.tracking.delete(key)
        v.source.stop()
        this.finish(v)
      }
    }
    this.frame++
    for(const v of this.active)if(v.at)this.positions.push(v)
    if(this.positions.length>this.rays)this.positions.sort((a,b)=>a.nextRay-b.nextRay)
    for(const v of this.positions)this.place(v)
    this.positions.length=0
    const paused=!!frame.paused
    if(this.paused!==paused) {
      this.paused=paused
      set(this.duck.effects.gain,paused ? 0 : 1,t,0.058)
    }
    const finish=frame.combat?.finisher
    const focus=finish && finish.phase<0.69 ? 0.25 : 1
    set(this.duck.ambience.gain,(paused ? 0.11 : 1-combat*0.34)*focus,t,0.21)
    set(this.duck.music.gain,(paused ? 0.31 : 1)*focus,t,0.12)
    const enclosure=this.world?this.field.enclosure:urban
    set(this.wet.gain,.055+.30*enclosure+.055*urban,t,.245)
  }

  dispose() {
    this.closed=true
    for (const v of [...this.active,...this.loops.values()]) {
      try { v.source.stop() } catch { /* already finished */ }
      this.finish(v)
    }
    for(const {voice} of this.tracking.values()) {
      voice.source.stop()
      this.finish(voice)
    }
    this.tracking.clear()
    this.layers.dispose()
    this.loops.clear()
    this.spatial.clear()
    this.ready=undefined
    this.sources.clear()
    this.reverb.disconnect()
    this.send.disconnect()
    for(const echo of this.returns)echo.dispose()
    this.wet.disconnect()
    this.limiter.disconnect()
    this.master.disconnect()
  }
}
