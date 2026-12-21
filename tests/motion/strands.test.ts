import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InstancedBufferGeometry, Mesh, Scene, ShaderMaterial, Vector3 } from 'three'
import type { Hero } from '../../src/hero'
import { Motion } from '../../src/motion'
import type { MotionAnchor, MotionWorld } from '../../src/motion'
import { Strands } from '../../src/engine/strands'
import { CHEST } from '../../src/motion/cable'
import { raycast } from '../../src/motion/geometry'
import { routeCable } from '../../src/motion/wrap'
import { block,city } from './fixtures'

type Cable = Mesh<InstancedBufferGeometry,ShaderMaterial>
const origin=new Vector3(315522.3149,210.08,-205428.035)
const wrist=(s:number,p:Vector3)=>p.copy(origin).add(new Vector3(.23*s,.18,0))
const hero={wrist} as Hero
const anchor=(side:-1|1,age:number):MotionAnchor=>({
  side,age,point:wrist(side,new Vector3()).add(new Vector3(side*24,0,0)),
  buildingId:3,length:24,tension:.9,flight:.12,
})

function frame(mesh:Cable){
  const g=mesh.geometry
  const point=g.getAttribute('position'),tangent=g.getAttribute('axis')
  const radial=g.getAttribute('radial'),travel=g.getAttribute('travel')
  const vec=new Vector3(),t=new Vector3()
  const boundaries:Vector3[]=[]
  for(let i=0;i<point.count;i+=2){
    vec.fromBufferAttribute(radial,i)
    t.fromBufferAttribute(tangent,i)
    assert.ok(Math.abs(vec.lengthSq()-1)<1e-6&&Math.abs(t.lengthSq()-1)<1e-6)
    assert.ok(Math.abs(vec.dot(t))<1e-6)
    assert.equal(travel.getX(i),travel.getX(i+1))
    assert.ok(travel.getY(i)>=0)
    if(i)assert.ok(travel.getX(i)>=travel.getX(i-2))
    if(!travel.getY(i))boundaries.push(new Vector3().fromBufferAttribute(point,i).add(mesh.position))
  }
  return boundaries
}

function assertExposed(mesh:Cable,world:MotionWorld){
  const p=mesh.geometry.getAttribute('position')
  const from=mesh.position.clone(),to=new Vector3()
  for(let i=2;i<p.count;i+=2){
    to.fromBufferAttribute(p,i).add(mesh.position)
    assert.equal(raycast(world,from,to),null)
    from.copy(to)
  }
}

test('both hands preserve distinct world-space pivots, even on the last short corner',t=>{
  const scene=new Scene(),lines=new Strands(scene),m=new Motion(city())
  t.after(()=>lines.dispose())
  for(const side of [1,-1] as const){
    const a=anchor(side,.62)
    const elbow=a.point.clone().add(new Vector3(side*8,15,-5))
    a.bends=[elbow,elbow.clone().add(new Vector3(.004,.011,.003))]
    m.anchors.push(a)
  }
  lines.update(1/60,m,hero,1080)
  for(const a of m.anchors){
    const mesh=scene.getObjectByName(a.side===1?'Right web':'Left web') as Cable
    assert.ok(mesh.visible)
    const points=frame(mesh),g=mesh.geometry
    const actual=[wrist(a.side,new Vector3()),a.point,...a.bends!]
    assert.equal(points.length,actual.length)
    actual.forEach((p,i)=>assert.ok(points[i].distanceTo(p)<.00001))
    const fibre=g.getAttribute('fibre')
    assert.equal(g.instanceCount,fibre.count)
    assert.ok(g.instanceCount>=5)
    assert.ok(fibre.getY(1)>0&&Array.from({length:fibre.count},(_,i)=>fibre.getY(i)).some(v=>v<0))
  }
})

