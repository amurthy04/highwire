import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { type Clock, movement } from '../../src/hero/movement'
import { type Pose, SIDES, type Side, resetScratch } from '../../src/hero/pose'
import { Motion } from '../../src/motion'
import { block, city, north, still } from '../motion/fixtures'
import { motion, suit } from './fixture'
import { makeProbe } from './skin'

const clock=(previousSide:Side,time=0,heading=0):Clock=>({previousSide,time,heading,bank:0,stride:0})
const marker=(p:Pose,name:string)=>p.at(name).position.clone().applyQuaternion(p.orientation).add(p.base)
const up=new Vector3(0,1,0)

test('On an oblique facade both soles and all five glove pads meet the glass while the mask stays clear',()=>{
  const {rig,groups,pads,transform,palette,update}=makeProbe()
  try{
    for(const side of SIDES)for(const gap of [.4,.6,.8]){
      for(const [across,vertical,charge,prep=0] of [[0,-6.7,0],[31,-42,0],[-27,-15,.44],[0,-2,1],[0,-40,0,1]]){
        resetScratch()
        const angle=side*1.27
        const facing=angle+side*.81
        const normal=new Vector3(0,0,1).applyAxisAngle(up,-angle)
        const vel=new Vector3(across,vertical,0).applyAxisAngle(up,-angle)
        const s=motion({mode:charge?'charge':'fall',grounded:false,braced:true,charge,vel,
          wallNormal:normal,braceGap:gap})
        movement(rig,s,{...clock(side,1.85,facing),prep})
        update()
        const wall=normal.clone().applyAxisAngle(up,facing)
        const min=(indices:number[])=>indices.reduce((d,i)=>Math.min(d,gap+transform(i).dot(wall)),3)
        for(const group of [...pads,groups[0],groups[1],groups[4],groups[5]]){
          assert.ok(Math.abs(min(group))<.001)
        }
        assert.ok(min(groups[6])>.215)
        for(const group of groups)assert.ok(min(group)>-.001)
        assert.ok(Math.abs(rig.orientation.angleTo(new Quaternion().setFromAxisAngle(up,facing-angle)))<.0001)
      }
    }
  }finally{palette.depth.dispose()}
})

test('A sliding brace draws down into a loaded stance with opposite hand and foot leading',()=>{
  const {rig}=suit()
  for(const side of SIDES){
    const previous=new Map<string,Quaternion>()
    const s=motion({mode:'fall',grounded:false,braced:true,braceGap:.4})
    let initial=0
    for(let frame=0;frame<=294;frame++){
      const time=frame/120
      resetScratch()
      s.vel.set(25*Math.sin(time*3.2),-46*Math.max(0,1-time*.76),0)
      s.mode=time>=.5?'charge':'fall'
      s.charge=Math.min(1,Math.max(0,(time-.5)/.84))
      movement(rig,s,clock(side,time))
      if(!frame)initial=rig.base.y
      if(frame===218)assert.ok(initial-rig.base.y>.13)
      for(const [name,bone] of rig.joints){
        const last=previous.get(name)
        if(last){
          assert.ok(last.angleTo(bone.local)<.09,name+' at '+time)
          last.copy(bone.local)
        }else previous.set(name,bone.local.clone())
      }
      for(const i of SIDES){
        const arm=rig.arms.get(i)!,leg=rig.legs.get(i)!
        const a=arm.end.position.clone().sub(arm.lower.position)
        const b=arm.upper.position.clone().sub(arm.lower.position)
        assert.ok(a.angleTo(b)>.89&&a.angleTo(b)<2.85)
        assert.ok(arm.end.position.distanceTo(rig.head.position)>.235)
        assert.ok(arm.lower.position.distanceTo(leg.lower.position)>.19)
      }
      const high=side>0?'_R':'_L',low=side>0?'_L':'_R'
      assert.ok(marker(rig,'wrist'+high).y-marker(rig,'wrist'+low).y>.17)
      assert.ok(marker(rig,'foot'+low).y-marker(rig,'foot'+high).y>.13)
    }
  }
})

