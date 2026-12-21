import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera, Vector3 } from 'three'
import { DEFAULT_SOUND, GameAudio } from '../../src/audio'
import type { SoundFrame, UICue } from '../../src/audio'
import { actionBank } from '../../src/audio/actionBank'
import { musicBank } from '../../src/audio/musicBank'
import { worldBank } from '../../src/audio/worldBank'
import { Mixer } from '../../src/audio/mixer'
import { Cues, Variants } from '../../src/audio/cues'
import type { Cue } from '../../src/audio/cues'
import { isContact } from '../../src/audio/textures'
import type { CombatEvent, Enemy } from '../../src/combat/types'
import type { MotionEventName } from '../../src/motion'
import { Motion } from '../../src/motion'
import { avenue } from '../motion/fixtures'
import type { StreetEvent } from '../../src/street/events'

const cues={...actionBank,...musicBank,...worldBank}
const frame:SoundFrame={
  motion:new Motion(avenue()),
  camera:new PerspectiveCamera(),
  ground:0,water:false,
}

test('Audio is safe before the first gesture, during silent play and after disposal',async()=>{
  const game=new GameAudio({effects:1.5,master:-1,ambience:NaN})
  assert.deepEqual(game.settings,{...DEFAULT_SOUND,effects:1,master:0})
  await game.unlock()
  game.set({music:0.41,muted:true})
  game.update(0,frame)
  game.motion({type:'jump',strength:0.4})
  game.combat({type:'swing'})
  game.thunder()
  game.ui('select')
  game.dispose()
  game.dispose()
  await game.unlock()
  game.update(1/60,frame)
  assert.equal(game.settings.music,0.41)
})

test('All banks have distinct, non-overlapping cues and the music loops share exact beats',()=>{
  let total=0
  for(const [name,bank] of Object.entries({action:actionBank,world:worldBank,music:musicBank})) {
    const mp3=readFileSync('public/audio/'+name+'.mp3')
    assert.ok(mp3.length>200000)
    let end=0
    for(const [offset,length] of Object.values(bank)) {
      assert.equal(offset-end,end===0 ? 2426 : 4852)
      assert.ok(length>2000)
      end=offset+length
      total++
    }
  }
  assert.equal(Object.keys(cues).length,total)
  const beat=44100*60/112.5
  assert.equal(musicBank.horizon[1],beat*64)
  assert.equal(musicBank.rise[1],beat*128)
  assert.equal(musicBank.percussion[1],beat*32)
  assert.equal(musicBank.pressure[1],beat*64)
})

test('Traversal, combat, street, thunder and menu events resolve to existing cues',()=>{
  const played:Cue[]=[]
  const c=new Cues((name,opts)=>{
    assert.ok(name in cues||isContact(name),name)
    if(opts?.gain!==undefined)assert.ok(opts.gain>=0&&opts.gain<=2)
    played.push(name)
  })
  const variants=new Variants()
  for(const [name,n] of [['hit',5],['wall',6],['cast',3]] as const) {
    let last=''
    for(let i=0;i<48;i++) {
      const cue=variants.pick(name,n)
      assert.notEqual(cue,last)
      assert.ok(cue in cues)
      last=cue
    }
  }
  const motion:MotionEventName[]=['jump','attach','release','kick','glide','burst','charge','split',
    'splash','wallrun','vault','evade','trick','land','zip','plant','spring']
  for(const type of motion){
    const before=played.length
    c.motion({type,strength:1})
    assert.ok(played.length>before,type)
  }
  const enemy={kind:'sentry',position:frame.motion.pos} as Enemy
  const combat:CombatEvent[]=[
    {type:'hit',enemy,combo:2,amount:18,heavy:false},{type:'defeat',enemy,xp:16},
    {type:'damage',enemy,amount:6},{type:'shield',enemy},{type:'break',enemy},
    {type:'engage',enemy},{type:'phase',enemy},{type:'finisher',enemy},
    {type:'charge',enemy},{type:'fire',enemy},{type:'perfect'},{type:'counter'},
    {type:'snare'},{type:'swing'},{type:'surge'},
  ]
  for(const e of combat)c.combat(e)
  const streets:StreetEvent['kind'][]=['gasp','cheer','shutter','wave','warn','shout',
    'honk','skid','pass','brake','chatter']
  for(const kind of streets)c.street({kind,x:0,y:0,z:0,vx:2,voice:0.5,energy:0.7})
  const ui:UICue[]=['start','open','close','select','travel','level','objective','victory','defeat','checkpoint']
  for(const event of ui)c.ui(event)
  c.thunder(0,1)
  assert.ok(played.length>=motion.length+combat.length+streets.length+ui.length+1)
})