test('cast timing, load response and recoil retain the exact hand and hook',t=>{
  const scene=new Scene(),lines=new Strands(scene),m=new Motion(city())
  t.after(()=>lines.dispose())
  const a=anchor(1,0)
  m.anchors.push(a)
  const mesh=scene.getObjectByName('Right web') as Cable
  lines.update(1/60,m,hero,900)
  assert.ok(mesh.position.equals(wrist(1,new Vector3())))
  assert.equal(mesh.visible,false)
  a.age=.06
  lines.update(1/60,m,hero,900)
  assert.ok(mesh.visible)
  assert.ok(Math.abs(frame(mesh)[1].x-mesh.position.x-.58*24)<.00001)
  a.age=.12
  lines.update(1/60,m,hero,900)
  assert.ok(frame(mesh)[1].distanceTo(a.point)<.00001)
  const impulse=mesh.material.uniforms.impulse
  for(let i=0;i<50;i++){
    a.point.copy(mesh.position).add(new Vector3((i-25)*.006,24,0))
    a.age+=1/60
    const radial=new Vector3().fromBufferAttribute(mesh.geometry.getAttribute('radial'),0)
    lines.update(1/60,m,hero,900)
    if(i)assert.ok(radial.dot(new Vector3().fromBufferAttribute(mesh.geometry.getAttribute('radial'),0))>.99)
  }
  frame(mesh)
  assert.ok(impulse.value<.01)
  a.tension=.22
  lines.update(1/60,m,hero,900)
  assert.ok(impulse.value>.6)
  m.anchors.length=0
  lines.update(.06,m,hero,900)
  const [tail,hook]=frame(mesh)
  assert.ok(tail.distanceTo(mesh.position)>2&&hook.distanceTo(a.point)<.00001)
  assert.ok(mesh.material.uniforms.life.value<1)
  lines.update(.2,m,hero,900)
  assert.equal(mesh.visible,false)
  lines.reset()
  assert.ok(scene.children.every(o=>!o.visible))
})

test('a released web accelerates out of reach at the same rate on short and long spans',t=>{
  const scene=new Scene(),lines=new Strands(scene),m=new Motion(city())
  t.after(()=>lines.dispose())
  const mesh=scene.getObjectByName('Right web') as Cable
  const hand=wrist(1,new Vector3())
  const samples:number[][]=[]
  for(const length of [24,145])for(const fps of [30,60,120]){
    const a=anchor(1,.8)
    a.length=length
    a.point.copy(hand).x+=length
    m.vel.set(0,0,38)
    m.anchors.push(a)
    lines.update(1/fps,m,hero,1080)
    m.anchors.length=0
    m.vel.set(0,0,0)
    const distances:number[]=[]
    for(let tick=1;tick<=fps/10;tick++){
      lines.update(1/fps,m,hero,1080)
      if(tick%(fps/30))continue
      assert.ok(mesh.visible)
      const [tail,hook]=frame(mesh)
      assert.ok(hook.distanceTo(a.point)<.00001)
      // Momentum of the departing wrist carries the loose end clear of
      // the body even if the player immediately changes direction.
      if(!distances.length)assert.ok(tail.z-hand.z>.65&&tail.z-hand.z<1.6)
      distances.push(tail.x-hand.x)
    }
    const [first,second,third]=distances
    assert.ok(first>.25&&first<1)
    assert.ok(second>1&&second<2)
    assert.ok(third-second>second-first&&second-first>first)
    samples.push(distances)
    lines.update(.16,m,hero,1080)
    assert.equal(mesh.visible,false)
  }
  for(const distances of samples)distances.forEach((value,i)=>
    assert.ok(Math.abs(value-samples[0][i])<.0001))
})

