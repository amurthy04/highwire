import {Vector3,type PerspectiveCamera} from 'three'
import {icon,el,keycap,safe,type Icon} from './icons'
import type {Patrol,Banner} from '../game/patrol'
import {seconds} from '../game/patrol'
import {distance,meters} from '../game/places'
import {thresholds} from '../game/records'
import {CHAPTERS,LEVELS} from '../game/story'
import {DOSSIER,type CombatState, type Enemy,POWERS} from '../combat/types'
import type {MotionState,MotionWorld,PointTarget} from '../motion'
import {surfaceHeight} from '../motion'
import {CHEST} from '../motion/cable'
import {Radar} from './radar'
import {AnchorSignal,ClimbSignal,GlideSignal,InversionSignal,LaunchSignal,SwitchSignal,ZipSignal,combatGuidance,indicatedSpeed,kickCue,launchWaitHint,rearBearing,rescueAdvice,rescueLabel,
  showingTrick,splitlineHint,swingLesson,trickScore,warningCue,zipBearing,zipLesson} from './guidance'
import type {World} from '../world/stream'
import type {PadMode} from '../engine/input'
import {ChaseCamera} from '../engine/camera'

function power(id:string,name:string,image:Icon,key:string,gamepad:string) {
  return `<div class="power" id="ability-${id}" title="${name}">
  <div class="diamond">${icon(image)}<div class="cool"></div></div><kbd data-key="${key}" data-pad="${gamepad}">${key}</kbd></div>`
}
const hold=(id:string,name:string,image:Icon)=>`<button data-hold="${id}" id="tap-${id}" aria-label="${name}">${icon(image)}<span>${name}</span></button>`
function build(node:HTMLElement) {
  node.innerHTML=`
  <div id="frame-shadow"></div>
  <section id="vitals">
    <button id="insignia" title="Suit and abilities (U)" aria-label="Suit and abilities" data-cmd="profile">${icon('spider')}</button>
    <div id="vitals-stack">
      <div id="top-line"><div class="meter" id="health"><div></div></div><strong id="hp">100</strong></div>
      <div class="meter" id="energy"><div></div></div>
      <div id="rank-line"><span id="level">LVL 1</span><div class="meter" id="experience"><div></div></div><span id="gain"></span></div>
    </div>
  </section>
  <div id="boss" hidden>
    <div id="boss-name"></div>
    <div class="meter"><div id="boss-hp"></div></div>
    <div id="boss-shield"></div>
  </div>
  <div id="tools">
    <button id="task" data-cmd="journal" aria-label="Open missions">
      <div><span id="task-name"></span><span id="task-action"></span></div>
      <div id="task-icon">${icon('objective')}</div>
    </button>
    <button id="pause" data-cmd="pause" aria-label="Pause" title="Pause (Esc)">${icon('pause')}</button>
  </div>
  <div id="point-target" aria-hidden="true" hidden><svg viewBox="0 0 32 32" fill="none">
    <circle class="point-track" id="point-track" cx="16" cy="16" r="11"/>
    <path id="point-guide" stroke="currentColor" opacity=".48" vector-effect="non-scaling-stroke"/>
    <circle id="point-progress" cx="16" cy="16" r="11" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" transform="rotate(-90 16 16)"/>
    <path d="m16 12.8 3.2 3.2-3.2 3.2-3.2-3.2Z" fill="currentColor"/>
  </svg><span id="point-key" hidden><kbd id="point-bind">Z</kbd><span id="point-name">Zip</span></span></div>
  <div id="zip-edge" hidden><kbd data-key="Z" data-pad="LB + RB">Z</kbd>${icon('arrow')}</div>
  <div id="marker" hidden><div class="world-icon">${icon('objective','goal-icon')}${icon('turn','turn-icon')}<i></i></div><div id="meters"></div></div>
  <div id="pursuit" hidden><strong id="pursuit-text"></strong><span id="van-timer"></span><div class="meter"><i></i></div></div>
  <div id="rescue" hidden><b><span>!</span>${icon('arrow')}</b><span id="assist"></span></div>
  <div id="foes"></div>
  <div id="streak" hidden><span id="combo"></span><span>COMBO</span></div>
  <div id="warning" hidden>${icon('threat')}<b id="warn-word"></b><span id="warn-ready" hidden>Ready <kbd data-key="X" data-pad="B">X</kbd></span></div>
  <div id="race" hidden></div>
  <section id="bottom-left">
    <button id="minimap" aria-label="Open map" title="World map (M)" data-cmd="map"><canvas id="radar"></canvas></button>
    <div id="district-line"><kbd data-key="M" data-pad="View">M</kbd><span id="district"></span></div>
  </section>
  <div id="caption" hidden><strong></strong><div></div></div>
  <div id="banner" hidden><span></span><div><b></b><p></p></div></div>
  <div id="charge" hidden><div></div></div>
  <div id="help-box"><div id="prompt"></div></div>
  <section id="powers">
    ${power('glide','Web wings','wing','G','LB')}
    ${power('snare','Web snare','web','E','Y')}
    ${power('surge','Electric pulse','bolt','Q','↑')}
    ${power('strike','Aerial strike','fist','F','X')}
  </section>
  <div id="status"><button data-cmd="controls" aria-label="Controls" title="Controls (H)"><kbd>H</kbd> Controls</button></div>
  <div id="touch-controls">
    ${hold('swing','Swing','swing')}${hold('jump','Jump','jump')}${hold('boost','Launch','bolt')}${hold('glide','Glide','wing')}
    ${hold('strike','Strike','fist')}${hold('snare','Snare','web')}${hold('surge','Pulse','bolt')}${hold('evade','Dodge','level')}
    ${hold('zip','Zip','zip')}
    <button class="hello" data-cmd="greet">Wave</button>
  </div>
  <div id="speed" hidden><strong></strong><span>KM/H</span></div>
  <button id="silent" hidden data-cmd="sound" title="Unmute (K)" aria-label="Unmute">${icon('mute')}</button>
  <div id="reticle" hidden></div>`
}
const text=(id:string,t:string)=>{
  const node=el(id)
  if(node.textContent!==t)node.textContent=t
}
const show=(node:HTMLElement,visible:boolean)=>{if(node.hidden===visible)node.hidden=!visible}
const fraction=(e:HTMLElement,f:number)=>e.style.transform='scaleX('+Math.min(1,Math.max(0,f)).toFixed(4)+')'
const bar=(id:string,f:number)=>fraction(el(id).children[0] as HTMLElement,f)
const tmp=new Vector3(),pos=new Vector3(),loc=new Vector3()
function projected(p:Vector3,lens:PerspectiveCamera,w:number,h:number){
  tmp.copy(p).applyMatrix4(lens.matrixWorldInverse)
  const behind=tmp.z>0
  let x=tmp.x/Math.max(.1,Math.abs(tmp.z))*lens.projectionMatrix.elements[0]*w*.5
  let y=-tmp.y/Math.max(.1,Math.abs(tmp.z))*lens.projectionMatrix.elements[5]*h*.5
  if(behind){
    const scale=2*w/Math.max(.01,Math.hypot(x,y))
    x=(Math.abs(x)<.01?1:x)*scale
    y*=scale
  }
  const xmax=w*.5-Math.min(65,w*.12),ymax=h*.5-Math.min(142,h*.22)
  const f=Math.min(1,xmax/(Math.abs(x)+.001),ymax/(Math.abs(y)+.001))
  return loc.set(x*f+w*.5,y*f+h*.5,f)
}
function place(nd:HTMLElement,p:Pick<Vector3,'x'|'y'>,dy=0){
  nd.style.transform='translate3d('+p.x.toFixed(1)+'px,'+(p.y+dy).toFixed(1)+'px,0)'
}

