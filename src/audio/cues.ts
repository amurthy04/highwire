import { Vector3 } from 'three'
import { castTime } from '../motion/cast'
import type { MotionAnchor, MotionEvent, MotionState } from '../motion/types'
import type { EnemyKind, CombatEvent } from '../combat/types'
import type { StreetEvent } from '../street/events'
import type { SoundFrame, UICue } from './types'
import type { Contact } from './textures'
import type { actionBank } from './actionBank'
import type { worldBank } from './worldBank'
import type { musicBank } from './musicBank'
import { contactTone } from './acoustics'
import { clamp, handAxis, rand } from './mixer'
import type { Shot } from './mixer'

export type Cue = keyof typeof actionBank | keyof typeof musicBank | keyof typeof worldBank | Contact
export type Play = (name:Cue, options?:Shot)=>void

/** Round-robin, with random variation but no immediate duplicates. */
export class Variants {
  private readonly last:Record<string,number>={}
  pick<A extends string>(prefix:A,n:3|5|6=3):Cue {
    let i=Math.floor(rand(0,n))
    if (i===this.last[prefix])i=(i+1)%n
    this.last[prefix]=i
    return (prefix+i) as Cue
  }
}

const pitch:Record<EnemyKind,number>={
  sentry:1.13, murmuration:1.21, switchback:0.81, tempest:1.02, doom:0.71,
}

const menu:Record<UICue,[Cue,number]>={
  start:['start',0.54], open:['open',0.38], close:['close',0.35],
  select:['tick',0.27], travel:['travel',0.53], level:['levelUp',0.83],
  objective:['checkpoint',0.46], checkpoint:['checkpoint',0.51],
  victory:['won',0.91], defeat:['lost',0.87],
}

export class Cues {
  private readonly variants=new Variants()
  private readonly right=new Vector3(1,0,0)
  private readonly hooks=new Map<number,{line?:MotionAnchor;shot?:AbortController}>()
  private side=1

  constructor(private readonly play:Play) {}

  ui(cue:UICue) {
    const [name,gain]=menu[cue]
    this.play(name,{group:'ui',gain,repeat:name==='tick' ? 0.07 : 0.32})
  }

  private bearing(m:MotionState,point:Vector3) {
    const x=point.x-m.pos.x,y=point.y-m.pos.y-1.34,z=point.z-m.pos.z
    return (x*this.right.x+y*this.right.y+z*this.right.z)/Math.max(.5,Math.hypot(x,y,z))
  }

  private fire(m:MotionState|undefined,side:number,hand:number,s:number,pair=false,delay=0) {
    const line=m?.anchors.find(a=>a.side===side)
    const shot=new AbortController()
    this.hooks.set(side,{line,shot})
    const flight=line?.flight!==undefined?line.flight-(line.windup??0):castTime(line?.length??105*s)
    const pan=side*hand*(pair?.62:.43)
    let target=pan
    if(line&&m) {
      const end=line.bends?.at(-1)??line.point
      target=.81*this.bearing(m,end)+(pair?.29:.13)*pan
    }
    const rate=rand(.94,1.06)*clamp(.112/flight,.86,1.21)
    const key=pair?(side<0?'zipL':'zipR'):'cast'
    // Keep the cartridge pop at the wrist. The longer jet follows the
    // departure direction, with its brightest part near the end of flight.
    this.play('valve',{key:key+'Valve',signal:shot.signal,repeat:.123,delay,pan,rate:rand(.9,1.11),
      gain:(.36+.15*s)*(pair?.75:1)})
    this.play(this.variants.pick('cast'),{key,signal:shot.signal,repeat:.123,delay,pan,rate,
      sweep:{pan:target,seconds:flight},gain:(.688+.145*s)*(pair?.705:1),hz:12800+4300*s})
  }