test('recoil follows a bend after release and returns to the glove on a cancelled shot',t=>{
  const scene=new Scene(),lines=new Strands(scene),m=new Motion(city())
  t.after(()=>lines.dispose())
  const mesh=scene.getObjectByName('Left web') as Cable
  const hand=wrist(-1,new Vector3()),a=anchor(-1,.8)
  a.length=8
  a.point.copy(hand).x-=8
  const hook=a.point.clone().add(new Vector3(0,17,0))
  a.bends=[hook]
  m.vel.set(0,0,40)
  m.anchors.push(a)
  lines.update(1/60,m,hero,1080)
  m.anchors.length=0
  lines.update(.07,m,hero,1080)
  const [tip,corner,pin]=frame(mesh)
  assert.ok(Math.abs(tip.z-hand.z)<.025)
  assert.ok(corner.distanceTo(a.point)<.00001&&pin.distanceTo(hook)<.00001)
  lines.update(.06,m,hero,1080)
  const [past,end]=frame(mesh)
  assert.ok(past.y>corner.y&&Math.abs(past.x-corner.x)<.00001)
  assert.ok(end.distanceTo(hook)<.00001)

  m.anchors.push(anchor(-1,.06))
  lines.update(1/60,m,hero,1080)
  const before=frame(mesh)[1].distanceTo(hand)
  m.anchors.length=0
  lines.update(1/30,m,hero,1080)
  const [socket,returning]=frame(mesh)
  assert.ok(socket.distanceTo(hand)<.00001&&returning.distanceTo(hand)<before)
})

test('the wrist turns a short corner before the body without changing the two physical bends',t=>{
  const obstacle=block(18,1.5,-3,.75,2.5,24)
  const world=city([obstacle]),scene=new Scene(),lines=new Strands(scene),m=new Motion(world)
  t.after(()=>lines.dispose())
  const hand=new Vector3(0,6,0),chest=new Vector3(0,6,.65)
  const arm={wrist:(_:number,out:Vector3)=>out.copy(hand)} as Hero
  const a=anchor(1,0)
  a.point.set(10,10,-3)
  a.length=chest.distanceTo(a.point)
  a.bends=[new Vector3(12,11,-4),new Vector3(13,12,-5)]
  const before=JSON.stringify({...a,age:0})
  assert.ok(raycast(world,hand,a.point)&&!raycast(world,chest,a.point))
  m.pos.copy(chest).y-=CHEST
  m.anchors.push(a)
  const mesh=scene.getObjectByName('Right web') as Cable
  let paid=0
  for(let k=1;k<=18;k++){
    a.age=k/120
    lines.update(1/120,m,arm,900)
    const points=frame(mesh)
    assert.ok(points[0].distanceTo(hand)<1e-6)
    const next=mesh.material.uniforms.deployed.value
    if(a.age<a.flight!)assert.ok(next>paid)
    else{
      assert.equal(points.length,5)
      assert.ok(points[1].distanceTo(hand)<3)
      for(const [i,p] of [a.point,...a.bends].entries())assert.ok(p.distanceTo(points[i+2])<.00001)
    }
    assertExposed(mesh,world)
    paid=next
  }
  for(let k=1;k<=18;k++){
    hand.z=.65*k/18
    a.age+=1/120
    lines.update(1/120,m,arm,900)
    assertExposed(mesh,world)
    assert.ok(frame(mesh).at(-1)!.distanceTo(a.bends[1])<.00001)
  }
  assert.equal(frame(mesh).length,4)
  assert.equal(JSON.stringify({...a,age:0}),before)
})

