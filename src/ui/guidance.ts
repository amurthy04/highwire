import type { PadMode } from '../engine/input'
import type { Settings } from '../game/records'
import { runningWall,type HeroState } from '../hero/approach'
import type { MotionState } from '../motion'
import { keycap,safe } from './icons'

/** Dashboard speed has a short response time. At a plant the moving
 * torso crosses a planted toe and the origin stops for a few ticks.
 * A sustained stop settles exactly to zero. Never feed this back into
 * physics, sound, distance or score. */
export function indicatedSpeed(current:number,sample:number,dt:number,plant:boolean){
  if(!Number.isFinite(current)||dt>=.5)return sample
  const value=sample+(current-sample)*Math.exp(-dt/(plant?.163:.089))
  return sample===0&&value<.14?0:value
}

type LessonSettings=Pick<Settings,'manualSwing'|'swingToggle'>

type Flight=Pick<MotionState,'mode'|'age'|'clinging'|'braced'|'swingHeld'|'lowCatch'|'flare'|'extended'|'reelSpeed'|'lineRoom'|
  'waitingCatch'|'invertReel'|'canInvert'|'feeding'|'reeling'|'trickName'|'trickChain'|'trickRoom'|'pointBusy'|'pointTarget'|
  'switchMiss'|'switchWindow'|'switchPending'|'switchBlocked'|'lineExit'> &
  Partial<Pick<MotionState,'boostCooldown'|'anchors'|'forward'|'vel'>>

/** A real roof edge can interrupt a cast for a frame or two. Show a new
 * opening quickly but let a short obstruction pass without a mode flash. */
export class AnchorSignal {
  private current?:boolean
  private changed=0
  update(ready:boolean|undefined,dt:number){
    if(ready!==undefined&&this.current!==undefined&&this.current!==ready){
      this.changed+=dt
      if(this.changed<(ready?.055:.16))return this.current
    }
    this.current=ready
    this.changed=0
    return this.current
  }
}

/** The arms fold before impact. A glancing turn can clear the wall
 * probe for one tick, and Glide can resume just as the last hand comes
 * off the corner. Wait for half the wing deployment before cueing it. */
export class GlideSignal {
  private open=0
  get active(){return this.open>=.18}
  update(m:HeroState,dt:number){
    this.open=m.mode==='glide'&&!runningWall(m)?Math.min(m.age,this.open+dt):0
  }
}

// The same extended line carries a steep descent and a near-vertical
// exit. Wait for a useful upward tangent, beyond the small oscillations
// of a loaded web near the bottom of the arc.
const climbing=(m:Flight)=>!!m.vel&&m.vel.y>Math.max(4,.14*m.vel.length())

/** An assisted release can beat the player to the button. A long web
 * can also wrap around a building and let go well before the climb.
 * Remember the last supported frame and clear on the next action. */
export class ClimbSignal {
  private release?:'rise'|'corner'
  update(m:Flight,casts:number){
    if(m.mode==='swing'){
      const line=m.anchors?.[0]
      this.release=casts<9&&m.extended&&line?.carried&&climbing(m)?'rise':
        m.feeding&&m.swingHeld&&line?.bends?.length&&m.vel&&m.vel.y<0?'corner':undefined
      return ''
    }
    if(m.mode==='fall'&&!m.braced&&!m.lowCatch&&!m.trickChain){
      if(this.release==='rise'&&m.age<.8&&climbing(m))return 'Web released · Coasting up'
      if(this.release==='corner'&&m.age<.95&&m.swingHeld)return 'Web released at the corner'
    }
    this.release=undefined
    return ''
  }
}

/** A passing ledge can change at every motion probe. Wait for a second
 * look at the same support before suggesting a turn toward it. */
