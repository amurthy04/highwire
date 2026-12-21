import { MathUtils, Vector3 } from 'three'
import type { MotionInput } from '../motion'

export type Action='zip'|'swing'|'jump'|'boost'|'glide'|'dive'|'evade'|'trick'|'strike'|'snare'|'surge'
export type Command='map'|'pause'|'journal'|'profile'|'controls'|'photo'|'reset'|'home'|'cycle'|'greet'|'snap'|'follow'|'sound'|'capture'|'hud'|'dispatch'|'fullscreen'
const bindings: Record<string,Action> = {
  ShiftLeft:'swing',ShiftRight:'swing',Space:'jump',KeyR:'boost',KeyG:'glide',
  KeyZ:'zip',KeyC:'dive',KeyX:'evade',KeyT:'trick',KeyF:'strike',KeyE:'snare',KeyQ:'surge'
}
const commands:Record<string,Command>={
  KeyY:'dispatch',KeyM:'map',Escape:'pause',KeyP:'photo',KeyJ:'journal',KeyU:'profile',KeyH:'controls',
  KeyV:'reset',Home:'home',Tab:'cycle',KeyB:'greet',KeyN:'snap',KeyL:'follow',
  KeyK:'sound',Enter:'capture',KeyI:'hud',F11:'fullscreen'
}
const nav=['KeyZ','KeyA','KeyD','KeyW','KeyS','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown']
// Only continuous traversal controls can survive an interruption. Never
// replay a menu confirm, combat action or a tap that already ended.
const travelKeys=new Set(['KeyZ','KeyA','KeyD','KeyW','KeyS','KeyG','KeyT','KeyR','KeyC','ShiftLeft','ShiftRight',
  'ArrowUp','ArrowDown','ArrowLeft','ArrowRight'])
export interface Control extends MotionInput {
  strike:boolean;snare:boolean;surge:boolean
  yaw:number;pitch:number;horizontal:number;vertical:number;zoom:number
}
export type PadMode='keyboard'|'touch'|'gamepad'
type BumperWait={age:number,frames:number}

// Allow three polls (50 ms at 60 Hz) for the second bumper. Bound
// the wait in real time on fast displays and during hitches.
function bumperReady(wait:BumperWait,dt:number){
  wait.age+=dt
  wait.frames++
  return wait.age>=.09||wait.age>=.045&&wait.frames>=3
}

