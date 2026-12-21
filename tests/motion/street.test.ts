import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {streetGap} from '../../src/motion/street'
import type {StreetObstacle} from '../../src/motion/types'
import {block,city,north,still} from './fixtures'

const run={move:north,forward:north},rest={move:still,forward:north}
const rates=[24,30,60,120,144]
const bench:StreetObstacle={id:33,base:0,height:.915,x:0,z:-7,kind:'fixture',dx:1,dz:0,halfWidth:.315,halfLength:.93,speed:0}
const car:StreetObstacle={...bench,id:60,height:1.45,kind:'vehicle',halfLength:2.35,halfWidth:.93}
function road(o:StreetObstacle,origin=new Vector3()){
  const w=city()
  w.obstacles=()=>[o]
  const m=new Motion(w)
  m.teleport(origin,north)
  return m
}
const close=(a:number,b:number,eps=1e-4)=>assert.ok(Math.abs(a-b)<eps,`${a} expected ${b}`)
test('Parked cars stop head-on approaches without swallowing the player or enabling wall-run',()=>{
  for(const fps of rates) {
    const n=new Vector3(),m=road(car)
    for(let k=0;k<fps*2;k++) {
      m.update(1/fps,run)
      assert.ok(m.grounded)
      assert.notEqual(m.mode,'wallrun')
      assert.ok(streetGap(car,m.pos.x,m.pos.z,n)>=.4489)
    }
    close(streetGap(car,m.pos.x,m.pos.z,n),.45,.004)
    assert.ok(m.vel.length()<.1)
    m.update(1/fps,{...run,jump:true})
    assert.ok(m.vel.y>10&&m.mode==='jump')
    for(let k=0;k<fps*.80;k++)m.update(1/fps,run)
    assert.ok(m.pos.y>car.height&&m.pos.z<car.z)
  }
})
test('Trunks and poles lead a running sidestep without losing forward speed',()=>{
  for(const kind of ['tree','post'] as const)for(const fps of rates){
    const size=kind==='tree'?.39:.16
    const o={...bench,kind,halfLength:size,halfWidth:size,height:6}
    const m=road(o),n=new Vector3()
    let gap=5,lean=0,min=12
    for(let k=0;k<fps*2;k++){
      m.update(1/fps,run)
      lean=Math.max(lean,Math.abs(m.sidestep))
      gap=Math.min(gap,streetGap(o,m.pos.x,m.pos.z,n))
      if(k>fps*.32)min=Math.min(min,-m.vel.z)
    }
    assert.ok(lean>.16&&lean<.8&&gap>.54&&gap<.68&&min>9.1)
    assert.ok(m.pos.z< -19&&Math.abs(m.sidestep)<.002)
  }
})
test('A running vault maintains a fixed palm contact and returns directly into stride on either side',()=>{
  for(const side of [-1,1])for(const fps of rates) {
    const o={...bench,x:side*.16}
    const m=road(o)
    let anchor:Vector3|undefined,frames=0,highest=0
    for(let k=0;k<fps*2;k++){
      m.update(1/fps,run)
      assert.ok(m.mode==='run'||m.mode==='vault')
      highest=Math.max(highest,m.pos.y)
      if(!m.hurdle)continue
      const h=m.hurdle
      assert.equal(h.side,side)
      assert.equal(h.id,bench.id)
      anchor??=h.palm.clone()
      close(h.palm.distanceTo(anchor),0)
      assert.ok(streetGap(o,h.palm.x,h.palm.z,new Vector3())<=-.04)
      close(h.palm.y,bench.height)
      close(-m.vel.z,10.5)
      frames++
    }
    assert.ok(frames/fps>.56&&frames/fps<.71)
    close(highest,bench.height,.011)
    assert.ok(m.grounded&&m.pos.z< -19.6)
  }
})
test('Jumping from the supported glove adds lift and forward momentum',()=>{
  for(const fps of rates){
    const m=road(bench)
    for(let k=0;k<fps;k++){
      m.update(1/fps,run)
      if(m.hurdle&&m.hurdle.age>=m.hurdle.contact-.034)break
    }
    assert.ok(m.hurdle)
    m.update(1/fps,{...run,jump:true})
    assert.ok(!m.hurdle&&m.mode==='jump')
    assert.ok(m.vel.y>14&&m.vel.z< -12)
  }
})
test('Slow steps, tall counters and an obstructed landing do not start a pass',()=>{
  for(const slow of [0,1,2,3]){
    const w=city(slow===2?[block(88,-4,-10,8,2,40)]:[])
    w.obstacles=()=>slow===3?[bench,{...car,z:-9}]:slow===1?[{...bench,height:2.535}]:[bench]
    const m=new Motion(w)
    m.teleport(new Vector3(),north)
    for(let k=0;k<360;k++){
      m.update(1/60,{...run,walk:slow===0})
      assert.ok(!m.hurdle)
      assert.ok(m.pos.z>bench.z+bench.halfWidth+.41)
    }
  }
})
test('Dropping onto a moving roof transfers its motion and leaves a clean edge departure',()=>{
  const o={...car,speed:5}
  const m=road(o,new Vector3(0,2,o.z))
  m.setVelocity(new Vector3(0,-7,0))
  for(let k=0;k<120;k++){
    o.x+=o.speed/120
    m.update(1/120,rest)
    if(k<14)continue
    assert.ok(m.grounded)
    close(m.pos.y,car.height)
    assert.ok(Math.abs(o.x-m.pos.x)<.68)
  }
  const x=m.pos.x
  for(let k=0;k<60;k++){
    o.x+=o.speed/120
    m.update(1/120,run)
  }
  assert.ok(!m.grounded&&m.pos.y<car.height-.3&&m.pos.x-x<2)
})
test('A late obstacle beside a wall never relocates the character to the roof',()=>{
  const w=city([block(10,-8,-5,8,10,65)])
  const o={...car,x:1,z:0,dx:0,dz:-1}
  const m=new Motion(w)
  m.teleport(new Vector3(.51,0,0),north)
  w.obstacles=()=>[o]
  for(let k=0;k<25;k++){
    m.update(1/60,rest)
    assert.ok(m.pos.y<.04&&m.pos.x>=.3999)
  }
})

test('The glove targets the top rail of a bench, including an oblique approach',()=>{
  for(const angle of [-.62,0,.62,2.63,Math.PI]){
    const o={...bench,dx:Math.cos(angle),dz:Math.sin(angle),handhold:{along:0,across:-.235,length:.825}}
    const m=road(o)
    let contact=false
    for(let i=0;i<115;i++){
      m.update(1/60,run)
      const h=m.hurdle
      if(!h)continue
      const x=h.palm.x-o.x,z=h.palm.z-o.z
      close(z*o.dx-x*o.dz,-.235)
      close(h.palm.y,o.height)
      assert.ok(Math.abs(x*o.dx+z*o.dz)<=.8251)
      contact=true
    }
    assert.ok(contact)
  }
})
test('A car near the far side of the landing arc blocks a vault before takeoff',()=>{
  const w=city(),trailer={...car,z:-10.7}
  w.obstacles=(x,z,r)=>[bench,trailer].filter(o=>streetGap(o,x,z,new Vector3())<=r)
  const m=new Motion(w)
  m.teleport(new Vector3(),north)
  for(let k=0;k<150;k++){
    m.update(1/60,run)
    assert.ok(!m.hurdle&&m.grounded)
  }
})