export class ZipSignal {
  private id?:number
  private age=0
  private covered=0
  private labeled=false
  update(id:number|undefined,dt:number){
    if(this.id!==id){this.age=0;this.id=id}
    if(id===undefined){this.covered=0;this.labeled=false}
    this.age+=dt
    return id!==undefined&&this.age>=.24
  }
  /** Ignore a brief crossing. A fast dive can pass several ledges while
   * the sight stays behind the suit. Time the overlap independently of
   * the selected surface, always using the live target for the caption. */
  describe(separation:number,dt:number){
    // Acquire inside the silhouette. Keep the caption across a passing
    // hand or knee, then clear it beyond the reach of the arms.
    if(separation>1.9){this.covered=0;this.labeled=false}
    else if(!this.labeled){
      this.covered=Math.max(0,this.covered+(separation<1.05?dt:-dt))
      this.labeled=this.covered>=.125&&separation<.9
    }
    return this.labeled
  }
}

/** A request can precede the web, its load and the actual turn. Only
 * confirm the move once the head has passed below the hips. An assisted
 * release can interrupt even a timely request on a short swing. */
export class InversionSignal {
  private unfinished=false
  private completed=false
  private clearTime=0
  private credit=0
  private retry=0
  get ready(){return this.clearTime>=.14}
  update(m:Pick<Flight,'mode'|'swingHeld'|'invertReel'|'reeling'|'canInvert'>,turn:number,dt:number,mode:PadMode,inverted=turn>.62){
    const pulling=m.mode==='swing'&&!!m.invertReel
    const coasting=m.swingHeld&&(m.mode==='fall'||m.mode==='jump'||m.mode==='glide')
    const waiting=coasting&&m.invertReel
    const active=m.mode==='swing'&&inverted
    // A passing roof can leave only a few frames of clear swing. Let
    // the forecast settle before inviting a press. Close immediately.
    const room=mode!=='touch'&&m.mode==='swing'&&m.reeling&&!pulling&&m.canInvert
    this.clearTime=room?this.clearTime+Math.min(dt,.07):0
    // A fast turn can release directly into a coast. Keep the earned
    // trick visible briefly, without overriding the next action.
    this.credit=active?.5:m.mode==='fall'&&m.swingHeld&&!waiting?Math.max(0,this.credit-dt):0
    this.retry=!coasting||waiting?0:this.unfinished?.96:Math.max(0,this.retry-dt)
    this.completed=pulling&&(this.completed||active)
    this.unfinished=pulling&&!this.completed
    if(this.credit>0)return '<b class="trick-name">Inverted pull</b>'
    if(waiting||this.unfinished){
      const hold='Hold '+(mode==='touch'?'Glide':keycap(mode==='gamepad'?'LB':'G'))
      if(waiting)return 'Waiting for a web · '+hold+' to invert'
      return (turn>0?'Inverting':'Invert queued')+' &nbsp; '+hold
    }
    return this.retry>0?'Web released · Try next swing':''
  }
}

const webActions={
  snare:{name:'Web snare',tap:'Snare'},
  switch:{name:'Switch webs',tap:'Switch'},
  casting:{name:'Switching webs',tap:'Casting'},
  switched:{name:'Switched webs',tap:'Switched'},
  miss:{name:'No second anchor',tap:'No second anchor'}
}

const switchRetry={
  wall:{name:'Clear the wall to switch',tap:'Clear wall'},
  left:{name:'Try aiming at a wall on the left',tap:'Aim left'},
  right:{name:'Try aiming at a wall on the right',tap:'Aim right'},
  ahead:{name:'Face forward to aim the free hand',tap:'Look ahead'}
}

/** The same button can fire a snare or cast a second web. Only the
 * solver confirms the transfer, once the new line carries the load. */
