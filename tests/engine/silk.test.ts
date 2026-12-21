import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,Scene,Vector3,type BufferGeometry,type ShaderMaterial} from 'three'
import type {Hero} from '../../src/hero'
import {Motion,type MotionAnchor} from '../../src/motion'
import {CHEST} from '../../src/motion/cable'
import {Strands} from '../../src/engine/strands'
import {avenue,block,city,north} from '../motion/fixtures'

type Cable=Mesh<BufferGeometry,ShaderMaterial>
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
function rig(t:TestContext) {
  const scene=new Scene(),silk=new Strands(scene)
  t.after(()=>silk.dispose())
  const m={...new Motion(city([block(33,-48,-44,96,4,60)])),reelSpeed:0}
  m.mode='swing'
  m.pos.set(0,8,0)
  const wrist=v(.26,8+CHEST,0)
  const hero={wrist:(side:-1|1,out:Vector3)=>out.copy(wrist).setX(side*wrist.x)} as Hero
  const line:MotionAnchor={side:1,point:wrist.clone().add(v(0,0,-40)),buildingId:33,
    age:.94,flight:.1,tension:.9,length:40}
  m.anchors.push(line)
  const get=(name:string)=>scene.getObjectByName(name+' web') as Cable
  const display=(dt=1/60)=>silk.update(dt,m,hero,768)
  const advance=(seconds:number,hz=60)=>{
    for(let i=0;i<Math.round(seconds*hz);i++){
      for(const a of m.anchors)a.age+=1/hz
      display(1/hz)
    }
  }
  return {m,line,wrist,display,advance,left:get('Left'),right:get('Right'),scene}
}

/** Read a local-space location by distance along the geometric chord. */
function read(mesh:Cable,distance:number) {
  const g=mesh.geometry,attr=g.getAttribute('travel'),p=g.getAttribute('position')
  for(let i=2;i<p.count;i+=2)if(attr.getX(i)>=distance){
    const from=attr.getX(i-2)
    return v().fromBufferAttribute(p,i-2).lerp(v().fromBufferAttribute(p,i),
      Math.max(0,(distance-from)/(attr.getX(i)-from)))
  }
  return v().fromBufferAttribute(p,p.count-1)
}

test('Reaching for the cable pays out no slack, true slack sags and a catch straightens it',t=>{
  const {line,wrist,right,advance}=rig(t)
  wrist.z-=.71
  advance(.55)
  assert.ok(Math.abs(read(right,20).y)<.08)
  line.tension=.01
  line.length+=.58
  advance(.43)
  const free=read(right,20)
  assert.ok(free.y< -1.7&&free.y> -2.54)
  line.tension=.96
  advance(.32)
  assert.ok(Math.abs(read(right,20).y)<.08)
  assert.ok(read(right,0).equals(v()))
  assert.ok(read(right,Infinity).add(wrist).distanceTo(line.point)<1e-5)
})

test('A change of direction carries through the web and damps to rest at different render rates',t=>{
  const final:number[]=[]
  for(const hz of [30,60,120]){
    const {m,right,advance}=rig(t)
    m.vel.x=36
    advance(.8,hz)
    const bow=read(right,20).x
    assert.ok(bow<-.04&&bow>-.23)
    m.vel.x=-36
    advance(.65,hz)
    assert.ok(read(right,20).x>.04)
    final.push(read(right,20).x)
    m.vel.x=0
    advance(.9,hz)
    assert.ok(Math.abs(read(right,20).x)<.001)
  }
  assert.ok(Math.max(...final)-Math.min(...final)<.005)
})

test('The travelling ripple follows the spool in either direction, while the hook stays put',t=>{
  for(const speed of [11,-8.5]) {
    const {line,m,right,advance}=rig(t)
    m.reelSpeed=speed
    advance(.55)
    const before=Array.from({length:33},(_,i)=>read(right,1+i/8).x)
    assert.ok(Math.max(...before.map(Math.abs))>.03)
    advance(.05)
    let follows=0,against=0
    for(const [i,x] of before.entries()){
      follows+=Math.abs(x-read(right,1+i/8-.05*speed).x)
      against+=Math.abs(x-read(right,1+i/8+.05*speed).x)
    }
    assert.ok(follows<.2*against)
    assert.ok(read(right,Infinity).add(right.position).distanceTo(line.point)<1e-5)
    assert.ok(Math.abs(read(right,.13).length()-.13)<1e-5)
  }
})