  motion(e:MotionEvent,m?:MotionState,camera?:SoundFrame['camera'],world?:SoundFrame['world']) {
    const s=clamp(e.strength)
    const rate=rand(0.93,1.08)
    const v=this.variants
    const play=this.play
    this.right.set(1,0,0)
    if(camera)this.right.applyQuaternion(camera.quaternion)
    const hand=m?handAxis(m.forward,this.right):1
    switch(e.type) {
      case 'attach': {
        // A transfer casts one wrist while the other still bears weight.
        // Remember only fired strands, never an anticipated reach.
        const old=m?.anchors[0]
        const side=e.side??old?.side??-this.side
        this.side=side
        if(!old||old.side===side)this.hooks.clear()
        else if(this.hooks.get(old.side)?.line!==old)this.hooks.set(old.side,{line:old})
        this.fire(m,side,hand,s)
        break
      }
      case 'zip': {
        this.side=(m?.pointTarget?.id??0)%2===0?1:-1
        this.hooks.clear()
        this.fire(m,this.side,hand,s,true)
        const lead=m?.anchors.find(a=>a.side===this.side)?.windup
        const trail=m?.anchors.find(a=>a.side!==this.side)?.windup
        this.fire(m,-this.side,hand,s,true,lead!==undefined&&trail!==undefined?trail-lead:rand(.021,.035))
        break
      }
      case 'release': {
        // Motion can already have removed either or both anchors. Their
        // references keep the final extension and load for each recoil.
        // The second point-pull valve can still be in its windup.
        for(const [side,{line,shot}] of this.hooks)if(line&&line.age<(line.windup??0)){
          shot?.abort()
          this.hooks.delete(side)
        }
        const pair=e.side===undefined&&this.hooks.size===2
        const scale=pair?Math.SQRT1_2:1
        for(const [side,{line,shot}] of this.hooks) {
          if(e.side!==undefined&&side!==e.side){
            this.side=side
            continue
          }
          this.hooks.delete(side)
          const flight=line?.flight??castTime(line?.length??0)
          const caught=!line||line.age>=flight
          if(!caught)shot?.abort()
          const load=caught?clamp(.78*(line?.tension??0)+.36*(line?.stretch??0)):0
          // A bonded web whips away from the glove along its first free
          // span. Only an aborted shot gathers back into the cartridge.
          const wrist=side*hand*.33
          const direction=line&&m ? .81*this.bearing(m,line.point) : wrist
          const windup=line?.windup??0
          const progress=line?clamp((line.age-windup)/Math.max(.001,flight-windup)):0
          const pan=caught?wrist:wrist+(direction-wrist)*progress
          const sign=side<0?'L':'R'
          play(v.pick('retract'),{key:'retract'+sign,repeat:.135,pan,
            gain:scale*(caught?.235+.149*s+.086*load:.158),rate:rate*(.89+.17*s+.13*load),
            hz:caught?9800+6200*load:4600,sweep:{pan:caught?direction:wrist,seconds:.115-.031*load}})
          // Equal loads can otherwise play identical, phase-locked tails.
          if(load>.09)play('pluck',{key:'pluck'+sign,gain:scale*(.128+.26*load),
            pan,rate:rate*(.82+.43*load+(pair?.035*side:0)),repeat:.16})
        }
        break
      }
      case 'plant': {
        this.hooks.clear()
        const point=m?.pointTarget
        const metal=point?.kind==='rail'||point?.kind==='fixture'
        const lead=(point?.id??0)%2===0?1:-1
        const pan=lead*hand*(metal?.085:.185)
        play('land',{key:'plant',gain:(.26+.41*s)*(metal?.79:1),pan,
          rate:rate*((metal?1.45:1.28)-.24*s),repeat:.17})
        if(point?.kind==='wall'&&point.normal){
          const toe=point.pos.clone().addScaledVector(point.normal,-.4)
          toe.y+=.43
          const tone=contactTone(world,toe,point.id)
          play(v.pick('wall',6),{key:'plantToe',at:toe,range:5,gain:.201+.205*s,
            hz:tone.cutoff,rate:rate*tone.rate,repeat:.17})
        }else play(v.pick(metal?'wall':'step',6),{key:'plantToe',gain:.135+.132*s,pan:-pan,
          delay:metal?.023:.043,rate:rate*1.14,repeat:.17})
        if(metal)play('rim',{at:point.pos,range:6,gain:.135+.128*s,
          rate:rate*(point.kind==='rail'?1.22:.89),repeat:.17})
        break
      }
      case 'spring': {
        const perfect=!!m?.pointPerfect
        // At the spring event the legs have just started extending, so
        // the current velocity is zero. Use the planned exit velocity.
        const speed=m?.wallExit?clamp(m.wallExit.length()/59):clamp(s*76/59)
        play('spring',{key:'pushOff',gain:.34+.29*s,rate:rate*(1.23-.19*s),repeat:.17})
        play('flip',{key:'drive',gain:.11+.164*s+.081*speed+(perfect?.098:0),
          rate:rate*(.95+.23*speed),delay:.047,pan:this.side*hand*.15,repeat:.17})
        break
      }
      case 'jump': play('spring',{gain:0.44,rate,hz:10100,repeat:0.18});break
      case 'kick': {
        const k=m?.wallKick
        if(m&&(k||m.mode==='wallrun')){
          // Motion only emits this after validating the supporting step.
          // The shoe stays on the wall while the sleeve follows the body.
          const n=k?.normal??m.wallNormal
          const side=k?.side??(m.roll<0?-1:1)
          const toe=(k?.origin??m.pos).clone().addScaledVector(n,-.4)
          toe.x+=.21*side*n.z
          toe.y+=.45
          toe.z-=.21*side*n.x
          const tone=contactTone(world,toe)
          play(v.pick('wall',6),{key:'kickToe',at:toe,range:5,gain:.31+.24*s,
            rate:rate*tone.rate*(1.1-.19*s),hz:tone.cutoff,repeat:.18})
          play('sleeve',{key:'kickDrive',pan:side*hand*.29,gain:.14+.12*s,
            rate:rate*1.12,delay:(k?.drive??.073)*.48,repeat:.18,
            sweep:{pan:-side*hand*.24,seconds:.132}})
        }else if(m?.mode==='swing'){
          const side=this.side*hand
          // The leg moves faster through the low point. Keep the wrist
          // snap clear, then let the opposite boot carry the air pass.
          const timed=m.kickResult==='timed'
          const power=m.kickResult?(timed?1:.78):.43
          play('sleeve',{key:'webDrive',gain:.185+.123*s*power,rate:rate*(.92+.12*power),
            pan:side*.09,sweep:{pan:side*.42,seconds:.137},repeat:.127})
          play('flip',{key:'webSweep',gain:.14+.17*s*power,rate:rate*(.81+.15*power),
            pan:-side*.21,delay:timed?.05:.071,sweep:{pan:-side*.064,seconds:.161}})
        }else play('flip',{gain:.47,rate:rate*.94,pan:-this.side*hand*.13})
        break
      }
      case 'land': play('land',{gain:0.21+s*0.67,rate:rate*(1.14-s*0.29),repeat:0.18});break
      case 'splash': play('water',{gain:0.31+s*0.52,rate,repeat:0.42});break
      case 'glide': play('deploy',{gain:0.36+0.16*s,rate,repeat:0.86});break
      case 'evade': {
        // The controller has already chosen the bank, including a change
        // of side near a wall. Its pose mode updates after this event.
        const side=(m?.evadeSide??1)*hand
        if(m?.airRollPitch!==undefined){
          const air=clamp((m.vel.length()-3)/54)
          play('fold',{key:'bankIn',pan:.29*side,gain:.182+.108*air,
            rate:rate*(.94+.12*air),sweep:{pan:-.16*side,seconds:.19},repeat:.32})
        }else play('evade',{gain:.67,rate,pan:m?.evadeSide===undefined?rand(-.33,.33):.29*side})
        break
      }
      // Several adjacent faces of a stepped or curved roof can resolve
      // in one stride. Debounce each action without masking a touchdown.
      case 'wallrun': play('land',{key:'wallContact',gain:.25+s*.46,rate:rate*1.22,hz:6700,repeat:.23});break
      case 'vault': play('spring',{key:'vault',gain:.41,rate:rate*1.14,repeat:.24});break
      case 'trick':
        // This event awards the completed move. When pose samples are
        // available the air pass was heard halfway through the rotation.
        if(!m)play('flip',{gain:.55,rate})
        break
      case 'charge':
        this.hooks.clear()
        play('coilUp',{gain:0.54,rate:rate*(1.15-s*0.32)})
        break
      case 'split': {
        this.side=e.side??-this.side
        this.fire(m,this.side,hand,s,true)
        break
      }
      case 'burst':
        this.hooks.clear()
        play('burn',{gain:0.52+s*0.39,rate:rate*(1.12-0.18*s)})
        break
    }
  }

