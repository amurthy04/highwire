import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Quaternion,Vector3} from 'three'
import {hurdle} from '../../src/hero/hurdle'
import type {Clock} from '../../src/hero/movement'
import {SIDES,type Side,resetScratch,suffix} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {city} from '../motion/fixtures'
import {motion,suit} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

const up=new Vector3(0,1,0)
function crossing(side:Side,speed:number,contact:number,rise:number){
  const c:Clock={time:0,stride:0,heading:side*1.36,bank:0,previousSide:side}
  const face=(x:number,y:number,z:number)=>new Vector3(x,y,z).applyAxisAngle(up,-c.heading)
  const origin=new Vector3(72,2.3,-36)
  const palm=face(side*(side===1?.13:.28),rise,0).add(origin)
  const h={side,speed,contact,rise,palm,age:0,duration:2*contact}
  const s=motion({mode:'vault',grounded:false,hurdle:h,forward:face(0,0,-1),vel:face(0,0,-speed)})
  function sample(phase:number) {
    resetScratch()
    s.phase=phase
    s.age=h.age=c.time=phase*h.duration
    const d=(h.age-contact)*speed
    s.pos.copy(face(0,rise*Math.sin(Math.PI*phase)**1.22,-d)).add(origin)
    return d
  }
  return {s,c,h,sample}
}

test('The skinned boots and knees clear both edges and the loaded glove brings all five pads down together',()=>{
  const {rig,groups,pads,palette,transform,update}=makeProbe()
  try{
    for(const [speed,contact,rise] of [[6,.342,1.26],[6,.284,.41],[10.5,.25,1.17]]){
      const {s,c,h,sample}=crossing(1,speed,contact,rise)
      for(const u of [0,.154,.18,.21,.227,.25,.29,.34,.47,.5,.53,.62,.66,.71,.761,.79,.815,.852,1]){
        const d=sample(u)
        hurdle(rig,s,c)
        update()
        const gap=(list:number[])=>list.reduce((min,j)=>{
          const pt=transform(j)
          return Math.min(min,Math.max(pt.y+s.pos.y-h.palm.y,Math.abs(pt.z-d)-.87))
        },3)
        for(const group of groups.slice(0,4))assert.ok(gap(group)>.006,'boot or knee at '+u+' for '+rise)
        if(Math.abs(d)<.25){
          for(const pad of pads)assert.ok(Math.abs(gap(pad))<.0015,'finger pad at '+u)
          assert.ok(gap(groups[4])>.52)
          assert.ok(gap(groups[6])>.47)
        }
        if(!u||u===1){
          const heel=groups[1].reduce((a,j)=>Math.min(a,transform(j).y),1)
          assert.ok(Math.abs(heel)<.004,'supporting sole at '+u)
        }
      }
    }
  } finally {palette.depth.dispose()}
})

test('Either glove keeps a pad inside a 46 mm bench rail at every approach angle',()=>{
  const {rig,groups,update,palette,transform}=makeProbe()
  try{
    for(const side of SIDES)for(const [speed,contact] of [[6,.25],[10.5,.34]]){
      const {s,c,h,sample}=crossing(side,speed,contact,.915)
      for(const travel of [-.25,-.12,0,.12,.25]){
        sample(.5+travel/(speed*h.duration))
        hurdle(rig,s,c)
        update()
        // A disc within the rail's 23 mm half-width remains on the top
        // regardless of how the long axis is rotated around the marker.
        const touched=groups[side===1?5:4].some(j=>{
          const pt=transform(j).applyAxisAngle(up,-c.heading).add(s.pos).sub(h.palm)
          return Math.abs(pt.y)<.001&&Math.hypot(pt.x,pt.z)<.016
        })
        assert.ok(touched,'rail contact at '+travel)
      }
    }
  } finally {palette.depth.dispose()}
})

test('Both vault directions tuck to the free side and return to a running step without joint snaps',()=>{
  const {rig}=suit()
  for(const side of SIDES)for(const [speed,contact] of [[6,.25],[6,.39],[10.5,.25],[10.5,.382]]){
    const {s,c,h,sample}=crossing(side,speed,contact,1.04)
    const prior=new Map<string,Quaternion>()
    const steps=Math.ceil(h.duration*120)
    for(let k=0;k<=steps;k++){
      sample(k/steps)
      hurdle(rig,s,c)
      for(const [name,joint] of rig.joints){
        const rot=prior.get(name)
        if(rot)assert.ok(rot.angleTo(joint.local)<.175,name+' at '+k/steps)
        prior.set(name,joint.local.clone())
      }
      for(const i of SIDES){
        const leg=rig.legs.get(i)!,arm=rig.arms.get(i)!
        const thigh=new Line3(leg.upper.position,leg.lower.position)
        for(const joint of [arm.end,rig.at('finger3-3'+suffix(i))]){
          const pt=joint.position
          assert.ok(thigh.closestPointToPoint(pt,true,new Vector3()).distanceTo(pt)>.15)
        }
        if(Math.abs(s.phase-.5)<.01){
          const ankle=leg.end.position.clone().applyQuaternion(rig.orientation)
          assert.ok(ankle.x*side<-.37)
          assert.ok(leg.upper.position.distanceTo(leg.end.position)<.73)
        }
      }
    }
  }
})

test('The running actor locks the glove to a real fixture and lands on the same side at different frame rates',()=>{
  const {player,joint}=probe()
  try{
    for(const side of SIDES)for(const dt of [1/30,1/120]){
      const world=city(),forward=new Vector3(.8,0,-.6),right=new Vector3(.6,0,.8)
      const center=forward.clone().multiplyScalar(7).addScaledVector(right,.05*side)
      world.obstacles=()=>[{id:8,kind:'fixture',x:center.x,z:center.z,dx:right.x,dz:right.z,
        halfLength:side===1?.8:.19,halfWidth:.37,base:0,height:.96,speed:0}]
      const m=new Motion(world)
      m.teleport(new Vector3(),forward)
      let planted=0,landed=false,pin:Vector3|undefined
      for(let tick=0;tick<2/dt;tick++){
        m.update(dt,{move:forward,forward})
        player.update(dt,m)
        if(m.hurdle){
          const h=m.hurdle
          if(Math.abs((h.age-h.contact)*h.speed)>.25)continue
          assert.equal(h.side,side)
          const pad=joint('finger2-3'+suffix(side))
          const wrist=joint('wrist'+suffix(side))
          pin??=wrist.clone()
          assert.ok(wrist.distanceTo(pin)<.001,'sliding wrist')
          assert.ok(pad.distanceTo(h.palm)<.038)
          assert.ok(Math.abs(wrist.y-h.palm.y-.112)<.001)
          planted++
        }else if(planted){
          assert.equal(m.mode,'run')
          assert.ok(joint('foot'+suffix(side)).y<.15)
          assert.ok(joint(side===1?'foot_L':'foot_R').y>.44)
          landed=true
          break
        }
      }
      assert.ok(landed&&planted>=Math.floor(.046/dt))
    }
  } finally {player.dispose()}
})