test('A Space kick draws the measured length before release and the last ripple runs out',t=>{
  for(const hz of [24,60,144]){
    const scene=new Scene(),silk=new Strands(scene),dt=1/hz
    t.after(()=>silk.dispose())
    const m=new Motion(avenue(42,215,32))
    m.teleport(v(0,74,0),north)
    m.setVelocity(v(0,-9,-28))
    const hero={wrist:(side:number,out:Vector3)=>out.copy(m.pos).add(v(.27*side,CHEST,0))} as Hero
    const tick=(kick:boolean)=>{
      m.update(dt,{forward:north,move:v(),swing:!kick,jump:kick})
      silk.update(dt,m,hero,900)
    }
    for(let i=0;i<hz*1.5;i++)tick(false)
    const a=m.anchors[0],mesh=scene.getObjectByName(a.side===1?'Right web':'Left web') as Cable
    const u=mesh.material.uniforms
    let drawn=0,released=0
    for(let i=0;i<hz*.32;i++){
      const rest=a.length-(a.stretch??0),turn=u.turn.value
      tick(true)
      const angle=u.turn.value-turn
      const metres=Math.atan2(Math.sin(angle),Math.cos(angle))/u.pitch.value
      if(m.webDraw){
        assert.ok(Math.abs(metres-(rest-a.length+(a.stretch??0)))<.001)
        drawn+=metres
        assert.ok(read(mesh,0).equals(v()))
      }else if(mesh.visible){
        released+=dt
        if(released===dt)assert.ok(metres>.04)
        if(released>=.12)assert.ok(u.reeling.value<.05)
      }
    }
    assert.ok(drawn>1&&released>=.12)
  }
})

test('The incoming clutch gathers silk while the supporting wrist still pays out',t=>{
  for(const hz of [30,60,120]){
    const scene=new Scene(),silk=new Strands(scene),m=new Motion(avenue(48,215,32))
    t.after(()=>silk.dispose())
    m.teleport(v(0,85,0),north)
    m.setVelocity(v(0,-12,-30))
    const hero={wrist:(side:number,out:Vector3)=>out.copy(m.pos).add(v(.27*side,CHEST,0))} as Hero
    const feed=v(0,0,1)
    const turn=(a:MotionAnchor)=>{
      const mesh=scene.getObjectByName(a.side===1?'Right web':'Left web') as Cable
      return mesh.material.uniforms.turn.value as number
    }
    const change=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
    let overlap=0
    for(let i=0;i<1.5*hz;i++){
      const switching=i>=.6*hz
      const [old,next]=m.anchors
      const previous=next&&[turn(old),turn(next),next.length-(next.stretch??0)]
      m.update(1/hz,{move:switching?feed:north,forward:north,swing:true,switchWeb:switching})
      silk.update(1/hz,m,hero,768)
      if(!previous||m.anchors[1]!==next||next.age<next.flight!+.072)continue
      assert.ok(m.reelSpeed<0&&next.length-(next.stretch??0)<previous[2])
      assert.ok(change(turn(old),previous[0])<0&&change(turn(next),previous[1])>0)
      overlap+=1/hz
    }
    assert.ok(overlap>.09)
  }
})

test('A cast straightens from the struck wall back to the glove and settles under load',t=>{
  const {line,right,display}=rig(t)
  const bow=(from:number,to:number)=>{
    let peak=0
    for(let d=from;d<to;d+=.2){
      const p=read(right,d)
      peak=Math.max(peak,Math.hypot(p.x,p.y))
    }
    return peak
  }
  for(let i=1;i<=48;i++){
    line.age=i/120
    line.tension=Math.min(1,Math.max(0,(i-12)/9))
    line.stretch=.6*line.tension
    display(1/120)
    if(i===12)assert.ok(bow(28,39)>.25)
    if(i===22){
      assert.ok(bow(28,39)<.08&&bow(1,7)>.17)
      assert.ok(right.material.uniforms.strain.value>.5)
    }
    if(i>12)assert.ok(read(right,Infinity).add(right.position).distanceTo(line.point)<1e-5)
  }
  assert.ok(bow(0,40)<.04)
})

test('An aborted cast gathers its paid silk without making contact',t=>{
  const {line,m,display,right,wrist}=rig(t)
  line.age=.038
  line.tension=0
  display()
  const u=right.material.uniforms
  const front=read(right,Infinity).length()
  assert.ok(front>13&&front<22)
  assert.equal(u.contact.value,0)
  m.anchors.length=0
  wrist.y+=.24
  display(.068)
  assert.ok(right.visible&&read(right,Infinity).length()<front)
  assert.ok(right.position.equals(wrist))
  assert.equal(u.contact.value,0)
  display(.19)
  assert.equal(right.visible,false)
})

