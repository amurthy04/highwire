import {controlsAtPhysicsRate,WebButton} from '../engine/steps'
import {FocusPull} from '../engine/optics'
import {arrivalView} from './views'
import * as T from 'three'
import {PURSUIT_START} from '../street/pursuit'
import type {StreetContact} from '../street/events'
import {castTime} from '../motion/cast'
import {WindowProbe} from '../engine/windowProbe'
import {Cinema} from '../engine/cinema'
import {stillSize,type PhotoMode,type StillSample} from '../engine/still'
import {Sky} from '../engine/sky'
import {ChaseCamera} from '../engine/camera'
import {Input,type Command,type Control} from '../engine/input'
import {PixelBudget,qualityFor} from '../engine/quality'
import {Strands} from '../engine/strands'
import {Spray} from '../engine/spray'
import {World} from '../world/stream'
import {lightCycle,type Quality} from '../environment'
import {Motion,type MotionEvent} from '../motion'
import {Combat,type CombatEvent} from '../combat'
import {createHero,type Hero,type HeroCombat} from '../hero'
import {GameAudio} from '../audio'
import {Patrol,directionFor,landing} from './patrol'
import {HOME,district,type Spot,meters,inBounds} from './places'
import {type RecordBook,restore,store} from './records'
import {followTarget,Hud} from '../ui/hud'
import {Menu,type Panel} from '../ui/menu'
import {el} from '../ui/icons'
import {terrain} from '../terrain'

const {clamp,smoothstep}=T.MathUtils
const to=new T.Vector3(),where=new T.Vector3(),flow=new T.Vector3()
const nextFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
function pickQuality(canvas:HTMLCanvasElement,record:RecordBook) {
  const spec=new URLSearchParams(location.search).get('quality')
  if(spec==='low'||spec==='medium'||spec==='high'||spec==='cinematic')return spec
  return qualityFor(canvas,record.settings)
}
export const loading=(progress:number,label:string)=>{
  el('load-status').textContent=label
  el('load-bar').style.transform='scaleX('+clamp(progress,0,1)+')'
  el('load-progress').textContent=Math.round(progress*100)+'%'
}

