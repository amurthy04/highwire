import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {airBrake,brakeDemand,brakePressure} from '../../src/motion/flight'
import {avenue,block,city,north} from './fixtures'

const rates=[24,30,60,90,120,144]

test('A very late assisted web opens the membranes before contact and clears the street in one arc',()=>{
  const world=avenue(42,300,20)
  for(const hz of rates)for(const [height,fall,pace] of [[21,50,11],[22,48,22],[26,54,12],[32,63,10]]){
    const events:string[]=[]
    const m=new Motion(world,e=>events.push(e.type))
    m.teleport(new Vector3(0,height,0),north)
    m.setVelocity(new Vector3(0,-fall,-pace))
    let low=height,loaded=false,air=0,peak=0
    for(let i=0;i<1.17*hz;i++){
      const before=m.vel.clone()
      m.update(1/hz,{forward:north,move:north,swing:true,dive:true})
      const a=m.anchors[0]
      if(a&&a.age<a.flight!){
        assert.equal(a.tension,0)
        assert.ok(!a.carried)
        air=Math.max(air,m.flare)
      }
      if(a?.carried)loaded=true
      peak=Math.max(peak,m.vel.distanceTo(before)*hz)
      low=Math.min(low,m.pos.y)
      assert.ok(!m.grounded,'hard street impact at '+[height,fall,hz])
    }
    const note=JSON.stringify({height,hz,low,air,peak,loaded,vy:m.vel.y,events})
    assert.ok(air>.84&&loaded&&low>.78&&low<6&&m.vel.y>7&&peak<175,note)
    assert.equal(events.filter(x=>x==='glide').length,1)
    assert.equal(m.flare,0)
  }
})

test('The brake spends kinetic energy, never turns a rising body and recovers at any step size',()=>{
  for(const hz of rates)for(const h of [0,9,37])for(const fall of [0,16,35,60]){
    const v=new Vector3(h, -fall,0),flight=.225
    for(let i=0;i<hz*.5;i++){
      const time=i/hz,old=v.length(),up=v.y
      airBrake(v,north,1/hz,brakePressure(time,flight),flight-time)
      assert.ok(v.length()<=old+1e-10&&v.y>=up-1e-10&&v.y<=1e-10)
    }
    assert.equal(brakePressure(.5,flight),0)
  }
})

test('The height check notices a lower terrace, leaving free dives and ordinary overhead casts alone',()=>{
  const ground=city([]),roof=city([block(1,-20,-15,40,30,30)])
  const p=new Vector3(0,51,0),v=new Vector3(0,-50,-11)
  assert.equal(brakeDemand(ground,p,v,.25),0)
  assert.ok(brakeDemand(roof,p,v,.25)>.9)
  const events:string[]=[]
  for(const manual of [true,false]){
    const m=new Motion(avenue(42,300,20),e=>events.push(e.type))
    m.manualSwing=manual
    m.teleport(new Vector3(0,21,0),north)
    m.setVelocity(v)
    for(let i=0;i<11;i++){
      m.update(1/60,{forward:north,move:north,swing:manual,dive:!manual})
      assert.equal(m.flare,0)
      assert.ok(!m.anchors[0]?.airBrake)
    }
  }
  assert.ok(!events.includes('glide'))
})
