import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {ROLL_TIME} from '../../src/motion/airRoll'
import {avenue,block,city,north,still} from './fixtures'

const rates=[24,30,60,90,120,144]
const dive=new Vector3(0,-56,-33)
const right=new Vector3(1,0,0)
const left=new Vector3(-1,0,0)
function flight(v=dive,world=city(),height=84){
  const m=new Motion(world)
  m.teleport(new Vector3(0,height,0),north)
  m.setVelocity(v)
  return m
}

test('An air dodge keeps the fall, smoothly banks the velocity and does not add energy',()=>{
  for(const v of [dive,new Vector3(0,0,-73),new Vector3(0,32,-48),new Vector3(0,-69,0)]){
    for(const side of [-1,1])for(const fps of rates){
      const m=flight(v)
      const move=side<0?left:right
      const energy=()=>.5*m.vel.lengthSq()+9.81*m.pos.y
      const before=energy()
      let prior=0
      for(let k=0;k/fps<ROLL_TIME-1/fps;k++){
        const last=m.vel.clone()
        m.update(1/fps,{forward:north,move,evade:true})
        assert.equal(m.mode,'evade')
        assert.equal(m.evadeSide,side)
        assert.ok(m.vel.distanceTo(last)*fps<61,'direction snapped')
        assert.ok(m.vel.x*side>=prior-1e-6)
        prior=m.vel.x*side
        assert.ok(Math.abs(before-energy())<.23,'air roll added energy')
        if(v.y<=-56)assert.ok(m.vel.y<=v.y+1)
      }
      // Compare at the sampled age. A final 24 Hz frame can still be
      // almost 42 ms short of the full sweep.
      const x=m.pos.x*side+(ROLL_TIME-m.evadeAge)*prior
      assert.ok(x>3.04&&x<3.7,'roll should cross one lane')
      assert.ok(prior>13.3&&prior<15.9)
    }
  }
})

test('X alone rolls away from a wall. An explicit sideways roll yields to contact',()=>{
  const wall=block(400,-33,-60,32,90,150)
  const v=new Vector3(0,1,-39)
  for(const move of [still,north,left]){
    const m=flight(v,city([wall]))
    m.update(.03,{move,forward:north,evade:true})
    assert.equal(m.evadeSide,move===left?-1:1)
    for(let i=0;i<44;i++){
      m.update(1/120,{move,forward:north,evade:true})
      assert.ok(m.pos.x>=-.601)
    }
    if(move===left)assert.notEqual(m.mode,'evade')
    else assert.ok(m.pos.x>2)
  }
})

test('Descending through a roll meets the actual ground. A held swing recovers after the roll',()=>{
  const land=flight(dive,city(),8)
  land.update(.17,{move:right,forward:north,evade:true})
  assert.ok(land.grounded&&land.mode!=='evade'&&land.airRollPitch===undefined)
  const m=flight(dive,avenue(44,185))
  for(let i=0;i<94;i++)m.update(1/120,{move:north,forward:north,evade:true,swing:true})
  assert.ok(m.anchors.length===1&&m.mode==='swing')
  assert.ok(m.evadeAge>.7&&!m.invulnerable)
})
