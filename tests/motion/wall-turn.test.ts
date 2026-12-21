import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,raycast} from '../../src/motion'
import {ChaseCamera} from '../../src/engine/camera'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import type {Control} from '../../src/engine/input'
import {city,block,north} from './fixtures'

const w=city([block(166,-30,-54,60,14,182)])
const rates=[24,30,60,120,144]

function flight(hz:number,world=w,z=0,velocity=new Vector3(0,-8,-21),heading=north){
  const m=new Motion(world),c=new ChaseCamera(world),dt=1/hz
  m.teleport(new Vector3(0,38,z),heading);m.setVelocity(velocity)
  c.resize(1440,900);c.reset(m)
  const f:Control={forward:heading.clone(),move:new Vector3(),horizontal:0,vertical:0,
    yaw:0,pitch:0,zoom:0,strike:false,snare:false,surge:false,zip:false}
  function step(){
    controlsAtPhysicsRate(dt,f,d=>{c.steer(d,m,f);m.update(d,f)})
    c.update(dt,m)
  }
  return {m,c,f,step}
}

function rolledKick(hz:number,side:number,width=32) {
  const wall=side*2.8,opposite=wall-side*width
  const world=city([block(1,side>0?wall:wall-10,-160,10,220,180),
    block(2,side>0?opposite-10:opposite,-160,10,220,180)])
  const heading=new Vector3(side*Math.sin(.106),0,-Math.cos(.106))
  const run=flight(hz,world,0,heading.clone().multiplyScalar(36.67).setY(.7),heading)
  const {m,c,f,step}=run
  const before=c.yaw
  f.evade=true;f.horizontal=side
  for(let i=0;i<.7*hz;i++)step()
  assert.equal(m.mode,'wallrun')
  assert.equal(c.yaw,before)
  f.evade=false;f.trick=true;f.vertical=1
  for(let i=0;i<.14*hz&&!m.wallExit;i++)step()
  assert.equal(m.wallKick?.choice.form,'twist')
  assert.ok(m.wallExit)
  return {...run,world,course:m.wallExit.clone().setY(0).normalize()}
}

test('A bank into a wall corkscrew pans once and gives Shift the outward line',()=>{
  for(const hz of rates)for(const side of [-1,1]){
    const {m,c,f,step,course,world}=rolledKick(hz,side)
    let closest=Infinity
    for(let i=0;i<2.3*hz&&!m.anchors.length;i++){
      if(i>=1.16*hz){f.trick=false;f.horizontal=0;f.swing=true}
      const yaw=c.yaw,pitch=c.lens.rotation.x
      step()
      const turn=(yaw-c.yaw)*side
      assert.ok(turn>=-1e-7&&turn<3.1/hz)
      assert.ok(Math.abs(c.lens.rotation.x-pitch)<1.1/hz)
      assert.ok(Math.abs(c.yaw+c.lens.rotation.y)<1e-6)
      assert.ok(f.forward.clone().setY(0).normalize().dot(course)>.999)
      const view=c.lens.getWorldDirection(new Vector3()).setY(0).normalize()
      if(i>=.82*hz)assert.ok(view.dot(course)>.9)
      if(i>=1.15*hz)assert.ok(view.dot(course)>.999)
      const chest=m.pos.clone().add(new Vector3(0,1.18,0))
      assert.equal(raycast(world,chest,c.lens.position,.112),null)
      closest=Math.min(closest,chest.distanceTo(c.lens.position))
    }
    assert.ok(closest>3.55)
    assert.equal(m.anchors[0]?.buildingId,2)
  }
})

test('Room to ease a kick leaves the steering handoff and manual look intact',()=>{
  for(const hz of rates){
    const open=rolledKick(hz,1),tight=rolledKick(hz,1,12)
    for(const {f} of [open,tight]){f.trick=false;f.horizontal=-1}
    for(let i=0;i<.975*hz;i++){
      const before=open.c.yaw
      open.step();tight.step()
      assert.ok(Math.abs(open.c.yaw-before)<3.3/hz)
      if(i===Math.floor(.65*hz))assert.ok(open.c.yaw-tight.c.yaw>.2)
      assert.ok(open.f.forward.distanceTo(tight.f.forward)<1e-6)
      assert.ok(open.f.move.distanceTo(tight.f.move)<1e-6)
    }
    const {c,f,step}=open
    f.horizontal=0;f.yaw=.031
    const desired=c.yaw+f.yaw
    step()
    f.yaw=0
    for(let i=0;i<.45*hz;i++)step()
    assert.ok(Math.abs(c.yaw-desired)<1e-6)
  }
})

