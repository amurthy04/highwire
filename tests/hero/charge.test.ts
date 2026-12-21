import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Box3,Line3,Quaternion,Vector3} from 'three'
import {movement,type Clock} from '../../src/hero/movement'
import {gripContact,resetScratch,suffix} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {avenue,block,north,still} from '../motion/fixtures'
import {suit} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

function ramp(roof:boolean){
  const world=avenue()
  const y=roof?14:0
  const plane=(x:number,z:number)=>y-.06*x-.08*z
  if(roof){
    const slab=block(900,-9,-9,18,18,plane(-9,-9))
    slab.roofY=[plane(-9,-9),plane(9,-9),plane(9,9),plane(-9,9)]
    const query=world.query
    world.query=(x,z,r)=>[...query(x,z,r),slab]
  }else world.floor=plane
  return {world,origin:new Vector3(0,y,0),normal:new Vector3(.06,1,.08).normalize()}
}

test('Long charges shift weight through the hips, ribs and free limbs without sliding the contacts',()=>{
  const {rig,groups,pads,update,transform,palette}=makeProbe()
  try{
    for(const level of [1,2]){
      const {world,origin,normal}=ramp(level===2)
      const s=new Motion(world)
      s.teleport(origin,north)
      s.level=level
      const c:Clock={time:0,heading:0,bank:0,stride:0,previousSide:-1}
      const support=level===1?[groups[0],groups[1],...pads]:[groups[0],groups[1]]
      const anchors=new Map<string,Vector3>()
      const bounds=['pelvis','head','wrist_L','lowerleg_R'].map(name=>({name,box:new Box3()}))
      for(let frame=0;frame<=360;frame++){
        s.update(1/60,{move:still,forward:north,boost:true})
        c.time+=1/60
        // Looking a little to either side must not orbit the planted toes.
        c.heading=frame<45?0:.29*Math.sin((frame-45)*.036)
        resetScratch()
        movement(rig,s,c)
        if(frame<60)continue
        const facing=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-c.heading)
        const at=(name:string)=>rig.at(name).position.clone().applyQuaternion(rig.orientation)
          .add(rig.base).applyQuaternion(facing)
        for(const {name,box} of bounds)box.expandByPoint(at(name))
        const pins=level===1?['toe_L','toe_R','finger3-3_R']:['toe_L','toe_R']
        for(const name of pins){
          const pt=at(name).projectOnPlane(normal)
          if(frame===60)anchors.set(name,pt)
          else assert.ok(pt.distanceTo(anchors.get(name)!)<.0001,name+' slid')
        }
        if(frame%20)continue
        update()
        const axis=normal.clone().applyQuaternion(facing.invert())
        for(const group of support){
          const low=group.reduce((min,j)=>Math.min(min,transform(j).dot(axis)),Infinity)
          assert.ok(Math.abs(low)<.003,'support gap '+low)
        }
      }
      assert.equal(s.anchors.length,level===1?0:2)
      for(const {name,box} of bounds){
        const span=box.getSize(new Vector3()).length()
        assert.ok(span>(name==='wrist_L'?.148:.056),name+' motion '+span)
      }
    }
  }finally{palette.depth.dispose()}
})

test('Each split web sights its own cartridge, transfers to the closed glove and pulls along the forearm',()=>{
  for(const hz of [30,120])for(const air of [false,true]){
    const {player,joint}=probe()
    const s=new Motion(avenue())
    s.teleport(new Vector3(0,air?46:0,0),north)
    s.level=2
    const shots=new Set<number>(),caught=new Set<number>()
    try{
      for(let k=-hz/5;k<hz*1.6;k++){
        s.update(1/hz,{forward:north,move:still,boost:k>=0})
        player.update(1/hz,s)
        if(k<0)continue
        for(const line of s.anchors){
          if(line.age<line.windup!)continue
          const side=suffix(line.side)
          const arm=joint('upperarm'+side),wrist=joint('wrist'+side)
          const socket=player.wrist(line.side,new Vector3())
          const aim=line.point.clone().sub(socket)
          if(line.age<line.flight!){
            assert.ok(socket.clone().sub(arm).angleTo(aim)<.002)
            assert.ok(wrist.distanceTo(arm)>.5)
            shots.add(line.side)
          }
          if(line.age<.84)continue
          const palm=joint('finger3-1'+side).lerp(joint('finger3-2'+side),gripContact)
          assert.ok(socket.distanceTo(palm)<.00001)
          const forearm=wrist.clone().sub(joint('lowerarm'+side))
          assert.ok(forearm.angleTo(aim)<.027)
          assert.ok(wrist.distanceTo(arm)<.453)
          const head=joint('head')
          const cable=new Line3(socket,line.point)
          assert.ok(cable.closestPointToPoint(head,true,new Vector3()).distanceTo(head)>.24)
          caught.add(line.side)
        }
      }
      assert.equal(shots.size,2)
      assert.equal(caught.size,2)
    }finally{player.dispose()}
  }
})