test('A fast skid shifts weight between opposite limbs and gathers for landing without losing contact',()=>{
  const {rig,groups,pads,update,transform,palette}=makeProbe()
  const span=(values:number[])=>Math.max(...values)-Math.min(...values)
  try{
    for(const side of SIDES)for(const travel of SIDES){
      const s=motion({mode:'fall',grounded:false,braced:true,braceGap:.4,vel:new Vector3(travel*27,-7,0)})
      const c=clock(side)
      const wrist=side>0?'wrist_R':'wrist_L',boot=side>0?'foot_L':'foot_R'
      const hands:number[]=[],feet:number[]=[],turns:number[]=[],hips:number[]=[]
      let stagger=0
      for(let frame=0;frame<=104;frame++){
        c.time=frame/60
        c.prep=Math.max(0,(frame-90)/14)
        resetScratch()
        movement(rig,s,c)
        if(!c.prep){
          const hand=marker(rig,wrist).y,foot=marker(rig,boot).y
          if(frame&&(hand-hands[frame-1])*(foot-feet[frame-1])<0)stagger++
          hands.push(hand)
          feet.push(foot)
          hips.push(rig.base.y)
          turns.push(travel*new Vector3(0,0,-1).applyQuaternion(rig.chest.rotation).x)
        }
        if(frame%20===0||frame===104){
          update()
          const gap=(indices:number[])=>indices.reduce((d,j)=>Math.min(d,.4+transform(j).z),3)
          for(const group of [...pads,groups[0],groups[1],groups[4],groups[5]])
            assert.ok(Math.abs(gap(group))<.001)
          assert.ok(gap(groups[6])>.215)
        }
      }
      assert.ok(Math.min(...turns)>0&&span(turns)>.14)
      assert.ok(span(hands)>.12&&span(feet)>.08&&stagger>20)
      assert.ok(Math.min(...hips)-rig.base.y>.12)
      assert.ok(Math.min(...hands)-marker(rig,wrist).y>.13)
      assert.ok(marker(rig,wrist).y-marker(rig,side>0?'wrist_L':'wrist_R').y>.32)
    }
  }finally{palette.depth.dispose()}
})

test('A real wall catch keeps the boots loaded through a held R and frees only the hands on a split cast',()=>{
  const {rig,groups,update,transform,palette}=makeProbe()
  const dt=1/120
  try{
    for(const level of [1,2]){
      const s=new Motion(city([block(1,-65,-20,130,20,132)]))
      s.teleport(new Vector3(0,80,9),north)
      s.level=level
      s.setVelocity(new Vector3(0,-25,-43))
      const c=clock(1)
      let approach=false,held=0
      const previous=new Map<string,Quaternion>()
      for(let frame=0;frame<218;frame++){
        s.update(dt,{forward:north,move:still,boost:frame>=60})
        if(!s.braced)continue
        c.time=frame*dt
        resetScratch()
        movement(rig,s,c)
        if(s.braceGap>2){
          approach=true
          assert.ok(Math.abs(rig.base.z)<.22)
        }
        if(s.mode==='charge'){
          held++
          assert.equal(s.anchors.length,level===1?0:2)
          for(const [name,joint] of rig.joints){
            const old=previous.get(name)
            if(old){
              assert.ok(old.angleTo(joint.local)<.18,name+' at '+frame)
              old.copy(joint.local)
            }else previous.set(name,joint.local.clone())
          }
        }
        if(s.braceGap>.8||frame%13&&!(held>0&&held<27&&held%3===0))continue
        update()
        const distance=(group:number)=>groups[group].reduce((d,i)=>Math.min(d,s.braceGap!+transform(i).z),2)
        assert.ok(distance(6)>.21,'mask penetrated wall')
        for(const foot of [0,1])assert.ok(Math.abs(distance(foot))<.001)
        for(const glove of [4,5]){
          const d=distance(glove)
          if(!s.anchors.length)assert.ok(Math.abs(d)<.001)
          else if(s.charge>.42)assert.ok(d>.18)
          else assert.ok(d>-.001)
        }
      }
      assert.ok(approach&&held>130&&s.charge===1)
    }
  } finally{palette.depth.dispose()}
})