export class Game {
  readonly book=restore()
  readonly canvas=el<HTMLCanvasElement>('game')
  readonly scene=new T.Scene()
  readonly preset=pickQuality(this.canvas,this.book)
  readonly cinematic=this.preset==='cinematic'
  readonly quality:Quality=this.preset==='cinematic'?'high':this.preset
  readonly film=new Cinema(this.canvas,this.quality,this.cinematic,this.scene)
  private readonly windows=this.quality==='high'&&this.film.useHDR?new WindowProbe():undefined
  readonly pixels=new PixelBudget(this.quality,this.film.software,this.cinematic)
  readonly sky=new Sky(this.scene,this.quality,this.cinematic)
  readonly world=new World(this.scene,this.quality)
  readonly lines=new Strands(this.scene)
  readonly spray=new Spray(this.scene)
  readonly sound=new GameAudio(this.book.settings.sound)
  readonly motion=new Motion(this.world.spatial,e=>this.motionEvent(e))
  readonly combat=new Combat(this.scene,this.motion,this.world.spatial,e=>this.combatEvent(e))
  readonly chase=new ChaseCamera(this.world.spatial)
  readonly hud=new Hud(this.world)
  readonly input=new Input(this.canvas)
  readonly menu=new Menu(this)
  readonly patrol=new Patrol(this.book,this.motion,this.combat,this.world.spatial,{
    banner:b=>this.hud.banner(b),report:(a,d,s)=>this.hud.report(a,d,s),cue:e=>this.sound.ui(e),
    result:p=>this.open(p),save:()=>this.save()
  })
  hero!:Hero
  panel:Panel|null=null
  busy=true
  ready=false
  inspect=import.meta.env.DEV&&new URLSearchParams(location.search).get('inspect')==='1'
  visibleHUD=true
  photoFocus=0
  focusHero=true
  photoAperture=.009
  photoExposure=1
  photoMode:PhotoMode=this.film.useHDR&&!this.film.software?'lens':'instant'
  private still?:StillSample
  private liveFocus=new FocusPull()
  private position=new T.Vector3()
  private gaze=new T.Vector3()
  private social:HeroCombat={action:null,actionPhase:0}
  private poseTime=0
  private companion?:StreetContact
  private readonly webButton=new WebButton()
  private webHold=0
  private webCast:HeroCombat={action:'snare',actionPhase:0,aim:new T.Vector3()}
  private loadedAnchor?:import('../motion/types').MotionAnchor
  private phaseLength=1
  private flash=0
  private untilSave=9
  private untilEdge=0
  private urbanTimer=0
  private urban=1
  private look=0
  private prev=0
  private pendingCapture=false
  private stop=false
  private dirty=0
  private failedSave=false
  private loadNumber=0
  private controls:AbortController=new AbortController()
  private escape = new T.Vector3()
  private pauseRequested=false
  private launch:Promise<void>
  private filled=false
  private forceHUD=false
  private quiet=0
  private lastMode=''
  constructor() {
    const input=this.input
    input.enabled=false
    input.onGesture=()=>{
      void this.sound.unlock().then(()=>this.sound.ui('start')).catch(e=>console.warn('Audio unavailable',e))
    }
    input.onCommand=c=>this.command(c)
    input.onBlur=()=>{
      if(!this.busy&&!this.panel&&input.started&&!this.inspect&&this.patrol.alive&&!this.combat.state.finisher)this.open('pause')
    }
    this.sky.thunder=()=>this.sound.thunder()
    this.world.spatial.perches=(x,z,r)=>this.world.street.perches(x,z,r)
    this.world.street.onEvent=e=>this.sound.street(e)
    this.world.street.onPursuit=(kind,v)=>{
      if(kind==='start'){
        this.hud.report('Fifth Avenue','The brakes are out. Catch the van and web it to the curb.',3.1)
        this.sound.ui('objective')
      }else if(kind==='caught'){
        this.webHold=.36
        this.feedback(.31,v.lastPerfect?.81:.53,87)
        this.sound.combat({type:'snare'})
        if(v.lastPerfect)this.sound.ui('checkpoint')
      }else if(kind==='miss'){
        this.feedback(.03,.13,46)
        this.sound.ui('select')
      }else if(kind==='saved'){
        const fresh=!this.book.cleared.includes('fifth-avenue')
        const bonus=(fresh?100:25)+v.perfect*10
        if(fresh)this.book.cleared.push('fifth-avenue')
        this.patrol.addXP(bonus)
        this.hud.report('Driver safe',v.perfect+' perfect catches   •   +'+bonus+' XP',4.2)
        this.sound.ui('victory');this.save(true)
      }else{
        this.sound.ui('defeat')
        this.hud.report('Lost the van','Retry from Missions or press Y.',4.2)
      }
    }
    this.world.street.onIncident=e=>{
      if(e.kind==='alert') {
        const action=this.input.mode==='gamepad'?'press D-pad down':this.input.mode==='touch'?'tap Help':'press B'
        this.hud.report('Engine smoke','Reach the smoking car and '+action+' to free the driver.',5)
        this.sound.ui('objective')
      } else if(e.kind==='rescued') {
        this.patrol.addXP(25)
        this.hud.report('Driver safe','The driver is getting clear.  +25 XP',3.8)
        this.sound.ui('checkpoint')
        this.save()
      } else this.hud.report('Roadside assistance','The roadside crew has taken over.',3)
    }
    const opts={signal:this.controls.signal}
    window.addEventListener('resize',()=>this.resize(),opts)
    window.addEventListener('pagehide',()=>{if(this.ready)this.save(true)},opts)
    this.hud.node.addEventListener('click',e=>{
      const cmd=(e.target as Element).closest<HTMLElement>('[data-cmd]')?.dataset.cmd
      if(cmd)this.command(cmd as Command)
    },opts)
    this.canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault()
      this.save(true)
      this.stop=true
      this.fail('The graphics device paused. Reopen the game or try performance mode.')
    },opts)
    this.apply(true)
    this.resize()
    this.launch=Promise.all([this.world.ready,this.sky.ready,createHero(this.cinematic),document.fonts.ready]).then(([_w,_s,hero])=>{
      this.hero=hero
      this.scene.add(hero.root)
      if(hero.flow)this.film.actors?.attach(hero.flow())
    })
    this.launch.catch(()=>{})
  }

  get paused(){return !!this.panel||this.busy}
  get photo(){return this.panel==='photo'}
  get settings(){return this.book.settings}
  save(location=false){
    const p=this.motion.pos
    if(location&&this.ready&&!this.busy&&this.patrol.alive&&!this.combat.state.active&&this.patrol.trial<0&&this.patrol.replay<0) {
      if(this.motion.mode==='perch')this.book.location=HOME
      else if(inBounds(p)){
        const s=this.book.location
        if(!s||meters(s,p)>4)this.book.location={x:p.x,z:p.z,dx:this.motion.forward.x,dz:this.motion.forward.z,name:district(p),area:'Last position'}
      }
    }
    if(!store(this.book)&&!this.failedSave){
      this.failedSave=true
      this.hud.report('Saving is unavailable','Allow browser storage to keep your progress.',5)
    }
    this.untilSave=9
  }
  apply(initial=false){
    const s=this.settings
    this.sound.set(s.sound)
    this.chase.fov=s.fov
    this.input.invert=s.invert
    this.input.swingToggle=s.swingToggle
    this.motion.manualSwing=s.manualSwing
    this.input.swapMouse=s.swapMouse
    this.input.sensitivity=s.sensitivity
    this.chase.tiltEnabled=s.tilt
    this.chase.smoothMotion=s.shake
    this.film.exposure=s.exposure
    this.film.motionBlur=s.blur
    this.film.display.setAutomatic(s.automaticDisplay!==false)
    this.sky.set(s.weather,initial||this.paused)
    if(!initial){this.save();this.dirty=5}
  }
  resize() {
    if(this.pendingCapture)this.cancelExposure()
    this.film.resize(innerWidth,innerHeight,this.pixels.pixelRatio(this.settings,this.photo))
    this.chase.resize(innerWidth,innerHeight)
    this.dirty=4
    this.forceHUD=true
    this.menu.resize()
  }
  async start(){
    const p=this.book.location&&inBounds(this.book.location)?this.book.location:HOME
    await this.travel(p)
    if(this.ready&&!this.inspect)requestAnimationFrame(this.animate)
  }
  private fail(reason:string) {
    this.input.enabled=false
    this.busy=true
    const loader=el('loader')
    loader.hidden=false
    loader.style.opacity='1'
    el('load-status').textContent=reason
    el('retry').hidden=el('lighter').hidden=false
  }
  async travel(p:Spot,fromMission=false) {
    if(this.busy&&this.ready)return
    this.companion=undefined;this.webHold=0;this.loadedAnchor=undefined
    this.webButton.reset()
    this.world.street.cancelPursuit()
    const n=++this.loadNumber
    this.busy=true
    this.panel=null
    this.menu.hide()
    const loader=el('loader')
    loader.hidden=false;loader.style.opacity='1'
    el('load-location').textContent=p.name===HOME.name?'Manhattan':p.name
    loading(.03,'Loading '+p.area)
    this.input.beginTravel()
    this.hud.node.hidden=true
    this.hud.clear()
    this.sound.ui('travel')
    this.updateAudio(.02,true)
    const direction=directionFor(p,this.patrol.objective)
    const m=this.patrol.task
    const same=m&&meters(p,m)<.5
    const mission=same&&(fromMission||this.patrol.navigation&&!this.book.tracked)?m:undefined
    if(m?.trail&&this.patrol.objective&&meters(this.patrol.objective,p)<.1) {
      const next=m.trail[this.patrol.step]
      if(next)direction.set(next.x-p.x,0,next.z-p.z).normalize()
    }
    const precache=new Set(['sentry' as const,...(m?.foes??[])])
    try{
      await nextFrame()
      const events=[...precache].map(kind=>this.combat.preload(kind))
      await Promise.all([
        ...events,this.launch,
        this.world.travel(p,direction,(f,t)=>loading(f*.95+.035,t??'Loading'))
      ])
      const {base,forward,perch}=landing(this.world.spatial,p,direction,mission,p.street?this.world.street.walkCells():undefined)
      this.motion.teleport(base,forward,perch)
      this.input.stationary=this.motion.grounded
      this.escape.copy(base)
      this.poseTime=0;this.social.action=null;this.lines.reset();this.spray.reset()
      this.chase.reset(this.motion,p.street&&!mission?arrivalView(p)?.pitch:undefined)
      this.patrol.arrive(p)
      this.position.copy(base)
      this.sky.dayTime=this.book.time
      this.sky.darken=this.patrol.dark
      this.sky.set(this.settings.weather,true)
      this.pixels.reset()
      this.resize()
      this.film.reset()
      this.hero.update(perch?2.4:.035,this.motion,null,perch?Math.atan2(direction.x,-direction.z)+.30:undefined)
      this.combat.step(1/120,{aim:forward,surge:false,snare:false,strike:false,alive:true,level:this.patrol.level,energy:this.patrol.energy})
      this.updateWorld(.016)
      this.hud.update(.016,this.patrol,this.chase,this.input.mode,true)
      loading(.97,'Lighting the scene')
      if(!this.ready)await this.combat.prepareFirstFlight(()=>this.film.prepare(this.scene,this.chase.lens))
      await nextFrame()
      this.draw(1/60)
      this.dirty=7
      this.ready=true
      loading(1,'Ready')
      this.hud.enabled=this.visibleHUD
      await nextFrame()
      if(this.stop)return
      this.busy=false
      this.input.finishTravel()
      this.canvas.focus({preventScroll:true})
      this.prev=performance.now()
      if(this.inspect){loader.hidden=true;return}
      loader.style.opacity='0'
      window.setTimeout(()=>{if(!this.busy&&n===this.loadNumber)loader.hidden=true},350)
    }catch(e){
      console.error('Could not load the destination',e)
      this.fail('Some local game data could not be loaded. Check the connection and retry.')
    }
  }
  async pursuit(){
    if(!this.ready||this.busy||!this.patrol.alive||this.combat.state.finisher)return
    this.patrol.free()
    await this.travel(PURSUIT_START)
    if(!this.busy&&!this.world.street.startPursuit())
      this.hud.report('Avenue blocked','Try again once the traffic clears.',3.2)
  }
  private feedback(low:number,high:number,ms:number){
    if(this.settings.haptics)this.input.vibrate(low,high,ms)
  }
  private motionEvent(e:MotionEvent) {
    if(e.type==='splash')this.spray.impact(this.motion.pos,this.motion.vel,e.strength)
    if(e.type==='zip')this.feedback(.11,.49,62)
    if(e.type==='plant')this.feedback(.31,.1,49)
    if(e.type==='spring')this.feedback(.56,.24,83)
    if(e.type==='split')this.feedback(.045,.29,24)
    if(e.type==='attach')this.feedback(.038,.48,39)
    if(e.type==='release')this.feedback(.04,.14,26)
    if(e.type==='kick'&&this.motion.kickResult)this.feedback(this.motion.kickResult==='timed'?.53:.28,.21,69)
    if(e.type==='land'&&e.strength>.23)this.feedback(e.strength*.67,.14,83)
    if(e.type==='burst')this.feedback(.74,.41,128)
    this.patrol.motion(e)
    this.sound.motion(e)
    const p=this.motion.pos
    if(e.type==='land'&&e.strength>.15)this.chase.land(e.strength)
    if(e.type==='land'&&e.strength>.31||e.type==='burst'||e.type==='splash')
      this.world.street.react(p.x,p.y,p.z,e.strength)
    if(e.type==='burst')this.flash=.84
  }
  private combatEvent(e:CombatEvent) {
    this.sound.combat(e)
    this.patrol.event(e)
    const p=this.motion.pos
    if(e.type==='damage'){
      this.hud.hitFrom(e.enemy,this.chase.lens)
      this.chase.hit(.78);this.feedback(.68,.41,112)
    }
    if(e.type==='hit')this.feedback(e.heavy?.61:.19,.25,e.heavy?87:43)
    if(e.type==='hit')this.chase.hit(e.heavy?.6:.22)
    if(e.type==='surge'||e.type==='break') {
      this.world.street.react(p.x,p.y,p.z,.96)
      this.flash=.34
    }
    if((e.type==='engage'||e.type==='defeat')&&this.poseTime>0)this.poseTime=0
  }

  command(c:Command) {
    if(!this.ready||this.busy)return
    const a=this.motion
    if(c==='fullscreen'){
      if(document.fullscreenElement)void document.exitFullscreen()
      else void document.documentElement.requestFullscreen?.().catch(()=>{})
      return
    }
    if(c==='dispatch'){
      if(!this.panel&&!this.combat.state.active&&!this.patrol.showingEnd&&this.patrol.trial<0)void this.pursuit()
      return
    }
    if(c==='sound'){
      this.settings.sound.muted=!this.settings.sound.muted;this.apply();return
    }
    if(c==='capture'&&this.photo){
      if(this.pendingCapture)return
      this.pendingCapture=true
      if(this.film.useHDR&&this.photoMode!=='instant'){
        this.still={index:0,count:this.photoMode==='print'?32:16}
        if(this.photoMode==='print'){
          const size=stillSize(innerWidth,innerHeight)
          this.film.resize(size.width,size.height,1)
        }
        this.film.reset()
      }
      this.menu.exposure(0,this.still?.count??1)
      return
    }
    if(c==='hud'){
      if(this.photo)this.menu.hideCameraUI()
      else if(!this.panel){this.visibleHUD=!this.visibleHUD;this.hud.enabled=this.visibleHUD;this.forceHUD=true}
      return
    }
    if(this.patrol.showingEnd||this.combat.state.finisher)return
    if(this.panel==='down'||this.panel==='victory'||this.panel==='trial'){
      if(c==='pause'&&this.panel!=='down')this.finishResult()
      return
    }
    if(c==='map'||c==='pause'||c==='journal'||c==='profile'||c==='controls'||c==='photo'){
      if(c===this.panel||c==='pause'&&this.panel)this.close()
      else this.open(c)
      return
    }
    if(this.panel)return
    switch(c){
      case 'home':void this.travel(HOME);break
      case 'cycle':this.combat.cycle();break
      case 'follow':{
        const point=followTarget(this.patrol,this.world.street)
        if(point)this.chase.follow(point)
        else this.hud.report('Free roam','Pin a location on the map.')
        break
      }
      case 'reset':this.chase.reset(a);this.film.reset();break
      case 'greet':case 'snap':this.socialize(c==='snap');break
    }
  }
  private socialize(selfie:boolean){
    const a=this.motion
    if(this.poseTime>0||this.combat.state.active)return
    const chase=this.world.street.pursuit
    if(chase?.phase==='chase'&&!selfie){this.world.street.catchPursuit();return}
    this.companion=undefined
    const incident=this.world.street.incident
    if(!selfie && incident && a.grounded && a.mode!=='perch' && this.world.street.rescue()) {
      const aim=new T.Vector3(incident.x-a.pos.x,incident.y-a.pos.y-.26,incident.z-a.pos.z).normalize()
      this.phaseLength=this.poseTime=.89
      this.social={action:'snare',actionPhase:0,aim}
      a.face(aim,this.poseTime)
      return
    }
    const who=a.grounded&&a.mode!=='perch'?this.world.street.greet(selfie):null
    if(!who){
      if(!selfie&&incident){this.hud.driverHelp(a);return}
      this.hud.report('Street level',selfie?'Stand near someone to pose for a photo.':'Move closer to someone on the sidewalk.',2.25)
      return
    }
    this.patrol.interaction()
    this.companion=who
    const pose=who.pose
    to.set((pose?.phoneX??who.x)-a.pos.x,0,(pose?.phoneZ??who.z)-a.pos.z).normalize()
    this.phaseLength=this.poseTime=who.gesture==='selfie'?2.25:1.65
    this.social={action:who.gesture==='selfie'?'selfie':'wave',actionPhase:0,aim:to.clone()}
    a.face(to,this.poseTime)
    if(this.settings.captions&&who.line)this.hud.report(who.name,who.line,2.6)
  }
  open(panel:Panel){
    if(this.busy)return
    const photo=this.photo
    this.panel=panel
    this.input.suspend()
    this.input.enabled=this.input.photo=this.photo
    this.hud.node.hidden=true
    if(this.photo){
      this.chase.beginPhoto(this.motion)
      this.film.reset()
      this.photoExposure=this.settings.exposure
      this.photoAperture=this.settings.focus?.009:0
      this.focusHero=true
    }else if(photo)this.chase.update(.04,this.motion,this.combat.state,true)
    this.menu.show(panel)
    if(this.photo||photo)this.resize()
    this.sound.ui('open')
    this.updateAudio(.02,true)
    this.save(true)
  }
  close() {
    if(!this.panel||!this.patrol.alive)return
    const photo=this.photo
    this.panel=null
    this.input.resume()
    this.input.enabled=true
    this.input.photo=false
    this.hud.enabled=this.visibleHUD
    this.forceHUD=true
    this.menu.hide()
    this.apply()
    this.canvas.focus({preventScroll:true})
    if(photo) {
      this.chase.update(.001,this.motion,this.combat.state,true)
      this.resize()
      this.film.reset()
    }
    this.prev=performance.now()
    this.sound.ui('close')
  }
  finishResult(){
    if(this.panel==='trial'||this.panel==='victory')this.patrol.choose()
    this.close()
  }
  jumpTask(){
    if(!this.patrol.alive&&this.patrol.patrol)void this.travel(this.patrol.task!,true)
    else {
      const p=this.patrol.suggested
      if(!this.patrol.navigation)this.patrol.choose()
      void this.travel(p,true)
    }
  }
  private limit(dt:number){
    if((this.untilEdge-=dt)>0)return
    this.untilEdge=.42
    const m=this.motion
    if(inBounds(m.pos))this.escape.copy(m.pos)
    else{
      flow.subVectors(this.escape,m.pos);flow.y=0
      if(flow.length()<.01)flow.copy(m.forward).negate()
      flow.normalize()
      m.teleport(this.escape,flow)
      m.impulse(to.copy(flow).multiplyScalar(16).add(new T.Vector3(0,12,0)),true)
      this.chase.reset(m)
      this.hud.report('Map boundary','Turn toward New York or New Jersey.',2.7)
    }
  }
  simulate(dt:number,f:Control) {
    const m=this.motion,p=this.patrol,state=this.combat.state
    m.solarLift=(1-lightCycle.night.value)*(1-lightCycle.storm.value)
    f.switchWeb=this.webButton.switch(f,state.active)
    controlsAtPhysicsRate(dt,f,sub=>{
      this.chase.steer(sub,m,f,state)
      if(p.alive&&!state.finisher)m.update(sub,f)
      else if(state.finisher) m.update(sub,{forward:f.forward,move:flow.set(0,0,0)})
      this.combat.step(sub,{strike:f.strike,snare:f.snare&&!f.switchWeb,surge:f.surge,level:p.level,energy:p.energy,alive:p.alive,aim:f.forward})
      p.update(sub)
      return !this.paused
    })
    this.limit(dt)
    if(this.poseTime>0) {
      this.poseTime-=dt
      if(f.move.lengthSq()>.04||f.zip||f.swing||f.jump||f.strike||f.boost||state.active)this.poseTime=0
      this.social.actionPhase=1-this.poseTime/this.phaseLength
    }
    this.flash=Math.max(0,this.flash-dt*2.22)
    const hook=m.anchors[0]
    if(!hook)this.loadedAnchor=undefined
    else if(this.loadedAnchor!==hook&&!m.switchPending&&hook.age>=(hook.flight??castTime(hook.length))&&(hook.tension>.31||hook.age>.265)){
      this.loadedAnchor=hook
      this.feedback(.12+.37*hook.tension,.085,92)
    }
    this.chase.update(dt,m,state)
    if(this.companion&&this.poseTime>0&&!f.yaw&&!f.pitch)this.chase.socialView(m,this.companion,this.social.actionPhase)
    else this.companion=undefined
    if((this.untilSave-=dt)<=0)this.save(true)
  }
  private updateAudio(dt:number,paused:boolean){
    const p=this.motion.pos
    if((this.urbanTimer-=dt)<=0){
      this.urban=Math.min(1,(this.world.tileAt(p.x,p.z)?.buildings.length??0)/115)
      this.urbanTimer=.58
    }
    this.sound.update(dt,{world:this.world.spatial,motion:this.motion,combat:this.combat.state,camera:this.chase.lens,
      pose:this.hero?.poseTiming,
      tile:this.world.tileAt(p.x,p.z),wet:lightCycle.wet.value,cars:this.world.street.audibleCars,
      brush:this.world.street.brush,pursuit:this.world.street.pursuit,incident:this.world.street.incident,
      ground:terrain(p.x,p.z),water:this.world.spatial.water(p.x,p.z),urban:this.urban,
      night:lightCycle.night.value,storm:lightCycle.storm.value,paused})
  }
  updateWorld(dt:number){
    const m=this.motion,p=m.pos,camera=this.chase.lens
    this.world.street.pursuitHeld=this.input.helping
    this.world.street.incidentsEnabled=!this.paused && this.patrol.alive && this.patrol.trial<0 && !this.combat.state.active
    this.world.update(dt,p,m.forward,camera)
    this.sky.dayTime=this.book.time
    this.sky.darken=this.patrol.dark
    this.sky.update(dt,p,camera)
    const perch=m.mode==='perch'
    const heading=perch?Math.atan2(m.forward.x,-m.forward.z)+.30:undefined
    const van=this.world.street.pursuit
    this.webHold=Math.max(0,this.webHold-dt)
    if(this.webHold>0&&van){
      this.webCast.actionPhase=1-this.webHold/.36
      ;(this.webCast.aim as T.Vector3).set(van.x-p.x,van.y+.6-p.y,van.z-p.z).normalize()
    }
    const passerby=m.grounded&&!perch&&!this.combat.state.active?
      (this.poseTime>0?this.companion:this.world.street.nearby):undefined
    this.hero.update(dt,m,this.webHold>0&&van?this.webCast:this.poseTime>0?this.social:this.combat.state.hero,heading,
      this.combat.state.active?(this.combat.state.warning?.enemy??this.combat.state.target)?.position:undefined,
      passerby?this.gaze.set(passerby.x,passerby.y+1.61,passerby.z):undefined)
    this.combat.render(dt,(side,out)=>this.hero.wrist(side,out))
    this.lines.update(dt,m,this.hero,this.canvas.height)
    this.spray.update(dt,m)
    this.world.street.drawRescue(this.hero,this.poseTime>0&&this.social.action==='snare'?this.social.actionPhase:1)
    this.world.street.drawPursuit(this.hero)
    this.updateAudio(dt,false)
  }
  private cancelExposure(){
    this.still=undefined
    this.pendingCapture=false
    this.menu.exposure(0,0)
    this.film.reset()
  }
  draw(dt:number) {
    const m=this.motion,film=this.film,camera=this.chase.lens
    this.world.reflections(dt,m.pos,camera,film.renderer,film.software&&!this.cinematic)
    this.windows?.draw(film.renderer,m.pos,dt)
    film.sun=this.sky.key
    film.haze=this.sky.haze
    film.damage=this.patrol.hurt
    film.boost=this.flash
    film.liveLens=!this.photo
    if(this.photo){
      this.liveFocus.clear()
      film.focusDistance=this.focusHero?camera.position.distanceTo(where.copy(m.pos).add(to.set(0,m.onSurface?.22:m.mode==='perch'?.66:1.04,0))):this.photoFocus
      film.aperture=this.photoAperture
      film.exposure=this.photoExposure
      film.motionBlur=false
    }else{
      const focus=m.mode==='perch'||m.mode==='idle'||m.mode==='charge'
      const distance=camera.position.distanceTo(where.copy(m.pos).add(to.set(0,m.onSurface?.22:m.mode==='perch'?.71:1.06,0)))
      film.focusDistance=this.settings.focus&&focus?distance:0
      film.aperture=m.mode==='perch'?.00153:.00198
      film.exposure=this.settings.exposure
      film.motionBlur=this.settings.blur&&!this.panel
      film.blurFactor=this.combat.state.finisher?.47:.68
      if(this.cinematic){
        const combat=this.combat.state
        const active=combat.active||!!combat.finisher
        const enemy=active?combat.target?.position:undefined
        const friend=this.companion
        // Depth of field depends on axial distance. Euclidean range misses
        // the face when two actors occupy opposite sides of a wide lens.
        const localZ=(p:{x:number;y:number;z:number},height:number)=>
          -where.set(p.x,p.y+height,p.z).applyMatrix4(camera.matrixWorldInverse).z
        const primary=localZ(m.pos,m.onSurface?.22:m.mode==='perch'?.67:1.27)
        const other=friend?localZ(friend,1.55):enemy?localZ(enemy,1.23):0
        const focus=this.liveFocus.track(dt,primary,other<20?other:0,m.vel.length(),camera.fov,
          active?1:0,friend?1:0,film.cut)
        film.focusDistance=this.settings.focus?focus.focus:0
        film.aperture=focus.aperture
        film.blurFactor=active?.61:.83
      }
    }
    film.draw(this.scene,camera,dt,this.still)
    if(this.pendingCapture){
      if(this.still&&++this.still.index<this.still.count){
        this.menu.exposure(this.still.index,this.still.count)
        return
      }
      const name='Highwire - '+district(m.pos)+' - '+Date.now()+'.png'
      const dimensions=this.canvas.width+' × '+this.canvas.height
      this.canvas.toBlob(blob=>{
        if(!blob){this.menu.alert('Could not save this photo. Try a smaller size.');return}
        const link=document.createElement('a')
        link.download=name
        link.href=URL.createObjectURL(blob); link.click()
        window.setTimeout(()=>URL.revokeObjectURL(link.href),2500)
        if(this.photo&&!this.pendingCapture)this.menu.alert('PNG saved · '+dimensions)
      },'image/png')
      const restore=this.photoMode==='print'
      this.cancelExposure()
      if(restore)this.resize()
    }
  }

  tick(dt:number,draw=true){
    if(this.busy||!this.ready||this.stop)return
    if(this.panel&&!this.photo) {
      this.menu.pad(dt)
      if(this.dirty>0&&draw){
        this.dirty--
        this.sky.update(0,this.motion.pos,this.chase.lens)
        this.draw(0)
      }
      return
    }
    this.input.stationary=this.motion.grounded&&this.motion.vel.lengthSq()<1
    const f=this.input.read(dt)
    if(this.photo){
      if(this.pendingCapture){
        if(draw)this.draw(0)
        return
      }
      this.chase.photo(dt,f)
      this.sky.update(0,this.motion.pos,this.chase.lens)
      this.world.maintain(this.motion.pos,this.motion.forward)
      if(draw)this.draw(0)
      return
    }
    if(this.paused)return
    this.simulate(dt,f)
    if(this.paused)return
    this.updateWorld(dt)
    this.hud.inversion=this.hero.inversion??0
    this.hud.inverted=this.hero.inverted
    this.hud.update(dt,this.patrol,this.chase,this.input.mode,this.forceHUD)
    this.forceHUD=false
    if(draw)this.draw(dt)
  }
  private animate=(now:number)=>{
    if(this.stop)return
    const frame=Math.max(0,(now-this.prev)*.001)
    this.prev=now
    if(!document.hidden&&!this.busy){
      if(!this.paused&&this.settings.quality==='auto'&&this.pixels.tick(frame))this.resize()
      this.tick(clamp(frame,.001,.081))
    }
    requestAnimationFrame(this.animate)
  }
  dispose(){
    this.stop=true
    this.controls.abort()
    this.input.dispose();this.menu.dispose();this.world.dispose()
    this.windows?.dispose()
    this.sky.dispose();this.combat.dispose();this.hero?.dispose();this.lines.dispose();this.spray.dispose();this.sound.dispose();this.film.dispose()
  }
}