export class SwitchSignal {
  action:keyof typeof webActions='snare'
  private shown=0
  private contact=-1
  private teaching?:number
  private miss=webActions.miss
  private remaining=0
  get ready(){return this.action==='switch'&&this.contact>=0}
  update(m:Flight,blocked:boolean,yaw?:number){
    const line=m.anchors?.[0],swing=m.mode==='swing'&&!!line
    this.contact=line?line.age-(line.flight??0):-1
    // The first web can release on the same tick as a failed shot.
    // Retain the result through an automatic coast while Swing is held.
    const coast=m.mode==='fall'&&m.swingHeld&&!m.waitingCatch
    if(blocked||m.invertReel||!swing&&!coast)this.action='snare'
    else if((m.switchMiss??0)>0)this.action='miss'
    else if(swing&&(m.anchors?.[1]||m.switchPending))this.action='casting'
    else if((m.switchWindow??0)>0)this.action=swing&&this.contact<0?'casting':'switched'
    else this.action=swing?'switch':'snare'
    if(this.action!=='snare'&&this.action!=='switch')this.shown=3
    if(this.action==='miss'){
      // Describe the failed shot once. Automatic release, a new hand or
      // a camera turn during the coast must not reverse the instruction.
      const remaining=m.switchMiss??0
      if(remaining>this.remaining){
        const f=m.forward
        const facing=yaw===undefined||!f||f.x*Math.sin(yaw)-f.z*Math.cos(yaw)>.62
        this.miss=m.switchBlocked ? switchRetry.wall :
          !line||m.switchBlocked===undefined ? webActions.miss :
          !facing ? switchRetry.ahead : line.side>0 ? switchRetry.left : switchRetry.right
      }
      this.remaining=remaining
      return this.miss
    }
    this.remaining=0
    return webActions[this.action]
  }
  get feedback(){
    if(this.action==='snare'||this.action==='switch')return ''
    if(this.action==='miss')return this.miss.name
    const label=webActions[this.action].name
    return this.action==='switched'?'<b class="trick-name">'+label+'</b>':label
  }
  /** The second swing may already be in combat. Show the free hand
   * beside steering on the first hook, then explain it on a quiet arc. */
  lesson(m:Flight,mode:PadMode,toggle:boolean,casts:number,tip:string,dt:number){
    if(!this.ready||this.shown>=3||mode==='touch')return ''
    if(m.feeding||m.reeling||m.lowCatch||m.extended)return ''
    if(tip&&casts!==1&&(casts!==2||this.contact<1.25))return ''
    // Avoid flashing a new lesson in the last half-second of an arc.
    // Once shown, keep it steady as the assisted release draws near.
    if(this.teaching!==casts){
      if(this.shown>2.45||casts!==1&&(m.lineExit??2)<.55)return ''
      this.teaching=casts
    }
    this.shown+=dt
    const pad=mode==='gamepad',key=keycap(pad?'Y':'E')
    if(tip&&casts===1)return tip+' '+moveHint(key,'Switch webs')
    return (toggle?'Tap ':'Hold '+keycap(pad?'RT':'Shift')+', tap ')+key+' to switch webs'
  }
}

/** Only the solver knows if Launch was actually pressed while cooling
 * down. Round up to avoid reporting zero before a charge can begin. */
export function launchWaitHint(seconds:number|undefined,mode:PadMode){
  if(!seconds||seconds<=0)return ''
  const time=(Math.ceil(seconds*10)/10).toFixed(1)+' s'
  return mode==='touch'?time:keycap(mode==='gamepad'?'RB':'R')+' Launch ready in '+time
}

/** A bearing indicates the direction of an offscreen point. The real
 * landing ring stays attached to the exact surface. */
export function zipBearing(x:number,y:number,w:number,h:number){
  const dx=x-w*.5,dy=y-h*.5
  const side=Math.abs(dx)*h>Math.abs(dy)*w
  const top=Math.max(85,h*.145),bottom=h-Math.max(86,h*(w<548?.31:.155))
  // The small-screen speed display sits above the radar.
  const sideBottom=dx<0?Math.min(h*.55,h-182):h*.55
  const arrow=side?(dx<0?'←':'→'):(dy<0?'↑':'↓')
  return {
    x:side?(dx<0?56:w-56):Math.max(w*.33,Math.min(w*.67,w*.5+dx*h*.4/Math.max(1,Math.abs(dy)))),
    y:side?Math.max(top,Math.min(sideBottom,y)):dy<0?top:bottom,
    angle:Math.atan2(dy,dx),arrow,
  }
}

// The solver retains the multiplier briefly so two airborne moves can
// link. Once a web catches or the wings open, show the new action.
export function showingTrick(m:Flight):m is Flight & {trickName:string;trickChain:number}{
  return (m.mode==='trick'||m.mode==='fall'||m.mode==='jump')&&!!m.trickName&&(m.trickChain??0)>0
}

