import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,type MotionInput} from '../../src/motion'
import {reserveRotation} from '../../src/motion/launchRoom'
import {trickChoice} from '../../src/motion/tricks'
import {sweep} from '../../src/motion/geometry'
import {block,city,north,still} from './fixtures'

const rates=[24,30,60,120,144]
function ride(wall:boolean,hz:number){
  const events:string[]=[]
  const world=city([block(126,-19,-76,38,16,wall?190:29),block(711,-8,-4,16,12,30)])
  const m=new Motion(world,e=>events.push(e.type))
  m.teleport(new Vector3(0,30,0),north,true)
  const step=(input:Partial<MotionInput>={})=>m.update(1/hz,{move:still,forward:north,zip:false,...input})
  return {m,events,step}
}

test('Holding Trick from the cast or tapping once during a long haul queues exactly one spring and rotation',()=>{
  for(const hz of rates)for(const wall of [false,true])for(const hold of [false,true]){
    const {m,events,step}=ride(wall,hz)
    step({zip:true,trick:hold})
    assert.equal(m.mode,'zip')
    let latched=false
    for(let t=1;t<4*hz;t++){
      step({trick:hold?t<.85*hz:t===Math.round(.46*hz)})
      if(m.pointTrick){
        assert.equal(m.pointTrick,wall?'Wall backflip':'Backflip')
        assert.ok(!m.pointPerfect)
        latched=true
      }else if(latched)assert.notEqual(String(m.mode),'zip')
    }
    assert.equal(latched,true)
    assert.deepEqual(events.filter(e=>['zip','plant','spring','trick'].includes(e)),
      ['zip','plant','spring','trick'],[hz,wall,hold,events].join(' '))
  }
})

test('A second tap at contact upgrades an armed move and samples the new direction',()=>{
  for(const hz of rates)for(const wall of [false,true]){
    const {m,events,step}=ride(wall,hz)
    let pressed=false,hit=false,perfect=false
    for(let i=0;i<3.3*hz;i++){
      const timed=!pressed&&m.pointWindow
      if(timed){
        assert.equal(m.pointTrick,wall?'Wall backflip':'Backflip')
        pressed=true
      }
      step({zip:i===0,trick:i===Math.round(.46*hz)||timed,horizontal:timed?1:0})
      if(m.pointPrimed&&pressed)perfect=m.pointPerfect
      if(m.mode==='trick'){
        assert.equal(m.trickName,wall?'Right wall aerial':'Right barrel roll')
        hit=true
      }
    }
    assert.ok(pressed&&perfect&&hit)
    assert.equal(events.filter(e=>e==='trick').length,1)
  }
})

test('A zip requested during rotation preserves the full trick before finding a new target',()=>{
  for(const hz of rates)for(const when of [.06,.48,.91]){
    const {m,events,step}=ride(false,hz)
    m.teleport(new Vector3(0,42,-6),north,false)
    m.setVelocity(new Vector3(0,9,-13))
    step({trick:true})
    assert.equal(m.mode,'trick')
    let queued=false,requested=false
    for(let i=1;i<3*hz;i++){
      const press=!requested&&m.phase>=when
      requested ||= press
      step({trick:i<.79*hz,zip:press})
      if(m.pointBusy>0)queued=true
    }
    assert.ok(requested&&queued)
    assert.deepEqual(events.filter(e=>['zip','plant','trick'].includes(e)).slice(0,3),
      ['trick','zip','plant'],[hz,when,events].join(' '))
    assert.equal(m.pointBusy,0)
  }
})

test('A second tower behind a narrow landing cannot steal a queued backflip from the push',()=>{
  // A 9.7 m shoulder below the next 46 m of a stepped Manhattan tower.
  for(const hz of rates)for(const steer of [false,true]){
    const world=city([block(19,-8,-4,16,10,30),block(20,-20,-66,40,18,28),
      block(21,-20,-97,40,39.62,74)])
    const events:string[]=[]
    const m=new Motion(world,e=>events.push(e.type))
    m.teleport(new Vector3(0,30,0),north,true)
    const forward=new Vector3(0,-.16,-1).normalize()
    let arm=false,peak=0,hit=false
    for(let i=0;i<3.2*hz;i++){
      const t=!arm&&m.mode==='zip'&&m.phase>.70
      arm ||= t
      m.update(1/hz,{forward,move:steer&&!t?north:still,zip:i===0,trick:t})
      if(i===0)assert.equal(m.pointTarget?.id,20)
      if(m.mode==='trick'){
        assert.equal(m.trickName,'Backflip')
        if(m.pos.y<74)assert.ok(m.pos.z> -56.88,'the body needs room to rotate')
        peak=Math.max(peak,m.vel.y)
        hit=true
      }
    }
    assert.ok(hit&&peak>30)
    assert.deepEqual(events.filter(e=>['zip','plant','spring','trick'].includes(e)),['zip','plant','spring','trick'])
  }
})

test('A signal launch under a bridge can pass below the deck and steer past an intervening pier',()=>{
  const origin=new Vector3(0,11,0)
  const v=new Vector3(0,25.6,-58.65)
  const choice=trickChoice({forward:north,move:still},0)
  for(const pier of [false,true])for(const steer of [undefined,north]){
    const deck=block(101,-94,-85,188,96,31,28)
    const buildings=pier?[deck,block(102,-1.6,-6,3.2,3,28)]:[deck]
    const exit=v.clone()
    reserveRotation(city(buildings),origin,exit,choice,steer)
    assert.ok(Math.abs(exit.length()-v.length())<1e-9,'the redirect cannot add energy')
    assert.ok(exit.y<v.y&&exit.y>0&&exit.z<0)
    if(!pier)assert.ok(Math.abs(exit.x)<.001)
    else assert.ok(Math.abs(exit.x)>20)
    const endpoint=origin.clone().addScaledVector(exit,.85)
    endpoint.y-=4.905*.85*.85
    assert.ok(!sweep(buildings,origin,endpoint,.54,0,1.93))
  }
})
