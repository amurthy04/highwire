import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { type Clock, movement } from '../../src/hero/movement'
import { type Pose, SIDES, resetScratch } from '../../src/hero/pose'
import { Motion } from '../../src/motion'
import { city, north, still } from '../motion/fixtures'
import { motion, suit } from './fixture'
import { makeProbe } from './skin'

const clock=(time:number):Clock=>({time,heading:0,stride:0,previousSide:1,bank:0})
const point=(p:Pose,name:string)=>p.at(name).position.clone().applyQuaternion(p.orientation).add(p.base)
const skim=(speed:number)=>motion({mode:'skim',onSurface:true,vel:new Vector3(0,0,-speed)})

test('Treading water keeps the mask visible while the gloves scull and the boots kick below the surface',()=>{
  const {rig,groups,transform,update,palette}=makeProbe()
  const s=skim(0)
  const head:number[]=[],kicks:number[]=[],wrists:number[]=[]
  try {
    for(let frame=0;frame<=20;frame++){
      resetScratch()
      movement(rig,s,clock(frame/10))
      update()
      const chin=groups[6].reduce((y,j)=>Math.min(y,transform(j).y),2)
      const boots=groups.slice(0,2).map(g=>g.reduce((y,j)=>Math.max(y,transform(j).y),-2))
      assert.ok(chin>.06&&boots.every(y=>y<-.72))
      assert.ok(rig.base.y<-.30&&rig.base.y>-.5)
      head.push(point(rig,'head').y)
      kicks.push(point(rig,'foot_R').y-point(rig,'foot_L').y)
      wrists.push(point(rig,'wrist_R').y)
    }
    const bob=Math.max(...head)-Math.min(...head)
    assert.ok(bob>.035&&bob<.10)
    assert.ok(Math.max(...kicks)>.17&&Math.min(...kicks)<-.17)
    assert.ok(Math.min(...wrists)<-.05&&Math.max(...wrists)>.01)
  } finally {palette.depth.dispose()}
})

test('The crawl alternates a submerged pull and a high elbow recovery with a flutter kick',()=>{
  const {rig}=suit(),s=skim(2.35)
  const lead:number[]=[],beats:number[]=[],pulls=new Set<number>()
  for(let frame=0;frame<200;frame++){
    resetScratch()
    movement(rig,s,clock(frame/120))
    assert.ok(point(rig,'head').y>.1)
    const left=point(rig,'wrist_L'),right=point(rig,'wrist_R')
    lead.push(left.z-right.z)
    beats.push(point(rig,'foot_L').y-point(rig,'foot_R').y)
    for(const i of SIDES){
      const arm=rig.arms.get(i)!
      const elbow=arm.lower.position.clone().applyQuaternion(rig.orientation).add(rig.base)
      const wrist=i>0?right:left,other=i>0?left:right
      if(wrist.y>.07&&elbow.y>wrist.y+.12&&other.y<-.29)pulls.add(i)
      assert.ok(wrist.distanceTo(point(rig,'head'))>.35)
      assert.ok(Math.abs(wrist.distanceTo(elbow)-arm.b)<1e-6)
    }
  }
  assert.equal(pulls.size,2)
  assert.ok(Math.max(...lead)>.95&&Math.min(...lead)<-.95)
  assert.ok(beats.filter((b,i)=>b>0&&beats[i-1]<=0).length>=4)
})

test('Accelerating, carving and braking in the river blend continuously between the three poses',()=>{
  const {rig}=suit(),s=new Motion(city([],true))
  s.teleport(new Vector3(),north)
  const c=clock(0),prev=new Map<string,Quaternion>()
  let base:Vector3|undefined,head:Vector3|undefined
  let planed=false
  for(let frame=0;frame<540;frame++){
    c.time=frame/120
    c.bank=.47*Math.sin(c.time*2.4)
    s.update(1/120,{forward:north,move:c.time<.25||c.time>2.45?still:north,walk:c.time<1.1})
    assert.equal(s.mode,'skim')
    resetScratch()
    movement(rig,s,c)
    const mask=point(rig,'head')
    if(base&&head){
      assert.ok(base.distanceTo(rig.base)<.037)
      assert.ok(head.distanceTo(mask)<.034)
    }
    head=mask
    base=rig.base.clone()
    for(const [name,j] of rig.joints){
      const old=prev.get(name)
      if(old){
        assert.ok(old.angleTo(j.local)<.18,name+' at frame '+frame)
        old.copy(j.local)
      } else prev.set(name,j.local.clone())
    }
    if(s.vel.length()>=14&&c.time>2.15){
      planed=true
      assert.ok(Math.abs(base.y)<.12&&head.y>.19)
      assert.ok(point(rig,'wrist_L').z-point(rig,'wrist_R').z>.54)
      for(const boot of ['foot_L','foot_R']){
        const foot=point(rig,boot)
        assert.ok(foot.z>.75&&foot.y<0)
      }
    }
  }
  assert.ok(planed&&rig.base.y<-.30)
})

test('A water entry dips and resurfaces before a submerged charge draws the knees up under the body',()=>{
  const {rig}=suit(),s=skim(0)
  function sample(age:number,impact:number,charge?:number){
    resetScratch()
    s.mode=charge===undefined?'skim':'charge'
    s.charge=charge??0
    s.age=age
    s.impact=impact
    movement(rig,s,clock(2))
    return point(rig,'head').y
  }
  const rest=sample(1,0)
  assert.ok(sample(.2,30)<rest-.07)
  assert.ok(sample(.5,30)>rest+.03)
  assert.equal(sample(1,30),rest)
  const knee=point(rig,'lowerleg_R').z
  const held=sample(1.2,30,1)
  assert.ok(held>.06&&held<rest-.08)
  assert.ok(point(rig,'lowerleg_R').z<knee-.07)
  assert.ok(point(rig,'wrist_R').y<0&&rig.base.y<-.4)
  s.anchors=SIDES.map(side=>({point:new Vector3(side*12,30,-28),side,age:1,tension:.95,length:42,buildingId:3}))
  sample(1.2,30,1)
  for(const line of s.anchors){
    const side=line.side===1?'_R':'_L'
    const shoulder=point(rig,'upperarm'+side)
    const aim=point(rig,'wrist'+side).sub(shoulder)
    assert.ok(aim.angleTo(line.point.clone().sub(shoulder))<.01)
  }
})