export function diveHelp(settings:LessonSettings,pad:boolean){
  const dive=pad?'LT':'C',swing=pad?'RT':'Shift'
  if(settings.manualSwing)return 'Manual mode leaves the catch to you. Release '+dive+' and swing before street level.'
  return 'Hold '+dive+' alone to dive, then '+(settings.swingToggle?'tap ':'hold ')+swing+
    ' for a low catch. Release '+dive+' to hook early. Wings can slow your fall while you wait.'
}

/** The warning has its own row. Keep the score below it, without a
 * second instruction competing with the dodge cue. */
export function trickScore(m:Flight){
  if(!showingTrick(m))return ''
  return '<b class="trick-name">'+safe(m.trickName)+'</b>'+(m.trickChain>1?' &nbsp; ×'+m.trickChain:'')
}

// Narrow hints can break between moves, never between a button and its verb.
const moveHint=(key:string,verb:string)=>'<span class="move-hint">'+key+' '+verb+'</span>'
const zipQueued=(m:Pick<MotionState,'pointTarget'|'pointBusy'>)=>!!m.pointTarget&&(m.pointBusy??0)>0

/** Teach line controls only while the web can act on the player.
 * The current action takes priority over introductory instructions. */
export function swingLesson(m:Flight,mode:PadMode,settings:LessonSettings,casts:number,anchor?:boolean,tricks=0,invertReady?:boolean) {
  const toggle=settings.swingToggle,manual=settings.manualSwing
  const key=(name:string,pad:string)=>keycap(mode==='gamepad'?pad:name)
  const swing=key('Shift','RT'),kick=key('Space','A'),dive=key('C','LT'),trick=key('T','L3')
  const start=toggle?'Tap ':'Hold ',letGo=toggle?'Tap ':'Release '
  if(mode==='touch')return casts===0&&m.mode==='perch'?start+'Swing to launch':''
  if(m.mode==='perch'){
    if(m.swingHeld)return ''
    if(anchor===false&&manual)return 'Hold '+key('G','LB')+' to glide'
    return start+swing+(anchor===false?' to launch':' to swing')
  }
  if(m.mode==='wallrun'){
    const grip=m.clinging?moveHint(key('W A S D','Left stick'),'Climb'):moveHint(key('G','LB'),'Grip')
    return grip+' '+moveHint(kick,'Leap')+' '+moveHint(trick,'Trick')
  }
  const score=trickScore(m)
  if(score&&zipQueued(m))return score+' &nbsp; Zip queued'
  if(score)return score+(m.trickChain===1&&tricks<2?' &nbsp; Hold '+trick+' to chain':'')
  // Holding Swing can include seconds of free flight. A dive can also
  // open the wings while searching. Only a web that reached its hook
  // can start the next lesson.
  const line=m.anchors?.[0]
  const attached=m.mode==='swing'&&(line?line.age>=(line.flight??0):!m.anchors&&!m.waitingCatch)
  const catching=m.lowCatch&&!manual
  if(m.mode==='glide'&&m.flare&&m.swingHeld&&!manual)return 'Wings slowing your dive · Seeking an anchor'
  if(catching&&!attached&&(m.waitingCatch||m.mode==='swing'||m.mode==='dive')){
    if(line)return 'Casting web'
    return m.mode==='glide'?'Auto-catch · Gliding until an anchor is in range':'Searching for a catch'
  }
  if(m.mode==='dive'){
    if(anchor===false&&m.swingHeld&&!manual)return 'Diving · Auto-catch armed'
    if(anchor===false)return 'No anchor · Release '+dive+', hold '+key('G','LB')+' to glide'
    if(m.swingHeld)return (manual?'':'Auto-catch ready &nbsp; ')+'Release '+dive+(manual?' to hook':' to hook early')
    if(manual)return 'Release '+dive+' then '+start.toLowerCase()+swing+' to catch'
    return start+swing+' for a low catch'
  }
  // A distant hook may start well beyond the safe radius. Wait for
  // several metres of usable travel before suggesting a longer arc.
  const room=attached?m.lineRoom:undefined
  const out=attached&&(room===undefined||room>=3)?' &nbsp; '+key('S','Stick ↓')+' Let out':''
  if(attached){
    const rate=m.reelSpeed??0,reel=key('G','LB')
    const feeding=m.feeding??rate< -1.2,reeling=m.reeling??rate>1.2
    const teach=m.extended&&casts<9&&!catching&&!m.invertReel&&m.vel
    if(teach&&!feeding&&climbing(m)&&(!line||line.carried))
      return (reeling?'Reeling in · ':'')+letGo+swing+' to climb'
    // At contact and on reversals the motor can briefly be at rest
    // with plenty of line available. Follow the requested direction.
    if(feeding){
      // The free-running clutch can briefly open up 15 cm of slack
      // at the stop. Keep the limit steady through that single step.
      if(room!==undefined&&room<=.2)return 'Line limit &nbsp; '+reel+' Reel in'
      if(rate>0)return key('S','Stick ↓')+' Let out line'
      // While closing on a distant hook the clutch still takes up
      // slack. Keep the same instruction through a passing corner.
      if(!manual&&line&&m.vel&&m.vel.y<0&&(!line.carried&&!rate||line.bends?.length))
        return 'Hold '+key('S','Stick ↓')+' for a long arc'
      if(casts<=2&&line?.carried&&!line.bends?.length&&line.age>1.6&&line.tension>.18)
        return moveHint(key('S','Stick ↓'),'Letting out line')+' '+moveHint(kick,'Kick off')
      return key('S','Stick ↓')+' Letting out line &nbsp; '+reel+' Reel in'
    }
    if(teach){
      const hold=toggle?'Stay on the web until you rise':'Hold '+swing+' for the upswing'
      return (reeling?'Reeling in · ':'')+hold
    }
    if(reeling){
      if(!m.invertReel&&(invertReady??m.canInvert))return 'Hold '+reel+', tap '+trick+' to invert'+out
      return reel+' Reeling in'+out
    }
  }
  const coasting=m.mode==='jump'||m.mode==='fall'
  if(catching&&(attached||coasting))return 'Next dive armed &nbsp; Release '+dive+' for regular swings'
  if(coasting&&casts>0&&!tricks&&m.trickRoom)return moveHint(trick,'Air trick')+' &nbsp; Hold to chain'
  if(anchor!==undefined){
    if(m.mode==='glide'){
      if(anchor)return m.swingHeld?'':start+swing+' to swing'
      return m.swingHeld?'Gliding · Looking for an anchor':'Gliding · No anchor'
    }
    if(coasting&&!m.swingHeld&&m.age>.42){
      if(!anchor)return 'No anchor · Hold '+key('G','LB')+' to glide'
      if(casts>6||tricks>=2&&casts>=3)return start+swing+' to swing'
    }
    if(anchor===false&&(m.mode==='idle'||m.mode==='run')&&casts===0)
      return m.boostCooldown?'':'Hold '+key('R','RB')+' then release to launch'
  }
  if(casts>6)return ''
  if(attached){
    if(casts<=1)return moveHint(key('A / D','Left stick'),'Steer')+' '+
      (mode==='gamepad'?moveHint(keycap('Right stick'),'Look'):moveHint(keycap('Shift'),'+ mouse to look'))
    if(casts===2)return letGo+swing+' to coast &nbsp; '+kick+' Kick off'
    // Players can learn tricks before casts five and six. In that case
    // keep the line controls available instead of repeating the lesson.
    if(casts===3||casts===5&&tricks>0||casts===6&&tricks>=2)
      return key('G','LB')+' Reel in'+(out?out+' for a long arc':'')
    if(casts===4){
      if(manual)return 'Hold '+dive+' to dive &nbsp; Release to hook'
      if(toggle)return 'With a web active, hold '+dive+' to dive and auto-catch'
      return 'Hold '+dive+' + '+swing+' to dive and auto-catch'
    }
    if(casts===5)return trick+' Backflip &nbsp; '+key('W + T','Stick ↑ + L3')+' Frontflip'
    return 'Hold '+trick+' to chain &nbsp; '+key('A / D','Stick ↔')+' Roll &nbsp; Diagonal to twist'
  }
  if(coasting&&m.age>.52&&!m.swingHeld){
    if(casts<3||tricks>=2)return start+swing+' to '+(manual?'catch a web':'chain webs')+' &nbsp; '+key('G','LB')+' Glide'
    return trick+' Backflip &nbsp; Hold to chain'
  }
  if((m.mode==='idle'||m.mode==='run')&&!m.swingHeld&&casts===0)return start+swing+' to swing'
  return ''
}