test('An oblique pair of high anchors clears both shoulders as the fingers close around the lines',()=>{
  const {rig}=suit()
  for(const side of SIDES)for(const [x,y,z] of [[7,16,-.4],[24,19,-.4],[11,3,40]]){
    const s=motion({mode:'charge',grounded:false,braced:true,braceGap:.4,vel:new Vector3(18,-6,0)})
    const prior=new Map<string,Quaternion>()
    for(let tick=0;tick<=64;tick++){
      const t=tick/120
      s.charge=t/.84
      s.anchors=SIDES.map(i=>({side:i,point:new Vector3(i*x,y,z),age:t,length:33,tension:1,buildingId:1}))
      resetScratch()
      movement(rig,s,clock(side,t))
      for(const [name,joint] of rig.joints){
        const old=prior.get(name)
        if(old){
          assert.ok(old.angleTo(joint.local)<.18,name+' at '+tick)
          old.copy(joint.local)
        }else prior.set(name,joint.local.clone())
      }
      for(const arm of rig.arms.values()){
        assert.ok(arm.end.position.distanceTo(rig.head.position)>.25)
        assert.ok(arm.end.position.distanceTo(arm.upper.position)>.23)
      }
    }
  }
})

test('An oblique slide keeps its tangent into a staggered stop with immediate jump or swing control',()=>{
  for(const side of SIDES)for(const hz of [24,60,120,144])for(const escape of ['','swing','jump']){
    const m=new Motion(city([block(1,side===1?.4:-4.4,-46,4,70,40)]))
    const aim=new Vector3(0,0,-1)
    m.teleport(new Vector3(0,1.2,0),aim)
    m.setVelocity(new Vector3(side*1.2,-6,-26))
    let duration=0,landed=false,ready=false
    for(let i=0;i<hz*1.3;i++){
      m.update(1/hz,{move:still,forward:aim})
      if(!landed&&m.mode==='land'){
        landed=true
        assert.ok(m.skid)
        assert.equal(m.skid.side,side)
        assert.ok(m.skid.gap>=.4&&m.skid.gap<.401)
      }
      if(m.mode==='land'){
        duration+=1/hz
        assert.ok(Math.abs(m.vel.x)<.0003)
        assert.ok(Math.abs(m.pos.x)<.0003)
        assert.ok(Math.abs(m.forward.x)<.02)
        if(duration>.09&&escape){
          m.update(1/hz,{move:still,forward:aim,[escape]:true})
          assert.ok(!m.grounded&&!m.skid)
          ready=true;break
        }
      }
      if(m.mode==='idle'&&landed){ready=!m.skid;break}
      assert.notEqual(m.mode,'run')
    }
    assert.ok(ready&&landed)
    if(!escape)assert.ok(duration>.5&&duration<.61)
  }
})

test('Boots stay on the ground while the inside hand rides the wall and then peels away',()=>{
  const {rig,groups,palette,transform,minimumHeights,update}=makeProbe()
  try{
    for(const side of SIDES)for(const phase of [.18,.26,.315,.42,.538,.64,.79,.89]){
      const normal=new Vector3(-side,0,0),gap=.4001
      const s=motion({mode:'land',phase,vel:new Vector3(0,0,-26*(1-phase)),impact:7,
        skid:{normal,side,speed:26,gap,contact:1},wallNormal:normal})
      resetScratch()
      movement(rig,s,clock(side))
      update()
      const feet=minimumHeights()
      assert.ok(Math.min(...feet)>-.002)
      assert.ok(Math.max(feet[0],feet[1])<.006)
      const clearance=groups.map(g=>g.reduce((min,i)=>Math.min(min,gap+transform(i).dot(normal)),5))
      assert.ok(Math.min(...clearance)>-.002)
      if(phase<=.315)assert.ok(Math.abs(clearance[side===1?5:4])<.002)
      if(phase>.7)assert.ok(clearance[side===1?5:4]>.07)
    }
  }finally{palette.depth.dispose()}
})