// A tiny deterministic audio graph records scheduled controls. The companion
// browser test checks real decoding, hardware timing and destination samples.
class Param {
  value=1
  timeConstant=0
  setTargetAtTime(x:number,_t:number,fade:number) {this.value=x;this.timeConstant=fade}
}
class Node {
  gain=new Param()
  frequency=new Param()
  Q=new Param()
  pan=new Param()
  threshold=new Param()
  knee=new Param()
  ratio=new Param()
  attack=new Param()
  release=new Param()
  playbackRate=new Param()
  delayTime={setValueAtTime(_t:number,_when:number){}}
  time=-1
  offset=-1
  stopAt=Infinity
  disconnected=false
  start(t:number,offset:number) {this.time=t;this.offset=offset}
  connect(target:Node) {return target}
  disconnect() {this.disconnected=true}
  stop(t=0) {this.stopAt=t}
}
function graph() {
  const sources:Node[]=[]
  const pans:Node[]=[]
  const ctx={
    destination:new Node(),currentTime:0,sampleRate:44100,
    createGain:()=>new Node(),createBiquadFilter:()=>new Node(),
    createDelay:()=>new Node(),createConvolver:()=>new Node(),createDynamicsCompressor:()=>new Node(),
    createStereoPanner(){const p=new Node();pans.push(p);return p},
    createBufferSource(){const n=new Node();sources.push(n);return n},
    createBuffer:(_:number,n:number,hz:number)=>({duration:n/hz,getChannelData:()=>new Float32Array(n)}),
  }
  const mixer=new Mixer(ctx as unknown as AudioContext,DEFAULT_SOUND)
  mixer.add(cues,{duration:500} as AudioBuffer)
  mixer.update(frame,1,0)
  return {mixer,ctx,sources,pans}
}

test('the reel can change pitch and wrist during the powered half of a web kick',()=>{
  const {mixer,ctx,sources,pans}=graph()
  mixer.loop('spool','effects',.07,.85,3200,.35,.02)
  ctx.currentTime+=1/30
  mixer.loop('spool','effects',.21,1.5,7200,-.35,.02)
  assert.equal(sources.length,1)
  assert.equal(sources[0].playbackRate.value,1.5)
  assert.equal(pans[0].pan.value,-.35)
  for(const p of [sources[0].playbackRate,pans[0].pan]){
    assert.ok(p.timeConstant>0&&1-Math.exp(-.07/p.timeConstant)>.95)
  }
  mixer.dispose()
})

test('canceling a twin shot fades the open jet and silences a scheduled or undecoded second valve',()=>{
  const {mixer,ctx,sources}=graph()
  const motion=new Motion(avenue())
  motion.mode='zip'
  for(const side of [1,-1] as const)motion.anchors.push({
    point:new Vector3(side*.2,12,-46),side,length:47,age:.1,windup:side>0?.1:.123,
    tension:0,flight:.2,buildingId:7,
  })
  const shots=new Cues((name,options)=>mixer.shot(name,options))
  shots.motion({type:'zip',strength:.5},motion)
  assert.equal(sources.length,4)
  const trailing=motion.anchors[1]
  ctx.currentTime=.009
  for(const line of motion.anchors)line.age+=ctx.currentTime
  motion.anchors.length=0
  shots.motion({type:'release',strength:.5},motion)
  assert.equal(sources.length,5,'one return')
  for(const source of sources.slice(0,2))assert.ok(source.stopAt>ctx.currentTime&&source.stopAt<.07)
  for(const source of sources.slice(2,4))assert.ok(source.stopAt<source.time)
  assert.ok(trailing.age<trailing.windup!)
  assert.equal(sources[4].stopAt,Infinity)
  const pending=new AbortController()
  pending.abort()
  assert.ok(mixer.shot('cast0',{signal:pending.signal,key:'late'}))
  assert.equal(sources.length,5)
  mixer.dispose()
})

test('Moving sound crosses the listener with a Doppler fall, while a braking source stops',()=>{
  const {mixer,ctx,sources,pans}=graph()
  const at={x:-8,y:1.34,z:-1}
  const velocity={x:12,y:0,z:0}
  mixer.shot('pass',{at,velocity})
  mixer.shot('skid',{at,velocity,brake:16})
  assert.ok(pans[0].pan.value< -0.8&&sources[0].playbackRate.value>1)
  ctx.currentTime=1.1
  mixer.update(frame,1,0)
  assert.ok(pans[0].pan.value>0.8&&sources[0].playbackRate.value<1)
  assert.ok(pans[1].pan.value< -0.8)
  assert.equal(sources[1].playbackRate.value,1)
  mixer.dispose()
})