// Attacks may be visible up to two seconds out. Prompting an evade then
// consumes its invulnerability well before contact. Allow reaction time
// plus the effective late dodge window.
export function warningCue(seconds:number,mode:PadMode){
  if(seconds>.4)return 'Incoming'
  return mode==='keyboard'?'X   Dodge':mode==='gamepad'?'B   Dodge':'Dodge'
}

/** For an offscreen point, the camera's horizontal bearing stays well
 * defined even when the swing changes camera pitch through the horizon.
 * Ease through a small rear dead zone, then return to normal projection. */
export function rearBearing(point:{x:number;y:number},width:number,height:number,lateral:number,rear:number,lower=false){
  if(rear<=0)return false
  const angle=Math.abs(Math.atan2(lateral,rear))
  if(angle>=1.32)return false
  const ramp=(v:number)=>{
    const t=Math.max(0,Math.min(1,v))
    return t*t*(3-2*t)
  }
  const direction=lateral<0?-1:1
  const offset=ramp((angle-.19)/.86)
  const blend=ramp((angle-.71)/.61)
  const edgeX=width*.5+direction*(width*.5-Math.min(65,width*.12))*offset
  // Turn-around markers travel along the lower rim, rising clear of
  // the radar and controls as the player turns toward the objective.
  const edgeY=lower?height-Math.max(90,height*.16)-height*.24*offset*offset
    :Math.max(74,height*.155)+height*.108*offset*offset
  point.x=edgeX+(point.x-edgeX)*blend
  point.y=edgeY+(point.y-edgeY)*blend
  return angle<.59
}