test('The blended soles clear the actual incline on entry and through the launch impulse',()=>{
  for(const level of [1,2])for(const roof of [false,true]){
    const {world,origin,normal}=ramp(roof)
    const {player,mesh,joint,sample}=probe(),skin=sample()
    const s=new Motion(world)
    s.teleport(origin,north)
    s.level=level
    let hand=0,high=0
    try{
      for(let k=-25;k<224;k++){
        s.update(1/120,{forward:north,move:still,boost:k>=0&&k<192})
        player.update(1/120,s)
        if(k<0)continue
        skin.update()
        const axis=normal.clone().applyQuaternion(mesh.getWorldQuaternion(new Quaternion()).invert())
        const gap=skin.supportAlong(axis)+mesh.getWorldPosition(new Vector3()).sub(origin).dot(normal)
        assert.ok(gap>-.001,'sole depth '+gap)
        if(k>52&&k<192)assert.ok(gap<.003)
        const wrist=joint('wrist_R').sub(s.pos)
        if(k===191)hand=wrist.y
        if(s.mode==='burst')high=Math.max(high,wrist.y)
      }
      assert.equal(s.mode,'burst')
      assert.ok(high-hand>.23)
      assert.ok(joint('wrist_R').z-s.pos.z<-.86)
    }finally{skin.depth.dispose();player.dispose()}
  }
})

test('The elbows unwind through launch without reversing as the arms straighten',()=>{
  const {rig}=suit()
  for(const level of [1,2])for(const air of [false,true]){
    const s=new Motion(avenue())
    s.teleport(new Vector3(0,air?46:0,0),north)
    s.level=level
    const c:Clock={time:0,heading:0,bank:0,stride:0,previousSide:-1}
    const last=new Map<string,Quaternion>()
    for(let k=-120;k<31;k++){
      c.time+=1/120
      s.update(1/120,{forward:north,move:still,boost:k<0})
      if(k< -1)continue
      resetScratch()
      movement(rig,s,c)
      if(k===-1)continue
      assert.equal(s.mode,'burst')
      // Check the authored rotations before the visible rig's rate cap.
      for(const name of ['upperarm_L','upperarm_R','lowerarm_L','lowerarm_R']){
        const rotation=rig.at(name).local,prior=last.get(name)
        if(prior)assert.ok(rotation.angleTo(prior)*120<20.4,name+' at '+s.age)
        last.set(name,rotation.clone())
      }
    }
  }
})

test('A held charge can touch down mid-draw without stepping the pelvis to a new pose',()=>{
  for(const level of [1,2]){
    const {player,joint}=probe()
    const s=new Motion(avenue())
    s.teleport(new Vector3(0,4,0),north)
    s.level=level
    s.setVelocity(new Vector3(0,-13,-2))
    let prior:Vector3|undefined
    try{
      for(let k=0;k<164;k++){
        s.update(1/120,{forward:north,move:still,boost:true})
        player.update(1/120,s)
        const hips=joint('pelvis').sub(s.pos)
        if(prior)assert.ok(hips.distanceTo(prior)<.047)
        prior=hips
      }
      assert.ok(s.grounded&&s.mode==='charge'&&prior!.y<.64)
    }finally{player.dispose()}
  }
})
