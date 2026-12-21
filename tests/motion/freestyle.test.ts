import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import type {MotionInput} from '../../src/motion'
import {openArc} from '../../src/motion/arc'
import {trickChoice} from '../../src/motion/tricks'
import {avenue,block,city,north,still} from './fixtures'

const rest={forward:north,move:still}
const step=1/120
function play(m:Motion,seconds:number,input:Partial<MotionInput>={}){
  for(let i=0;i<Math.round(seconds/step);i++)m.update(step,{...rest,...input})
}

test('Directional tricks use the original keys even after camera steering consumes them',()=>{
  const move=(horizontal:number,vertical:number,n=0)=>trickChoice({...rest,horizontal,vertical},n).label
  assert.equal(move(0,0),'Backflip')
  assert.equal(move(0,-1),'Layout backflip')
  assert.equal(move(0,1),'Frontflip')
  assert.equal(move(0,1,1),'Forward pike')
  assert.equal(move(-1,0),'Left barrel roll')
  assert.equal(move(1,0,1),'Right aerial')
  assert.equal(move(1,1),'Right corkscrew')
  assert.equal(move(-1,-1),'Left twisting backflip')
  assert.equal(move(-.24,.13),'Backflip')
})

test('A trick pressed on the release of R survives the entire launch and a held trick chains',()=>{
  for(const held of [true,false]){
    let count=0
    const m=new Motion(city(),e=>{if(e.type==='trick')count++})
    m.teleport(new Vector3(0,110,0),north,true)
    play(m,1,{boost:true})
    play(m,step,{trick:true,vertical:1})
    play(m,.66,{trick:held,vertical:1})
    assert.equal(m.mode,'trick')
    assert.equal(m.trickName,'Frontflip')
    play(m,.63,{trick:held,vertical:1,horizontal:-1})
    assert.equal(count,1)
    if(held)assert.equal(m.trickName,'Left corkscrew')
    play(m,1.1)
    assert.equal(count,held?2:1)
    assert.notEqual(m.mode,'trick')
  }
})

test('A tap during the end of a flip buffers a second move without cancelling the first',()=>{
  const m=new Motion(city())
  m.teleport(new Vector3(0,110,0),north)
  m.setVelocity(new Vector3(0,7,-33))
  play(m,step,{trick:true})
  play(m,.47)
  play(m,step,{horizontal:1,trick:true})
  assert.equal(m.trickName,'Backflip')
  play(m,.21)
  assert.equal(m.trickName,'Right aerial')
  assert.equal(m.trickChain,2)
  assert.ok(m.vel.z< -30)
  play(m,2.2)
  assert.equal(m.trickChain,0)
})

test('A tumbling arc blocked by a roof cannot detach a lifesaving web or start a late, unasked rotation',()=>{
  const m=new Motion(city([block(12,-12,-45,24,40,24)]))
  m.teleport(new Vector3(0,25,0),north)
  m.setVelocity(new Vector3(0,-15,-30))
  play(m,step,{trick:true})
  assert.equal(m.trickChain,0)
  play(m,.44)
  assert.notEqual(m.mode,'trick')
  m.teleport(new Vector3(0,1,14),north)
  m.setVelocity(new Vector3(0,-23,-1))
  play(m,step,{trick:true})
  assert.equal(m.trickChain,0)
})

test('Air flare redirects kinetic energy without creating lift speed',()=>{
  for(const h of [0,.01,15,51])for(const v of [-.7,-25,-63]){
    const vel=new Vector3(.6*h,v,-.8*h),energy=vel.lengthSq()
    for(let i=0;i<120;i++){
      openArc(vel,north,step,13,41)
      assert.ok(Math.abs(vel.lengthSq()-energy)<1e-7)
      assert.ok(vel.y<=1e-5)
    }
    assert.ok(vel.y>v)
  }
})

test('C and held swing carry a long high dive through a low, continuous recovery',()=>{
  for(const hz of [24,30,60,120]){
    const m=new Motion(avenue(42,300,20))
    m.teleport(new Vector3(0,176,0),north)
    m.setVelocity(new Vector3(0,0,-25))
    let min=176,up=0,longest=0,fall=0,climbed=0,load=0
    for(let i=0;i<hz*11;i++){
      const v=m.vel.clone()
      m.update(1/hz,{...rest,dive:true,swing:true,move:north})
      min=Math.min(min,m.pos.y)
      climbed=Math.max(climbed,m.pos.y-min)
      if(m.anchors[0]?.tension>.17)load+=1/hz
      longest=Math.max(longest,m.anchors[0]?.age??0)
      up=Math.max(up,m.vel.y)
      fall=Math.min(fall,m.vel.y)
      assert.ok(!m.grounded)
      assert.ok(v.distanceTo(m.vel)*hz<150)
    }
    assert.ok(min>4&&min<21&&fall< -45)
    assert.ok(up>30&&longest>2.9&&climbed>90&&load>2)
  }
})

test('A held payout stays on one web through the trough and into the climb without reversing the winch',()=>{
  const m=new Motion(avenue(42,300,20))
  m.teleport(new Vector3(0,176,0),north)
  m.setVelocity(new Vector3(0,0,-25))
  play(m,3,{move:north,dive:true})
  const back=north.clone().negate()
  const hold={move:back,vertical:-1,swing:true}
  play(m,step,hold)
  const web=m.anchors[0]
  assert.ok(web)
  let trough=m.pos.y,climb=0,stopped=0
  for(let i=0;i<10/step;i++){
    play(m,step,hold)
    if(m.anchors[0]!==web)break
    assert.ok(m.feeding&&m.reelSpeed<=0)
    if(m.vel.y>4&&m.reelSpeed>-.25)stopped+=step
    trough=Math.min(trough,m.pos.y)
    climb=Math.max(climb,m.pos.y-trough)
    assert.ok(!m.grounded)
  }
  assert.ok(web.age>5&&web.age<8.3)
  assert.ok(trough>3&&trough<19&&climb>60)
  assert.ok(stopped>1,'the spool should stop at the safe radius')
})

test('Manual swing never auto-catches a held dive',()=>{
  for(const swing of [true,false]){
    const m=new Motion(avenue(50,200))
    m.teleport(new Vector3(0,85,0),north)
    m.manualSwing=swing
    m.setVelocity(new Vector3(0,-40,-12))
    play(m,1.32,{move:north,dive:true,swing})
    assert.equal(m.mode,'dive')
    assert.equal(m.lowCatch,false)
    assert.equal(m.anchors.length,0)
  }
})