/** A passing aerial lock can last a fraction of a second while the
 * enemies are far below the camera. Preserve counters and real attacks. */
export function combatGuidance(speed:number,grounded:boolean,visible:boolean,distance:number,attacking:boolean){
  if(attacking)return true
  if(!grounded&&speed>24)return visible&&distance<=16&&speed<40
  return visible||distance<=10
}

export function splitlineHint(mode:PadMode){
  const charge=mode==='gamepad'?'RB':mode==='touch'?'Launch':'R'
  return 'Hold '+keycap(charge)+' between two walls, then release for a double launch. Snare two enemies at once.'
}

type PointFlight=Pick<MotionState,'mode'|'pointTarget'|'pointMiss'|'pointPrimed'|'pointPerfect'|'pointWindow'|
  'pointTrick'|'pointBusy'|'nextPoint'>
const pointCue=(label:string)=>'<b class="point-text">'+safe(label)+'</b>'

/** A cue is a suggestion. A result means a seated line actually kicked
 * the rider free. Jumping from a roof or coasting cannot earn it. */
export function kickCue(m:Pick<MotionState,'mode'|'kickReady'|'kickQueued'|'kickMiss'|'kickResult'|'webDraw'|'reeling'|'feeding'|'switchPending'|'trickRoom'>,mode:PadMode,teach=false){
  if(m.kickResult&&(m.mode==='jump'||m.mode==='fall')){
    const next=teach&&mode!=='touch'&&m.trickRoom?' &nbsp; '+moveHint(keycap(mode==='gamepad'?'L3':'T'),'Air trick'):''
    return pointCue(m.kickResult==='timed'?'Perfect kick':'Web kick')+next
  }
  if(m.kickMiss)return 'No anchor · '+(mode==='touch'?'Glide':keycap(mode==='gamepad'?'LB':'G')+' Glide')
  if(m.mode==='swing'&&(m.kickQueued||m.webDraw))return pointCue('Kick queued')
  if(m.mode!=='swing'||!m.kickReady||m.feeding||m.reeling||m.switchPending||mode==='touch')return ''
  return moveHint(keycap(mode==='gamepad'?'A':'Space'),pointCue('Kick now'))
}

