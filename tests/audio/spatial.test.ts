import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { AcousticField, obstruction, soundSpeed, travelTime } from '../../src/audio/acoustics'
import { TrafficPair, Emitters } from '../../src/audio/emitters'
import { Mixer, type Shot } from '../../src/audio/mixer'
import { SceneAudio } from '../../src/audio/scene'
import { Site } from '../../src/audio/site'
import { texture,textureNames } from '../../src/audio/textures'
import { DEFAULT_SOUND, type RoadSource, type SoundFrame } from '../../src/audio/types'
import type { GeoTile } from '../../src/geo/types'
import { Motion } from '../../src/motion'
import { BranchMotion } from '../../src/street/branch'
import { arborGeometry } from '../../src/street/arbor'
import { avenue, block, city, north } from '../motion/fixtures'

const p=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const close=(a:number,b:number,e=1e-6)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b)

test('acoustic travel intercepts a moving ear after the cast flight',()=>{
  const source=p(80)
  close(travelTime(p(),source,p()),80/soundSpeed)
  close(travelTime(p(),source,p(30),.2),74/(soundSpeed+30))
  close(travelTime(p(),source,p(-30),.2),86/(soundSpeed-30))
  const velocity=p(16,15,-65)
  const t=travelTime(p(),source,velocity,.09)
  close(velocity.multiplyScalar(.09+t).distanceTo(source),t*soundSpeed)
  assert.equal(travelTime(p(),p(),p()),0)
  assert.ok(travelTime(p(),p(50000),p(60))<=.75)
})

test('reflection paths touch finite facades, respect holes and keep material contrast',()=>{
  const field=new AcousticField()
  const ear=p(0,1.5,0),right=p(1)
  const wall={...block(2,-20,-9,10,18,20),material:'glass' as const}
  const glass=city([wall])
  field.update(glass,ear,right,0,0)
  const hit=field.image(ear,p(0,1.5,-6),right)
  assert.ok(hit)
  close(hit.delay,(Math.hypot(20,6)-6)/soundSpeed)
  assert.ok(hit.pan<-.8)
  assert.equal(field.image(ear,p(0,1.5,-24),right),null,'no reflection beyond corner')
  const path=obstruction(glass,ear,p(-24,1.5))
  assert.ok(path)
  const board={...wall,material:'wood' as const}
  const wood=city([board])
  field.update(wood,ear,right,.2,0)
  const dull=field.image(ear,p(0,1.5,-6),right)
  assert.ok(dull&&dull.gain<hit.gain&&dull.cutoff<hit.cutoff)
  const leak=obstruction(wood,ear,p(-24,1.5))
  assert.ok(leak&&leak[3]<path[3])
  const deck=block(3,-8,-8,16,16,8,7)
  deck.points.push(-2,-2,-2,2,2,2,2,-2)
  deck.holes=[4]
  const overpass=city([deck])
  field.update(overpass,ear,right,.4,0)
  assert.equal(field.ceiling.strength,0,'skylight')
  field.update(overpass,p(4,1.5),right,.6,0)
  assert.ok(field.ceiling.strength>.5)
  close(field.ceiling.distance,5.5)
  field.update(overpass,p(4,10),right,.8,0)
  assert.equal(field.ceiling.strength,0)
})

function fixture():SoundFrame {
  const world=avenue(28,56)
  const motion=new Motion(world)
  motion.teleport(p(),north)
  return {camera:new PerspectiveCamera(),motion,ground:0,water:false,world}
}

test('sampled parks, road surfaces and river banks follow local geography',()=>{
  const site=new Site()
  const frame=fixture()
  const tile:GeoTile={
    tx:0,tz:0,lod:'detail',size:512,buildings:[],trees:[7,5],
    roads:[{id:1,width:6,lanes:2,oneWay:false,kind:'primary',bridge:false,tunnel:false,points:[4,0,4,180]}],
    areas:[{kind:'park',points:[0,0,60,0,60,60,0,60]},
      {kind:'water',holes:[4],points:[60,0,155,0,155,60,60,60,81,10,81,41,131,41,131,10]}],
  }
  frame.tile=tile
  const sample=(x:number,z:number,t:number)=>{
    frame.motion.pos.set(x,.1,z)
    site.update(frame,t)
  }
  sample(4,12,0)
  assert.ok(site.road>.8&&site.green>.7&&site.remote&&site.tree)
  close(site.roadAt.x,4)
  assert.equal(site.loose,0,'paved road in park')
  sample(52,15,.25)
  assert.ok(site.loose>.5&&site.water>.6&&site.water<1)
  close(site.waterAt.x,60)
  sample(70,15,.5)
  assert.equal(site.water,1)
  sample(111,21,.8)
  assert.ok(site.water<.8&&site.water>.1,'island remains dry')
  frame.tile=undefined
  sample(111,21,.81)
  assert.equal(site.green+site.water+site.road+site.loose,0,'tile unloaded')
})

