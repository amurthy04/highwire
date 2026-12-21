import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Quaternion,Vector3} from 'three'
import type {Clock} from '../../src/hero/movement'
import {SIDES,resetScratch,suffix,type Side} from '../../src/hero/pose'
import {rebound} from '../../src/hero/rebound'
import {Motion} from '../../src/motion'
import {standOff} from '../../src/motion/rebound'
import {block,city,north,still} from '../motion/fixtures'
import {attribute,model,motion,primitive,suit} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

const up=new Vector3(0,1,0)
function wall(side:Side,angle=0) {
  const normal=new Vector3(0,0,1).applyAxisAngle(up,-angle)
  const edge=new Vector3(normal.z,0,-normal.x)
  const pos=normal.clone().multiplyScalar(standOff)
  const target={kind:'wall' as const,normal,edge,pos,distance:42,id:side===1?2:3}
  const c:Clock={time:0,bank:0,stride:0,previousSide:side,heading:angle}
  const s=motion({mode:'plant',pos:pos.clone(),pointTarget:target,wallNormal:normal,
    vel:new Vector3(),grounded:false,pointCarry:1})
  return {target,c,s}
}

test('Both soles and all ten glove pads hold their places across two depths of an oblique facade',()=>{
  const {rig,update,transform,groups,palette}=makeProbe()
  const weights=attribute(primitive.attributes.JOINTS_0)
  const names=model.skins[0].joints.map(j=>model.nodes[j].name)
  const pads=names.map((name,j)=>/^finger[1-5]-3_/.test(name)?
    Array.from({length:weights.length/4},(_,i)=>i).filter(i=>weights[4*i]===j):[]).filter(g=>g.length)
  assert.equal(pads.length,10)
  try{
    for(const side of SIDES){
      const {s,c,target}=wall(side,side*1.247)
      const at=(x:number)=>x>0?.139:.021
      c.wallFace={maximum:.139,at,lip:()=>0}
      c.wallDepth=.093
      for(const t of [0,.035,.076,.137,.226,.52,1.85,4.7]){
        s.age=c.time=t
        c.heading=side*(1.247+.67*Math.cos(2.4*t))
        const n=target.normal.clone().applyAxisAngle(up,c.heading)
        const across=target.edge.clone().applyAxisAngle(up,c.heading)
        resetScratch()
        rebound(rig,s,c)
        update()
        const gap=(indices:number[])=>indices.reduce((d,j)=>{
          const pt=transform(j)
          return Math.min(d,standOff+pt.dot(n)-at(pt.dot(across)))
        },2)
        for(const g of [groups[0],groups[1],...pads])assert.ok(Math.abs(gap(g))<.001)
        for(const g of groups)assert.ok(gap(g)>-.001)
        assert.ok(gap(groups[6])>.087,'mask at '+t)
        const height=(name:string)=>rig.at(name).position.y
        assert.ok(side*(height('wrist_L')-height('wrist_R'))>.23)
        assert.ok(side*(height('foot_R')-height('foot_L'))>.29)
      }
    }
  }finally{palette.depth.dispose()}
})

test('The body yields after impact then breathes on fixed hand and foot holds',()=>{
  const {rig}=suit()
  for(const side of SIDES){
    const {s,c}=wall(side)
    const pins=new Map<string,Vector3>()
    const sample=(age:number)=>{
      resetScratch()
      s.age=c.time=age
      rebound(rig,s,c)
      for(const i of SIDES)for(const key of ['wrist','foot']){
        const name=key+suffix(i)
        const pos=rig.at(name).position.clone().add(rig.base)
        if(!age)pins.set(name,pos)
        assert.ok(pos.distanceTo(pins.get(name)!)<.0001,name+' at '+age)
      }
      return {base:rig.base.clone(),head:rig.head.rotation.clone()}
    }
    const start=sample(0),low=sample(.076),bounce=sample(.214)
    assert.ok(start.base.y-low.base.y>.1&&start.base.z-low.base.z>.1)
    assert.ok(side*(low.base.x-start.base.x)>.04)
    assert.ok(bounce.base.y-low.base.y>.1&&bounce.base.z-low.base.z>.08)
    const a=sample(.7),b=sample(2.26)
    assert.ok(a.head.angleTo(b.head)>.35&&a.base.distanceTo(b.base)>.022)
  }
})

// Position under the launch pulse used by Motion, sampled between ticks.
function displacement(age:number){
  const u=age/.1
  return u<1?.1*u**3*(1-.5*u):age-.05
}

