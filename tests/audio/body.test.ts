import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { BodyAudio, airExposure } from '../../src/audio/body'
import { Cues, type Cue, type Play } from '../../src/audio/cues'
import type { Shot } from '../../src/audio/mixer'
import { Motion, type MotionInput, type MotionWorld } from '../../src/motion'
import { ROLL_TIME } from '../../src/motion/airRoll'
import { avenue, block, city, north, still } from '../motion/fixtures'

const face={...block(728,-32,-34,64,24,120),material:'glass' as const}
const glass=city([face])
const rates=[24,30,60,120,144]

function rig(world:MotionWorld,rate:number,velocity:Vector3,y=30){
  const camera=new PerspectiveCamera()
  const shots:{name:Cue;options:Shot;phase:number;chain:number;grounded:boolean;offset?:number}[]=[]
  const play:Play=(name,options={})=>{
    const k=motion.wallKick
    shots.push({name,options,phase:motion.phase,chain:motion.trickChain,grounded:motion.grounded,offset:k&&k.age-k.load})
  }
  const cues=new Cues(play),body=new BodyAudio(play)
  const motion=new Motion(world,e=>cues.motion(e,motion,camera,world))
  motion.teleport(new Vector3(0,y,0),north)
  motion.setVelocity(velocity)
  const frame={motion,camera,ground:0,water:false,world}
  const hits=(key:string)=>shots.filter(s=>s.options.key===key)
  body.update(frame,.55,true)
  const tick=(input:Partial<MotionInput>={})=>{
    motion.update(1/rate,{move:still,forward:north,...input})
    body.update(frame,.55,false)
  }
  return {camera,frame,motion,shots,hits,tick}
}

test('an air dodge gathers and opens the suit once, following the bank through either camera view',()=>{
  for(const hz of rates)for(const view of [-1,1])for(const side of [-1,1]){
    const move=new Vector3(side,0,0)
    const {camera,shots,tick}=rig(city(),hz,new Vector3(0,side<0?-56:0,-33),84)
    if(view<0)camera.rotateY(Math.PI)
    for(let i=0;i<hz*.72;i++)tick({move,evade:true})
    assert.deepEqual(shots.map(s=>s.name),['fold','sleeve'])
    for(const {options} of shots){
      assert.ok(options.pan!*side*view>0&&options.sweep!.pan*side*view<0)
    }
    const open=shots[1].phase
    assert.ok(open>=.634&&open<.634+1/(hz*ROLL_TIME)+.001)
  }
})

test('a bank interrupted by the ground hands off to the landing before any shoe contact',()=>{
  for(const hz of rates){
    const {shots,hits,tick}=rig(city(),hz,new Vector3(0,-56,-33),8)
    for(let i=0;i<hz*.93;i++)tick({evade:true})
    assert.deepEqual(shots.map(s=>s.options.key??s.name),['bankIn','land','shoulder','foot'])
    assert.ok(hits('foot')[0].grounded)
    const ground=rig(city(),hz,still,0)
    ground.tick({evade:true})
    assert.deepEqual(ground.shots.map(s=>s.name),['evade'])
  }
})

test('the chosen wall-safe side drives cloth and a loaded swing releases before the bank starts',()=>{
  const wall=block(400,-33,-60,32,90,150)
  const auto=rig(city([wall]),60,new Vector3(0,1,-39),84)
  auto.tick({evade:true})
  assert.equal(auto.motion.evadeSide,1)
  assert.ok(auto.hits('bankIn')[0].options.pan!>0)
  const {shots,tick}=rig(avenue(48,285),60,new Vector3(0,-21,-32),84)
  for(let i=0;i<36;i++)tick({move:north,swing:true})
  tick({evade:true})
  const recoil=shots.findIndex(s=>s.name.startsWith('retract'))
  assert.ok(recoil>=0&&recoil<shots.findIndex(s=>s.options.key==='bankIn'))
})

test('Space draws the sleeve in before the snap and sweeps the opposite foot after release',()=>{
  for(const hz of rates)for(const view of [-1,1]){
    const {camera,motion,shots,hits,tick}=rig(avenue(42,215,32),hz,new Vector3(0,-9,-28),74)
    if(view<0)camera.rotateY(Math.PI)
    for(let i=0;i<hz*1.5;i++)tick({swing:true})
    const side=motion.anchors[0].side*view
    for(let i=0;i<hz*.29;i++)tick({swing:true,jump:true})
    for(const key of ['webDraw','webDrive','webSweep'])assert.equal(hits(key).length,1)
    const draw=hits('webDraw')[0],drive=hits('webDrive')[0],sweep=hits('webSweep')[0]
    const snap=shots.findIndex(s=>s.name.startsWith('retract'))
    assert.ok(snap>shots.indexOf(draw)&&snap<shots.indexOf(drive))
    assert.ok(draw.options.pan!*side>0&&drive.options.sweep!.pan*side>0&&sweep.options.pan!*side<0)
    assert.equal(hits('kickToe').length,0)
  }
})