test('a wall contact keeps its acoustic arrival time even when the next mix frame is late',()=>{
  const {mixer,ctx,sources}=graph()
  const elapsed=.024
  const at={x:34.3,y:1.34,z:0}
  ctx.currentTime=1+elapsed
  mixer.shot('latch',{at,elapsed})
  assert.ok(Math.abs(sources[0].time-1.1)<1e-6)
  mixer.shot('latch',{at:{...at,x:1},elapsed,key:'near'})
  assert.equal(sources[1].time,ctx.currentTime)
  mixer.dispose()
})

test('successive roof faces share one push while a new touchdown and jump remain audible',()=>{
  const {mixer,ctx,sources}=graph()
  const cues=new Cues((name,opts)=>{mixer.shot(name,opts)})
  for(let i=0;i<7;i++){
    ctx.currentTime=i/60
    cues.motion({type:'wallrun',strength:.3})
    cues.motion({type:'vault',strength:.4})
  }
  assert.equal(sources.length,2)
  ctx.currentTime=.14
  cues.motion({type:'land',strength:.71})
  ctx.currentTime=.204
  cues.motion({type:'jump',strength:.6})
  assert.equal(sources.length,4)
  mixer.dispose()
})

test('Musical downbeats match, repeated events are suppressed and all voices are released',()=>{
  const {mixer,ctx,sources}=graph()
  mixer.loop('horizon','music',0.6)
  mixer.loop('percussion','music',0)
  assert.equal(sources[0].time,sources[1].time)
  assert.equal(sources[1].offset,musicBank.percussion[0]/44100)
  ctx.currentTime=0.19
  mixer.loop('rise','music',0.1)
  const phase=sources[2].time-sources[0].time
  assert.ok(Math.abs(sources[2].offset-musicBank.rise[0]/44100-phase)<1e-6)
  for(let i=0;i<50;i++)mixer.shot('hit0')
  assert.equal(sources.length,4)
  for(let i=0;i<50;i++)mixer.shot('hit1',{key:'separate'+i})
  assert.equal(sources.length,3+36)
  mixer.dispose()
  assert.ok(sources.every(n=>n.disconnected))
})

test('reflections follow street width and vanish above the actual roofline',async()=>{
  const {AcousticField,blocked}=await import('../../src/audio/acoustics')
  const {Vector3}=await import('three')
  const field=new AcousticField()
  const world=avenue(24,45)
  const ear=new Vector3(-9,2,-38)
  const right=new Vector3(1,0,0)
  field.update(world,ear,right,0,26)
  assert.ok(Math.abs(field.left.distance-3)<1e-5)
  assert.ok(Math.abs(field.right.distance-21)<1e-5)
  assert.ok(field.enclosure>.3)
  assert.ok(field.pan<-.5 && field.proximity>.7)
  assert.equal(blocked(world,ear,new Vector3(-12,2,-38)),false,'wall latch')
  assert.equal(blocked(world,ear,new Vector3(-49,2,-38)),true,'behind building')
  assert.equal(blocked(world,ear,new Vector3(9,2,-38)),false,'across road')
  field.update(world,ear,right.negate(),.2,26)
  assert.ok(field.pan>.5)
  ear.y=65
  field.update(world,ear,right,.21,0)
  assert.equal(field.enclosure,0)
  assert.equal(field.proximity,0)
  assert.equal(blocked(world,ear,new Vector3(-49,65,-38)),false)
})

test('a new wall distance crossfades between fixed acoustic delays without pitch sweeps',async()=>{
  const {EarlyReturn}=await import('../../src/audio/acoustics')
  const values:number[]=[]
  class Delay extends Node {
    delayTime={setValueAtTime(x:number){values.push(x)}}
  }
  const ctx={
    createDelay:()=>new Delay(),createGain:()=>new Node(),
    createBiquadFilter:()=>new Node(),createStereoPanner:()=>new Node(),
  }
  const gain=()=>new Node() as unknown as GainNode
  const wall=new EarlyReturn(ctx as unknown as AudioContext,gain(),gain())
  wall.update({strength:.5,pan:-.52,distance:10},0)
  wall.update({strength:.51,pan:-.51,distance:10.02},.13)
  wall.update({strength:.33,pan:-.47,distance:20},.3)
  assert.deepEqual(values,[20/343,40/343])
  wall.dispose()
})

test('wall queries stay bounded and eventually reach every spatial voice',()=>{
  const {mixer,ctx}=graph()
  const world=avenue()
  let queries=0
  const query=world.query
  world.query=(x,z,r)=>{queries++;return query(x,z,r)}
  const spatial={...frame,world}
  for(let i=0;i<20;i++)mixer.shot('pass',{at:{x:i+5,y:1,z:-35},key:'car'+i})
  const totals=[]
  for(let i=0;i<4;i++) {
    ctx.currentTime+=.05
    const before=queries
    mixer.update(spatial,1,0)
    totals.push(queries-before)
  }
  assert.deepEqual(totals,[6,5,5,6]) // 5 sources per update plus two field queries
  mixer.dispose()
})
