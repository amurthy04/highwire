import { DEFAULT_SOUND } from './types'
import type { AudioController, SoundFrame, SoundSettings, UICue } from './types'
import type { MotionEvent } from '../motion/types'
import type { CombatEvent } from '../combat/types'
import type { StreetEvent } from '../street/events'
import { Mixer, clamp, rand } from './mixer'
import type { Shot } from './mixer'
import { actionBank } from './actionBank'
import { musicBank } from './musicBank'
import { worldBank } from './worldBank'
import { Cues } from './cues'
import type { Cue } from './cues'
import { SceneAudio } from './scene'
export * from './types'

const banks={action:actionBank,world:worldBank,music:musicBank}
type Bank=keyof typeof banks
interface Pending {name:Cue;options:Shot;expires:number}

/** Gesture-gated Web Audio endpoint. Every gameplay method also works silently
 * on unavailable devices and before the player grants audio playback. */
export class GameAudio implements AudioController {
  readonly settings:SoundSettings={...DEFAULT_SOUND}
  private mixer?:Mixer
  private scene?:SceneAudio
  private readonly cues:Cues
  private readonly pending:Pending[]=[]
  private readonly abort=new AbortController()
  private readonly requested=new Set<Bank>()
  private readonly retry=new Map<Bank,{at:number;tries:number}>()
  private decoder?:OfflineAudioContext
  private action?:Promise<ArrayBuffer|null>
  private frame?:SoundFrame
  private closed=false

  constructor(settings:Partial<SoundSettings>={}) {
    this.set(settings)
    this.cues=new Cues(this.play)
    // Prefetch only compressed close-up effects. Decoding and the remaining
    // two requests wait for a player gesture, keeping initial load light.
    if(typeof AudioContext!=='undefined' && !this.settings.muted)this.action=this.fetchBank('action')
  }

  private async fetchBank(name:Bank):Promise<ArrayBuffer|null> {
    try {
      const base=import.meta.env?.BASE_URL??'/'
      const res=await fetch(base+'audio/'+name+'.mp3',{signal:this.abort.signal})
      if(res.ok)return await res.arrayBuffer()
    } catch { /* An uncached asset may be unavailable when offline. */ }
    return null
  }

  private async load(name:Bank) {
    const mixer=this.mixer
    if(!mixer || this.requested.has(name) || this.closed || this.settings.muted)return
    const retry=this.retry.get(name)
    if(retry && retry.at>performance.now())return
    this.requested.add(name)
    try {
      const compressed=await (name==='action' && this.action || this.fetchBank(name))
      if(name==='action')this.action=undefined
      if(this.closed)return
      if(!compressed)throw new Error('Audio unavailable')
      const decoder=name==='action'?mixer.ctx:this.decoder??mixer.ctx
      const data=await decoder.decodeAudioData(compressed)
      if(this.closed)return
      this.retry.delete(name)
      mixer.add(banks[name],data)
      const now=performance.now()
      for(const item of this.pending.splice(0)) {
        if(item.expires>now && !this.settings.muted && !mixer.shot(item.name,item.options))this.pending.push(item)
      }
    } catch {
      // Two bounded retries absorb a short interruption during world streaming.
      // A missing bank leaves the remaining sound layers fully functional.
      const tries=(retry?.tries??0)+1
      if(tries>=3 || this.closed) {
        this.retry.delete(name)
        return
      }
      this.requested.delete(name)
      this.retry.set(name,{at:performance.now()+(tries===1?2200:9300),tries})
    }
  }

  private loadAll() {
    void this.load('action')
    void this.load('world')
    void this.load('music')
  }

  private readonly visibility=()=>{
    const ctx=this.mixer?.ctx
    if(!ctx || this.closed)return
    if(document.hidden)void ctx.suspend().catch(()=>{})
    else void ctx.resume().catch(()=>{})
  }

  async unlock():Promise<void> {
    if(this.closed || typeof AudioContext==='undefined')return
    if(!this.mixer) {
      let ctx:AudioContext|undefined
      try {
        try {ctx=new AudioContext({latencyHint:'interactive',sampleRate:44100})}
        catch {ctx=new AudioContext()}
        this.mixer=new Mixer(ctx,this.settings)
        this.scene=new SceneAudio(this.mixer,this.play)
        if(this.frame)this.scene.update(0,this.frame)
        document.addEventListener('visibilitychange',this.visibility)
      } catch {
        this.mixer=undefined
        if(ctx)void ctx.close().catch(()=>{})
        return
      }
      // On memory-constrained devices use a 24 kHz stereo decoder only for
      // ambience and score. Keep full sample detail on nearby transients.
      const ram=(navigator as Navigator & {deviceMemory?:number}).deviceMemory
      if((ram!=null && ram<=4) || window.matchMedia?.('(pointer:coarse)').matches) {
        try {this.decoder=new OfflineAudioContext(2,1,24000)} catch { /* Use native rate. */ }
      }
    }
    const ctx=this.mixer.ctx
    // Invoke resume in the gesture itself. No network or decode promise is
    // awaited in the path between the button press and playable input.
    const ready=ctx.state==='running'||document.hidden ? undefined : ctx.resume().catch(()=>{})
    this.loadAll()
    await ready
  }

  set(settings:Partial<SoundSettings>) {
    for(const name of ['master','music','effects','ambience'] as const) {
      const value=settings[name]
      if(typeof value==='number' && Number.isFinite(value))this.settings[name]=clamp(value)
    }
    if(typeof settings.muted==='boolean')this.settings.muted=settings.muted
    if(typeof settings.headphones==='boolean')this.settings.headphones=settings.headphones
    this.mixer?.settings(this.settings)
    if(this.settings.muted)this.pending.length=0
    else if(this.mixer)this.loadAll()
  }

  private readonly play=(name:Cue,options:Shot={})=>{
    if(this.closed || this.settings.muted || (!this.mixer && options.group!=='ui'))return
    if(this.mixer?.shot(name,options))return
    // If the first input races decoding, retain only the most recent cues.
    // Late network responses never replay a backlog of collisions or punches.
    if(this.pending.length>=14)this.pending.shift()
    this.pending.push({name,options,expires:performance.now()+(options.group==='ui'?690:280)})
  }

  motion(event:MotionEvent) {
    const frame=this.frame
    if(frame&&(event.type==='kick'||event.type==='plant'))this.mixer?.listen(frame)
    this.cues.motion(event,frame?.motion,frame?.camera,frame?.world)
  }
  combat(event:CombatEvent) {this.cues.combat(event)}
  street(event:StreetEvent) {this.cues.street(event)}
  ui(cue:UICue) {
    this.scene?.ui(cue)
    this.cues.ui(cue)
  }
  thunder(pan=rand(-.63,.63),strength=rand(.69,1)) {this.cues.thunder(pan,strength)}
  update(dt:number,frame:SoundFrame) {
    if(this.closed)return
    this.frame=frame
    this.scene?.update(dt,frame)
    if(this.retry.size && !this.settings.muted) {
      const now=performance.now()
      for(const [name,state] of this.retry)if(now>=state.at && !this.requested.has(name))void this.load(name)
    }
  }

  dispose() {
    if(this.closed)return
    this.closed=true
    this.abort.abort()
    this.retry.clear()
    if(typeof document!=='undefined')document.removeEventListener('visibilitychange',this.visibility)
    this.pending.length=0
    this.frame=this.scene=this.action=this.decoder=undefined
    if(this.mixer) {
      this.mixer.dispose()
      void this.mixer.ctx.close().catch(()=>{})
      this.mixer=undefined
    }
  }
}