/** Keep one bearing on approach, then follow the actual lock as it moves.
 * Without a lock, keep the first surviving patrol member as a stable aim. */
function missionContact(c:CombatState){
  if(c.target&&c.target.hp>0)return c.target
  return c.enemies.find(e=>e.engaged&&e.hp>0)??c.enemies.find(e=>!e.parentId&&e.hp>0)
}

/** Look at the live objective without changing the player's route.
 * An incidental rescue never takes over a custom pin or a race. */
export function followTarget(player:Patrol,street:Pick<World['street'],'incident'|'pursuit'>){
  const obj=player.objective,c=player.arena.state,p=player.actor.pos
  if(player.book.tracked||player.trial>=0)return obj
  const {pursuit,incident}=street
  if(pursuit?.phase==='chase'||pursuit?.phase==='braking')return pursuit
  const contact=missionContact(c)
  if(!c.active&&incident&&incident.remaining>0){
    const range=contact?contact.position.distanceTo(p):obj?meters(p,obj):Infinity
    if(Math.hypot(meters(p,incident),incident.y-p.y)<range)return incident
  }
  return contact?.position??obj
}

/** The source is the firing enemy, which can differ from the selected
 * lock. Use the actual frustum so an onscreen foe keeps the short cue. */
export function attackDirection(source:Pick<Enemy,'position'|'radius'>,lens:PerspectiveCamera){
  const {x,y,z}=tmp.copy(source.position).applyMatrix4(lens.matrixWorldInverse)
  const m=lens.projectionMatrix.elements
  // A large charging foe may still fill the screen as its center
  // crosses the edge. Test its body against both pairs of side planes.
  const side=Math.abs(x*m[0])-source.radius*Math.hypot(m[0],1)
  const height=Math.abs(y*m[5])-source.radius*Math.hypot(m[5],1)
  if(Math.max(side,height)<=-z)return ''
  if(z>=Math.max(Math.abs(x),Math.abs(y)))return 'behind'
  if(height>side)return y>0?'above':'below'
  return x>0?'right':'left'
}

function missionLabel(horizontal:number,rise:number,behind:boolean){
  const steep=Math.abs(rise)>Math.max(6,horizontal*.32)
  const elevation=steep?(rise>0?'Above':'Below'):''
  const hint=behind?'Behind'+(steep?(rise>0?' ↑':' ↓'):''):elevation
  return (hint?hint+' · ':'')+distance(Math.hypot(horizontal,rise))
}

const framed=(e:Enemy,clip:number)=>e.distance<126&&clip>.99

/** Project one live mission bearing, or yield to the in-frame combat HUD. */
export function missionBearing(player:Patrol,world:MotionWorld,lens:PerspectiveCamera,w:number,h:number,obj=player.objective){
  const p=player.actor.pos,c=player.arena.state,m=player.task,pin=!!player.book.tracked
  if(!obj||c.finisher)return
  const fight=!pin&&!!m?.foes
  const enemy=fight?missionContact(c):undefined
  const goal=enemy?.position??obj
  const d=meters(p,goal)
  // Keep the story on the radar while exploring another city. An
  // explicit map pin, a race or a selected replay still gets a bearing.
  const distantStory=d>1000&&!pin&&player.trial<0&&!player.patrol&&player.replay<0&&!player.atFight
  if(distantStory)return
  // Match the arena's chest-to-target range. Pins and gate crossings
  // are horizontal triggers, independent of the icon's display height.
  let y=p.y+Math.min(d*.028,500),rise=0
  if(enemy)y=enemy.position.y
  else if(d<320){
    y=fight?Math.max(surfaceHeight(world,obj.x,obj.z,Infinity,1.34)+5.2,m.altitude??0):
      Math.max(surfaceHeight(world,obj.x,obj.z)+5.8,p.y)
  }else if(fight&&m.altitude!=null)y=m.altitude
  if(fight&&(enemy||d<320||m.altitude!=null))rise=y-(p.y+1.05)
  const q=projected(pos.set(goal.x,y,goal.z),lens,w,h)
  // The reticle owns in-frame targets. Return the diamond on the
  // same frame the reticle clips, even directly overhead.
  const inCombat=c.active&&enemy&&(enemy.engaged||enemy===c.target)
  if(d*d+rise*rise<49||inCombat&&framed(enemy,q.z))return
  let behind=false
  if(q.z<1){
    const a=lens.matrixWorld.elements,dx=goal.x-a[12],dz=goal.z-a[14]
    const lateral=dx*a[10]-dz*a[8],rear=dx*a[8]+dz*a[10]
    // A few steps below a sentry can flip its compass bearing by
    // 180°. For a near-vertical target keep its projected direction.
    if(!fight)q.y=Math.max(Math.min(h*.635,q.y),h*.285)
    if(rear>0&&Math.abs(rise)<=d*1.8)behind=rearBearing(q,w,h,lateral,rear,true)
    else if(!fight&&q.x>w*.39&&q.x<w*.61)q.x=w*.675
  }
  return {x:q.x,y:q.y,z:q.z,behind,fight,label:missionLabel(d,rise,behind)}
}

type DriverArea={top:number;bottom:number;waypointX:number;waypointY:number;edge:boolean}

// Keep each marker on its own horizontal bearing. An upper edge cue can
// rise between the corner displays. Hide a fixed waypoint during the
// crossing only if neither row is free.
function stackDriver(x:number,labelX:number,y:number,w:number,h:number,area:DriverArea,offscreen=false){
  const {top,bottom,waypointX,waypointY}=area
  let pinY:number|undefined=waypointY
  if(Math.abs(labelX-waypointX)<180&&y>waypointY-55&&y<waypointY+68){
    const center=w>640&&Math.abs(waypointX-w*.5)<w*.08
    const minPin=center?30:w<=640&&h>w?90:76
    if(area.edge&&waypointY<h*.5&&y-64>=minPin)pinY=Math.min(waypointY,y-64)
    else if(waypointY-55>=top)y=waypointY-55
    else if(offscreen&&waypointY+68<=bottom)y=waypointY+68
    else pinY=undefined
  }
  return {x,y,labelX,pinY}
}

/** Keep the exclamation over the actual vehicle. Only the text needs a
 * wide side margin. A roof inside that margin is still in the picture. */
export function driverMarker(car:Pick<Vector3,'x'|'y'|'z'>,actor:Pick<MotionState,'pos'|'mode'>,
    lens:PerspectiveCamera,w:number,h:number,area:DriverArea){
  const roof=tmp.set(car.x,car.y+1.9,car.z).project(lens)
  if(!(Math.max(Math.abs(roof.x),Math.abs(roof.y),Math.abs(roof.z))<=1))return
  const x=Math.max(12,Math.min(w-12,(1+roof.x)*w*.5)),roofY=(1-roof.y)*h*.5
  const pad=Math.min(104,w*.33),labelX=Math.max(pad,Math.min(w-pad,x))
  // Leave the 25 px distance pill clear of the roof and the player's
  // head. The shoulder camera can shift or shorten alongside a wall.
  tmp.copy(actor.pos)
  tmp.y+=actor.mode==='perch'?1.35:1.85
  tmp.applyMatrix4(lens.matrixWorldInverse)
  const scale=h*.5*lens.projectionMatrix.elements[5]/Math.max(1,-tmp.z)
  const headX=w*.5+scale*tmp.x,headY=h*.5-scale*tmp.y
  const nearHead=Math.abs(labelX-headX)<pad+scale*.3
  const {top,bottom}=area
  let y=Math.max(top,Math.min(bottom,roofY-38))
  if(nearHead&&y<headY+scale*.55+21)y=Math.max(top,Math.min(y,headY-33))
  return stackDriver(x,labelX,y,w,h,area)
}

