import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {Motion,type StreetObstacle} from '../../src/motion'
import {StreetTravel,streetGap} from '../../src/motion/street'
import {block,city,north} from './fixtures'

const trunk:StreetObstacle={kind:'tree',id:2,x:0,z:-12,base:0,height:8.8,
  halfWidth:.1944,halfLength:.1944,speed:0,dx:0,dz:1}

test('A steep turning catch passes the same side of a street tree through the trough',()=>{
  // Local coordinates of the Murray Hill catch at line contact, mirrored
  // to exercise both shoulders. The first velocity ray misses the exit.
  for(const hz of [24,30,45,60,90,120,144,165,240])for(const sign of [-1,1] as const){
    const tree={...trunk,x:-sign*.554,z:4.923}
    const world=city()
    world.obstacles=(x,z,r)=>Math.hypot(tree.x-x,tree.z-z)<=r+tree.halfWidth?[tree]:[]
    const m=new Motion(world)
    m.teleport(new Vector3(0,13.012,0),new Vector3(-sign*.343,0,.94))
    m.setVelocity(new Vector3(-sign*2.378,-45.36,11.777))
    m.anchors.push({point:new Vector3(-sign*8.288,33.666,8.708),side:sign,length:22.766,
      age:.2,tension:0,buildingId:1,windup:.132,flight:.19732,opening:'dive',airBrake:.264})
    const move=new Vector3(),forward=new Vector3(-sign*.288,0,.958),normal=new Vector3()
    let low=20,gap=20,peak=0,bank=0
    for(let frame=0;frame<.78*hz;frame++){
      const t=(frame+1)/hz,a=.285+Math.min(t,.35)*1.62
      const before=m.vel.clone()
      m.update(1/hz,{move:move.set(sign*Math.sin(a),0,Math.cos(a)),forward,swing:true})
      low=Math.min(low,m.pos.y)
      if(m.pos.y<tree.height)gap=Math.min(gap,streetGap(tree,m.pos.x,m.pos.z,normal))
      peak=Math.max(peak,m.vel.distanceTo(before)*hz)
      assert.ok(sign*m.streetBank<=0)
      bank=Math.max(bank,Math.abs(m.streetBank))
    }
    const label=JSON.stringify({hz,sign,low,gap,peak,bank})
    assert.ok(gap>.64&&gap<.86&&low>.25&&m.vel.y>1,label)
    assert.ok(peak<155&&bank>.5&&m.streetBank===0,label)
  }
})

test('A bank rotates existing velocity, respects adjacent walls and will not choose an occupied exit',()=>{
  const p=new Vector3(0,4,0),incoming=new Vector3(0,1,-40)
  const wall=block(1,-3,-16,2.1,8,24)
  const light={...trunk,kind:'post' as const,id:3,x:.92}
  for(const obstacle of [false,true]){
    const world=city([wall]),street=new StreetTravel()
    world.obstacles=()=>obstacle?[trunk,light]:[trunk]
    const v=incoming.clone()
    street.bank(world,p,v,incoming,1/120)
    assert.equal(v.y,incoming.y)
    assert.ok(Math.abs(v.length()-incoming.length())<1e-10)
    assert.ok(v.distanceTo(incoming)<=36/120)
    if(obstacle)assert.deepEqual(v,incoming)
    else assert.ok(v.x>0&&street.lean>0)
    street.reset()
    assert.equal(street.lean,0)
  }
})

test('Manual lines, deliberate zip requests and passes over the tip keep their heading',()=>{
  for(const action of ['manual','zip','high','swing']){
    const world=city()
    world.obstacles=()=>[{...trunk,kind:'post'}]
    const m=new Motion(world),y=action==='high'?10:4
    m.manualSwing=action==='manual'
    m.teleport(new Vector3(0,y,0),north)
    m.setVelocity(new Vector3(0,0,-40))
    m.anchors.push({point:new Vector3(0,y+30,0),side:1,length:30,age:.43,tension:.25,carried:true,buildingId:1})
    for(let i=0;i<12;i++)
      m.update(1/120,{move:north,forward:north,swing:true,zip:action==='zip'})
    if(action==='swing')assert.ok(m.streetBank<-.4&&m.pos.x<-.05)
    else {
      assert.equal(m.streetBank,0,action)
      assert.equal(m.pos.x,0,action)
    }
  }
})