test('The higher foot peels first and a low outward component still clears the full suit',()=>{
  const {rig,groups,palette,update,transform}=makeProbe()
  try{
    for(const side of SIDES)for(const direction of SIDES){
      const {s,c,target}=wall(side)
      const trim=side===1?0:.158
      c.wallFace={maximum:trim,at:()=>trim,lip:()=>0}
      c.wallDepth=trim*.675
      const exit=new Vector3(direction*.259,.963,.079).normalize().multiplyScalar(32)
      for(const age of [0,.008,.016,.024,.032,.042,.059,.078,.095,.112,.134,.159,.197]){
        resetScratch()
        c.time=.08+age
        s.pos.copy(target.pos).addScaledVector(exit,displacement(age))
        rebound(rig,{...s,mode:'spring',age,phase:age/.415,pointHold:.08,pointDrive:.061,wallExit:exit},c)
        update()
        const gap=groups.map(g=>g.reduce((d,i)=>Math.min(d,s.pos.z+transform(i).z-trim),3))
        assert.ok(Math.min(...gap)>-.0012,'wall contact at '+age+' was '+Math.min(...gap))
        if(age===.024){
          const high=side===1?1:0
          assert.ok(gap[high]-gap[1-high]>.019)
          assert.ok(gap[1-high]<.004,'rear sole '+gap[1-high])
        }
        if(age>=.112)assert.ok(Math.min(...gap)>.024)
      }
    }
  }finally{palette.depth.dispose()}
})

test('Early and late rebounds lead with the gaze, uncoil the legs and follow the exit without joint flips',()=>{
  const {rig}=suit(),dt=.004
  for(const side of SIDES)for(const angle of [-1.272,0,1.272])for(const hold of [.08,.536]){
    const {s,c,target}=wall(side)
    const spin=Math.sign(angle)||side
    const exit=new Vector3(Math.sin(angle)*.8,.6,Math.cos(angle)*.8).multiplyScalar(76)
    const prior=new Map<string,Quaternion>()
    for(let k=-59;k<=(hold+.414)/dt;k++){
      const t=k*dt,age=Math.max(0,t-hold),spring=t>=hold
      const pre=hold===.08?.061:.008
      const pointDrive=Math.max(0,Math.min(pre,t-hold+pre))
      c.time=t+1
      s.pos.copy(target.pos).addScaledVector(exit,displacement(age))
      if(t<0)s.pos.z-=7*t
      resetScratch()
      rebound(rig,{...s,mode:t<0?'zip':spring?'spring':'plant',age:spring?age:t,
        wallArrival:-t,pointHold:hold,pointDrive,wallExit:spring?exit:undefined},c)
      for(const [name,j] of rig.joints){
        const old=prior.get(name)
        if(old){
          assert.ok(j.local.angleTo(old)<36*dt,name+' at '+t)
          old.copy(j.local)
        }else prior.set(name,j.local.clone())
      }
      for(const i of SIDES){
        const arm=rig.arms.get(i)!,leg=rig.legs.get(i)!
        const thigh=new Line3(leg.upper.position,leg.lower.position)
        const elbow=arm.lower.position
        assert.ok(arm.end.position.distanceTo(rig.head.position)>.222)
        assert.ok(thigh.closestPointToPoint(elbow,true,new Vector3()).distanceTo(elbow)>.164)
      }
      const facing=(r:Quaternion)=>north.clone().applyQuaternion(r).applyQuaternion(rig.orientation)
      if(Math.abs(age-.116)<.001){
        const yaw=(r:Quaternion)=>{
          const f=facing(r)
          return spin*Math.atan2(f.x,-f.z)
        }
        assert.ok(yaw(rig.head.rotation)>yaw(rig.chest.rotation)+.21)
        assert.ok(yaw(rig.chest.rotation)>yaw(rig.pelvis.rotation)+.16)
      }
      if(age>.375){
        const aim=facing(rig.head.rotation).setY(0).normalize()
        assert.ok(aim.dot(exit.clone().setY(0).normalize())>.99)
      }
    }
  }
})

test('The live player keeps the wall contact through zip, plant and a sideways takeoff',()=>{
  for(const hz of [30,60,120]){
    const {player,joint,mesh,sample}=probe(),skin=sample()
    const s=new Motion(city([block(42,-60,-54,120,14,182)]))
    s.teleport(new Vector3(0,38,0),north)
    s.setVelocity(new Vector3(.67,-8,-21))
    let plant=0,flight=false
    const move=new Vector3(-1,0,0)
    try{
      for(let k=0;k<2*hz;k++){
        s.update(1/hz,{forward:north,move:s.mode==='plant'||flight?move:still,zip:k===1,jump:s.pointWindow})
        player.update(1/hz,s)
        if(s.mode==='spring')flight=true
        if(s.pos.z+40<1.1){
          const axis=new Vector3(0,0,1).applyQuaternion(mesh.getWorldQuaternion(new Quaternion()).invert())
          skin.update()
          const gap=skin.supportAlong(axis)+mesh.getWorldPosition(new Vector3()).z+40
          assert.ok(gap>-.002)
          if(s.mode==='plant'){
            plant++
            assert.ok(gap<.003)
            assert.ok(joint('head').z+40>.255)
          }
        }
        if(flight&&s.mode==='fall')break
      }
      assert.ok(plant>=2&&flight)
      assert.ok(s.pos.z>-36&&s.pos.x< -7)
    }finally{skin.depth.dispose()}
  }
})