/** In a close shoulder view a wall plant can bring the mask into the
 * notification row. Reserve the upper body and the banner's 8 px slide. */
export function deferDiscovery(m:Pick<MotionState,'pos'|'mode'|'braced'>,lens:PerspectiveCamera,h:number,
    box:{radius:number;top:number;bottom:number}){
  if(!m.braced&&m.mode!=='plant'&&m.mode!=='zip'&&m.mode!=='wallrun'&&m.mode!=='spring')return false
  tmp.copy(m.pos)
  tmp.y+=1.6
  tmp.applyMatrix4(lens.matrixWorldInverse)
  const scale=h*.5*lens.projectionMatrix.elements[5]/Math.max(1,-tmp.z)
  const y=h*.5-scale*tmp.y
  return Math.abs(tmp.x*scale)<box.radius+scale*.47&&y-scale*.34<box.bottom&&y+scale*.52>box.top-8
}

/** The diamond stays on the exposed lip, including during an overlap.
 * Only the outer preview ring fades across the projected torso and legs.
 * An active pull always retains its full contact and timing marks. */
export function zipSight(m:Pick<MotionState,'mode'|'pos'|'vel'>,point:PointTarget,lens:PerspectiveCamera,w:number,h:number){
  const q=tmp.copy(point.pin??point.pos).project(lens)
  const x=(q.x+1)*w*.5,y=(1-q.y)*h*.5,z=q.z,size=Math.min(w,h)
  const radius=m.mode==='zip'?Math.max(15,Math.min(26,.02*size)):Math.max(10.5,Math.min(18,.01375*size))
  let separation=Infinity,dx=0,reach=0
  if(m.mode==='dive'||(m.mode==='swing'||m.mode==='fall'||m.mode==='glide')&&m.vel.lengthSq()>20*20){
    tmp.copy(m.pos);tmp.y+=1
    tmp.applyMatrix4(lens.matrixWorldInverse)
    const scale=.5*h*lens.projectionMatrix.elements[5]/Math.max(1,-tmp.z)
    dx=x-(.5*w+tmp.x*scale)
    const dy=y-(.5*h-tmp.y*scale)
    separation=Math.hypot(dx/(.45*scale+radius),dy/(.83*scale+radius))
    reach=.9*scale+8
  }
  const t=Math.max(0,Math.min(1,(1.24-separation)/.54))
  return {x,y,z,radius,separation,cover:t*t*(3-2*t),dx,reach}
}

/** A surface can move several metres closer between targeting probes.
 * Measure the remaining range from the current chest to the visible pin. */
export function zipSurface(p:Vector3,point:PointTarget,compact=false){
  const name=point.kind==='wall'?'Wall':point.kind==='ledge'?'Ledge':point.kind==='rail'?'Perch':'Fixture'
  if(compact)return name
  const a=point.pin??point.pos
  return name+' · '+Math.round(Math.hypot(a.x-p.x,a.y-p.y-CHEST,a.z-p.z))+' m'
}

/** Keep the caption on a consistent side even when the sight crosses
 * the centre of the body. Reserve the leader as well as the text. */
export function zipCaption(q:ReturnType<typeof zipSight>,w:number,width:number,free:(x:number,half:number)=>boolean){
  for(const side of [1,-1]){
    const offset=q.reach?Math.max(q.radius+7,q.reach-side*q.dx):0
    const half=(offset+width)*.5,x=q.x+side*half
    if(x>=half&&x+half<=w&&free(x,half))return {offset,side}
  }
}