  combat(e:CombatEvent) {
    if(e.type==='energy')return
    const play=this.play
    const v=this.variants
    const enemy='enemy' in e ? e.enemy : null
    const at=enemy?.position
    const rate=rand(0.94,1.06)
    const voice=rate*(enemy ? pitch[enemy.kind] : 1)
    switch(e.type) {
      case 'swing': play(v.pick('strike'),{gain:0.51,rate,pan:rand(-0.29,0.29)});break
      case 'hit':
        if(e.enemy.behavior==='finisher') {
          play('shatter',{at,range:38,gain:0.76,rate:0.68,delay:0.055})
          play(v.pick('slam'),{gain:0.94,rate:0.84})
        } else {
          play(e.heavy ? v.pick('slam') : v.pick('hit',5),{
            key:'impact',repeat:0.065,at,range:20,gain:e.heavy ? 0.93 : 0.8,rate:rate*(0.94+Math.min(10,e.combo)*0.013),
          })
        }
        break
      case 'damage': play('hurt',{gain:0.67+0.24*clamp(e.amount/22),rate,repeat:0.21});break
      case 'shield': play('block',{at,range:26,gain:0.79,rate:voice,repeat:0.25});break
      case 'break': play('shatter',{at,range:38,gain:0.81,rate:voice});break
      case 'defeat': play('blast',{at,range:39,gain:e.enemy.kind==='sentry' ? 0.73 : 1,rate:voice,delay:0.082,repeat:0.18});break
      case 'engage': play('danger',{at,range:58,gain:0.74,rate:voice*0.8,repeat:2.1});break
      case 'phase': play('surge',{at,range:45,gain:0.86,rate:voice*0.73});break
      case 'charge': play('danger',{at,range:44,gain:0.58,rate:voice*1.16,repeat:0.37});break
      case 'fire':
        switch(e.enemy.threat) {
          case 'ram': play('burn',{at,range:28,gain:0.69,rate:voice*1.33});break
          case 'lightning':case 'rift':case 'wave':
            play('surge',{at,range:38,gain:0.8,rate:voice*1.36});break
          case 'summon': play('shatter',{at,range:36,gain:0.68,rate:voice*1.1});break
          default: play('arc',{at,range:33,gain:0.73,rate:voice})
        }
        break
      case 'snare':
        play(v.pick('cast'),{gain:0.67,rate:1.17,pan:-0.17})
        play('latch',{gain:0.47,rate:0.74,delay:0.104,pan:0.19})
        break
      case 'surge': play('surge',{gain:0.93,rate});break
      case 'perfect': play('perfect',{gain:0.81,rate});break
      case 'counter': play('evade',{gain:0.69,rate:1.28});break
      case 'finisher': play('finisher',{gain:0.87});break
    }
  }