const car=(id:number,x:number)=>({id,x,y:0,z:0,parked:false,kind:0,yaw:0,speed:13} satisfies RoadSource)
test('vehicle choice ignores parked traffic and resists near-tie churn',()=>{
  const cars=[car(1,8),car(2,12),car(3,16),{...car(4,1),parked:true}]
  const keep=new TrafficPair()
  keep.select(cars,p())
  assert.deepEqual([keep.first?.id,keep.second?.id],[1,2])
  cars[2].x=11.4
  keep.select(cars,p())
  assert.deepEqual([keep.first?.id,keep.second?.id],[1,2])
  cars[2].x=4
  keep.select(cars,p())
  assert.deepEqual([keep.first?.id,keep.second?.id],[3,1])
  keep.select(cars,p(0,98))
  assert.ok(!keep.first&&!keep.second)
})

test('every generated layer is reproducible, finite and bounded at its loop splice',()=>{
  for(const name of textureNames){
    const {data:x}=texture(name)
    assert.deepEqual(texture(name).data,x,name)
    let mean=0,sum=0,peak=0,diff=0
    for(let i=0;i<x.length;i++){
      mean+=x[i]
      sum+=x[i]**2
      peak=Math.max(peak,Math.abs(x[i]))
      if(i)diff=Math.max(diff,Math.abs(x[i]-x[i-1]))
    }
    assert.ok(Math.abs(mean/x.length)<.001,name)
    assert.ok(peak<.9&&peak>.05&&Math.sqrt(sum/x.length)>.015,name)
    assert.ok(Math.abs(x[0]-x[x.length-1])<=diff,name)
  }
})

class Param {
  value=1
  setTargetAtTime(x:number){this.value=x}
  setValueAtTime(x:number){this.value=x}
}
class Node {
  gain=new Param()
  Q=new Param()
  frequency=new Param()
  attack=new Param()
  threshold=new Param()
  knee=new Param()
  ratio=new Param()
  release=new Param()
  playbackRate=new Param()
  pan=new Param()
  delayTime=new Param()
  stopped=false
  time=0
  start(t:number){this.time=t}
  stop(){this.stopped=true}
  disconnect(){}
  connect(n:Node){return n}
}
class Panner extends Node {
  panningModel=''
  rolloffFactor=1
  positionX=new Param()
  positionY=new Param()
  positionZ=new Param()
}
function graph(unsupported=false) {
  const panners:Panner[]=[],fallback:Node[]=[],sources:Node[]=[]
  const create=()=>new Node()
  const ctx={
    currentTime:0,sampleRate:44100,destination:create(),
    createGain:create,createBiquadFilter:create,createDelay:create,
    createDynamicsCompressor:create,createConvolver:create,
    createStereoPanner(){const p=create();fallback.push(p);return p},
    createPanner(){
      if(unsupported)throw Error('No spatial support')
      const p=new Panner()
      panners.push(p)
      return p
    },
    createBufferSource(){const p=create();sources.push(p);return p},
    createBuffer:(_:number,n:number)=>({getChannelData:()=>new Float32Array(n)}),
  }
  const mixer=new Mixer(ctx as unknown as AudioContext,DEFAULT_SOUND)
  mixer.add({cue:[0,4410]},{duration:.12} as AudioBuffer)
  const frame=fixture()
  frame.world=undefined
  mixer.update(frame,0,0)
  return {mixer,frame,panners,fallback,sources,ctx}
}