test('a timed kick carries the boot through the air sooner than an ordinary web kick',()=>{
  for(const hz of rates){
    const kick=(age:number)=>{
      const {motion,tick,hits}=rig(avenue(42,215,32),hz,new Vector3(0,-9,-28),74)
      for(let i=0;i<hz*(age+.28);i++)tick({swing:true,jump:i/hz>=age})
      assert.equal(hits('webSweep').length,1)
      assert.equal(hits('webDrive').length,1)
      return {result:motion.kickResult,boot:hits('webSweep')[0].options,arm:hits('webDrive')[0].options}
    }
    const early=kick(.4),timed=kick(1.5)
    assert.equal(early.result,'web')
    assert.equal(timed.result,'timed')
    assert.ok(timed.boot.delay!<early.boot.delay!)
    assert.ok(timed.boot.gain!>early.boot.gain!&&timed.arm.gain!>early.arm.gain!)
  }
})

test('a wall corkscrew bears weight on one shoe, then passes the ear once during rotation',()=>{
  for(const hz of rates)for(const spin of [-1,1]){
    const {motion,shots,hits,tick}=rig(glass,hz,new Vector3(0,4,-20),4)
    for(let i=0;i<1.95*hz;i++)tick({move:north,vertical:1,horizontal:spin,trick:i===Math.round(.69*hz)})
    assert.equal(motion.trickForm,'twist')
    assert.equal(hits('kickToe').length,1)
    const toe=hits('kickToe')[0]
    assert.ok(toe.offset!>=0&&toe.offset!<1/120+.00001)
    assert.ok(Math.abs(toe.options.at!.z+10)<.002)
    assert.ok(Math.abs(toe.options.at!.x+.21*spin)<.002)
    assert.equal(toe.options.hz,14900)
    assert.equal(hits('kickDrive').length,1)
    assert.equal(shots.filter(s=>s.name==='flip').length,1,'no second pass at trick credit')
    const pass=hits('rotation')[0]
    assert.ok(pass.phase>=.314&&pass.phase<.314+1/(.824*hz)+.001)
    assert.ok(pass.options.pan!*spin<0&&pass.options.sweep!.pan*spin>0)
  }
})

test('a predicted wall step cannot fire on a disappearing support',()=>{
  let solid=true
  const world={...glass,query:(x:number,z:number,r:number)=>solid?glass.query(x,z,r):[]}
  const {motion,tick,hits}=rig(world,120,new Vector3(0,-.2,-30))
  for(let i=0;i<142;i++){
    tick({trick:i===24})
    if(motion.wallKick)solid=false
  }
  assert.equal(solid,false)
  for(const key of ['kickToe','kickDrive','rotation'])assert.equal(hits(key).length,0)
})

test('held tricks retain one air pass per revolution and track the listener when reversed',()=>{
  for(const hz of rates)for(const cameraSide of [-1,1]){
    const {camera,tick,hits}=rig(city(),hz,new Vector3(0,8,-25))
    if(cameraSide<0)camera.rotateY(Math.PI)
    for(let i=0;i<1.8*hz;i++)tick({horizontal:1,trick:i<.85*hz})
    const moves=hits('rotation')
    assert.deepEqual(moves.map(s=>s.chain),[1,2])
    assert.deepEqual(hits('gather').map(s=>s.name),['fold','sleeve'])
    for(const {phase,options} of moves){
      assert.ok(phase>.3&&phase<.39)
      assert.ok(options.pan!*cameraSide<0&&options.sweep!.pan*cameraSide>0)
    }
  }
})

test('a passive catch and a rolling landing each sound at physical contact',()=>{
  for(const hz of rates){
    const {tick,hits,motion}=rig(glass,hz,new Vector3(0,-.3,-19))
    for(let i=0;i<hz;i++)tick()
    assert.ok(motion.braced)
    assert.equal(hits('palmStop').length,1)
    assert.ok(Math.abs(hits('palmStop')[0].options.at!.z+10)<.001)
    const roll=rig(city(),hz,new Vector3(0,-20,-13),5.6)
    for(let i=0;i<hz*1.12;i++)roll.tick()
    assert.equal(roll.hits('shoulder').length,1)
    assert.equal(roll.hits('foot').length,1)
    assert.ok(roll.hits('shoulder')[0].phase<roll.hits('foot')[0].phase)
  }
})

test('wind follows tuck, extension and inversion and is neutral in free fall',()=>{
  const {motion,frame}=rig(city(),60,new Vector3(0,-10,-13))
  motion.mode='trick'
  motion.phase=.5
  motion.trickForm='tuck'
  const tuck=airExposure(frame)
  motion.trickForm='layout'
  assert.ok(tuck<airExposure(frame)&&tuck>.5)
  motion.mode='swing'
  assert.ok(airExposure({...frame,pose:{stride:0,curl:1}})<airExposure(frame))
  motion.mode='fall'
  assert.equal(airExposure(frame),1)
})
