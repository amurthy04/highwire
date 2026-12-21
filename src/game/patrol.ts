import {streetArrival} from './arrival'
import {travelStart} from './landing'
import type {RoadCell} from '../street/network'
import {Vector3,MathUtils} from 'three'
import type {Arena} from '../combat/arena'
import {DOSSIER,type CombatEvent,type EnemyKind} from '../combat/types'
import type {MotionEvent,MotionController,MotionWorld} from '../motion/types'
import type {UICue} from '../audio/types'
import {raycast,surfaceHeight} from '../motion'
import {type Spot,district,meters,HOME,PICKS} from './places'
import {type RecordBook,levelOf} from './records'
import {CHAPTERS,LEVELS,TRIALS,stageGate,type Mission} from './story'
import type {Point2} from '../world/spatial'
import {nassauPerch} from '../world/landmarks/campus/nassau'

export type Banner={name:string;detail:string;icon:'star'|'level'|'check'|'threat'|'pin';time:number}
export interface Dispatch {
  banner:(p:Banner)=>void
  cue:(sound:UICue)=>void
  report:(title:string,detail:string,seconds?:number)=>void
  result:(r:'down'|'victory'|'trial')=>void
  save:()=>void
}
const clamp=MathUtils.clamp
const origin=new Vector3(),foot=new Vector3(),aim=new Vector3(),eye=new Vector3()
const XZ=(a:Point2,b:Point2)=>new Vector3(b.x-a.x,0,b.z-a.z).normalize()
export const seconds=(s:number)=>{
  const ticks=Math.round(s*100)
  return String(Math.floor(ticks/6000)).padStart(2,'0')+':'+((ticks%6000)/100).toFixed(2).padStart(5,'0')
}
/** Returns a safe, walkable nearby surface with a clear approach to a fight.
 * Terrain and all the roofs/colliders are already resident at this point. */
export function landing(world:MotionWorld,p:Spot,forward:Vector3,mission?:Mission,cells?:Iterable<RoadCell>) {
  if(p.street)return streetArrival(world,p,forward,cells)
  const ledge=!mission&&nassauPerch(p)
  if(ledge){
    const {x,z,dx,dz}=ledge
    const y=surfaceHeight(world,x,z,Infinity,.42)
    if(Math.abs(y-ledge.y)<.01)
      return {base:new Vector3(x,y,z),forward:new Vector3(dx,0,dz),perch:true}
  }
  const base=new Vector3(p.x,0,p.z)
  const perch=meters(p,HOME)<.12
  base.y=surfaceHeight(world,p.x,p.z,Infinity,perch?0:.42)
  if(!mission&&!perch&&p.dx==null&&p.dz==null&&!('trail' in p))
    return travelStart(world,base,forward)
  if(!mission?.foes || perch)return {base,forward,perch}
  const approach=base.clone()
  const target=base.clone()
  target.y=Math.max(target.y+4.2,mission.altitude??0)
  let best=-Infinity
  const start=Math.atan2(-forward.z,-forward.x)
  for(const r of [32,23,40,14,8,5])for(let j=0;j<20;j++){
    const a=start+j*2.39996323
    foot.set(p.x+r*Math.cos(a),0,p.z+r*Math.sin(a))
    foot.y=surfaceHeight(world,foot.x,foot.z,Infinity,.38)
    const dy=Math.abs(foot.y+1.2-target.y)
    if(dy>36 || world.water(foot.x,foot.z)&&foot.y<world.floor(foot.x,foot.z)+1)continue
    eye.copy(foot);eye.y+=1.28
    if(raycast(world,eye,target,.35))continue
    const score=50-.67*Math.abs(r-32)-dy*.6+5*Math.cos(a-start)
    if(score<best)continue
    best=score
    approach.copy(foot)
  }
  if(meters(approach,p)>.001)forward.copy(XZ(approach,p))
  return {base:approach,forward,perch:false}
}
export function directionFor(p:Spot,objective:Spot|null) {
  if(p.dx!=null&&p.dz!=null)return new Vector3(p.dx,0,p.dz).normalize()
  const ledge=!p.street&&nassauPerch(p)
  if(ledge)return new Vector3(ledge.dx,0,ledge.dz)
  if(objective&&meters(p,objective)>4&&meters(p,objective)<6000)return XZ(p,objective)
  if(p.x< -900&&p.x>-9000&&p.z<9200&&p.z>2000)return new Vector3(.64,0,-.768)
  return new Vector3(-.485,0,.875)
}