test('The same corner supports the casting wrist and a loaded line on either winding and inside a courtyard',t=>{
  const courtyard=block(33,-20,-90,40,100,13,3)
  // The courtyard's western wall projects into the same shot as the
  // standalone parapet. Its hole is wound in the outer ring's direction.
  courtyard.holes=[4]
  courtyard.points.push(-12,-86,12,-86,12,6,-12,6,-12,-1,.1,-1,.1,-6,-12,-6)
  for(const wall of [block(33,-5,-6,5.1,5,13,3),block(33,-5,-1,5.1,-5,13,3),courtyard]){
    const world=city([wall]),scene=new Scene(),lines=new Strands(scene),m=new Motion(world)
    t.after(()=>lines.dispose())
    const hand=new Vector3(0,7,0),chest=new Vector3(.55,6.5,0),hook=new Vector3(0,23,-78)
    const arm={wrist:(_:number,out:Vector3)=>out.copy(hand)} as Hero
    const a=anchor(1,.45)
    a.point=hook
    a.length=chest.distanceTo(hook)
    m.pos.copy(chest).y-=CHEST
    m.anchors.push(a)
    assert.ok(raycast(world,hand,hook)&&!raycast(world,chest,hook))
    lines.update(1/60,m,arm,900)
    const mesh=scene.getObjectByName('Right web') as Cable
    const path=frame(mesh)
    assert.equal(path.length,3)
    assert.ok(path[1].x>.1&&path[1].z> -1)
    assertExposed(mesh,world)
    assert.equal(a.bends,undefined)
    chest.set(0,6,5)
    a.length=chest.distanceTo(hook)
    assert.ok(routeCable(world,chest,a))
    assert.ok(a.point.x>.1&&a.point.z> -1)
    assert.ok(!raycast(world,chest,a.point)&&!raycast(world,a.point,hook))
    assert.ok(routeCable(world,chest.setX(1),a))
    assert.equal(a.point,hook)
  }
})

test('a cast clears both ends of a facade and the underside of a reversed parapet',t=>{
  for(const [wall,hand,pin,turns] of [
    [block(19,1,-1,7,1,14),new Vector3(0,6,-.1),new Vector3(11,10,-.1),2],
    [block(20,2,-.5,-4,.5,6.2,5),new Vector3(0,3,.3),new Vector3(0,13,-1.3),1],
  ] as const){
    const world=city([wall]),scene=new Scene(),lines=new Strands(scene),m=new Motion(world)
    t.after(()=>lines.dispose())
    const arm={wrist:(_:number,out:Vector3)=>out.copy(hand)} as Hero
    const chest=hand.clone().add(new Vector3(0,0,.65))
    assert.ok(raycast(world,hand,pin)&&!raycast(world,chest,pin))
    m.pos.copy(chest).y-=CHEST
    const a=anchor(1,0)
    a.point.copy(pin)
    a.length=chest.distanceTo(pin)
    m.anchors.push(a)
    const mesh=scene.getObjectByName('Right web') as Cable
    for(let k=1;k<=16;k++){
      a.age=k/120
      lines.update(1/120,m,arm,900)
      assertExposed(mesh,world)
    }
    const path=frame(mesh)
    assert.equal(path.length,2+turns)
    assert.ok(path[0].distanceTo(hand)<1e-6&&path.at(-1)!.distanceTo(pin)<1e-5)
    assert.ok(!a.bends&&a.point.equals(pin))
  }
})

test('opening coils narrow between close walls and keep moving in the open span',t=>{
  const world=city([block(10,3,.055,4,2,16),block(11,3,-2.055,4,2,16)])
  const scene=new Scene(),lines=new Strands(scene),m=new Motion(world)
  t.after(()=>lines.dispose())
  const arm={wrist:(_:number,out:Vector3)=>out.set(0,8,0)} as Hero
  const a=anchor(1,0)
  a.point.set(24,8,0)
  a.tension=0
  m.anchors.push(a)
  const mesh=scene.getObjectByName('Right web') as Cable
  let wave=0,samples=0
  for(let i=1;i<=36;i++){
    a.age=i/120
    lines.update(1/120,m,arm,900)
    const p=mesh.geometry.getAttribute('position')
    for(let j=0;j<p.count;j+=2){
      const x=p.getX(j),z=Math.abs(p.getZ(j))
      if(x>3&&x<7){
        assert.ok(z<.05)
        samples++
      }
      if(x>9&&x<19)wave=Math.max(wave,z)
    }
  }
  assert.ok(samples>300&&wave>.19)
})
