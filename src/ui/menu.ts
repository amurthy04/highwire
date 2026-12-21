import type {Game} from '../game/game'
import {exportPatrol,readPatrol} from '../game/transfer'
import {fresh, freshSettings,thresholds,store,type Settings} from '../game/records'
import {CHAPTERS,LEVELS,TRIALS} from '../game/story'
import {PICKS,HOME,meters,distance,describe} from '../game/places'
import {DOSSIER} from '../combat'
import {POWERS} from '../combat/types'
import {seconds} from '../game/patrol'
import {el,icon,safe,keycap,type Icon} from './icons'
import {Atlas} from './atlas'
import {diveHelp,splitlineHint} from './guidance'
import type {Weather} from '../engine/sky'
export type Panel='map'|'journal'|'profile'|'controls'|'pause'|'photo'|'settings'|'credits'|'trial'|'down'|'victory'
const categories:[Panel,string,string][]=[
  ['pause','Pause','Esc'],['map','Map','M'],['journal','Missions','J'],['profile','Suit','U'],
  ['controls','Controls','H'],['settings','Settings','']
]
const weathers=[['afternoon','Daylight'],['sunset','Golden hour'],['night','Night'],['fog','Morning fog'],['rain','Rain'],['thunder','Thunderstorm'],['cycle','24 min cycle']]
const displayQuality={cinematic:'Cinematic',high:'High',medium:'Balanced',low:'Performance'}
export function controlGroups({manualSwing:manual,swingToggle:toggle,swapMouse}:Settings){
  const start=toggle?'Tap ':'Hold ',stop=toggle?'Tap ':'Release '
  return [
    [['Traversal',[
      ['Move and steer','W A S D','Left stick'],
      ['Look','Shift + mouse / drag / arrows','Right stick'],
      [manual?'Swing':'Chain webs',start+'Shift / '+(swapMouse?'right click':'click'),start+'RT'],
      ['Coast',stop+'Shift',stop+'RT'],
      ['Jump or kick off','Space','A'],
      ['Point zip / launch','Tap Z, then Space','LB + RB, then A'],
      ['Free dive','Hold C','Hold LT'],
      manual?['Catch from dive','Release C, then Shift','Release LT, then RT']:
        ['Dive and auto-catch',toggle?'Hold C + tap Shift':'Hold C + Shift',toggle?'Hold LT + tap RT':'Hold LT + RT'],
      ['Reel in / let out','G / S on web','LB / stick back'],
      ['Invert on web','Tap T while reeling','Press L3 while reeling'],
      ['Wall grip and climb','G + WASD','LB + stick'],
      ['Web wings','Hold G','Hold LB'],
      ['Kinetic launch','Hold R, release','Hold RB, release']
    ]]],
    [['Air tricks',[
      ['Wall or zip trick','T on contact','L3 on contact'],
      ['Backflip','T or S + T','L3 or stick ↓ + L3'],
      ['Frontflip','W + T','Stick ↑ + L3'],
      ['Barrel roll','A / D + T','Stick ← / → + L3'],
      ['Air dodge','A / D + X','Stick ← / → + B'],
      ['Twist','Diagonal + T','Diagonal + L3'],
      ['Chain tricks','Hold T','Hold L3']
    ]],['Combat',[
      ['Strike and combo',swapMouse?'Hold F / click':'Hold F / right click','Hold X'],
      ['Web snare · '+POWERS.snare.cost+' energy','E','Y'],['Pulse · '+POWERS.surge.cost+' energy','Q','D-pad up'],
      ['Dodge to counter','X, then F','B, then X'],['Switch target','Tab / middle click','R3']
    ]]],
    [['Exploration',[
      ['Switch webs',toggle?'Tap E on a web':'Hold Shift, tap E',toggle?'Tap Y on a web':'Hold RT, tap Y'],
      ['Walk','Hold Z + move','Tilt stick lightly'],
      ['Look at objective','L','D-pad right'],['Recenter / zoom','V / wheel or PgUp/Dn','—'],
      ['Map and fast travel','M','View'],['Runaway van','Y','Missions'],
      ['Greet or rescue','B','D-pad down'],['Pose for photo','N','—'],
      ['Photo mode / save','P / Enter','D-pad left / A'],['Toggle HUD','I','—'],
      ['Toggle sound','K','—'],['Return to Midtown','Home','—'],['Pause','Esc','Menu']
    ]]]
  ] as const
}
const go=(tag:string,title:string,ico?:Icon,cls='')=>`<button type="button" class="${cls}" data-act="${tag}">${ico?icon(ico):''}${title}</button>`
const choose=(k:string,title:string,choices:string[][],selected:string)=>`<label class="control"><span>${title}</span><select data-setting="${k}">${choices.map(([value,name])=>`<option value="${value}" ${selected===value?'selected':''}>${name}</option>`).join('')}</select></label>`
const toggle=(k:string,title:string,active:boolean)=>`<label class="control"><span>${title}</span><input data-setting="${k}" type="checkbox"${active?' checked':''}/></label>`
const slider=(k:string,title:string,v:number,min=0,max=100,step=1,unit='%')=>`<label class="control"><span>${title}</span><span class="range"><input data-setting="${k}" type="range" step="${step}" min="${min}" max="${max}" value="${v}"><output data-unit="${unit}">${v}${unit}</output></span></label>`
const percent=(v:number)=>Math.round(v*100)
const pad=(n:number)=>String(n).padStart(2,'0')
const stat=(name:string,num:string|number)=>`<div><strong>${num}</strong><small>${name}</small></div>`
const brand=`<div class="brand"><span>${icon('spider')}</span>HIGHWIRE</div>`
export class Menu {
  private atlas:Atlas
  private node=el('menu')
  private shown:Panel|null=null
  private keyTimes=0
  private was=new Set<number>()
  private chosen=0
  private mode='story'
  private preference='picture'
  private confirmReset=false
  private simplified=false
  private noticeTimer=0
  private pcGamepad=false
  constructor(private g:Game){
    this.atlas=new Atlas(g)
    this.node.addEventListener('keydown',e=>{
      if(this.shown!=='controls'||e.altKey||e.metaKey||e.ctrlKey)return
      if(e.code==='PageDown'||e.code==='PageUp'){
        e.preventDefault()
        const screen=el('screen')
        screen.scrollBy(0,(e.code==='PageDown'?1:-1)*screen.clientHeight*.82)
      }
    })
    this.node.addEventListener('click',e=>{
      const hit=(e.target as Element).closest<HTMLElement>('[data-act]')
      if(hit&&!hit.hasAttribute('disabled'))this.action(hit.dataset.act!)
    })
    this.node.addEventListener('input',e=>{
      const input=e.target as HTMLInputElement
      const key=input.dataset.setting
      if(!key)return
      const value=input.type==='range'?Number(input.value):input.type==='checkbox'?input.checked:input.value
      if(input.type==='range'){
        const output=input.nextElementSibling as HTMLOutputElement
        output.textContent=input.value+output.dataset.unit
      }
      this.adjust(key,value)
    })
  }
  private action(s:string){
    const g=this.g,p=g.patrol
    if(s!=='close')g.sound.ui('select')
    if(s==='close'){g.close();return}
    if(s.startsWith('open/')){g.open(s.slice(5) as Panel);return}
    if(s==='home'){p.choose();void g.travel(HOME);return}
    if(s==='retry'){g.jumpTask();return}
    if(s==='finish'){g.finishResult();return}
    if(s==='capture'){g.command('capture');return}
    if(s==='camera-hud'){this.hideCameraUI();return}
    if(s==='fullscreen'){g.command('fullscreen');return}
    if(s==='roam'){
      p.free()
      g.close()
      g.hud.report('Free roam','Open Missions to pick up your trail.',2.6)
      return
    }
    if(s==='no-waypoint'){p.track(null);g.close();return}
    if(s==='export-save'){
      g.save(true)
      const url=URL.createObjectURL(new Blob([exportPatrol(g.book)],{type:'application/json'}))
      const a=document.createElement('a')
      a.href=url
      a.download='Highwire-'+new Date().toISOString().slice(0,10)+'-'+g.book.xp+'XP.json'
      a.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),30000)
      return
    }
    if(s==='import-save'){
      const input=document.createElement('input')
      input.type='file';input.accept='.json,application/json'
      input.onchange=async()=>{
        const file=input.files?.[0]
        if(!file)return
        if(file.size>256*1024){this.alert('This file is too large for a save.');return}
        try{
          const record=readPatrol(await file.text(),g.settings)
          if(g.panel!=='settings'||!window.confirm('Load '+record.xp+' XP and '+record.chapter+' completed missions? This will replace the current progress of '+g.book.xp+' XP. Your settings will stay the same.'))return
          if(!store(record)){this.alert('Enable browser storage to load a save.');return}
          Object.assign(g.book,record)
          // The pagehide handler must not overwrite the imported location.
          g.ready=false
          location.reload()
        }catch{this.alert('Could not read this Highwire save. Your progress is unchanged.')}
      }
      input.click()
      return
    }
    if(s==='pursuit'){void g.pursuit();return}
    if(s==='restart'){g.save(true);location.reload();return}
    if(s==='defaults'){
      Object.assign(g.settings,freshSettings());g.apply();g.resize()
      this.show('settings')
      this.qualityNotice()
      return
    }
    if(s.startsWith('section/')){
      this.preference=s.slice(8)
      this.confirmReset=false
      this.settings(el('screen'))
      if(g.input.mode!=='touch')this.node.querySelector<HTMLElement>('.settings-tabs .chosen')?.focus()
      return
    }
    if(s==='confirm'){
      this.preference='save'
      this.confirmReset=!this.confirmReset
      this.settings(el('screen'))
      this.node.querySelector<HTMLElement>('[data-act=confirm]')?.focus()
      return
    }
    if(s==='erase'&&this.confirmReset){
      const settings=g.book.settings
      Object.assign(g.book,fresh(),{settings})
      this.confirmReset=false
      p.choose(0)
      g.save()
      void g.travel(HOME)
      return
    }
    if(s.startsWith('pick/')){
      this.chosen=Number(s.slice(5))
      this.journal(true)
      return
    }
    if(s.startsWith('list/')){
      this.mode=s.slice(5)
      this.chosen=this.mode==='story'?Math.min(g.book.chapter,CHAPTERS.length-1):0
      this.journal()
      return
    }
    if(s==='track'){
      const spot=p.choose(this.chosen)
      g.close()
      g.chase.follow(spot)
      return
    }
    if(s==='go'){
      const dest=this.mode==='story'?p.choose(this.chosen):this.mode==='trial'?p.race(this.chosen):p.startSide(this.places()[this.chosen])
      void g.travel(dest,true)
    }
  }
  private adjust(key:string,v:boolean|string|number) {
    const g=this.g,s=g.settings
    if(key==='weather')s.weather=v as Weather
    else if(key==='still'){g.photoMode=v as typeof g.photoMode;return}
    else if(key==='quality')s.quality=v as Settings['quality']
    else if(key==='difficulty')s.difficulty=v as Settings['difficulty']
    else if(key==='fov')s.fov=Number(v)
    else if(key==='resolution'||key==='exposure'||key==='sensitivity')s[key]=Number(v)*.01
    else if(key==='adaptiveHud'||key==='automaticDisplay'||key==='manualSwing'||key==='haptics'||key==='swingToggle'||key==='swapMouse'||key==='tilt'||key==='shake'||key==='blur'||key==='focus'||key==='invert'||key==='captions'||key==='hints')s[key]=!!v
    else if(key==='headphones')s.sound.headphones=!!v
    else if(key==='muted')s.sound.muted=!!v
    else if(key==='master'||key==='music'||key==='effects'||key==='ambience')s.sound[key]=Number(v)*.01
    else if(key==='lens')g.chase.photoFov=Number(v)
    else if(key==='roll')g.chase.photoRoll=Number(v)*Math.PI/180
    else if(key==='aperture')g.photoAperture=Number(v)*.00025
    else if(key==='photoExposure')g.photoExposure=Number(v)*.01
    else if(key==='subject'){
      g.focusHero=v==='hero'
      const depth=el('focal-depth')
      g.photoFocus=v==='skyline'?2500:Number(depth.querySelector('input')?.value)||5
      depth.hidden=v!=='manual'
    }
    else if(key==='focal')g.photoFocus=Number(v)
    if(g.photo)g.film.reset()
    g.apply()
    if(key==='resolution')g.resize()
    if(key==='automaticDisplay'){
      const refresh=()=>{const label=el('live-output');if(label)label.textContent=g.film.display.description}
      refresh()
      window.setTimeout(refresh,800)
    }
    if(key==='quality'||key==='recommend')this.qualityNotice()
  }
  private qualityNotice(){
    const q=this.g.settings.quality
    const note=el('apply-graphics')
    if(note)note.hidden=q!=='auto'&&q===this.g.preset
  }
  exposure(index:number,total:number){
    const box=el('camera-controls')
    if(!box)return
    box.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLButtonElement>('input,select,[data-act=capture]').forEach(x=>x.disabled=total>0)
    const note=el('notice')
    if(!note)return
    clearTimeout(this.noticeTimer)
    note.hidden=!total
    note.textContent=total>1?'Exposing · '+(index+1)+' / '+total:'Saving photo'
  }
  alert(message:string){
    const e=el('notice')
    if(e){
      e.textContent=message;e.hidden=false
      clearTimeout(this.noticeTimer)
      this.noticeTimer=window.setTimeout(()=>e.hidden=true,2100)
    }
  }
  private shell(p:Panel){
    this.node.dataset.view=p
    this.node.hidden=false
    const gameOver=p==='trial'||p==='down'||p==='victory'
    if(gameOver||p==='photo'){
      this.node.innerHTML='<section id="screen"></section>'
      return
    }
    this.node.innerHTML=`<header class="tabs">${brand}<nav>${categories.map(([tag,label,key])=>`<button type="button" data-act="open/${tag}" class="${tag===p?'selected':''}">${label}${key&&tag!=='pause'?keycap(key):''}</button>`).join('')}</nav>
    <button type="button" class="back" aria-label="Resume game" data-act="close">${icon('close')}</button></header>
    <section id="screen"></section>`
  }
  private pause(body:HTMLElement) {
    const g=this.g,p=g.patrol,task=p.task,q=p.objective
    body.innerHTML=`<article class="pause-layout">
      <div><div class="kicker">${safe(p.label)}  &nbsp; / &nbsp;  ${describe(g.motion.pos)}</div>
      <h1>Paused</h1>
      <div class="vertical">
        ${go('close','Resume','play','primary')}
        ${go('open/map','Map and fast travel','map')}
        ${go('open/journal','Missions','objective')}
        ${go('pursuit','Runaway van • Fifth Avenue','bolt')}
        ${go('open/photo','Photo mode','camera')}
        ${go('open/settings','Settings','menu')}
        ${go('home','Return to Midtown','pin')}
      </div></div>
      <div class="side-panel">
        <div class="kicker">${!q?'Free roam':p.book.tracked?'Waypoint':p.trial>=0?'Time trial':'Active mission'}</div>
        <h2>${safe(p.book.tracked?.name??(q?task?.title||'Patrol':'New York & New Jersey'))}</h2>
        <p>${safe(p.book.tracked?.area??(q?task?.detail||'':'Explore the city, follow the coast or head upstate. Pick a mission whenever you want to return to the story.'))}</p>
        ${q?`<div class="goal">${icon('objective')} ${safe(q.name)} &nbsp; · &nbsp; ${distance(meters(q,g.motion.pos))}</div>`:''}
        <div class="button-row">
        ${q?go('retry','Travel','bolt'):go('open/journal','Select mission','objective')}
        ${q?go(p.book.tracked?'no-waypoint':'roam',p.book.tracked?'Clear pin':'Free roam'):''}
        </div>
        <div class="spacer"></div><div class="kicker">Suit level ${p.level}</div>
        <div class="stats">${stat('XP',g.book.xp)}${stat('Distance',distance(g.book.distance))}${stat('Top speed',Math.round(g.book.highestSpeed*3.6)+' km/h')}</div>
        <div class="minor">${go('open/credits','Credits and data')}${go('fullscreen','Full screen')}</div>
      </div></article>`
  }
  private places(){return PICKS.filter((_,i)=>[2,5,6,14,15,18,19,21,24,26,28,30,31,35,38,41,44,46,47].includes(i))}
  private journal(keep=false) {
    const b=this.g.book,p=this.g.patrol,story=this.mode==='story',trial=this.mode==='trial'
    const items=story?CHAPTERS:trial?TRIALS:this.places()
    const old=el('missions')?.scrollTop||0
    const idx=this.chosen,q=items[idx]
    const m=story?CHAPTERS[idx]:trial?TRIALS[idx]:null
    const locked=story&&idx>b.chapter,completed=story&&idx<b.chapter
    const active=story&&idx===b.chapter
    const defs=m?.foes?.[0]?DOSSIER[m.foes[0]]:null
    const stamp=trial?b.times[TRIALS[idx].title]:null
    const visited=b.cleared.includes(Math.round(q.x)+'/'+Math.round(q.z))
    el('screen').innerHTML=`<article class="roster">
      <div class="roster-tabs">${[['story','Story'],['trial','Time trials'],['patrol','Patrols']].map(([id,name])=>go('list/'+id,name,undefined,this.mode===id?'chosen':'')).join('')}</div>
      <div id="missions"><button class="mission-item dispatch" data-act="pursuit"><span>${icon(b.cleared.includes('fifth-avenue')?'check':'bolt')}</span><div><strong>Runaway van</strong><small>Fifth Avenue  ·  Start rescue</small></div>${icon('arrow')}</button>${items.map((s,i)=>{
        const done=story?i<b.chapter:trial?!!b.times[TRIALS[i].title]:b.cleared.includes(Math.round(s.x)+'/'+Math.round(s.z))
        const disabled=story&&i>b.chapter
        return `<button class="mission-item ${idx===i?'chosen':''} ${disabled?'locked':''}" data-act="pick/${i}"><span>${done?icon('check'):pad(i+1)}</span><div><strong>${safe(story?CHAPTERS[i].title:trial?TRIALS[i].title:s.name)}</strong><small>${safe(s.area)}</small></div>${story&&i===b.chapter?icon('objective'):icon('arrow')}</button>`
      }).join('')}</div>
      <div class="brief">
        <div class="kicker">${story?'The blackout  /  '+pad(idx+1)+' of '+pad(items.length):trial?'Time trial':'Local patrol'} &nbsp; / &nbsp; ${locked?'Locked':completed||visited?'Complete':active?'Current':'Available'}</div>
        <h1>${safe(m?.title??q.name)}</h1>
        <div class="goal">${icon('pin')}${safe(q.name)}  &nbsp;·&nbsp;  ${distance(meters(q,this.g.motion.pos))}</div>
        <p>${safe(m?.detail??'The receivers have picked up a rogue signal. Find the source and make the area safe again.')}</p>
        ${defs?`<div class="detail-rule"></div><div class="kicker" style="color:${defs.color}">${safe(defs.name)}</div><p>${safe(defs.tip)}</p>`:''}
        ${trial?`<div class="stats">${stat('Gates',1+(m?.trail?.length||0))}${stat('Best time',stamp?seconds(stamp):'—')}</div>`:''}
        ${locked?'<p class="when">Complete '+safe(CHAPTERS[idx-1].title)+' to unlock.</p>':`<div class="button-row">${go('go',completed?'Replay mission':trial?'Start trial':story?'Go to mission':'Begin patrol','bolt','primary')}${story?go('track','Track','crosshair'):''}${story&&p.navigation?go('roam','Free roam'):''}</div>`}
      </div></article>`
    if(keep)el('missions').scrollTop=old
    else el('missions').querySelector('.chosen')?.scrollIntoView({block:'nearest'})
  }
  private profile(body:HTMLElement) {
    const b=this.g.book,t=thresholds(b.xp)
    body.innerHTML=`<article class="two">
      <div><div class="kicker">Suit &nbsp; / &nbsp; Level ${t.lvl}</div><h1>${LEVELS[t.lvl-1].name}</h1>
        <div class="xp meter"><div style="width:${100*t.progress}%"></div></div>
        <span class="digits">${t.xp} ${t.next?'/ '+t.next:''} XP</span>
        <p>Earn XP from missions, fights, aerial tricks and first visits to landmarks.</p>
        <div class="stats">${stat('Health',Math.ceil(this.g.patrol.health)+' / '+this.g.patrol.maxHealth)}${stat('Best combo',b.combo)}${stat('Wins',b.defeats)}${stat('Swings',b.swingCount)}${stat('Perfect dodges',b.perfect)}${stat('Tricks',b.tricks)}${stat('Landmarks',b.points.length+' / '+PICKS.length)}${stat('Distance',distance(b.distance))}${stat('Top speed',Math.round(b.highestSpeed*3.6)+' km/h')}</div>
      </div>
      <div class="levels">${LEVELS.map((lv,i)=>`<div class="${i<t.lvl?'learned':''}"><i>${i<t.lvl?icon('check'):i+1}</i><div><h3>${lv.name}</h3><p>${i===1?splitlineHint(this.g.input.mode):lv.ability}</p></div><strong>${lv.xp} XP</strong></div>`).join('')}</div>
    </article>`
  }
  private controls(body:HTMLElement) {
    const s=this.g.settings,pad=this.pcGamepad,groups=controlGroups(s)
    const touch=this.g.input.mode==='touch'
    const swing=touch?'Swing':pad?'RT':'Shift',swap=touch?'Switch':pad?'Y':'E'
    const zip=pad?'LB + RB':'Z',jump=pad?'A':'Space',trick=pad?'L3':'T'
    const shortcuts=groups.flat().map(([name])=>'<button type="button">'+name+'</button>').join('')
    const rows=groups.map(column=>`<div>${column.map(([title,actions])=>`<section>
      <div class="kicker">${title}</div>${actions.map(([label,keyboard,controller])=>
        `<div class="binding"><span>${label}</span>${keycap(pad?controller:keyboard)}</div>`).join('')}</section>`).join('')}</div>`).join('')
    body.innerHTML=`<div class="sheet"><header><h1>Controls</h1><div class="roster-tabs">${go('keyboard','Keyboard',undefined,!pad?'chosen':'')}${go('controller','Controller',undefined,pad?'chosen':'')}</div></header>
    <nav class="manual-links" aria-label="Jump to controls">${shortcuts}</nav>
    <div class="manual">${rows}</div>
    <div class="help-notes"><p><b>${s.manualSwing?'Manual release':'Long swings'}</b> &nbsp; Let out line as you drop. ${s.swingToggle?'Tap':'Release'} ${swing} on the upswing to climb. Outside combat, tap ${swap} to change anchors.</p>
    <p><b>Deep dives</b> &nbsp; ${diveHelp(s,pad)}</p>
    <p><b>Point launch</b> &nbsp; Face a ledge, lamp or wall. ${touch?'Tap Zip, then Jump as your feet touch down.':'Tap '+zip+'. At contact, press '+jump+' for power or '+trick+' for a trick.'} Hold forward to follow a wall rebound.</p></div></div>`
    const sections=body.querySelectorAll<HTMLElement>('.manual section')
    body.querySelectorAll<HTMLButtonElement>('.manual-links button').forEach((button,i)=>{
      button.onclick=()=>sections[i].scrollIntoView({block:'start'})
    })
    for(const id of ['keyboard','controller'])body.querySelector<HTMLElement>('[data-act='+id+']')!.onclick=()=>{
      this.pcGamepad=id==='controller'
      this.controls(body)
      body.querySelector<HTMLElement>('[data-act='+id+']')!.focus({preventScroll:true})
    }
    body.tabIndex=-1
    body.focus({preventScroll:true})
  }
  private settings(body:HTMLElement) {
    const g=this.g,s=g.settings
    body.innerHTML=`<div class="sheet">
      <header><h1>Settings</h1><div class="kicker">${displayQuality[g.preset]} · <span id="live-output">${g.film.display.description}</span></div></header>
      <div class="settings">
       <section><div class="kicker">Picture</div>
        ${choose('quality','Graphics',[['auto','Automatic'],['cinematic','Cinematic'],['high','High'],['medium','Balanced'],['low','Performance']],s.quality)}
        <div id="apply-graphics" hidden>${go('restart','Apply graphics and reload','check')}</div>
        ${choose('weather','Sky',weathers,s.weather)}
        ${slider('resolution','Render scale',percent(s.resolution),55,150,5)}
        ${slider('exposure','Brightness',percent(s.exposure),55,155,5)}
        ${slider('fov','Field of view',s.fov,48,85,1,'°')}
        ${toggle('automaticDisplay','Auto HDR and wide color',s.automaticDisplay)}
        ${toggle('blur','Motion blur',s.blur)}${toggle('focus','Depth of field',s.focus)}
        ${toggle('tilt','Camera roll',s.tilt)}${toggle('shake','Camera shake',s.shake)}
       </section>
       <section><div class="kicker">Sound</div>
        ${slider('master','Master',percent(s.sound.master))}
        ${slider('music','Score',percent(s.sound.music))}
        ${slider('effects','Effects',percent(s.sound.effects))}
        ${slider('ambience','Environment',percent(s.sound.ambience))}
        ${toggle('headphones','3D headphones',s.sound.headphones!==false)}
        ${toggle('muted','Mute all',s.sound.muted)}${toggle('captions','Street captions',s.captions)}
       </section>
       <section><div class="kicker">Gameplay</div>
        ${choose('difficulty','Difficulty',[['friendly','Friendly'],['hero','Hero'],['relentless','Relentless']],s.difficulty)}
        ${slider('sensitivity','Sensitivity',percent(s.sensitivity),25,225,5)}
        ${toggle('haptics','Controller vibration',s.haptics)}
        ${toggle('manualSwing','Manual swing physics',s.manualSwing)}
        ${toggle('swingToggle','Tap to swing',s.swingToggle)}
        ${toggle('swapMouse','Swap mouse buttons',s.swapMouse)}
        ${toggle('invert','Invert vertical look',s.invert)}
        ${toggle('hints','Control hints',s.hints)}
        ${toggle('adaptiveHud','Fade HUD during free movement',s.adaptiveHud)}
        <div class="minor">${go('defaults','Restore settings')}${go('open/credits','Credits and data')}</div>
        <div class="minor">${go('export-save','Export save')}${go('import-save','Load save')}</div>
        <div class="minor">${go('confirm',this.confirmReset?'Cancel reset':'Reset progress')}</div>
        ${this.confirmReset?'<p class="when">This deletes your XP, mission progress and times from this browser.</p>'+go('erase','Delete progress and restart',undefined,'primary'):''}
       </section>
      </div>
      <div class="button-row">${go('close','Resume','play','primary')}${go('fullscreen','Full screen')}</div>
      </div>`
  }
  private camera(body:HTMLElement) {
    const g=this.g
    body.innerHTML=`<div id="camera-controls"><div class="kicker">${icon('camera')} Photo mode</div>
      ${choose('weather','Sky',weathers,g.settings.weather)}
      ${slider('lens','Lens',Math.round(g.chase.photoFov),18,99,1,'°')}
      ${slider('roll','Roll',0,-55,55,1,'°')}
      ${choose('subject','Focus',[['hero','Spider-Man'],['skyline','Skyline'],['manual','Manual']],'hero')}
      <div id="focal-depth" hidden>${slider('focal','Depth',5,1,24,.25,' m')}</div>
      ${slider('aperture','Bokeh',Math.round(g.photoAperture*4000))}
      ${slider('photoExposure','Exposure',percent(g.photoExposure),34,220)}
      ${g.film.useHDR?choose('still','PNG quality',[['instant','Current frame'],['lens','16 samples'],['print','Up to 4K · 32 samples']],g.photoMode):''}
      <p>Drag to orbit. Scroll to zoom. Use WASD to reframe. Press I to hide the controls.</p>
      ${g.quality==='low'?'<p>Choose Balanced, High or Cinematic for lens blur.</p>':''}
      <div class="button-row">${go('capture','Save PNG','camera','primary')}${go('close','Exit')}</div>
      <span id="notice" role="status" hidden></span>
      </div><button data-act="camera-hud" id="camera-toggle" aria-label="Show or hide camera controls">${icon('menu')}</button>`
  }
  private result(panel:Panel,body:HTMLElement){
    const p=this.g.patrol,t=panel==='trial',down=panel==='down',b=this.g.book
    const heading=down?'Downed':t?'Finish line':'Power restored'
    const detail=t?(p.lastBest&&p.lapTime>=p.lastBest?'Course complete':'New personal best'):down?'Return to the encounter or regroup in Midtown.':'Doctor Doom is down. The city lights are coming back on. Keep exploring both states, find local patrols or replay any mission.'
    body.innerHTML=`<article class="result">
      <div class="kicker">${safe(t?p.task!.title:down?p.task?.title??'Patrol':'The blackout  /  Complete')}</div>
      <h1>${heading}</h1>
      <p>${detail}</p><div class="stats">${t?stat('Time',seconds(p.lapTime))+stat('Personal best',seconds(b.times[p.task!.title])):stat('Level',p.level)+stat('XP',b.xp)+stat('Longest combo',b.combo)}</div>
      <div class="button-row">${down?go('retry','Retry','bolt','primary')+go('home','Midtown'):go('finish','Keep exploring','play','primary')+go('again',t?'Race again':'Fight again')}</div>
    </article>`
    const retry=body.querySelector<HTMLElement>('[data-act=again]')
    if(retry)retry.onclick=()=>{const spot=t?p.race(p.trial):p.choose(CHAPTERS.length-1);void this.g.travel(spot,true)}
  }
  private credits(body:HTMLElement){
    body.innerHTML=`<article class="credits"><div class="kicker">Spider-Man  /  Highwire</div><h1>Credits and data</h1>
      <p>An independent playable fan project based on the supplied Spider-Man suit and Doctor Doom references. Characters and associated marks belong to their respective rights holders.</p>
      <h3>World and map</h3>
      <p><a target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>. Geometry and place names are available under ODbL 1.0. Building outlines and elevations include New York City OTI data and Microsoft building footprints. Terrain and aerial layers use Mapzen elevation tiles and USDA imagery served by USGS.</p>
      <p>Mapped geometry is combined with reconstructed roofs, hand-built landmarks and generated surfaces. The available aerial and laser surveys vary by location. Most interiors, street objects and facade materials are simulated.</p>
      <p><a target="_blank" href="/geo/credits.txt">Geodata</a> &nbsp; <a target="_blank" href="/audio/credits.txt">Sound</a> &nbsp; <a target="_blank" href="/combat/CREDITS.txt">Combat</a> &nbsp; <a target="_blank" href="/credits.txt">Project credits</a></p>
      <div class="button-row">${go('open/pause','Back to pause','arrow')}</div></article>`
  }
  show(panel:Panel) {
    this.atlas.close()
    this.shown=panel
    this.shell(panel)
    this.simplified=false
    const body=el('screen')
    switch(panel){
      case 'pause':this.pause(body);break
      case 'map':this.atlas.open(body);break
      case 'journal':
        this.mode=this.g.patrol.trial>=0?'trial':'story'
        this.chosen=this.mode==='trial'?this.g.patrol.trial:Math.min(this.g.book.chapter,CHAPTERS.length-1)
        this.journal();break
      case 'controls':this.pcGamepad=this.g.input.mode==='gamepad';this.controls(body);break
      case 'profile':this.profile(body);break
      case 'settings':this.settings(body);break
      case 'photo':this.camera(body);break
      case 'credits':this.credits(body);break
      default:this.result(panel,body)
    }
    this.keyTimes=.19
    if(this.g.input.mode==='gamepad'){
      if(panel==='controls')body.querySelector<HTMLElement>('[data-act=controller]')!.focus({preventScroll:true})
      else this.focusItem(0)
    }
  }
  hideCameraUI(){
    this.simplified=!this.simplified
    el('camera-controls').hidden=this.simplified
    el('camera-toggle').hidden=this.simplified&&this.g.input.mode!=='touch'
  }
  hide(){this.atlas.close();this.node.hidden=true;this.node.replaceChildren();this.shown=null;this.confirmReset=false}
  private focusItem(n:number){
    const buttons=[...this.node.querySelectorAll<HTMLElement>('button:not(:disabled),input,select')].filter(e=>e.getClientRects().length)
    if(!buttons.length)return
    const idx=buttons.indexOf(document.activeElement as HTMLElement)
    buttons[idx<0?0:(idx+n+buttons.length)%buttons.length].focus()
  }
  pad(dt:number){
    const pad=navigator.getGamepads?.()[this.g.input.gamepad]
    if(!pad)return
    const pressed=(i:number)=>pad.buttons[i]?.pressed
    const edge=(i:number)=>pressed(i)&&!this.was.has(i)
    if(this.shown==='controls'&&Math.abs(pad.axes[3])>.24)el('screen').scrollBy(0,pad.axes[3]*dt*720)
    if((this.keyTimes-=dt)>0)return
    if(edge(1)||edge(9)||edge(8)){
      if(this.shown==='victory'||this.shown==='trial')this.g.finishResult()
      else this.g.close()
    }
    if(edge(0))(document.activeElement as HTMLElement)?.click()
    if(edge(13)||edge(15)||pad.axes[1]>.68){this.focusItem(1);this.keyTimes=.18}
    if(edge(12)||edge(14)||pad.axes[1]<-.68){this.focusItem(-1);this.keyTimes=.18}
    this.was.clear()
    for(let i=0;i<pad.buttons.length;i++)if(pressed(i))this.was.add(i)
  }
  resize(){if(this.shown==='map')this.atlas.resize()}
  dispose(){this.atlas.dispose();clearTimeout(this.noticeTimer)}
}