function shoot(hz:number,side=0){
  const {m,c,f,step}=flight(hz)
  f.zip=true
  step()
  f.zip=false
  for(let i=0;i<2*hz&&m.mode!=='spring';i++){
    f.jump=m.pointWindow
    if(m.mode==='plant')f.horizontal=side
    step()
  }
  assert.ok(m.wallExit)
  f.jump=false
  const normal=m.wallExit.clone().setY(0).normalize()
  return {m,c,f,step,normal}
}

test('Forward after a wall kick steers along the push while the camera catches up smoothly',()=>{
  for(const hz of rates)for(const side of [0,1,-1]){
    const {m,c,f,step,normal}=shoot(hz,side)
    f.vertical=1;f.horizontal=0
    const origin=m.pos.clone()
    let min=Infinity
    for(let i=0;i<1.15*hz;i++){
      const was=c.yaw,before=c.lens.quaternion.clone()
      step()
      const centre=m.pos.clone().add(new Vector3(0,1.15,0))
      min=Math.min(min,centre.distanceTo(c.lens.position))
      assert.equal(raycast(w,centre,c.lens.position,.095),null)
      assert.ok(Math.abs(c.yaw-was)<3.86/hz)
      assert.ok(c.lens.quaternion.angleTo(before)<5.15/hz)
      assert.ok(f.forward.clone().setY(0).normalize().dot(normal)>.992)
      assert.ok(f.move.dot(normal)>.992)
    }
    assert.ok(min>1.81)
    assert.ok(Math.abs(Math.sin(c.yaw)-normal.x)<.02)
    assert.ok(m.pos.clone().sub(origin).dot(normal)>15)
  }
})
test('Manual look takes over during either the neutral push-off or the turn',()=>{
  for(const hz of rates)for(const watch of [true,false])for(const axis of ['yaw','pitch'] as const){
    const {c,f,step}=shoot(hz)
    const before=c.yaw
    f.vertical=+!watch
    for(let i=0;i<hz*.24;i++)step()
    if(watch)assert.equal(c.yaw,before)
    else assert.ok(Math.abs(c.yaw-before)>.1)
    f[axis]=.023
    const wished=c.yaw+f.yaw
    step()
    f[axis]=0;f.vertical=1
    for(let i=0;i<1.4*hz;i++)step()
    assert.ok(Math.abs(c.yaw-wished)<1e-5)
  }
})
test('A tapped wall flip reveals the flight path while coasting, even if the original zip is still held',()=>{
  for(const hz of rates)for(const held of [false,true])for(const side of [-1,0,1]){
    const {m,c,f,step}=flight(hz)
    f.zip=true
    step()
    f.zip=held
    for(let i=0;i<2*hz&&m.mode!=='plant';i++)step()
    assert.equal(String(m.mode),'plant')
    f.trick=true;f.horizontal=side
    step()
    f.trick=false;f.horizontal=0
    for(let i=0;i<.3*hz&&!m.wallExit;i++)step()
    assert.ok(m.wallExit)
    const course=m.wallExit.clone().setY(0).normalize()
    if(side)assert.ok(course.x*side>.5)
    let flipped=false
    for(let i=0;i<1.45*hz;i++){
      const yaw=c.yaw,before=c.lens.quaternion.clone()
      step()
      flipped ||= m.mode==='trick'
      const turn=(c.yaw-yaw)*(side||1)
      assert.ok(turn>=-1e-7&&turn<3.86/hz)
      assert.ok(c.lens.quaternion.angleTo(before)<5.15/hz)
      assert.ok(f.forward.clone().setY(0).normalize().dot(course)>.999)
      assert.equal(f.move.lengthSq(),0)
    }
    assert.ok(flipped)
    const view=c.lens.getWorldDirection(new Vector3()).setY(0).normalize()
    assert.ok(view.dot(course)>.999)
  }
})
test('Holding forward through chained wall tricks aims the next swing down the avenue',()=>{
  const avenue=city([block(166,-30,-54,60,14,182),block(234,-19,-5,10,94,180),block(171,9,-5,10,94,180)])
  for(const hz of rates){
    const {m,c,f,step}=flight(hz,avenue,0,new Vector3(0,1,-29))
    f.zip=true
    step()
    f.zip=false
    for(let i=0;i<2*hz&&m.mode!=='plant';i++)step()
    f.trick=true;f.vertical=1
    for(let i=0;i<.3*hz&&!m.wallExit;i++)step()
    assert.ok(m.wallExit&&m.wallExit.z>20)
    for(let i=0;i<1.45*hz;i++){
      step()
      assert.equal(f.vertical,1)
      assert.equal(f.move.lengthSq(),0)
      assert.ok(f.forward.z>.95)
    }
    assert.ok(m.trickChain>=2)
    assert.ok(c.lens.getWorldDirection(new Vector3()).z>.95)
    f.trick=false;f.swing=true
    for(let i=0;i<hz&&!m.anchors.length;i++)step()
    assert.ok(f.move.z>.99)
    assert.ok(m.anchors.length===1&&m.anchors[0].point.z>m.pos.z+10)
    assert.notEqual(m.anchors[0].buildingId,166)
  }
})
test('Wall-run jumps and free wall flips turn once and keep the outward bearing after toe-off',()=>{
  for(const hz of rates)for(const jump of [false,true]){
    const {m,c,f,step}=flight(hz,w,-30,new Vector3(0,1,-29))
    for(let i=0;i<hz&&!m.wallExit;i++){
      f.vertical=+jump
      f.jump=jump&&i>=.6*hz
      f.trick=!jump&&i===Math.round(.19*hz)
      step()
    }
    assert.ok(m.wallExit&&m.wallExit.z>12)
    if(!jump)assert.ok(m.wallKick)
    const start=m.pos.z
    f.jump=f.trick=false
    for(let i=0;i<1.5*hz;i++){
      const before=c.yaw
      step()
      assert.ok(c.yaw>=before&&c.yaw-before<3.86/hz)
      assert.ok(f.forward.z>.95)
      if(jump)assert.ok(f.move.z>.999)
    }
    assert.ok(!m.wallExit&&m.pos.z>start+18)
    assert.ok(c.lens.getWorldDirection(new Vector3()).z>.95)
  }
})
test('A head-on flip takes the open shoulder, or shortens the arm in a narrow passage',()=>{
  const end=block(166,-30,-54,60,14,182)
  const left=block(41,-9.7,-42,8,76,160),right=block(42,1.7,-42,8,76,160)
  for(const hz of rates)for(const walls of [[left],[right],[left,right]]){
    const alley=city([end,...walls])
    const {m,c,f,step}=flight(hz,alley,-30,new Vector3(0,1,-29))
    for(let i=0;i<hz&&!m.wallExit;i++){
      f.trick=i===Math.round(.19*hz)
      step()
    }
    assert.ok(m.wallExit)
    let closest=Infinity
    for(let i=0;i<hz*1.3;i++){
      const before=c.lens.quaternion.clone()
      step()
      const centre=m.pos.clone().add(new Vector3(0,1.18,0))
      assert.equal(raycast(alley,centre,c.lens.position,.1),null)
      assert.ok(c.lens.quaternion.angleTo(before)<4.1/hz)
      closest=Math.min(closest,centre.distanceTo(c.lens.position))
    }
    assert.ok(closest>(walls.length===1?3:1.3))
    assert.ok(c.lens.getWorldDirection(new Vector3()).z>.95)
  }
})
test('A head-on kick in a narrow avenue clears the opposite building through the initial climb',()=>{
  for(const hz of rates)for(const branch of [-1,0,1]){
    const alley=city([block(76,-188,-17,376,5,198),block(615,-188,5,376,5,159)])
    const m=new Motion(alley),c=new ChaseCamera(alley),dt=1/hz
    m.teleport(new Vector3(),north)
    c.resize(1344,756);c.reset(m)
    const f:Control={forward:north.clone(),move:new Vector3(),horizontal:0,vertical:0,yaw:0,pitch:0,
      zoom:0,strike:false,snare:false,surge:false}
    let pushed=-1
    for(let i=0;i<3*hz;i++){
      f.zip=i===2
      f.jump=m.pointWindow
      f.vertical=+(m.mode==='plant'||pushed>=0)
      f.horizontal=m.mode==='plant'?branch:0
      controlsAtPhysicsRate(dt,f,d=>{c.steer(d,m,f);m.update(d,f)})
      c.update(dt,m)
      if(pushed===-1&&m.wallExit){
        pushed=i
        if(branch)assert.ok(m.wallExit.x*branch>8)
      }
      if(pushed!==-1){
        assert.ok(m.mode==='spring'||m.mode==='fall')
        assert.ok(m.pos.z<4.6&&m.pos.z>=-11.6)
        if(i-pushed>1.46*hz)break
      }
    }
    assert.ok(pushed>0)
    assert.ok(m.pos.y>30&&Math.abs(m.pos.x)>12)
  }
})