export class Hud {
  readonly node=el('hud')
  private radar:Radar
  private captions=0
  private queue:Banner[]=[]
  private bannerTime=0
  private noticeBounds={w:0,h:0,top:0,bottom:0,radius:0,header:false,objective:'',detail:''}
  private corners={w:0,h:0,touch:false,left:0,right:0,mapTop:0,buttonsTop:0,
    captionTop:0,captionBottom:0,captionX:0,captionRadius:0}
  private message=''
  private combatTip=false
  private coachCombat=false
  private hitSide=''
  private rescueTurn=false
  private driverTip=''
  private threats=new Map<string,HTMLElement>()
  private healthRows:number[]=[]
  private speedTime=0
  private displaySpeed=NaN
  private anchorSignal=new AnchorSignal()
  private climb=new ClimbSignal()
  private wings=new GlideSignal()
  private zipSignal=new ZipSignal()
  private launchSignal=new LaunchSignal()
  inversion=0
  inverted?:boolean
  private pull=new InversionSignal()
  private web=new SwitchSignal()
  private anchorReady?:boolean
  private pointTime=0
  private pointInView=false
  private pointX=-Infinity
  private pointY=0
  private lastMode=''
  private gainTimer=0
  private lastGain=0
  private guide=0
  private lastObjective=''
  private waypointX=-Infinity
  private waypointY=0
  private nameTime=0
  private showAt=0
  private visible=true
  private lastHint=''
  private readouts=4
  private routeTime=0
  showVelocity=false
  constructor(private world:World) {
    build(this.node)
    this.radar=new Radar(world,el('radar'),el('district'))
  }
  get enabled(){return this.visible}
  set enabled(v:boolean){this.visible=v;this.node.hidden=!v}
  hitFrom(enemy:Enemy,lens:PerspectiveCamera){
    this.hitSide=attackDirection(enemy,lens)
  }
  private approach(m:MotionState){
    const car=this.world.street.incident
    return car?rescueAdvice(meters(m.pos,car),m.pos.y-car.y,m.grounded&&m.mode!=='perch'):''
  }
  driverHelp(m:MotionState){
    const advice=this.approach(m)
    // Only the live marker owns the changing distance.
    this.report('Driver',advice||'Get a clear view of the driver.',2.25)
    this.driverTip=advice
  }
  report(title:string,detail:string,seconds=3) {
    const node=el('caption')
    this.combatTip=false
    this.driverTip=''
    node.children[0].textContent=title
    node.children[1].textContent=detail
    this.captions=seconds
    this.corners.w=0
    node.hidden=false
  }
  banner(b:Banner) {
    this.queue.push(b)
    if(this.queue.length>4)this.queue.shift()
  }
  clear(){
    this.queue=[]
    this.combatTip=false
    this.driverTip=''
    this.hitSide=''
    this.rescueTurn=false
    this.message=''
    this.captions=this.bannerTime=0
    this.guide=0
    this.nameTime=this.showAt=0
    this.lastHint=''
    this.readouts=4
    this.routeTime=this.speedTime=0
    this.launchSignal.clear()
    this.displaySpeed=NaN
    this.pointInView=false
    this.anchorSignal.update(undefined,0)
    this.zipSignal.update(undefined,0)
    this.node.classList.remove('explore','no-route')
    el('banner').hidden=el('caption').hidden=true
  }
  private notify(dt:number,mode:PadMode){
    if(this.captions>0&&(this.captions-=dt)<=0)el('caption').hidden=true
    const node=el('banner')
    if(this.bannerTime>0){
      // Let a deferred discovery finish once the wall clears, but never
      // hold up an incoming mission or combat notice.
      if(node.hidden&&this.queue.length)this.bannerTime=0
      else if(!node.hidden&&(this.bannerTime-=dt)<=0)node.hidden=true
    }
    if(this.bannerTime<=0&&this.queue.length){
      const b=this.queue.shift()!
      node.children[0].innerHTML=icon(b.icon)
      node.children[1].children[0].textContent=b.name
      const detail=node.children[1].children[1]
      if(b.icon==='level'&&b.detail===LEVELS[1].ability)detail.innerHTML=splitlineHint(mode)
      else detail.textContent=b.detail
      node.dataset.color=b.icon
      this.noticeBounds.w=0
      this.bannerTime=b.time
      node.hidden=false
    }
  }
  private target(e:Enemy,combat:CombatState,lens:PerspectiveCamera,w:number,h:number){
    let label=this.threats.get(e.id)
    // Off-duty sentries share the mission marker's bearing on approach.
    // Hand over to the combat HUD only when the encounter starts.
    const selected=combat.target===e
    if(!combat.active||!e.engaged&&!selected||e.hp<=0){
      if(label)label.hidden=true
      return
    }
    if(!label){
      label=document.createElement('div')
      label.className='foe'
      label.innerHTML='<div class="foe-hp"><i></i></div><div class="corner"></div>'
      label.style.setProperty('--hue',DOSSIER[e.kind].color)
      el('foes').append(label)
      this.threats.set(e.id,label)
    }
    const point=projected(pos.copy(e.position),lens,w,h)
    const boss=e.kind!=='sentry'&&e.engaged
    // The boss already has a fixed health bar. Give close attacks an
    // unobstructed silhouette and keep the reticle for remote targeting.
    const closeQuarters=boss&&selected&&e.distance<=8
    show(label,!closeQuarters&&framed(e,point.z))
    if(label.hidden)return
    label.classList.toggle('locked',selected)
    label.classList.toggle('close',selected&&combat.canStrike)
    label.classList.toggle('guard',e.shield>.015)
    const size=Math.min(114,Math.max(20,h*e.radius/Math.max(e.distance,2)*.63))
    place(label,point)
    const hp=label.children[0] as HTMLElement
    hp.hidden=boss
    if(!boss){
      // Reserve 41×5 px + a gutter above the locked target first. Use
      // projected positions so no DOM measurement stalls the frame.
      const rows=this.healthRows
      let y=point.y-size-16
      for(let i=0;i<rows.length;i+=2){
        if(Math.abs(rows[i]-point.x)<44&&Math.abs(rows[i+1]-y)<9){
          y=rows[i+1]-10
          i=-2
        }
      }
      rows.push(point.x,y)
      hp.style.top=(y-point.y)+'px'
    }
    fraction(hp.children[0] as HTMLElement,e.hp/e.maxHp)
    const corners=label.children[1] as HTMLElement
    corners.style.width=corners.style.height=(size*2)+'px'
  }
  private get bannerVisible(){return this.bannerTime>0&&!el('banner').hidden}
  private placeBanner(player:Patrol,lens:PerspectiveCamera,w:number,h:number,detail:string){
    if(this.bannerTime<=0||this.node.hidden)return
    const box=this.noticeBounds,banner=el('banner'),pin=banner.dataset.color==='pin'
    const header=pin&&!player.arena.state.active&&player.trial<0&&!this.world.street.pursuit
    // Measure only on a new notice, resize or change of task. A landmark
    // can share the top row if it fits between health and the mission.
    if(box.w!==w||box.h!==h||box.header!==header||header&&(box.objective!==this.lastObjective||box.detail!==detail)){
      box.w=w;box.h=h;box.header=header;box.objective=this.lastObjective;box.detail=detail
      banner.hidden=false
      banner.style.top=''
      box.radius=banner.offsetWidth*.5
      box.top=banner.offsetTop
      const height=banner.offsetHeight
      if(header){
        const health=el('vitals'),tools=el('tools'),pad=box.radius+10
        if(w*.5-pad>health.offsetLeft+health.offsetWidth&&w*.5+pad<tools.offsetLeft){
          box.top=Math.max(8,health.offsetTop)
          banner.style.top=box.top+'px'
        }
      }
      box.bottom=box.top+height
    }
    show(banner,!pin||!deferDiscovery(player.actor,lens,h,box))
  }
  private clearOfBanner(q:Pick<Vector3,'x'|'y'|'z'>,w:number,pad:number){
    if(!this.bannerVisible||this.node.hidden)return true
    const box=this.noticeBounds
    const side=q.x-w*.5,limit=box.radius+pad
    if(q.y<box.top-46||q.y>box.bottom+18||Math.abs(side)>=limit)return true
    // Edge indicators may slide along the margin. Never move a pin that
    // points at an actual building or put it under the notice.
    if(q.z>=1||Math.abs(side)<w*.1||limit>w*.5-65)return false
    q.x=w*.5+Math.sign(side)*limit
    return true
  }
  private cornerBounds(w:number,h:number){
    // Sample geometry only on a resize, a new caption or a change of
    // input device. The Dodge button extends left of the touch grid.
    const b=this.corners,touch=this.lastMode==='touch'
    if(b.w!==w||b.h!==h||b.touch!==touch){
      const map=el('bottom-left'),buttons=el(touch?'touch-controls':'powers')
      b.w=w;b.h=h;b.touch=touch
      b.left=map.offsetLeft+map.offsetWidth+6
      b.right=buttons.offsetLeft+(touch?el('tap-evade').offsetLeft:-12)-6
      b.mapTop=map.offsetTop
      b.buttonsTop=buttons.offsetTop-(touch?0:10)
      const caption=el('caption')
      b.captionTop=caption.offsetTop
      b.captionBottom=b.captionTop+caption.offsetHeight
      b.captionX=caption.offsetLeft
      b.captionRadius=caption.offsetWidth*.5
    }
    return b
  }
  private fitContact(q:{x:number;y:number;behind:boolean},w:number,h:number,pad:number,c:CombatState){
    if(this.node.hidden)return
    const b=this.cornerBounds(w,h)
    // Leave space for the arrow and distance pill below the diamond.
    q.x=Math.max(pad,Math.min(w-pad,q.x))
    // The lower return badge can slide between the corner controls,
    // even when the touch grid extends across the middle of the screen.
    if(q.behind&&b.right-b.left>2*pad)
      q.x=Math.max(b.left+pad,Math.min(b.right-pad,q.x))
    let bottom=Math.min(h-90,q.x-pad<b.left?b.mapTop-51:h,q.x+pad>b.right?b.buttonsTop-51:h)
    let top=w<=640&&h>w?90:76
    const across=Math.abs(q.x-w*.5)
    if(w<=640&&across<w*.275+pad&&c.active&&c.enemies.some(e=>e.engaged&&e.kind!=='sentry'&&e.hp>0))top=131
    if(this.captions>0&&across<pad+w*.28){
      if(b.captionBottom<h*.5)top=Math.max(top,b.captionBottom+21)
      else bottom=Math.min(bottom,b.captionTop-(q.behind?23:50))
    }
    const warning=h*(w<=830||h<=545?.32:.31)
    if((c.warning||this.hitSide)&&across<pad+184&&Math.max(top,q.y)>warning-47&&Math.min(bottom,q.y)<warning+63){
      if(top<=warning-47)bottom=Math.min(bottom,warning-47)
      else top=Math.max(top,warning+63)
    }
    if(top>bottom){
      // In a short landscape viewport only the side margins are free.
      q.x=q.x<w*.5?pad:w-pad
      q.y=92
    }else q.y=Math.max(top,Math.min(bottom,q.y))
  }
  private objective(player:Patrol,lens:PerspectiveCamera,w:number,h:number){
    const p=player.actor.pos,obj=player.objective,m=player.task,b=player.book
    const c=player.arena.state
    const pin=!!b.tracked
    const label=pin?b.tracked!.name:obj&&m?m.title:'Free roam'
    text('task-name',label)
    let detail=pin?'Custom waypoint':obj&&m?m.action:'Open missions'
    if(obj&&!pin&&m?.trail)detail+=(player.step?'   '+player.step+'/'+m.trail.length:'')
    if(obj&&!pin&&m?.foes&&player.wave>1)detail+='   '+Math.min(player.killCount,player.wave)+'/'+player.wave
    if(c.active&&c.target?.kind==='doom'&&c.target.shield<=.01)detail='Defeat Doctor Doom'
    text('task-action',detail)
    if(this.lastObjective!==label+' '+pin){
      this.lastObjective=label+' '+pin
      el('task-icon').innerHTML=icon(pin?'pin':!obj?'map':'objective')
      this.node.style.setProperty('--nav',pin?'#85eeff':'#ffce55')
    }
    this.placeBanner(player,lens,w,h,detail)
    const marker=el('marker')
    this.waypointX=-Infinity
    const q=missionBearing(player,this.world.spatial,lens,w,h,obj)
    if(!q){marker.hidden=true;return}
    const {behind,fight}=q
    // The camera moves from shoulder to centre and may shorten its arm
    // next to a wall. Place the icon above the projected silhouette when
    // flying towards the objective, retaining its exact horizontal bearing.
    if(q.z>=1){
      const perch=player.actor.mode==='perch'
      tmp.copy(p);tmp.y+=perch?.62:1.02
      tmp.applyMatrix4(lens.matrixWorldInverse)
      const pixels=.5*h*lens.projectionMatrix.elements[5]/Math.max(1.,-tmp.z)
      const x=w*.5+pixels*tmp.x,y=h*.5-pixels*tmp.y
      const rx=Math.min(.30*w,32+pixels*(perch?.91:1.07))
      const ry=Math.min(.29*h,19+pixels*(perch?.76:1.03))
      const dx=Math.abs(q.x-x)/rx
      if(dx<1.2&&q.y>y-ry-32&&q.y<y+ry+20){
        const weight=1-Math.min(1,Math.max(0,(dx-.85)/.35))
        const ceiling=Math.max(h*.16,y-ry-31)
        const floor=Math.min(h*.805,y+ry+17)
        const dest=q.y<y+ry*.71?ceiling:floor
        q.y+=(dest-q.y)*weight*weight*(3.-2.*weight)
      }
    }
    const edge=q.z<1&&!behind,angle=Math.atan2(q.y-h*.5,q.x-w*.5)
    const turnRight=behind&&q.x>w*.5+3
    const pad=behind?76:fight?53:38
    if(fight||behind)this.fitContact(q,w,h,pad,c)
    // Portrait captions sit well above the touch buttons. Keep both the
    // pin and distance clear while the two-line rescue call is visible.
    if(!behind&&this.captions>0&&w<=640&&h>w)q.y=Math.min(q.y,h-Math.max(183,.23*h)-119)
    if(!this.clearOfBanner(q,w,pad)){marker.hidden=true;return}
    marker.hidden=false
    marker.classList.toggle('behind',behind)
    marker.classList.toggle('right',turnRight)
    marker.classList.toggle('edge',edge)
    marker.style.setProperty('--angle',angle+'rad')
    el('meters').style.top=edge&&Math.sin(angle)>.68?'26px':''
    this.waypointX=q.x;this.waypointY=q.y
    place(marker,q)
    text('meters',q.label)
  }
  private placeAid(aid:HTMLElement,target:Pick<Vector3,'x'|'y'|'z'>,w:number,h:number,van:boolean,lens:PerspectiveCamera,m:MotionState){
    // The icon extends 21px above its origin and the distance pill 25px
    // below it. Leave a clear band between messages and corner controls.
    const edge=Math.min(104,w*.33)
    const top=Math.min(h*.41,Math.max(h<375&&!van?80:94,h*.235,this.bannerVisible?h*.18+94:0,van?h*.28+56:0))
    const touch=this.lastMode==='touch'
    const captionEdge=w<=640?h-Math.max(183,.23*h)-114:h*(touch?.69:.83)-98
    const bottom=Math.max(top,Math.min(h*.665,h-186,this.captions>0?captionEdge:h))
    const marker=el('marker')
    const area={top,bottom,waypointX:this.waypointX,waypointY:this.waypointY,
      edge:!this.bannerVisible&&marker.classList.contains('edge')}
    // A caption on the shortest landscape phones leaves one line below
    // the header. Keep the text over the car and omit the optional icon.
    const compact=this.captions>0&&w<=640&&w>h&&h<375
    let driver=van?undefined:driverMarker(target,m,lens,w,h,compact?{...area,top:58,bottom:58}:area)
    show(aid.firstElementChild as HTMLElement,!driver||!compact)
    if(driver)aid.classList.remove('edge')
    else{
      const point=projected(pos.set(target.x,target.y+(van?3.5:1.9),target.z),lens,w,h)
      const a=lens.matrixWorld.elements,dx=target.x-m.pos.x,dz=target.z-m.pos.z
      const lateral=dx*a[10]-dz*a[8],rear=dx*a[8]+dz*a[10]
      const clipped=point.z<1
      const behind=clipped&&rearBearing(point,w,h,lateral,rear)
      this.rescueTurn=clipped&&Math.hypot(dx,dz)>=8&&(rear>0||Math.abs(lateral)>-rear*.5)
      aid.classList.toggle('edge',clipped)
      if(clipped)aid.style.setProperty('--bearing',Math.atan2(rear,lateral)+'rad')
      let x=Math.max(edge,Math.min(w-edge,point.x))
      const y=Math.max(top,Math.min(bottom,point.y-(van?9:18)))
      if(!behind&&clipped&&Math.abs(x-w*.5)<w*.13)x=Math.max(edge,Math.min(w-edge,w*(x<w*.5?.31:.69)))
      if(van){
        el('assist').style.left=''
        place(aid,{x,y})
        return
      }
      driver=stackDriver(x,x,y,w,h,area,true)
    }
    el('assist').style.left=(driver.labelX-driver.x)+'px'
    if(driver.pinY===undefined)marker.hidden=true
    else if(driver.pinY!==this.waypointY){
      this.waypointY=driver.pinY
      place(marker,{x:this.waypointX,y:this.waypointY})
    }
    place(aid,driver)
  }
  /** Check the ring, binding and edge arrow separately. A caption may be
   * above the player on a short phone, or off-centre in touch mode. */
  private clearForPoint(x:number,y:number,w:number,h:number,rx:number,ry=rx){
    if(this.node.hidden)return true
    const b=this.cornerBounds(w,h),bottom=y+ry
    if(y<Math.max(72,h*.13)&&(w<=720||Math.abs(x-w*.5)+rx>w*.17))return false
    if(x-rx<b.left&&bottom>b.mapTop||x+rx>b.right&&bottom>b.buttonsTop)return false
    if(!b.touch){
      // The hint rises above the controls in portrait. In short landscape
      // windows the speed readout sits above the radar instead of beside it.
      const hintHeight=Math.max(34,Math.min(52,w*.028))
      const hintTop=w<548?b.buttonsTop-48:Math.min(h-64,h*.94-hintHeight)
      if(bottom>hintTop)return false
      const stacked=w>=548&&w<=640
      if(x-rx<b.left+(stacked?0:w<=904?84:105)&&bottom>h-(stacked?160:84))return false
    }
    if(this.captions>0&&bottom>b.captionTop&&y-ry<b.captionBottom&&Math.abs(x-b.captionX)<rx+b.captionRadius)return false
    if(this.bannerVisible){
      const box=this.noticeBounds
      // The banner slides down 8px as it appears.
      if(bottom>box.top-8&&y-ry<box.bottom&&Math.abs(x-w*.5)<rx+box.radius)return false
    }
    return true
  }
  private aimPoint(dt:number,m:MotionState,lens:PerspectiveCamera,w:number,h:number,blocked:boolean,mode:PadMode,hints:boolean,quietEdge:boolean){
    const pulling=m.mode==='zip',planted=m.mode==='plant'
    const point=planted?m.nextPoint:m.pointTarget,marker=el('point-target')
    const available=!!point&&!blocked&&m.mode!=='spring'&&m.mode!=='charge'
    const steady=this.zipSignal.update(available?point.id:undefined,dt)
    const direction=el('zip-edge')
    let arrow=''
    this.pointInView=false
    this.pointX=-Infinity
    if(pulling||planted||m.mode==='spring')this.pointTime=8
    const q=available?zipSight(m,point,lens,w,h):undefined
    if(q){
      const {x,y,radius}=q
      const pinWidth=el('marker').classList.contains('behind')?78:54
      const nearPin=Math.abs(x-this.waypointX)<pinWidth+radius&&Math.abs(y-this.waypointY-8)<35+radius
      const margin=pulling?radius+3:32
      const outside=x<=margin||x>=w-margin||y<=margin||y>h*.88
      const quiet=!showingTrick(m)&&!nearPin
      if(q.z>=-1&&q.z<=1&&!outside&&(pulling||quiet)&&this.clearForPoint(x,y,w,h,radius+3)){
        // Hide the distant waypoint for just the crossing. Moving a
        // launch marker even a few pixels can indicate a different rail.
        if(nearPin)el('marker').hidden=true
        this.pointInView=true
        this.pointX=x;this.pointY=y
        this.pointTime=Math.min(8,this.pointTime+dt)
        marker.style.transform='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0)'
        marker.classList.toggle('pulling',pulling)
        marker.classList.toggle('primed',!!m.pointPrimed)
        marker.classList.toggle('timed',pulling&&!!m.pointWindow)
        const progress=pulling?Math.max(0,Math.min(1,m.phase)):0
        el('point-progress').style.strokeDashoffset=(1-progress).toFixed(3)
      }else if(quietEdge&&outside&&q.z>=-1&&q.z<=1){
        const looking=m.mode==='glide'||m.mode==='fall'||m.mode==='jump'||m.mode==='perch'||m.mode==='idle'||m.mode==='run'
        if(pulling||hints&&looking&&steady&&!m.swingHeld){
          const edge=zipBearing(x,y,w,h)
          const clear=mode==='touch'||this.clearForPoint(edge.x,edge.y,w,h,pulling?14:mode==='gamepad'?43:23,13)
          if(clear&&(Math.abs(edge.x-this.waypointX)>118||Math.abs(edge.y-this.waypointY)>54)){
            arrow=edge.arrow
            place(direction,edge)
            direction.style.setProperty('--angle',edge.angle+'rad')
            direction.classList.toggle('pulling',pulling)
          }
        }
      }
    }
    show(marker,this.pointInView)
    show(direction,!!arrow&&mode!=='touch')
    // Put the first binding on the ledge itself from the opening frame.
    // Keep the movement lesson in its usual position below the player.
    const badge=el('point-key'),guide=el('point-guide')
    const teach=this.pointInView&&hints&&mode!=='touch'&&m.mode==='perch'&&this.pointTime<8
    const overlap=q&&this.pointInView&&hints&&m.mode==='dive'?q.separation:Infinity
    const describe=this.zipSignal.describe(overlap,dt)
    if(q&&this.pointInView){
      el('point-track').style.opacity=q.cover?(1-.84*q.cover).toFixed(2):''
      guide.removeAttribute('d')
    }
    if(q&&point&&(teach||describe)){
      const pad=mode==='gamepad',binding=teach||mode!=='touch'&&w>=548
      const font=Math.max(11,Math.min(17,.0094*w))
      const width=teach?(pad?126:88):font*(w<448?6:!binding?9:pad?16:12)
      const slot=zipCaption(q,w,width,(x,half)=>{
        if(Math.abs(q.y-this.waypointY-8)<49&&Math.abs(x-this.waypointX)<half+50)return false
        return this.clearForPoint(x,q.y,w,h,half,17)
      })
      show(badge,!!slot)
      if(slot){
        const {side,offset}=slot
        show(el('point-bind'),binding)
        text('point-bind',pad?'LB + RB':'Z')
        text('point-name',teach?'Zip':zipSurface(m.pos,point,w<448))
        badge.classList.toggle('left',side<0)
        badge.style.left=describe&&side>0?offset.toFixed(1)+'px':''
        badge.style.right=describe&&side<0?offset.toFixed(1)+'px':''
        if(describe){
          const end=16+side*offset*16/q.radius
          guide.setAttribute('d','M'+(16+side*(q.cover>.5?6:13))+' 16H'+end.toFixed(2))
        }
      }
    }else badge.hidden=true
    if(mode==='touch'){
      const zip=el('tap-zip'),jump=el('tap-jump')
      const launch=el('tap-boost').querySelector('span')!
      const wait=hints&&launchWaitHint(m.launchWait,mode)||'Launch'
      if(launch.textContent!==wait)launch.textContent=wait
      const coasting=!blocked&&!m.swingHeld&&(this.wings.active||m.mode==='fall'||m.mode==='jump'||m.mode==='dive')
      el('tap-swing').classList.toggle('ready',coasting&&this.anchorReady===true)
      el('tap-glide').classList.toggle('ready',coasting&&this.anchorReady===false)
      zip.classList.toggle('ready',(this.pointInView||!!arrow)&&!pulling)
      const missed=(m.pointMiss??0)>0&&!this.pointInView&&!arrow
      zip.classList.toggle('miss',missed)
      const zipLabel=zip.querySelector('span')!,action=missed?'Aim':arrow?'Zip '+arrow:'Zip'
      if(zipLabel.textContent!==action)zipLabel.textContent=action
      const kick=hints&&!blocked&&!!m.kickReady&&!m.reeling&&!m.feeding
      jump.classList.toggle('ready',pulling||planted||kick)
      jump.classList.toggle('timed',kick||(pulling||planted)&&!!m.pointWindow&&!m.pointPrimed)
      const label=jump.querySelector('span')!
      const word=pulling||planted?m.pointPrimed?'Set':m.pointWindow?'Now':'Jump':kick?'Kick':'Jump'
      if(label.textContent!==word)label.textContent=word
    }
  }
  private hint(m:MotionState,p:Patrol,mode:PadMode,dt:number){
    const {settings,swingCount,tricks}=p.book,c=p.arena.state
    const launch=this.launchSignal.update(m,mode,dt,this.pointInView)
    const pull=this.pull.update(m,this.inversion,dt,mode,this.inverted)
    const coast=this.climb.update(m,swingCount)
    if(!settings.hints||!p.alive||c.finisher)return ''
    if(pull&&!c.warning)return pull
    const lesson=()=>m.mode==='glide'&&!this.wings.active?'':swingLesson(m,mode,settings,swingCount,this.anchorReady,tricks,this.pull.ready)
    const kick=!c.warning&&!this.coachCombat&&!showingTrick(m)?kickCue(m,mode,!tricks):''
    if(kick&&(m.kickResult||m.kickMiss||m.kickQueued||m.webDraw))return kick
    if(mode==='touch')return lesson()
    const key=(name:string,pad:string)=>keycap(mode==='gamepad'?pad:name)
    const street=this.world.street,pursuit=street.pursuit
    const face=this.rescueTurn&&followTarget(p,street)
    if(pursuit?.phase==='braking')return 'Let go of the web and stay with the van'
    if(pursuit?.phase==='chase'&&!pursuit.inReach&&face===pursuit)
      return key('L','→')+' Face van &nbsp; '+key('Shift','RT')+' Chase'
    if(pursuit?.phase==='chase')return key('Shift','RT')+' Chase &nbsp; '+key('B','↓')+' Time a catch or hold to assist'
    const atPoint=m.mode==='zip'||m.mode==='plant'
    if(c.warning&&!atPoint)return trickScore(m)
    if(m.mode==='charge')return 'Release '+key('R','RB')+(m.braced&&m.wallNormal.dot(m.forward)<-.42?' to launch up wall':' to launch')
    if(m.launchWait&&!atPoint&&m.mode!=='spring'&&m.mode!=='trick')return launchWaitHint(m.launchWait,mode)
    if(showingTrick(m))return lesson()
    if(launch&&!(this.coachCombat&&m.pointMiss&&m.mode!=='plant'))return launch
    if(c.active&&c.counterTime>.02)return key('F','X')+' Counter'
    if(this.coachCombat){
      if(c.target?.shield)return key('E','Y')+' Snare &nbsp; '+key('Q','↑')+' Pulse'
      if(c.canStrike)return 'Hold '+key('F','X')+' Strike &nbsp; '+key('X','B')+' Dodge'
      if(c.target){
        const flying=m.swingHeld||m.mode==='dive'||m.mode==='trick'
        return flying&&lesson()||key('E','Y')+' Web snare'
      }
    }
    const switched=this.web.feedback
    if(switched)return switched
    if(this.launchSignal.praise)return this.launchSignal.praise
    if(kick)return kick
    if(coast)return coast
    if(street.incident&&m.grounded)return face===street.incident?key('L','→')+' Face driver':''
    const tip=lesson()
    const transfer=this.web.lesson(m,mode,settings.swingToggle,swingCount,tip,dt)
    if(transfer)return transfer
    const teachZip=!m.swingHeld&&this.pointInView&&this.pointTime>1.6&&this.pointTime<8
    if(teachZip&&m.mode==='perch')return (tip?tip+' &nbsp; ':'')+zipLesson(mode)
    if(tip)return tip
    if(teachZip&&(m.mode==='swing'||m.mode==='fall'||m.mode==='idle'||m.mode==='run'))
      return zipLesson(mode)
    if(p.trial>=0&&p.lapTime===0)return 'Reach the first gate'
    if(this.wings.active&&p.book.time<21&&!m.boostCooldown)return key('G','LB')+' Glide &nbsp; '+key('R','RB')+' Charge launch'
    if(this.world.street.incident)return ''
    if(!m.boostCooldown&&(m.mode==='skim'||m.mode==='idle'&&m.age>3&&!c.active))return 'Hold '+key('R','RB')+' then release to launch'
    if(p.objective&&meters(p.objective,p.actor.pos)>960&&p.book.chapter>0&&Math.floor(p.book.time)%31<6)
      return key('M','View')+' Map and fast travel'
    return ''
  }
  update(dt:number,player:Patrol,chase:ChaseCamera,mode:PadMode,force=false){
    if(!this.visible&&!force)return
    const m=player.actor,c=player.arena.state,b=player.book,lens=chase.lens
    const w=innerWidth,h=innerHeight
    this.notify(dt,mode)
    if(this.driverTip&&(this.captions<=0||this.driverTip!==this.approach(m))){
      this.driverTip=''
      this.captions=0
      el('caption').hidden=true
    }
    this.anchorReady=this.anchorSignal.update(m.canSwing,dt)
    this.wings.update(m,dt)
    const speed=m.vel.length(),target=c.target
    this.coachCombat=!!(c.active&&target&&!showingTrick(m)&&combatGuidance(speed,m.grounded,
      projected(target.position,lens,w,h).z>.99,target.distance,c.combo>0||c.counterTime>.02))
    if(this.combatTip&&!this.coachCombat){
      this.captions=0
      this.combatTip=false
      el('caption').hidden=true
    }
    // Place the rear bearing around a combat tip on its first frame.
    if(this.coachCombat&&player.signTimeLeft>0&&player.tip&&this.message!==player.tip){
      this.message=player.tip
      this.report('',player.tip,3.6)
      this.combatTip=true
    } else if(player.signTimeLeft<=0)this.message=''
    if(mode!==this.lastMode){
      this.lastMode=mode
      const status=el('status').querySelector('button')!,pad=mode==='gamepad'
      status.dataset.cmd=pad?'pause':'controls'
      status.ariaLabel=pad?'Pause':'Controls'
      status.title=pad?'Pause (Menu)':'Controls (H)'
      status.innerHTML=pad?keycap('Menu')+' Pause':keycap('H')+' Controls'
      for(const k of document.querySelectorAll<HTMLElement>('[data-key]'))k.textContent=(mode==='gamepad'?k.dataset.pad:k.dataset.key)||''
    }
    if(!player.hurt||!player.alive)this.hitSide=''
    this.rescueTurn=false
    this.radar.update(dt,player,chase.yaw,force)
    this.objective(player,lens,w,h)
    const incident=this.world.street.incident,aid=el('rescue'),van=this.world.street.pursuit
    if(mode==='touch'){const button=this.node.querySelector('.hello')!;const action=incident||van?'Help':'Wave';if(button.textContent!==action)button.textContent=action}
    aid.hidden=!incident||c.active||!player.alive
    if(incident&&!aid.hidden){
      const {y,remaining}=incident
      const d=meters(m.pos,incident)
      this.placeAid(aid,incident,w,h,false,lens,m)
      text('assist',rescueLabel(d,m.pos.y-y,m.grounded&&m.mode!=='perch',remaining,mode))
    }
    const timer=el('pursuit')
    timer.hidden=!van||!player.alive||van.phase==='lost'||van.phase==='saved'
    if(van&&!timer.hidden){
      aid.hidden=false
      el('marker').hidden=true
      this.placeAid(aid,van,w,h,true,lens,m)
      const active=van.ready&&van.inReach
      text('assist',Math.round(van.range)+' m   •   '+Math.round(van.speed*3.6)+' km/h')
      const key=mode==='gamepad'?'↓':mode==='touch'?'Help':'B'
      const action=van.phase==='braking'?'Braking':!van.inReach?'Close to '+van.reach+' m':active?key+'   Web now':'Ready in '+Math.max(0,van.next).toFixed(1)+' s'
      text('pursuit-text',action)
      text('van-timer',van.catches+'/'+van.required+'   •   '+Math.max(0,van.remaining).toFixed(1)+' s')
      text('task-name','Runaway van')
      text('task-action','Stop the van on Fifth Avenue')
      timer.classList.toggle('open',active)
      fraction(timer.querySelector('i')!,van.window)
    }
    const resting=m.mode!=='zip'&&m.mode!=='plant'
    const busy=!!c.warning||this.coachCombat||!!c.target||!!van||!!incident
    this.aimPoint(dt,m,lens,w,h,!player.alive||!!c.finisher||resting&&busy,
      mode,b.settings.hints,!busy&&!this.hitSide&&!c.active)
    bar('health',player.health/player.maxHealth)
    bar('energy',player.energy/100)
    el('health').classList.toggle('low',player.health<=player.maxHealth*.28)
    const rank=thresholds(b.xp)
    text('level','LVL '+rank.lvl)
    text('hp',Math.ceil(player.health).toString())
    bar('experience',rank.progress)
    if(player.experience!==this.lastGain){
      this.lastGain=player.experience
      this.gainTimer=2.24
      text('gain','+'+this.lastGain+' XP')
    }
    if(this.gainTimer>0&&(this.gainTimer-=dt)<=0){
      player.experience=0;this.lastGain=0;text('gain','')
    }
    for(const [id,u] of this.threats)if(!c.enemies.some(e=>e.id===id&&e.hp>0)){
      this.threats.delete(id);u.remove()
    }
    this.healthRows.length=0
    if(c.target&&c.target.hp>0)this.target(c.target,c,lens,w,h)
    for(const e of c.enemies)if(e!==c.target)this.target(e,c,lens,w,h)
    const boss=c.enemies.find(e=>e.kind!=='sentry'&&e.engaged&&e.hp>0)
    show(el('boss'),!!boss)
    if(boss){
      text('boss-name',DOSSIER[boss.kind].name)
      fraction(el('boss-hp'),boss.hp/boss.maxHp)
      fraction(el('boss-shield'),boss.shield)
      el('boss').style.setProperty('--hue',DOSSIER[boss.kind].color)
    }
    const warning=c.warning
    show(el('warning'),!!warning||!!this.hitSide)
    if(warning||this.hitSide){
      // Keep the source readable during the existing hurt flash, with
      // no stale Dodge command. A new attack always takes precedence.
      const side=warning?.enemy?attackDirection(warning.enemy,lens):''
      const cue=warning?warningCue(warning.seconds,mode):'Hit from '+this.hitSide
      const early=!!warning&&warning.seconds>.4
      const preview=early&&player.task===CHAPTERS[0]&&b.settings.hints&&mode!=='touch'
      show(el('warn-ready'),preview)
      text('warn-word',!side?cue:early?cue+' from '+side:'From '+side+' · '+cue)
      el('warning').classList.toggle('incoming',early)
      // Keep the web pin over its surface. Raise a warning that would
      // mask the arrival cue, including the short window after contact.
      const across=Math.abs(this.pointX-w*.5)<(side?177:133)+(preview?40:0)
      const top=h*(w<=830||h<=545?.32:.31)
      const radius=Math.max(15,Math.min(26,.02*Math.min(w,h)))
      const overRing=across&&this.pointY>top-radius-3&&this.pointY<top+radius+41
      el('warning').classList.toggle('above-point',overRing)
    }
    show(el('race'),player.trial>=0)
    if(player.trial>=0)text('race',seconds(player.lapTime))
    show(el('streak'),c.combo>1)
    if(c.combo>1)text('combo','×'+c.combo)
    show(el('charge'),m.mode==='charge')
    if(m.mode==='charge')bar('charge',m.charge)
    show(el('silent'),b.settings.sound.muted)
    // Keep one readout through a chain, including the slow apex and any
    // pass through enemy range. Brief gaps between webs should not blink.
    const badge=el('speed')
    if(m.mode==='perch')this.speedTime=0
    else if(speed>=29||m.mode==='zip'||m.mode==='spring'||m.mode==='swing'||m.mode==='trick'||m.mode==='dive'||!m.grounded&&m.swingHeld)this.speedTime=1.3
    else this.speedTime=Math.max(0,this.speedTime-dt)
    show(badge,this.showVelocity||this.speedTime>0)
    this.displaySpeed=force?speed:indicatedSpeed(this.displaySpeed,speed,dt,m.mode==='zip'||m.mode==='plant')
    if(!badge.hidden)badge.children[0].textContent=Math.round(this.displaySpeed*3.6).toString()
    this.node.classList.toggle('finisher',!!c.finisher)
    this.node.classList.toggle('fighting',c.active)
    // Leave threats, pickups and wayfinding in world space. Readouts
    // reappear on health/energy changes or when a corner is reached.
    const urgent=this.coachCombat||boss||c.warning||player.health<player.maxHealth||player.energy<95||
      this.gainTimer>0||player.trial>=0||van||incident||this.bannerVisible
    const cruising=!m.grounded&&speed>11
    if(force||mode==='touch'||!b.settings.adaptiveHud||urgent){
      this.readouts=urgent?1.6:3.4
    }else{
      this.readouts=Math.max(0,this.readouts-dt*(cruising?2.1:1))
    }
    if(player.objective||force)this.routeTime=1.25
    else this.routeTime=Math.max(0,this.routeTime-dt)
    this.node.classList.toggle('explore',this.readouts<=0)
    this.node.classList.toggle('no-route',this.routeTime<=0)
    el('ability-glide').classList.toggle('active',this.wings.active)
    const web=this.web.update(m,c.active||!!c.finisher||!player.alive||this.inversion>.32,chase.yaw)
    const action=this.web.action,button=el('ability-snare')
    if(button.title!==web.name)button.title=web.name
    button.classList.toggle('active',action==='casting'||action==='switched')
    button.classList.toggle('miss',action==='miss')
    if(mode==='touch'){
      const tap=el('tap-snare'),label=tap.querySelector('span')!
      if(label.textContent!==web.tap)label.textContent=web.tap
      if(tap.ariaLabel!==web.name)tap.ariaLabel=web.name
      tap.classList.toggle('ready',this.web.ready)
      tap.classList.toggle('timed',action==='switched')
      tap.classList.toggle('miss',action==='miss')
    }
    for(const k of ['snare','surge'] as const){
      const n=el('ability-'+k),free=k==='snare'&&action!=='snare'
      const cool=free?0:c[k+'Cooldown' as 'snareCooldown'|'surgeCooldown']
      n.classList.toggle('unavailable',!free&&(player.energy<POWERS[k].cost||cool>0))
      const shade=n.querySelector<HTMLElement>('.cool')!
      shade.style.height=(100*cool/POWERS[k].cooldown)+'%'
    }
    el('ability-strike').classList.toggle('active',this.coachCombat&&c.canStrike)
    const hint=this.hint(m,player,mode,dt)
    if(hint!==this.lastHint||force){
      this.lastHint=hint
      el('prompt').innerHTML=hint
      show(el('help-box'),hint!=='')
    }
  }
}