test('A cancelled cast never reflects a wave from the wall it missed',t=>{
  const nearHand=[.08,.17].map(flight=>{
    const {m,line,display,right}=rig(t)
    line.age=.06
    line.flight=flight
    line.tension=0
    display(1/120)
    m.anchors.length=0
    for(let i=0;i<19;i++)display(1/120)
    assert.ok(right.visible&&read(right,Infinity).length()>3)
    return read(right,.72)
  })
  assert.ok(nearHand[0].distanceTo(nearHand[1])<.001)
})

test('A missed tip gathers back to a moving hand before the same outlet shoots again',t=>{
  const {m,line,wrist,right,display,scene}=rig(t)
  line.age=.057
  line.tension=0
  display()
  let paid=read(right,Infinity).length()
  const next={...line,age:0,windup:.10,flight:.19,point:v(16,31,-12)}
  m.anchors[0]=next
  for(let i=1;i<=8;i++){
    next.age=i/60
    wrist.x+=.035
    display()
    const live=scene.children.filter(mesh=>mesh.visible) as Cable[]
    if(i<6){
      assert.equal(live.length,1)
      const tail=live[0]
      assert.notEqual(tail,right)
      assert.ok(tail.position.equals(wrist)&&read(tail,0).equals(v()))
      assert.equal(tail.material.uniforms.contact.value,0)
      const distance=read(tail,Infinity).length()
      assert.ok(distance<paid)
      paid=distance
    }else if(i===6)assert.equal(live.length,0)
    else {
      assert.equal(live.length,1)
      assert.equal(live[0],right)
      const tip=read(right,Infinity)
      assert.ok(tip.angleTo(next.point.clone().sub(wrist))<.00001)
    }
  }
})

test('A delayed cast stays hidden while the arm rises and still lands at the scheduled time',t=>{
  const {line,m,display,right,wrist}=rig(t)
  line.windup=.094
  line.flight=.194
  for(const age of [.023,.062,.094]){
    line.age=age
    wrist.y+=.12
    display()
    assert.ok(!right.visible&&right.position.equals(wrist))
  }
  m.anchors.length=0
  for(let i=0;i<16;i++){
    display()
    assert.ok(!right.visible)
    assert.equal(right.material.uniforms.deployed.value,0)
  }
  m.anchors.push(line)
  line.age=.144
  display()
  assert.ok(right.visible)
  assert.ok(Math.abs(read(right,Infinity).length()-.58*wrist.distanceTo(line.point))<1e-5)
  line.age=line.flight
  display()
  assert.ok(read(right,Infinity).add(wrist).distanceTo(line.point)<1e-5)
})

test('The adhesion plane stays fixed on a grazing wall, including after a wrap',t=>{
  const {line,m,wrist,display,right}=rig(t)
  m.pos.z=wrist.z=-39.87
  line.point.x=32
  line.age=.099
  line.tension=0
  display()
  const g=right.geometry.getAttribute('position')
  for(let i=0;i<g.count;i+=2)assert.ok(g.getZ(i)+wrist.z>=-40.00001)
  const u=right.material.uniforms
  assert.equal(u.contact.value,0)
  line.age=.152
  display()
  assert.equal(u.contact.value,1)
  const across=u.pinX.value.clone(),down=u.pinY.value.clone()
  assert.ok(across.length()>.1&&down.length()>.1)
  assert.equal(Math.abs(across.z)+Math.abs(down.z),0)
  line.bends=[line.point]
  line.point=v(15,12,-38)
  line.age+=.2
  display()
  assert.ok(u.pinX.value.equals(across)&&u.pinY.value.equals(down))
  assert.ok(read(right,Infinity).add(right.position).distanceTo(line.bends[0])<1e-5)
})

test('Twin pulls stay on their own moving hand and support, then clear before landing',t=>{
  const {m,wrist,line,display,left,right}=rig(t)
  m.mode='zip'
  m.pointTarget={id:33,kind:'ledge',edge:v(1),pos:v(0,9,-40),distance:40}
  m.anchors.push({...line,side:-1,point:v(-.18,9,-40)})
  const approach=(phase:number)=>{
    m.phase=phase
    m.age=phase*2.3
    for(const line of m.anchors)line.age=m.age
  }
  for(const phase of [.33,.54,.78,.82]){
    approach(phase)
    wrist.y+=.15
    display()
    for(const a of m.anchors){
      const mesh=a.side===1?right:left
      assert.ok(mesh.visible&&read(mesh,0).equals(v()))
      assert.equal(mesh.position.x,wrist.x*a.side)
      assert.equal(mesh.position.y,wrist.y)
      assert.ok(read(mesh,Infinity).add(mesh.position).distanceTo(a.point)<1e-5)
    }
  }
  approach(.91)
  display()
  for(const mesh of [left,right]){
    assert.ok(mesh.visible&&read(mesh,0).length()>20)
    assert.ok(mesh.material.uniforms.life.value>.59&&mesh.material.uniforms.life.value<.73)
  }
  approach(.94)
  display()
  for(const mesh of [left,right]){
    assert.ok(mesh.visible&&read(mesh,0).length()>32)
    assert.ok(mesh.material.uniforms.life.value>.23&&mesh.material.uniforms.life.value<.51)
  }
  approach(.98)
  display()
  assert.ok(!left.visible&&!right.visible)
  m.mode='plant'
  m.anchors.length=0
  display()
  assert.ok(!left.visible&&!right.visible)
})