export class Input {
  private k=new Set<string>()
  private suspended?:{keys:Set<string>,latched:boolean,holding:boolean}
  private arriving=false
  private pulses=new Set<Action>()
  private sources=new Map<number,Action>()
  private pointer=-1
  // Distinguish free-look drags from a held mouse cast, including in air.
  // Trackpads need a little longer to start a drag while on a perch.
  stationary=false
  private pendingLook?:{id:number,x:number,y:number,age:number,delay:number}
  private bumper?:'glide'|'boost'|'zip'
  private pendingBumper?:BumperWait
  private reelTap?:BumperWait
  private reelPresses=0
  private over=false
  private px=0
  private py=0
  private dx=0
  private dy=0
  private zoom=0
  private joystick=-1
  private ax=0
  private ay=0
  private jx=0
  private jy=0
  private was=new Set<number>()
  private menuButtons=new Set<number>()
  private abort=new AbortController()
  private unlocked=false
  mode:PadMode=matchMedia('(pointer:coarse)').matches?'touch':'keyboard'
  enabled=true
  photo=false
  started=false
  invert=false
  swingToggle=false
  swapMouse=false
  private latched=false
  private holding=false
  sensitivity=1
  gamepad=-1
  onCommand?: (command:Command)=>void
  onGesture?:()=>void
  onBlur?:()=>void
  onPad?: (mode:PadMode)=>void
  frame:Control={
    move:new Vector3(),forward:new Vector3(0,0,-1),strike:false,snare:false,surge:false,
    yaw:0,pitch:0,horizontal:0,vertical:0,zoom:0
  }
  constructor(private canvas:HTMLCanvasElement) {
    const opts={signal:this.abort.signal}
    this.setMode(this.mode,true)
    window.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch')this.setMode('touch')
      else this.setMode('keyboard')
      this.gesture()
    },{capture:true,...opts})
    window.addEventListener('keydown',e=>{
      if(e.altKey||e.metaKey||e.ctrlKey)return
      if(e.target instanceof Element&&e.target.matches('input,textarea,select')&&e.code!=='Escape')return
      if(!((e.code in commands)||(e.code in bindings)||nav.includes(e.code)))return
      if(e.code==='Enter'&&!this.photo)return
      if(this.arriving&&travelKeys.has(e.code)){
        e.preventDefault()
        if(!e.repeat)this.k.add(e.code)
        return
      }
      if(!this.enabled && (!['Escape','KeyM','KeyJ','KeyU','KeyP','KeyH','KeyK','F11'].includes(e.code)))return
      e.preventDefault()
      this.gesture()
      if(e.repeat)return
      this.setMode('keyboard')
      if(commands[e.code]){
        if(e.code==='KeyB')this.k.add(e.code)
        this.onCommand?.(commands[e.code])
        return
      }
      if(bindings[e.code])this.pulse(bindings[e.code])
      this.k.add(e.code)
      if(!this.photo)this.started=true
    },opts)
    window.addEventListener('keyup',e=>{
      this.k.delete(e.code)
      this.suspended?.keys.delete(e.code)
    },opts)
    window.addEventListener('blur',()=>{
      this.clear()
      this.onBlur?.()
    },opts)
    canvas.addEventListener('pointerleave',()=>{this.over=false},opts)
    canvas.addEventListener('contextmenu',e=>e.preventDefault(),opts)
    canvas.addEventListener('pointerdown',e=>{
      if(!this.enabled)return
      if(e.pointerType==='touch' && !this.photo && e.clientX<innerWidth*.39 && this.joystick===-1) {
        this.startStick(e);return
      }
      this.pointer=e.pointerId
      this.px=e.clientX;this.py=e.clientY
      canvas.setPointerCapture(e.pointerId)
      if(e.pointerType!=='touch'&&!this.photo) {
        if(e.button===(this.swapMouse?2:0)){
          this.pendingLook={id:e.pointerId,x:e.clientX,y:e.clientY,age:0,delay:this.stationary?.118:.045}
        }
        else if(e.button===1)this.onCommand?.('cycle')
        else if(e.button===(this.swapMouse?0:2))this.press(e.pointerId,'strike')
      }
      e.preventDefault()
    },opts)
    canvas.addEventListener('pointermove',e=>{
      if(!this.enabled)return
      if(this.joystick===e.pointerId) {
        const x=(e.clientX-this.jx)/48,y=(e.clientY-this.jy)/48,m=Math.max(1,Math.hypot(x,y))
        this.ax=x/m;this.ay=-y/m
        const node=document.querySelector<HTMLElement>('#stick i')
        if(node)node.style.transform='translate('+this.ax*34+'px,'+-this.ay*34+'px)'
        if(m>1||Math.hypot(x,y)>.12)this.started=true
        return
      }
      if(e.pointerId!==this.pointer){
        // On a MacBook one finger can look while Shift handles the web.
        // No pointer lock or click is required. A window re-entry cannot
        // inherit a stale delta from the opposite edge of the screen.
        if(this.pointer===-1&&e.pointerType==='mouse'&&e.isPrimary&&e.buttons===0){
          if(!this.photo&&this.over&&(this.k.has('ShiftLeft')||this.k.has('ShiftRight')||this.latched)){
            this.dx+=e.clientX-this.px
            this.dy+=e.clientY-this.py
          }
          this.px=e.clientX;this.py=e.clientY
          this.over=true
        }
        return
      }
      const start=this.pendingLook
      if(start?.id===e.pointerId&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>4)this.pendingLook=undefined
      const ratio=e.pointerType==='touch'?1.35:1
      this.dx+=(e.clientX-this.px)*ratio
      this.dy+=(e.clientY-this.py)*ratio
      this.px=e.clientX;this.py=e.clientY
    },opts)
    const up=(e:PointerEvent)=>{
      if(this.pendingLook?.id===e.pointerId){
        if(e.type==='pointerup'&&this.enabled&&!this.photo){this.pulses.add('swing');this.started=true}
        this.pendingLook=undefined
      }
      this.sources.delete(e.pointerId)
      if(e.pointerId===this.pointer)this.pointer=-1
      if(e.pointerId===this.joystick)this.stopStick()
    }
    window.addEventListener('pointerup',up,opts)
    window.addEventListener('pointercancel',up,opts)
    canvas.addEventListener('wheel',e=>{
      if(!this.enabled)return
      e.preventDefault()
      this.zoom+=MathUtils.clamp(e.deltaY*.003,-2,2)
    },{passive:false,...opts})
    document.querySelectorAll<HTMLElement>('[data-hold]').forEach(btn=>{
      btn.addEventListener('pointerdown',e=>{
        if(!this.enabled||this.photo)return
        this.press(e.pointerId,btn.dataset.hold as Action)
        btn.setPointerCapture(e.pointerId)
        e.preventDefault()
      },opts)
    })
    window.addEventListener('gamepadconnected',e=>{
      if(this.gamepad!==e.gamepad.index){
        this.bumper=this.pendingBumper=this.reelTap=undefined
        this.was.clear()
        this.menuButtons.clear()
      }
      this.gamepad=e.gamepad.index
    },opts)
    window.addEventListener('gamepaddisconnected',e=>{
      if(this.gamepad===e.gamepad.index){
        this.gamepad=-1
        this.bumper=undefined
        this.was.clear()
        this.setMode('keyboard')
        this.clear()
      }
    },opts)
  }
  private gesture(){
    if(!this.unlocked){this.onGesture?.();this.unlocked=true}
  }
  private startStick(e:PointerEvent){
    this.joystick=e.pointerId; this.jx=e.clientX;this.jy=e.clientY
    this.canvas.setPointerCapture(e.pointerId)
    const node=document.querySelector<HTMLElement>('#stick')
    if(node){node.style.left=this.jx+'px';node.style.top=this.jy+'px';node.hidden=false}
  }
  private stopStick(){
    this.joystick=-1;this.ax=this.ay=0
    const node=document.querySelector<HTMLElement>('#stick')
    if(node)node.hidden=true
  }
  private setMode(mode:PadMode,force=false){
    if(this.mode===mode&&!force)return
    this.mode=mode;document.body.dataset.input=mode
    this.onPad?.(mode)
  }
  private pulse(a:Action){
    if(a==='glide'&&!this.k.has('KeyG')&&this.bumper!=='glide'&&![...this.sources.values()].includes(a)){
      this.reelPresses=Math.min(2,this.reelPresses+1)
    }
    this.pulses.add(a)
  }
  private press(id:number,a:Action){
    this.pulse(a)
    this.sources.set(id,a)
    this.started=true
  }
  private traversalKeys(){
    return new Set(this.photo?[]:[...this.k].filter(code=>travelKeys.has(code)))
  }
  private pad(){
    return this.gamepad>=0?navigator.getGamepads?.()[this.gamepad]:null
  }
  private leaveMenu(){
    // Menu and gameplay share A, B, View, Menu and the D-pad. Ignore
    // held navigation buttons until release, leaving the triggers live.
    const pad=this.pad()
    this.menuButtons.clear()
    if(pad)for(const n of [0,1,8,9,12,13,14,15]){
      if(pad.buttons[n]?.pressed)this.menuButtons.add(n)
    }
    return pad
  }
  suspend(){
    // Keep the original gameplay holds across panel changes. Keyup keeps
    // pruning them even in the map search field, but menus can't add any.
    const held=this.suspended??{keys:this.traversalKeys(),latched:this.latched,holding:this.swingToggle&&this.holding}
    this.clear()
    this.suspended=held
  }
  resume(){
    const held=this.suspended
    this.clear()
    const pad=this.leaveMenu()
    if(!held)return
    this.k=held.keys
    this.latched=this.swingToggle&&held.latched
    this.holding=held.holding&&(this.k.has('ShiftLeft')||this.k.has('ShiftRight')||!!pad?.buttons[7]?.pressed)
  }
  beginTravel(){
    const held=this.traversalKeys()
    if(!this.enabled||this.photo)this.leaveMenu()
    this.clear()
    this.arriving=true
    this.enabled=this.photo=false
    this.k=held
  }
  finishTravel(){
    this.arriving=false
    this.enabled=true
    this.started=this.k.size>0
  }
  clear(){
    this.suspended=undefined
    this.latched=this.holding=false
    // Discard unplayed taps. A held charge or the tail of a zip must
    // survive a pause until we can sample the physical release.
    if(this.pendingBumper)this.bumper=this.pendingBumper=undefined
    this.reelTap=undefined
    this.reelPresses=0
    this.frame.glide=false
    this.pendingLook=undefined
    this.k.clear()
    this.pulses.clear()
    this.sources.clear()
    this.pointer=-1
    this.over=false
    this.stopStick()
    this.dx=this.dy=this.zoom=0
  }

  private readBumpers(left:boolean,right:boolean,dt:number) {
    if(left&&right){
      this.pendingBumper=this.reelTap=undefined
      this.bumper='zip'
      return this.bumper
    }
    if(this.bumper==='zip'){
      if(!left&&!right)this.bumper=undefined
      return
    }
    const single=left?'glide':right?'boost':undefined
    const wait=this.pendingBumper
    if(single!==this.bumper){
      // A solo tap that ended inside the chord window still gets one frame.
      const tap=wait&&this.bumper
      this.bumper=single
      this.pendingBumper=single&&{age:0,frames:0}
      if(tap==='glide'&&this.frame.swing){
        // Give taps and holds the same delay on a web so the zip grace
        // period doesn't eat into the time between two LB presses.
        const earlier=this.reelTap
        this.reelTap=wait
        if(!earlier)return
      }
      return tap
    }
    if(wait){
      if(!bumperReady(wait,dt))return
      this.pendingBumper=undefined
    }
    return single
  }

  get helping(){return this.k.has('KeyB')||this.was.has(13)}
  vibrate(low:number,high:number,duration:number){
    if(this.mode!=='gamepad'||this.gamepad<0||!this.enabled)return
    const motor=navigator.getGamepads?.()[this.gamepad]?.vibrationActuator
    if(!motor?.playEffect)return
    try{
      void motor.playEffect('dual-rumble',{duration,strongMagnitude:Math.min(1,low),
        weakMagnitude:Math.min(1,high),startDelay:0}).catch(()=>{})
    }catch{/* Browsers may disable rumble while a controller is disconnected. */}
  }
  read(dt:number){
    if(this.pendingLook&&(this.pendingLook.age+=dt)>=this.pendingLook.delay){
      this.press(this.pendingLook.id,'swing')
      this.pendingLook=undefined
    }
    const pad=this.pad()
    const down=(n:number)=>pad?.buttons[n]?.pressed&&!this.menuButtons.has(n)
    if(pad){
      // Closing photo mode in this poll restores gameplay keys. Sample
      // those keys and triggers only after the command has taken effect.
      for(const n of this.menuButtons)if(!pad.buttons[n]?.pressed)this.menuButtons.delete(n)
      const edge=(n:number)=>down(n)&&!this.was.has(n)
      if(edge(9))this.onCommand?.('pause')
      if(edge(8))this.onCommand?.('map')
      if(edge(11))this.onCommand?.('cycle')
      if(edge(14))this.onCommand?.('photo')
      if(edge(15))this.onCommand?.('follow')
      if(edge(13))this.onCommand?.('greet')
      if(this.photo&&edge(0))this.onCommand?.('capture')
    }
    const v=(a:string,b:string)=>Number(this.k.has(a))-Number(this.k.has(b))
    let steer=v('KeyD','KeyA')+this.ax
    let forward=v('KeyW','KeyS')+this.ay
    let mx=v('ArrowRight','ArrowLeft'),my=v('ArrowDown','ArrowUp')
    const held=this.pulses
    for(const key of this.k) if(bindings[key])held.add(bindings[key])
    for(const action of this.sources.values())held.add(action)
    if(pad) {
      const axis=(n:number)=>{
        const a=pad.axes[n]??0
        return Math.sign(a)*Math.max(0,Math.abs(a)-.14)/.86
      }
      if(down(7))held.add('swing')
      if(down(6))held.add('dive')
      if(down(0))held.add('jump')
      if(down(1))held.add('evade')
      if(down(2))held.add('strike')
      if(down(3))held.add('snare')
      if(down(10))held.add('trick')
      if(down(12))held.add('surge')
      const bumper=this.enabled&&!this.photo&&this.readBumpers(!!down(4),!!down(5),dt)
      if(bumper)held.add(bumper)
      this.was.clear()
      for(let i=0;i<pad.buttons.length;i++)if(down(i))this.was.add(i)
      const active=Math.abs(axis(0))+Math.abs(axis(1))+Math.abs(axis(2))+Math.abs(axis(3))>.05||this.was.size
      if(active){
        this.gesture()
        this.setMode('gamepad')
        this.started=true
        steer+=axis(0)
        forward-=axis(1)
        mx+=axis(2)*1.42;my+=axis(3)*1.31
      }
    }
    const f=this.frame
    f.horizontal=MathUtils.clamp(steer,-1,1)
    f.vertical=MathUtils.clamp(forward,-1,1)
    f.yaw=(this.dx*.0042+mx*dt*1.8)*this.sensitivity
    f.pitch=-(this.dy*.0035+my*dt*1.29)*this.sensitivity*(this.invert?-1:1)
    f.zoom=this.zoom+v('PageDown','PageUp')*dt*2
    const swing=held.has('swing')
    if(swing&&!this.holding)this.latched=!this.latched
    if(!this.swingToggle||held.has('jump')||this.photo)this.latched=false
    this.holding=swing
    f.swing=this.swingToggle?this.latched:swing
    f.walk=this.k.has('KeyZ')
    f.zip=held.has('zip')
    f.jump=held.has('jump')
    if(this.reelTap){
      if(!f.swing)this.reelTap=undefined
      else if(bumperReady(this.reelTap,dt)){
        held.add('glide')
        this.reelTap=undefined
      }
    }
    // Keyboard and touch can release and re-press between samples.
    // Keep the intervening release visible to the swing controller.
    if(f.swing&&this.reelPresses){
      f.glide=!f.glide
      if(f.glide)this.reelPresses--
    }else{
      f.glide=held.has('glide')
      this.reelPresses=0
    }
    f.boost=held.has('boost')
    f.dive=held.has('dive')
    f.trick=held.has('trick')
    f.evade=held.has('evade')
    f.strike=held.has('strike')
    f.snare=held.has('snare')
    f.surge=held.has('surge')
    this.dx=this.dy=this.zoom=0
    held.clear()
    return f
  }
  dispose(){this.abort.abort()}
}
