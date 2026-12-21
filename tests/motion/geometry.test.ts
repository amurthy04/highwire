import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { Motion, raycast, surfaceHeight } from '../../src/motion'
import { roofAt, touches } from '../../src/motion/geometry'
import { block, city, north } from './fixtures'

const p=(x:number,y:number,z:number)=>new Vector3(x,y,z)
const near=(a:number,b:number,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} must be within ${e} of ${b}`)

test('Camera radius and combat rays hit the closest footprint despite ordering',()=>{
  const w=city([block(2,-5,-35,10,5,25),block(1,-5,-20,10,10,40)])
  const first=raycast(w,p(0,12,0),p(0,12,-44))
  assert.ok(first)
  assert.equal(first.building.id,1)
  near(first.distance,10)
  near(first.normal.z,1)
  near(first.point.z,-10)
  near(raycast(w,p(0,12,0),p(0,12,-44),0.24)!.distance,9.76)
  assert.equal(raycast(w,p(0,46,0),p(0,46,-50)),null)
  assert.equal(raycast(w,p(0,3,2),p(0,3,2)),null)
})

test('Radius sweep catches the rounded corner and clears a near miss',()=>{
  const w=city([block(1,0,0,10,10,10)])
  const hit=raycast(w,p(-4,5,-0.3),p(12,5,-0.3),0.5)
  assert.ok(hit)
  near(hit.point.x,-0.4)
  near(hit.normal.x,-0.8)
  near(hit.normal.z,-0.6)
  assert.equal(raycast(w,p(-4,5,-0.51),p(12,5,-0.51),0.5),null)
})

test('Courtyard voids and nested roofs are handled in vertical and horizontal queries',()=>{
  const ring=block(1,-10,-10,20,20,30)
  ring.points.push(-4,-4,-4,4,4,4,4,-4)
  ring.holes=[4]
  const w=city([ring,block(2,-2,-2,4,4,4)])
  assert.equal(touches(ring,0,0),false)
  assert.equal(touches(ring,3.8,0,0.3),true)
  near(surfaceHeight(w,0,0),4)
  near(surfaceHeight(w,3,0),0)
  near(surfaceHeight(w,5,0),30)
  near(surfaceHeight(w,0,0,3),0)
  const hit=raycast(w,p(0,10,0),p(12,10,0))
  assert.ok(hit)
  near(hit.distance,4)
  near(hit.normal.x,-1)
  near(raycast(w,p(0,63,0),p(0,-20,0))!.point.y,4)
  assert.equal(raycast(w,p(3,63,0),p(3,-20,0)),null)
})

test('An elevated deck has an underside, a roof and an open passage below it',()=>{
  const w=city([block(6,10,-5,10,10,20,17)])
  assert.equal(raycast(w,p(0,10,0),p(30,10,0)),null)
  near(raycast(w,p(15,0,0),p(15,30,0))!.point.y,17)
  near(raycast(w,p(15,0,0),p(15,30,0))!.normal.y,-1)
  near(raycast(w,p(15,30,0),p(15,0,0))!.point.y,20)
  near(raycast(w,p(0,23,0),p(30,11,0))!.point.x,10)
  near(raycast(w,p(0,16,0),p(30,22,0))!.point.x,10)
})

test('Measured projected roof slopes have local wall heights and pitched normals',()=>{
  const roof=block(1,0,0,10,10,20)
  roof.roofY=[10,20,20,10]
  const w=city([roof])
  near(surfaceHeight(w,2,6),12)
  near(surfaceHeight(w,2,6,13),12)
  near(surfaceHeight(w,2,6,11.99),0)
  near(roofAt(roof,-0.3,6,0.4),10)
  const hit=raycast(w,p(-1,15,5),p(12,15,5))
  assert.ok(hit)
  near(hit.point.x,5)
  near(hit.normal.x,-Math.SQRT1_2)
  near(hit.normal.y,Math.SQRT1_2)
  near(raycast(w,p(8,42,6),p(8,0,6))!.point.y,18)
  near(raycast(w,p(-0.25,42,6),p(-0.25,0,6),0.4)!.point.y,10.4)
  near(raycast(w,p(8,15,-2),p(8,15,8))!.point.z,0)
  assert.equal(raycast(w,p(2,15,-2),p(2,15,8)),null)
})

test('Sloped patches preserve courtyard holes, even at projected map coordinates',()=>{
  const x=142394.5,z=-473821.25
  const b=block(7,x,z,12,12,36)
  b.points.push(x+3,z+3,x+3,z+9,x+9,z+9,x+9,z+3)
  b.holes=[4]
  b.roofY=[24,36,36,24,27,27,33,33]
  const w=city([b])
  near(surfaceHeight(w,x+2,z+6),26)
  near(surfaceHeight(w,x+6,z+6),0)
  assert.equal(raycast(w,p(x+6,50,z+6),p(x+6,0,z+6)),null)
  near(raycast(w,p(x+2,50,z+6),p(x+2,0,z+6))!.point.y,26)
})

test('Ground-level foundations span terrain relief without closing real underpasses',()=>{
  const founded=block(1,-2,-10,4,6,20,5)
  founded.ground=5; founded.minGround=1
  const w=city([founded])
  near(raycast(w,p(0,2,0),p(0,2,-9))!.point.z,-4)
  const hanging={...founded,base:8}
  assert.equal(raycast(city([hanging]),p(0,6,0),p(0,6,-9)),null)
})

test('Continuous collision stops a 100 m/s launch against a thin facade',()=>{
  const w=city([block(3,-5,-10.2,10,0.2,60)])
  const m=new Motion(w)
  m.teleport(p(0,25,0),north)
  m.combatControl(0.4,p(0,0,-100),north)
  m.update(0.35,{forward:north,move:north})
  near(m.pos.z,-9.5999,0.001)
  near(m.pos.y,25)
  near(m.vel.z,0)
})

test('Feet follow sloping terrain and measured roofs uphill and downhill',()=>{
  const east=p(1,0,0)
  const slope=block(1,-50,-10,100,20,60)
  slope.roofY=[20,60,60,20]
  for (const w of [city([slope]),{...city(),floor:(x:number)=>40+0.4*x}]) {
    for (const direction of [east,east.clone().negate()]) {
      const m=new Motion(w)
      m.teleport(p(0,40,0),direction)
      for(let i=0;i<160;i++) {
        m.update(1/60,{forward:direction,move:direction})
        assert.equal(m.grounded,true)
        near(m.pos.y,40+0.4*m.pos.x,0.001)
        assert.notEqual(m.mode,'wallrun')
      }
      assert.ok(m.pos.dot(direction)>20)
    }
  }
})

test('Multiple shallow survey steps are traversed without a wall-run or jump',()=>{
  const w=city(Array.from({length:8},(_,i)=>block(i,-2,-(i+1)*4,4,4,20+i*0.15)))
  const m=new Motion(w)
  m.teleport(p(0,20,-0.15),north)
  for(let i=0;i<160;i++){
    m.update(1/60,{forward:north,move:north})
    assert.ok(m.grounded)
    assert.notEqual(m.mode,'wallrun')
  }
  assert.ok(m.pos.z< -25)
  assert.ok(m.pos.y>=20.9)
})

test('A spawn inside the outer shell still catches a wall before the centre penetrates',()=>{
  const w=city([block(5,-15,-30,30,29.9,80)])
  const m=new Motion(w)
  m.teleport(p(0,0,0),north)
  for(let i=0;i<20;i++) {
    m.update(1/120,{forward:north,move:north,swing:true})
    assert.ok(m.pos.z>=0)
    assert.ok(m.pos.y<8)
  }
  assert.equal(m.mode,'wallrun')
})

test('The wall run clears an overhanging upper story without trapping the head',()=>{
  const w=city([block(4,-20,-60,40,50,17),block(5,-20,-60,40,50.5,45,17.03)])
  const m=new Motion(w)
  m.teleport(p(0,0,0),north)
  let top=0
  for(let i=0;i<120*5;i++){
    m.update(1/120,{forward:north,move:north})
    top=Math.max(top,m.pos.y)
  }
  assert.ok(top>45)
  assert.ok(m.pos.z< -13)
})