test('binaural axes move with the camera, mode switches stay live and budgets hold',()=>{
  const {mixer,panners,sources,frame,ctx,fallback}=graph()
  mixer.shot('cue',{at:p(0,11.34,-10),delay:.24})
  close(sources[0].time,.24+Math.sqrt(200)/343)
  const pan=panners[0]
  assert.equal(pan.panningModel,'HRTF')
  assert.equal(pan.rolloffFactor,0)
  close(pan.positionY.value,Math.SQRT1_2)
  close(pan.positionZ.value,-Math.SQRT1_2)
  frame.camera.rotateY(Math.PI/2)
  ctx.currentTime=.3
  mixer.update(frame,0,0)
  close(pan.positionX.value,Math.SQRT1_2)
  close(pan.positionZ.value,0)
  mixer.settings({...DEFAULT_SOUND,headphones:false})
  assert.equal(pan.panningModel,'equalpower')
  mixer.settings(DEFAULT_SOUND)
  assert.equal(pan.panningModel,'HRTF')
  for(let i=0;i<18;i++)mixer.shot('cue',{at:p(9),key:'simultaneous'+i})
  assert.equal(panners.length,12)
  assert.equal(fallback.length,7)
  mixer.dispose()
  const unsupported=graph(true)
  unsupported.mixer.shot('cue',{at:p(-9,1.34)})
  assert.ok(unsupported.fallback[0].pan.value<-.9)
  unsupported.mixer.dispose()
})

test('loop IDs stay stable, follow traffic and stop after unloading',()=>{
  const {mixer,ctx,sources,frame,panners}=graph()
  const contacts=new Emitters(mixer),site=new Site()
  const c={...car(1,4),z:-9,yaw:Math.PI}
  frame.cars=[c]
  frame.incident={x:-5,y:0,z:1,remaining:19}
  const tick=(t:number)=>{
    ctx.currentTime=t
    contacts.update(frame,site,1)
    mixer.update(frame,1,0)
  }
  tick(.01)
  assert.equal(sources.length,3,'engine, rolling tires, and steam')
  const rate=sources[0].playbackRate.value
  assert.ok(panners[0].positionZ.value<-.7&&panners[2].positionX.value<-.7)
  c.z=9
  tick(.19)
  assert.equal(sources.length,3)
  assert.ok(sources[0].playbackRate.value<rate&&panners[0].positionZ.value>.7)
  frame.cars=[]
  frame.incident=null
  tick(.22)
  assert.ok(sources.every(n=>!n.stopped))
  tick(.5)
  assert.ok(sources.every(n=>n.stopped))
  mixer.dispose()
})

test('a swept crown pass produces a spatial wake, leaf contact and dry ticks in order',()=>{
  const branches=new BranchMotion()
  for(const i of [0,4])arborGeometry(i,false,branches.profiles[i]).dispose()
  const sweep=(hz:number,x:number,y=5,profile=0,wet=0,speed=42)=>{
    const {frame,ctx,mixer,sources,panners}=graph()
    const scene=new SceneAudio(mixer,()=>{})
    const tree={x:0,y:0,z:0,size:1,turn:0,hue:.3,value:.75,distance:0,profile}
    frame.brush=branches.brush
    frame.motion.mode='fall'
    frame.motion.vel.set(0,0,-speed)
    frame.wet=wet
    const shots:{name:string;options:Shot;time:number}[]=[]
    const contact=mixer.contact.bind(mixer)
    mixer.contact=(name,options)=>{
      const at=options.at!
      const b=branches.brush
      assert.deepEqual(at,{x:b.x,y:b.y,z:b.z})
      assert.equal(options.elapsed,b.elapsed)
      assert.ok(name==='leafGust'||b.depth>0)
      contact(name,options)
      const ear=frame.motion.pos.clone()
      ear.y+=1.34
      close(panners[shots.length].positionX.value,(at.x-x)/Math.max(.15,ear.distanceTo(at)))
      shots.push({name,options,time:ctx.currentTime-b.elapsed})
    }
    branches.update(0,undefined,[])
    for(let i=0;i<=Math.ceil(28*hz/speed);i++){
      ctx.currentTime=i/hz
      frame.motion.pos.set(x,y,14-speed*ctx.currentTime)
      branches.update(1/hz,frame.motion.pos,[tree])
      scene.update(1/hz,frame)
    }
    assert.equal(sources.length,shots.length)
    mixer.dispose()
    return shots
  }
  const names=(shots:ReturnType<typeof sweep>)=>shots.map(s=>s.name)
  for(const hz of [30,60,120]){
    const dry=sweep(hz,1.5)
    assert.deepEqual(names(dry),['leafGust','leaves','twig'])
    assert.ok(Math.abs(dry[1].time-.23)<1/hz+.01)
    assert.ok(dry[0].options.gain!<dry[1].options.gain!)
    assert.ok(dry[2].options.gain!<dry[1].options.gain!)
    assert.deepEqual(names(sweep(hz,4.75)),['leafGust'],'near miss')
  }
  const dry=sweep(60,1.5,5,4),wet=sweep(60,1.5,5,4,1)
  assert.deepEqual(names(dry),['leafGust','leaves','twig'],'woodland conifer')
  assert.deepEqual(names(wet),['leafGust','leaves'])
  assert.ok(wet[1].options.hz!<dry[1].options.hz!&&wet[1].options.gain!<dry[1].options.gain!)
  assert.ok(sweep(60,1.5,5,4,0,17)[1].options.gain!<dry[1].options.gain!)
  assert.deepEqual(sweep(60,1.5,28),[],'overflight')
  assert.deepEqual(sweep(60,9),[],'clear of crown')
  branches.dispose()
})