test('A swing handed straight to a point pull leaves the old end recoiling at its own hook',t=>{
  for(const hz of [24,60,144]){
    const scene=new Scene(),silk=new Strands(scene),dt=1/hz
    t.after(()=>silk.dispose())
    const m=new Motion(city([block(22,-56,-68,112,12,280),
      block(90,-43,-105,25,139,196),block(91,18,-105,25,139,196)]))
    m.teleport(v(0,74,0),north)
    m.setVelocity(v(0,-9,-28))
    const hero={wrist:(side:number,out:Vector3)=>out.copy(m.pos).add(v(.27*side,CHEST,0))} as Hero
    const tick=(zip:boolean)=>{
      m.update(dt,{forward:north,move:v(),swing:!zip,zip})
      silk.update(dt,m,hero,900)
    }
    for(let i=0;i<hz*.4;i++)tick(false)
    const line=m.anchors[0],hook=line.point.clone()
    assert.ok(line.age>line.flight!)
    const active=scene.getObjectByName(line.side===1?'Right web':'Left web') as Cable
    const start=active.position.clone()
    let overlap=false,life=1
    for(let i=0;i<hz*.26;i++){
      tick(true)
      assert.equal(m.mode,'zip')
      const incoming=m.anchors.find(a=>a.side===line.side)!
      assert.equal(active.visible,incoming.age>incoming.windup!)
      const tail=(scene.children as Cable[]).find(mesh=>mesh.visible&&
        read(mesh,Infinity).add(mesh.position).distanceTo(hook)<.00001)
      if((i+1)*dt<.16)assert.ok(tail)
      if(!tail)continue
      assert.ok(read(tail,0).add(tail.position).distanceTo(start)>.01)
      assert.ok(tail.material.uniforms.life.value<life)
      life=tail.material.uniforms.life.value
      if(active.visible){
        overlap=true
        assert.ok(active.position.equals(hero.wrist(line.side,v())))
      }
    }
    assert.ok(overlap)
    assert.equal(scene.children.filter(x=>x.visible).length,2)
    silk.reset()
    assert.ok(scene.children.every(x=>!x.visible))
  }
})

test('A tight reel separates from the moving hand before the free end curls',t=>{
  for(const hz of [30,60,120]){
    const {line,m,right,wrist,display}=rig(t)
    const speed=v(15.6,37,-6)
    m.vel.copy(speed)
    m.reelSpeed=11
    line.tension=.995
    line.carried=true
    line.stretch=.26
    for(let i=0;i<hz*.4;i++){
      line.age+=1/hz
      line.length=wrist.distanceTo(line.point)
      display(1/hz)
    }
    const anchor=line.point.clone()
    m.anchors.length=0
    let largest=0
    const delta=v(),axis=v()
    for(let i=0;i<hz/10;i++){
      wrist.addScaledVector(speed,1/hz)
      display(1/hz)
      const first=right.geometry.getAttribute('travel').getX(0)
      const tip=read(right,first)
      axis.copy(read(right,Infinity)).sub(tip).normalize()
      let bow=0
      for(let j=1;j<=18;j++)
        bow=Math.max(bow,delta.copy(read(right,first+j*.1)).sub(tip).projectOnPlane(axis).length())
      largest=Math.max(largest,bow)
      if(i+1<=hz/30)assert.ok(bow<.15,'the tip kinked next to the glove')
      if(i+1===hz/30){
        assert.ok(first>.52&&first<1)
        assert.ok(tip.clone().add(right.position).distanceTo(wrist)>.40)
      }
      assert.ok(read(right,Infinity).add(right.position).distanceTo(anchor)<1e-4)
    }
    assert.ok(largest>.18,'a detached end should curl after clearing the glove')
  }
})