  thunder(pan:number,strength:number) {
    const s=clamp(strength)
    this.play('thunder',{group:'ambience',pan:clamp(pan,-1,1),
      delay:.38+1.94*(1-s),gain:0.83*s,rate:rand(0.86,1.06),hz:1600+12100*s,repeat:1.85})
  }

  street(e:StreetEvent) {
    const s=0.43+0.57*clamp(e.energy)
    const voice=clamp(e.voice)
    const rate=(0.86+0.29*voice)*rand(0.97,1.03)
    const velocity=e.vx||e.vz ? {x:e.vx??0,y:0,z:e.vz??0} : undefined
    const brake=e.kind==='pass' ? 0 : e.kind==='honk' ? 6.7 : 16.7
    const play=(name:Cue,gain:number,range:number,repeat:number,key:string=e.kind)=>
      this.play(name,{at:e,velocity,brake,group:'ambience',key,repeat,range,rate,gain:gain*s})
    switch(e.kind) {
      case 'honk': play(voice<0.42 ? 'hornA' : 'hornB',0.87,24,0.76);break
      case 'brake': play('brake',0.43,14,0.7);break
      case 'pass': play('pass',0.58,19,0.42);break
      case 'skid': play('skid',0.61,25,0.76);break
      case 'gasp': play('surprise',0.48,12,2.55,'crowdReaction');break
      case 'cheer': play('cheer',0.53,18,2.14,'crowdReaction');break
      case 'shutter': play('shutter',0.66,12,0.35);break
      case 'warn':case 'wave':case 'shout':
        play(voice>=0.5 ? 'shoutB' : 'shoutA',0.54,16,0.83,'shout');break
      case 'chatter': play('crowd',0.43,13,1.7);break
    }
  }
}