test('park ambience, paused motion and travel cannot manufacture a brush',()=>{
  const {frame,ctx,mixer,sources}=graph()
  const scene=new SceneAudio(mixer,()=>{})
  const motion=frame.motion as Motion
  frame.tile={tx:0,tz:0,lod:'detail',size:512,buildings:[],trees:[1,1],roads:[],
    areas:[{kind:'park',points:[-30,-30,30,-30,30,30,-30,30]}]}
  const tick=(dt=.05)=>{ctx.currentTime+=dt;scene.update(dt,frame)}
  motion.vel.set(0,0,-37)
  tick()
  const brush={id:1,strength:1,x:-1,y:1.6,z:-1,depth:.5,elapsed:.01}
  frame.brush=brush
  frame.paused=true
  tick()
  frame.paused=false
  motion.teleport(p(4),north)
  motion.vel.set(0,0,-37)
  tick()
  tick(0)
  motion.vel.set(0,0,0)
  tick()
  assert.equal(sources.length,0)
  motion.vel.set(0,0,-37)
  tick()
  assert.equal(sources.length,3)
  for(let i=0;i<10;i++){brush.id=1+i%2;tick()}
  assert.equal(sources.length,6,'overlapping crowns retain their own contacts')
  brush.strength=0
  tick(.2);tick(.2)
  brush.strength=1
  tick()
  assert.equal(sources.length,9,'a fresh pass can disturb the same crown')
  mixer.dispose()
})

test('a loaded line changes pitch with tension and length, then gives way to two wing sources',()=>{
  const {mixer,frame,panners,ctx,sources}=graph()
  const contacts=new Emitters(mixer),site=new Site()
  const line={point:p(-10,30,-42),side:-1 as const,length:49,tension:.21,age:.01,flight:.1,buildingId:20}
  const motion=frame.motion
  motion.mode='swing'
  motion.vel.set(0,0,-40)
  ;(motion.anchors as typeof line[]).push(line)
  const tick=(t:number)=>{
    ctx.currentTime=t
    contacts.update(frame,site,1)
    mixer.update(frame,1,0)
  }
  tick(.01)
  assert.equal(sources.length,0,'no load before the wall catches the strand')
  line.age=.24
  tick(.24)
  assert.equal(sources.length,1)
  const rate=sources[0].playbackRate.value
  assert.ok(panners[0].positionX.value<0&&panners[0].positionY.value>.4)
  line.tension=.75
  line.length=39
  tick(.32)
  assert.ok(sources[0].playbackRate.value>rate*1.4)
  ;(motion.anchors as typeof line[]).length=0
  motion.mode='glide'
  motion.roll=.35
  tick(.6)
  assert.ok(sources[0].stopped)
  assert.equal(sources.length,3)
  assert.ok(panners[1].positionX.value<-.5&&panners[2].positionX.value>.5)
  assert.ok(sources[1].playbackRate.value<sources[2].playbackRate.value)
  mixer.dispose()
})