/** Owns player progression. World systems never write to the save directly. */
export class Patrol {
  health=100
  energy=100
  hurt=0
  hit=0
  experience=0
  navigation=true
  trial=-1
  lapTime=0
  lastBest=0
  private lap=0
  private standOff=0
  private again=-1
  private home:Mission|null=null
  private complete=false
  private dying=0
  private fadeToEnd=0
  private side:Mission|null=null
  private streak=0
  private lastPosition=new Vector3()
  private signTime=0
  private explore=1
  private untilTrick=0
  private defeated=new Set<string>()
  private serial=0
  wave=0
  tip=''
  constructor(readonly book:RecordBook,readonly actor:MotionController,readonly arena:Arena,private world:MotionWorld,private ui:Dispatch){
    this.health=this.maxHealth
    actor.level=this.level
  }
  get maxHealth(){return 100+(this.level-1)*10}
  get level(){return levelOf(this.book.xp)}
  get task(){return this.side??(this.trial>=0?TRIALS[this.trial]:CHAPTERS[this.again>=0?this.again:this.book.chapter]??null)}
  get step(){return this.trial>=0||this.again>=0?this.lap:this.book.chapterStep}
  get objective():Spot|null{
    if(this.book.tracked)return this.book.tracked
    if(!this.navigation&&!this.side)return null
    const m=this.task
    return m?stageGate(m,this.step):null
  }
  get replay(){return this.again}
  get patrol(){return !!this.side}
  get alive(){return this.health>0}
  get showingEnd(){return this.fadeToEnd>0||this.dying>0}
  get dark(){return this.home?.foes?.[0]==='doom'?1:this.home?.foes?.[0]==='tempest'?.44:0}
  get enemies(){return this.arena.state.enemies}
  get atFight(){return !!this.home}
  get suggested(){
    if(this.book.tracked)return this.book.tracked
    const t=this.task
    return t?stageGate(t,this.step):HOME
  }
  get signTimeLeft(){return this.signTime}
  get killCount(){return this.defeated.size}
  private banner(name:string,detail:string,icon:Banner['icon'],time=3.5){
    this.ui.banner({name,detail,icon,time})
  }
  private heal(amount:number){this.health=Math.min(this.maxHealth,this.health+amount)}
  private addEnergy(amount:number){this.energy=clamp(this.energy+amount,0,100)}
  addXP(gain:number){
    if(gain<=0)return
    const prev=this.level
    this.book.xp+=gain
    this.experience+=gain
    this.actor.level=this.level
    if(this.level>prev){
      const perk=LEVELS[this.level-1]
      this.health=this.maxHealth
      this.energy=100
      this.ui.cue('level')
      this.banner('Level '+this.level+'   /   '+perk.name,perk.ability,'level',5.3)
    }
  }
  private leave(completed=false){
    this.home=null
    this.arena.clear(completed)
    this.complete=false
    this.defeated.clear()
    this.tip=''
    this.wave=0
  }
  private clearTask(){
    this.leave()
    this.side=null
    this.trial=this.again=-1
    this.lap=this.lapTime=0
    this.navigation=true
    this.book.tracked=null
  }
  track(p:Spot|null) {
    this.clearTask()
    this.book.tracked=p
    this.ui.save()
  }
  free() {
    this.clearTask()
    this.navigation=false
    this.ui.save()
  }
  /** Completed chapters can be replayed without changing the campaign checkpoint. */
  choose(index=this.book.chapter){
    this.clearTask()
    if(index>=0&&index<this.book.chapter)this.again=index
    this.ui.save()
    return this.suggested
  }
  race(index:number){
    this.clearTask()
    this.trial=clamp(index,0,TRIALS.length-1)
    this.lastBest=this.book.times[this.task!.title]||0
    return this.suggested
  }
  startSide(p:Spot) {
    this.clearTask()
    const bosses:EnemyKind[]=['switchback','sentry','murmuration','sentry','tempest']
    const id=Math.abs(Math.trunc(p.x+3*p.z))
    const kind=this.level>1?bosses[id%bosses.length]:'sentry'
    this.side={...p,action:'Clear the area',title:'Distress signal',detail:'Intercept the signal before it spreads.',foes:kind==='sentry'?['sentry','sentry','sentry']:[kind],bonus:40}
    return this.side
  }
  arrive(p:Spot){
    this.leave()
    this.serial++
    this.health=this.maxHealth
    this.energy=100
    this.hurt=this.hit=this.standOff=this.dying=this.fadeToEnd=this.streak=0
    this.lastPosition.copy(this.actor.pos)
    this.explore=.4
    if(this.trial>=0 && meters(p,TRIALS[this.trial])<1)this.lap=this.lapTime=0
    if(this.book.tracked&&meters(p,this.book.tracked)<30)this.book.tracked=null
    this.book.location={name:p.name,area:p.area,x:p.x,z:p.z,dx:p.dx,dz:p.dz,street:p.street}
    this.ui.save()
    this.nearby()
  }
  motion(e:MotionEvent){
    const b=this.book
    if(e.type==='attach')b.swingCount++
    if(e.type==='trick'){
      b.tricks++
      this.addEnergy(this.level>=7?16:6)
      if(this.untilTrick<=0){
        this.untilTrick=3.1
        this.addXP(5)
      }
    }
  }
  interaction() {
    this.book.greetings++
    if(this.book.greetings<=10)this.addXP(5)
  }
  event(e:CombatEvent) {
    if(!this.alive)return
    const b=this.book
    switch(e.type){
      case 'energy': this.addEnergy(e.delta); break
      case 'damage':{
        const mult=b.settings.difficulty==='friendly'?.43:b.settings.difficulty==='hero'?1:1.42
        this.health=Math.max(0,this.health-e.amount*mult)
        this.hurt=.84
        this.standOff=6.7
        if(!this.alive){
          this.dying=1.62
          this.ui.cue('defeat')
        }
        break
      }
      case 'hit':
        b.combo=Math.max(b.combo,e.combo)
        this.hit=1
        if(this.level>=7&&!this.actor.grounded)this.addEnergy(2)
        break
      case 'defeat':
        if(!this.defeated.has(e.enemy.id)){
          this.defeated.add(e.enemy.id)
          b.defeats++
          this.addXP(e.xp)
          this.heal(12)
          this.addEnergy(22)
        }
        if(!e.enemy.parentId&&this.home?.foes?.every((_,i)=>this.defeated.has(this.serial+'/'+i)))this.complete=true
        break
      case 'engage':
        if(!e.enemy.parentId){
          this.tip=DOSSIER[e.enemy.kind].tip
          this.signTime=5.2
        }
        break
      case 'perfect':
        b.perfect++
        if(this.level>=6)this.heal(10)
        this.ui.report('Perfect dodge','Strike now for a counter',1.24)
        break
      case 'phase':
        this.ui.report(DOSSIER[e.enemy.kind].name,e.enemy.phase===2?'Overdrive':'Final stand',2.25)
        break
      case 'break': this.ui.report('Shield down','Close the gap and strike',1.8); break
      case 'shield': this.ui.report('Armor sealed','Break the shield with a snare or pulse',2.2); break
    }
  }
  private nearby(){
    const m=this.task,p=this.actor.pos
    if(!m||this.book.tracked||!this.navigation)return
    if(!m.foes)return
    const d=meters(p,m)
    if(this.home){
      if(d>340){this.leave();this.serial++}
      return
    }
    if(d>222)return
    this.home=m
    const y=Math.max(surfaceHeight(this.world,m.x,m.z,Infinity,1.34)+5.2,m.altitude??0)
    this.wave=m.foes.length
    for(const [i,kind] of m.foes.entries()){
      const x=m.x+(i===1?6:i===2?-6:0)
      const z=m.z+(i===1?4:i===2?5:0)
      origin.set(x,y+i*1.75,z)
      this.arena.spawn({id:this.serial+'/'+i,kind,position:origin,level:this.side?this.level:clamp(1+Math.floor((this.again>=0?this.again:this.book.chapter)/2),1,5)})
    }
  }
  private done(item:Mission){
    const {book:b}=this
    this.leave(true)
    this.serial++
    this.heal(42)
    this.addEnergy(70)
    if(this.trial>=0) {
      const time=this.lapTime
      this.lastBest=b.times[item.title]||0
      if(!this.lastBest||time<this.lastBest)b.times[item.title]=time
      this.addXP(this.lastBest?24:item.bonus)
      this.ui.cue('victory')
      this.ui.result('trial')
    }else if(this.side){
      const k=Math.round(item.x)+'/'+Math.round(item.z)
      if(!b.cleared.includes(k)){this.addXP(item.bonus);b.cleared.push(k)}
      this.banner('Area secured',item.name,'check')
      this.side=null
      this.ui.cue('objective')
    }else{
      const replay=this.again>=0
      if(!replay){b.chapter++;b.chapterStep=0}
      this.again=-1
      this.lap=0
      this.addXP(replay?15:item.bonus)
      if(item.foes?.[0]==='doom'){
        this.fadeToEnd=2
        this.ui.cue('victory')
      } else {
        this.banner(item.title+'   /   Complete',replay?'Replay finished':CHAPTERS[b.chapter]?.action??'The grid is back online.','check',4.75)
        this.ui.cue('objective')
      }
    }
    this.ui.save()
  }
  update(dt:number) {
    const a=this.actor,p=a.pos,b=this.book
    this.hurt=Math.max(0,this.hurt-dt*1.74)
    this.hit=Math.max(0,this.hit-dt*5.3)
    this.signTime=Math.max(0,this.signTime-dt)
    if(this.dying>0){if((this.dying-=dt)<=0)this.ui.result('down');return}
    if(this.fadeToEnd>0){if((this.fadeToEnd-=dt)<=0)this.ui.result('victory');return}
    if(!this.alive)return
    if(this.complete&&this.home){
      this.done(this.home)
      this.lastPosition.copy(p)
      return
    }
    b.time+=dt
    if(this.level>=8&&!a.grounded&&a.boostCooldown>0)a.boostCooldown=Math.max(0,a.boostCooldown-.37*dt)
    b.distance+=Math.min(128*dt,p.distanceTo(this.lastPosition))
    b.highestSpeed=Math.max(b.highestSpeed,a.vel.length())
    this.untilTrick=Math.max(0,this.untilTrick-dt)
    this.standOff=Math.max(0,this.standOff-dt)
    if(!this.arena.state.active&&this.standOff<=0)this.heal(dt*11)
    this.addEnergy(dt*(this.arena.state.active?4.25:12))
    if(b.tracked&&meters(p,b.tracked)<23){
      this.banner('Arrived',b.tracked.name,'pin')
      b.tracked=null
      this.ui.cue('checkpoint')
      this.ui.save()
    }
    this.nearby()
    const m=this.task
    if(m&&m.trail&&!b.tracked&&this.navigation){
      if(this.trial>=0&&this.lap>0)this.lapTime+=dt
      const target=stageGate(m,this.step)
      aim.subVectors(p,this.lastPosition);aim.y=0
      origin.set(target.x-this.lastPosition.x,0,target.z-this.lastPosition.z)
      const fraction=clamp(aim.dot(origin)/Math.max(.001,aim.lengthSq()),0,1)
      const d=origin.addScaledVector(aim,-fraction).length()
      if(d<(this.step?36:46)){
        const index=this.step
        if(index>=m.trail.length)this.done(m)
        else {
          if(this.trial>=0||this.again>=0)this.lap++;else b.chapterStep++
          this.ui.cue('checkpoint')
          if(this.trial<0)this.addXP(12)
          if(index===0)this.ui.report(this.trial<0?'Signal found':'Clock running',m.action,2.4)
          this.ui.save()
        }
      }
    }
    if((this.explore-=dt)<=0){
      this.explore=.63
      for(let i=0;i<PICKS.length;i++){
        if(meters(PICKS[i],p)>(i?65:20)||b.points.includes(i))continue
        b.points.push(i)
        if(i>0){
          this.addXP(20)
          this.banner(PICKS[i].name,'Discovered   /   +20 XP','pin',2.8)
          this.ui.cue('checkpoint')
        }
        this.ui.save()
        break
      }
    }
    this.lastPosition.copy(p)
  }
  get label(){return district(this.actor.pos)}
}
