import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {Motion,type MotionEventName} from '../../src/motion'
import {avenue,north,still} from './fixtures'

const rates=[24,30,60,90,120,144]
const hold={swing:true,move:still,forward:north}
function fixture(){
  const events:MotionEventName[]=[]
  const m=new Motion(avenue(42,215,32),e=>events.push(e.type))
  m.teleport(new Vector3(0,74,0),north)
  m.setVelocity(new Vector3(0,-9,-28))
  return {m,events}
}

test('A deliberate kick shortens the real loaded line before release, even on a short button tap',()=>{
  for(const hz of rates)for(const held of [false,true]){
    const {m,events}=fixture(),dt=1/hz
    for(let k=0;k<1.5*hz;k++)m.update(dt,hold)
    const line=m.anchors[0],v=m.vel.clone(),length=line.length
    assert.ok(line.carried&&m.kickReady)
    let max=0,duration=0,peak=0
    while(m.anchors.length&&duration<.3){
      const previous=m.vel.clone()
      m.update(dt,{...hold,swing:held,jump:duration===0||held})
      duration+=dt
      if(!peak)assert.ok(m.webDraw>0&&m.anchors[0]===line)
      peak=Math.max(peak,m.webDraw)
      max=Math.max(max,m.vel.distanceTo(previous)*hz)
    }
    assert.ok(peak>.65&&peak<=1)
    assert.ok(duration>=.14&&duration<.152+dt)
    assert.ok(line.length<length-.45&&line.tension>.82)
    assert.ok(max<121,'abrupt speed change '+max+' at '+hz)
    assert.ok(m.vel.y>v.y+8.6&&m.vel.y<v.y+13.4)
    assert.ok(m.vel.z<v.z+1.4)
    assert.equal(m.webDraw,0)
    assert.equal(m.mode,'jump')
    assert.equal(m.kickReady,false)
    assert.equal(m.kickResult,'timed')
    assert.deepEqual(events.slice(-2),['release','kick'])
    for(let i=0;i<hz*.76;i++)m.update(dt,{...hold,swing:held,jump:held})
    assert.equal(events.filter(e=>e==='kick').length,1)
    assert.equal(m.anchors.length,held?1:0)
    assert.equal(m.kickResult,undefined)
  }
})

test('Space during an unseated shot waits for impact, with no lift from empty air',()=>{
  for(const hz of rates){
    const {m,events}=fixture(),control=fixture().m,dt=1/hz
    m.update(dt,hold)
    control.update(dt,hold)
    const first=m.anchors[0]
    for(let k=0;k<hz*.53;k++){
      const inFlight=first.age+dt<(first.flight??0)
      m.update(dt,{...hold,jump:k===0})
      control.update(dt,hold)
      if(inFlight){
        assert.deepEqual(m.vel,control.vel)
        assert.equal(m.webDraw,0)
        assert.equal(first.tension,0)
        assert.ok(!m.kickReady&&m.kickQueued&&!m.kickResult)
        assert.equal(events.includes('kick'),false)
      }
      if(!m.anchors.length)break
    }
    assert.ok(first.age>=first.flight!+.13&&first.carried)
    assert.equal(m.kickResult,'web')
    assert.deepEqual(events.slice(-3),['attach','release','kick'])
  }
})

test('Interrupting an active draw never launches a delayed second kick',()=>{
  for(const hz of rates)for(const command of ['evade','boost','trick','teleport']){
    const {m,events}=fixture(),dt=1/hz
    for(let k=0;k<hz;k++)m.update(dt,hold)
    m.update(dt,{...hold,jump:true})
    assert.ok(m.webDraw>0)
    if(command==='teleport')m.teleport(new Vector3(0,74,0),north)
    else m.update(dt,{...hold,[command]:true})
    assert.equal(m.webDraw,0,command)
    assert.equal(m.kickResult,undefined)
    for(let k=0;k<.68*hz;k++)m.update(dt,hold)
    assert.ok(!events.includes('kick'))
  }
})

test('A late kick during an automatic coast recasts early, with no thrust over empty sky',()=>{
  for(const hz of rates)for(const remove of [false,true]){
    const world=avenue(42,215,32),dt=1/hz
    const events:MotionEventName[]=[]
    let sky=false
    const m=new Motion({...world,query:(...args)=>sky?[]:world.query(...args)},e=>events.push(e.type))
    m.teleport(new Vector3(0,74,0),north)
    m.setVelocity(new Vector3(0,-9,-28))
    m.update(dt,hold)
    const prior=m.anchors[0]
    for(let i=0;i<hz*4&&m.anchors.length;i++)m.update(dt,hold)
    for(let j=0;j<Math.round(.48*hz);j++)m.update(dt,hold)
    sky=remove
    assert.equal(m.mode,'fall')
    assert.deepEqual(events,['attach','release'])
    const before=m.vel.y
    m.update(dt,{...hold,jump:true})
    const next=m.anchors[0]
    assert.equal(m.kickMiss,remove)
    assert.equal(m.kickQueued,!remove)
    assert.ok(next!==prior&&!m.kickResult&&!m.webDraw&&m.vel.y<=before)
    for(let i=0;i<.65*hz;i++)m.update(dt,hold)
    if(remove){
      assert.ok(m.kickMiss&&!m.kickQueued&&!m.kickResult)
      assert.deepEqual(events,['attach','release'])
      assert.ok(m.vel.y<before-5)
      m.update(dt,{...hold,swing:false})
      assert.equal(m.kickMiss,false)
    }else{
      assert.equal(m.kickMiss,false)
      assert.ok(next.carried)
      assert.equal(m.kickResult,'web')
      assert.deepEqual(events,['attach','release','attach','release','kick'])
    }
  }
})
