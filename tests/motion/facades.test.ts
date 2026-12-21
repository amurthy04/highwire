import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {facades,type Facade} from '../../src/motion/facades'
import {sweep} from '../../src/motion/geometry'
import {block,city} from './fixtures'

function check(f:Facade,gap:number,x:number,z:number){
  assert.ok(Math.abs(f.gap-gap)<1e-7,`gap ${f.gap}, expected ${gap}`)
  assert.ok(f.normal.distanceTo(new Vector3(x,0,z))<1e-7,`normal ${f.normal.toArray()}`)
}

test('Only the exposed side of a thin, subdivided wall constrains the suit',()=>{
  const b={id:19,base:2,height:31,points:[-3,0,-3,-.1,3,-.1,3,0,0,0,0,0]}
  const world=city([b]),out:Facade[]=[],pos=new Vector3(.16,10,.4)
  assert.equal(facades(world,pos,out),1)
  check(out[0],.4,0,1)
  assert.equal(out[0].id,19)
  assert.equal(out[0].top,21)
  assert.equal(out[0].bottom,-8)
  const first=out[0],normal=first.normal
  assert.equal(facades(world,pos,out,.39),0)
  assert.equal(facades(world,pos.set(0,10,0),out),1)
  check(out[0],0,0,1)
  assert.equal(facades(world,pos.set(0,10,-.05),out),0)
  assert.equal(facades(world,pos.set(0,10,-.7),out),1)
  assert.equal(out[0],first)
  assert.equal(out[0].normal,normal)
  check(first,.6,0,-1)
})

test('A courtyard corner exposes two faces, never the exterior or a neighbouring void',()=>{
  const b=block(21,0,0,5,5,18)
  // Both holes are oppositely wound to the usual map convention.
  b.points.push(.1,.1,.4,.1,.4,4.9,.1,4.9, .5,.1,4.9,.1,4.9,4.9,.5,4.9)
  b.holes=[4,8]
  const world=city([b]),out:Facade[]=[]
  assert.equal(facades(world,new Vector3(-.3,3,2),out),1)
  check(out[0],.3,-1,0)
  assert.equal(facades(world,new Vector3(.9,3,.65),out),2)
  check(out[0],.4,1,0)
  check(out[1],.55,0,1)
  assert.equal(facades(world,new Vector3(2,3,2),out),0)
})

test('Wall lips follow sloped roof samples and elevated parts keep the passage below open',()=>{
  const b=block(2,0,0,10,4,24,8)
  b.roofY=[14,24,24,14]
  b.ground=8;b.minGround=3
  const world=city([b]),out:Facade[]=[],pos=new Vector3(2,6,-.4)
  assert.equal(facades(world,pos,out),1)
  check(out[0],.4,0,-1)
  assert.equal(out[0].top,10)
  assert.equal(out[0].bottom,-3)
  b.base=9
  assert.equal(facades(world,pos,out),0)
  pos.y=6.5
  assert.equal(facades(world,pos,out),0)
  pos.y=7
  assert.equal(facades(world,pos,out),1)
  assert.equal(out[0].bottom,2)
  pos.y=16.2
  assert.equal(facades(world,pos,out),1)
  assert.ok(Math.abs(out[0].top+.2)<1e-7)
  pos.y=16.22
  assert.equal(facades(world,pos,out),0)
  assert.equal(facades(world,pos.set(-.3,10,-.4),out),1)
  check(out[0],.5,-.6,-.8)
  assert.equal(out[0].top,4)
})

test('One local query retains the nearest four planes, reusing slots across changing order',()=>{
  const obstacles=[
    block(1,-2,.9,4,1,10),block(2,-3,-2,2.3,4,10),
    block(3,-2,-1.6,4,1,10),block(4,.5,-2,1,4,10),
    block(5,-2,.4,4,1,10),block(6,-2,.4,4,1,10),
    block(7,.3,-2,1,4,5.1),block(8,2,2,2,2,10),
  ]
  let calls=0
  const world={...city(),query(x:number,z:number,r:number){
    assert.deepEqual([x,z,r],[0,0,1.05])
    calls++
    return obstacles
  }}
  const out:Facade[]=[],pos=new Vector3(0,5,0)
  assert.equal(facades(world,pos,out),4)
  assert.equal(calls,1)
  assert.deepEqual(out.map(f=>f.id),[7,5,4,3])
  const pool=new Set(out)
  obstacles.reverse()
  assert.equal(facades(world,pos,out),4)
  assert.equal(calls,2)
  check(out[0],.3,-1,0)
  check(out[1],.4,0,-1)
  check(out[2],.5,-1,0)
  check(out[3],.6,0,1)
  for(const f of out)assert.ok(pool.delete(f))
})

test('An uninterrupted street front hides all parallel setbacks within reach',()=>{
  const buildings=[block(1,-2,.6,4,1,6),block(2,-2,.7,4,1,20,6),block(3,-2,.4,4,1,12)]
  const pos=new Vector3(0,5,0),out:Facade[]=[]
  for(const world of [city(buildings),city(buildings.reverse())]){
    assert.equal(facades(world,pos,out),1)
    assert.equal(out[0].id,3)
    check(out[0],.4,0,-1)
  }
})

test('Glancing contact is continuous at the exact tangent between a corner and a wall',()=>{
  const b=block(3,0,0,4,4,8),world={...city(),query:()=>[b]}
  const out:Facade[]=[],pos=new Vector3()
  for(let i=0;i<128;i++){
    const c=Math.cos(i*.043),s=Math.sin(i*.043)
    b.points=[7,-10,7+4*c,-10+4*s,7+4*c-4*s,-10+4*s+4*c,7-4*s,-10+4*c]
    pos.set(7-.4*c,3,-10-.4*s)
    assert.equal(facades(world,pos,out),1)
    check(out[0],.4,-c,-s)
  }
})

test('A continuous pass around a reversed, rotated corner matches cylinder contact normals',()=>{
  const x=142394.5,z=-473821.25
  const b={id:9,base:0,height:12,points:[x,z,x-3,z+4,x+1,z+7,x+4,z+3]}
  const world=city([b]),out:Facade[]=[]
  const previous=new Vector3()
  for(let i=-10;i<=100;i++){
    const a=i*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
    const axis=new Vector3(.6*c-.8*s,0,-.8*c-.6*s)
    const corner=new Vector3(x,5,z)
    const hit=sweep([b],corner.clone().addScaledVector(axis,1.5),corner,.4)
    assert.ok(hit)
    assert.equal(facades(world,hit.point,out),1)
    check(out[0],.4,hit.normal.x,hit.normal.z)
    if(i> -10)assert.ok(previous.angleTo(out[0].normal)<.018)
    previous.copy(out[0].normal)
  }
})
