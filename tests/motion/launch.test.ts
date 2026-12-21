import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,type MotionEvent} from '../../src/motion'
import {springElevation,vaultExit,carryVault,VAULT_TIME} from '../../src/motion/vault'
import {block,city,avenue,north,still} from './fixtures'

const room=city([block(1,-14,-120,28,110,21)])
function ascend(fps:number){
  const m=new Motion(room)
  m.teleport(new Vector3(0,11,-9),north)
  m.setVelocity(new Vector3(0,0,-12))
  for(let i=0;i<4*fps&&m.pos.y<18.7;i++)
    m.update(1/fps,{forward:north,move:north,glide:true})
  assert.equal(m.mode,'wallrun')
  assert.ok(m.clinging)
  return m
}
test('Stopping a grip holds position. Keeping it held through the lip rolls over the hands into a run',()=>{
  for(const fps of [24,30,60,120,144]){
    const m=ascend(fps)
    for(let i=0;i<fps;i++)m.update(1/fps,{forward:north,move:still,glide:true})
    const at=m.pos.clone()
    for(let i=0;i<fps;i++)m.update(1/fps,{forward:north,move:still,glide:true})
    assert.ok(m.pos.distanceTo(at)<.005)
    let seen=false,high=0
    for(let i=0;i<2*fps;i++){
      m.update(1/fps,{forward:north,move:north,glide:true})
      if(m.mode==='vault'){
        seen=true
        assert.ok(m.mantleGap!==undefined&&m.mantleOut!==undefined)
        high=Math.max(high,m.pos.y-21)
      }
      assert.notEqual(m.mode,'glide')
    }
    assert.ok(seen&&high>.13&&high<.19)
    assert.equal(m.mode,'run')
    assert.equal(m.pos.y,21)
    assert.ok(m.pos.z< -14)
  }
})
test('A wall charge retains height. Free the wall by aiming away or convert the impulse up the facade',()=>{
  for(const fps of [24,30,60,120,144])for(const away of [false,true]){
    const m=ascend(fps)
    const forward=away?north.clone().negate():north
    const y=m.pos.y
    for(let i=0;i<fps;i++){
      m.update(1/fps,{forward:i>fps*.8?forward:north,move:still,boost:true})
      assert.ok(m.pos.y>=y-.02&&m.pos.y<y+.6)
    }
    assert.equal(m.mode,'charge')
    m.update(1/fps,{forward,move:still})
    for(let n=1;n<fps*.07;n++)m.update(1/fps,{forward,move:still})
    if(away)assert.ok(m.vel.z>69)
    else assert.ok(m.vel.y>72)
    for(let i=0;i<fps*.38;i++)m.update(1/fps,{forward,move:still})
    assert.ok(m.vel.length()>69)
    assert.ok(away?m.pos.z>14:m.pos.y>42)
  }
})
test('Slingshot cartridges fire independently. A cancelled or flying line contributes no boost',()=>{
  for(const ticks of [4,17,20,110]){
    const speeds=[]
    for(const level of [1,2]){
      const events:MotionEvent[]=[]
      const m=new Motion(avenue(),e=>events.push(e))
      m.teleport(new Vector3(0,18,0),north)
      m.level=level
      for(let i=0;i<ticks;i++)m.update(1/120,{forward:north,move:still,boost:true})
      for(const a of m.anchors)if(a.age<a.flight!)assert.equal(a.tension,0)
      m.update(1/120,{forward:north,move:still})
      for(let i=0;i<12;i++)m.update(1/120,{forward:north,move:still})
      const fired=events.filter(e=>e.type==='split').map(e=>e.side)
      assert.deepEqual(fired,level===1||ticks<16?[]:ticks<20?[-1]:[-1,1])
      speeds.push(m.vel.length())
    }
    if(ticks<110)assert.ok(Math.abs(speeds[1]-speeds[0])<.02)
    else assert.ok(speeds[1]-speeds[0]>28)
  }
})
test('A spring off a narrow ledge clears the opposite setback without wasting speed on a wall',()=>{
  const start=new Vector3(0,33,0),speed=66.2
  const high=city([block(1,-11,-40,22,33.3,38)])
  const y=springElevation(high,start,north,speed,.342)
  const time=6.1/(Math.sqrt(1-y*y)*speed)
  assert.ok(y>.6&&y<.85)
  assert.ok(y*speed*time-4.905*time*time>5)
  assert.equal(springElevation(city(),start,north,speed,.342),.342)
  assert.equal(springElevation(high,start,north.clone().negate(),speed,.342),.342)
})
test('A second tier changes the vault pitch early enough for the leading shoulder to clear it',()=>{
  const world=city([block(1,-10,-30,20,27,42.8)])
  const pos=new Vector3(0,33,0),velocity=new Vector3(0,30,-3),n=new Vector3(0,0,1)
  const pitch=vaultExit(world,pos,velocity,n)
  const open=vaultExit(city(),pos,velocity,n)
  assert.ok(pitch>open)
  const dt=VAULT_TIME/60
  for(let i=0;i<60;i++){
    carryVault(dt,(60-i)*dt,n,velocity,pitch)
    pos.addScaledVector(velocity,dt)
    if(pos.z< -2.3)assert.ok(pos.y>42.8)
  }
})

test('A last-instant catch loads the legs on the roof and carries part of the fall into the next arc',()=>{
  for(const fps of [30,60,120,144])for(const keep of [false,true]){
    const m=new Motion(avenue(42,160,50))
    m.teleport(new Vector3(0,12,0),north)
    m.setVelocity(new Vector3(0,-20,-7))
    for(let i=0;i<fps*.5;i++)m.update(1/fps,{forward:north,move:north,dive:true})
    const incoming=m.vel.length()
    let contact=0,left=0
    for(let i=0;i<fps;i++){
      m.update(1/fps,{forward:north,move:north,swing:!contact||keep})
      if(m.grounded)contact+=1/fps
      else if(contact&&!left)left=m.vel.length()
    }
    if(keep){
      assert.ok(contact>.04&&contact<.13)
      assert.ok(left>incoming*.81&&left<incoming)
      assert.equal(m.mode,'swing')
    }else assert.ok(m.grounded&&!left)
  }
})

test('A projecting cornice supports the next stride while the feet are still below its underside',()=>{
  for(const fps of [24,30,60,120])for(const projection of [.02,.257,.46,.61,1.3,2.5])for(const grip of [false,true]){
    const top=25.808
    const world=city([block(1,-70,-25,140,25,25.2),block(2,-70,-.357,140,.357+projection,top,24.75)])
    const m=new Motion(world)
    const tangent=grip?north:new Vector3(-.75,0,-.66144)
    m.teleport(new Vector3(0,0,4.45),north)
    let climbing=false, vaults=0, upper=false
    for(let i=0;i<fps*10;i++){
      const entry=i/fps<.65
      m.update(1/fps,{move:entry?north:tangent,forward:north,glide:grip&&!entry})
      if(m.mode==='vault'){
        assert.ok(m.pos.y>=top-.001,'departed from the recessed story')
        vaults++
        break
      }
      climbing ||= m.mode==='wallrun'
      if(climbing)assert.equal(m.mode,'wallrun',`lost contact at ${m.pos.y}, ${projection} m trim, ${fps} fps, grip ${grip}`)
      if(grip&&m.pos.z>=projection+.4&&m.pos.y>23.2&&m.pos.y<24.75){
        assert.ok(Math.abs(m.pos.y+m.mantleGap!-top)<.001)
        upper=true
      }
    }
    assert.equal(vaults,1)
    if(grip)assert.ok(upper)
  }
})