export function zipLesson(mode:PadMode){
  const zip=keycap(mode==='gamepad'?'LB + RB':mode==='touch'?'Zip':'Z')
  const jump=keycap(mode==='gamepad'?'A':mode==='touch'?'Jump':'Space')
  return 'Tap '+zip+(mode==='touch'?'':' to zip')+', then '+jump+' at contact'
}

/** The motion solver owns the timing window. A close ledge and a long
 * crossing must both light on the actual final approach. */
export function pointLesson(m:PointFlight,mode:PadMode,inView=!!m.nextPoint){
  if(m.mode==='wallrun')return ''
  const wall=m.pointTarget?.kind==='wall'
  if(m.mode==='spring'){
    if(m.pointPerfect)return pointCue(wall?'Perfect rebound':'Perfect launch')
    return wall?'Wall rebound':'Point launch'
  }
  const active=m.mode==='zip'||m.mode==='plant'
  if(!active&&zipQueued(m))return pointCue('Zip queued')
  if(!active&&(m.pointMiss??0)<=0)return ''
  const zip=keycap(mode==='gamepad'?'LB + RB':mode==='touch'?'Zip':'Z')
  if(!active)return inView?zipLesson(mode):'Aim at a ledge, lamp or wall and tap '+zip
  if(m.pointPrimed)return pointCue((m.pointTrick||(wall?'Rebound':'Launch'))+' queued')
  // Show both options during the approach. The single highlighted verb
  // changes with the contact ring, keeping the trick key in the same row.
  const jump=keycap(mode==='gamepad'?'A':mode==='touch'?'Jump':'Space')
  const trick=mode==='touch'?'':' '+moveHint(keycap(mode==='gamepad'?'L3':'T'),'Trick')
  if(m.pointWindow)return moveHint(jump,pointCue(wall?'Push now':'Launch now'))+trick
  if(m.mode==='zip')return moveHint(jump,wall?'Push off wall':'Launch at contact')+trick
  if(wall){
    const forward=keycap(mode==='gamepad'?'Left stick':mode==='touch'?'Move':'W')
    return moveHint(jump,'Rebound')+' '+moveHint(forward,'Wall run')+trick
  }
  const launch=moveHint(jump,'Launch')
  if(m.nextPoint&&inView)return launch+' '+moveHint(zip,'Next point')+trick
  return launch+((m.pointMiss??0)>0?' &nbsp; Aim at another ledge to chain':trick)
}

/** Keep the actual push message briefly as the player flies away. A new
 * target may already be a ledge on the first swing after a wall rebound.
 * Keep praise separate so a counter or incoming attack takes priority. */
export class LaunchSignal {
  private remaining=0
  praise=''
  clear(){this.praise=''}
  update(m:PointFlight,mode:PadMode,dt:number,inView=!!m.nextPoint){
    const cue=pointLesson(m,mode,inView)
    if(m.mode==='spring'&&m.pointPerfect){
      this.praise=cue
      this.remaining=.7
    }else if(this.praise&&(cue||(this.remaining-=dt)<=0||
      m.mode!=='fall'&&m.mode!=='jump'&&m.mode!=='swing'))this.clear()
    return cue
  }
}

export function rescueAdvice(horizontal:number,above:number,grounded:boolean){
  if(!grounded||Math.abs(above)>2.35)return 'Land on the street next to the car.'
  return horizontal>6?'Move within 6 m of the car.':''
}

export function rescueLabel(horizontal:number,above:number,grounded:boolean,seconds:number,mode:PadMode){
  const key=mode==='gamepad'?'↓':mode==='touch'?'Help':'B'
  const timer=' · '+Math.max(0,Math.ceil(seconds))+' s'
  if(above>2.35)return 'Driver below · '+Math.ceil(Math.hypot(horizontal,above))+' m'+timer
  if(above< -2.35)return 'Driver above · '+Math.ceil(Math.hypot(horizontal,above))+' m'+timer
  if(horizontal<=6)return grounded?key+'  Rescue driver'+timer:'Land by driver'+timer
  if(horizontal<14)return 'Driver · '+Math.ceil(horizontal-6)+' m closer'+timer
  return 'Driver · '+Math.ceil(horizontal)+' m'+timer
}
