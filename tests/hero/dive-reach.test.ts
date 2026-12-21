import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Vector3} from 'three'
import {movement,type Clock} from '../../src/hero/movement'
import {resetScratch,SIDES,suffix} from '../../src/hero/pose'
import {ChaseCamera} from '../../src/engine/camera'
import type {Control} from '../../src/engine/input'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {Motion,surfaceHeight} from '../../src/motion'
import {START} from '../../src/world/landmarks/perch'
import {block,city,north} from '../motion/fixtures'
import {midtown} from '../motion/midtown'
import {motion,suit} from './fixture'
import {probe} from './player'

test('A forecast on either side turns the leading elbow, knees and gloves continuously into a cast',()=>{
  const {rig}=suit()
  for(const previousSide of SIDES)for(const side of SIDES)for(const age of [.7,1.39,2.4,4.65]){
    const s=motion({mode:'dive',grounded:false,vel:new Vector3(0,-14-12*age,-23)})
    const c:Clock={time:0,stride:0,heading:0,bank:.19*side,previousSide,reachHand:side}
    const point=new Vector3(8*side,15,-61)
    const prior=new Map<string,Quaternion>()
    for(let k=0;k<=40;k++){
      resetScratch()
      s.age=age+k/120
      c.time=s.age+2.9
      c.reach=k/40
      if(k)s.nextGrip={point,side,tension:0,age:0,length:point.length(),buildingId:1}
      movement(rig,s,c)
      for(const i of SIDES){
        const arm=rig.arms.get(i)!,hand=rig.hands.get(i)!
        const forearm=arm.end.position.clone().sub(arm.lower.position)
        const fingers=hand.forward.clone().applyQuaternion(arm.end.rotation)
        assert.ok(fingers.angleTo(forearm)<.63,'wrist folded during the reach')
        // Check solver targets directly. The final speed cap could hide
        // a pole reversal for several frames while the glove catches up.
        for(const [part,limit] of [['upperarm',.23],['lowerarm',.16],['wrist',.11],['upperleg',.11]] as const){
          const id=part+suffix(i),rotation=rig.at(id).local
          const old=prior.get(id)
          if(old)assert.ok(old.angleTo(rotation)<limit,id+' at '+k+', starting age '+age)
          prior.set(id,rotation.clone())
        }
      }
    }
    const arm=rig.arms.get(side)!
    const reach=arm.end.position.clone().sub(arm.upper.position).applyQuaternion(rig.orientation)
    assert.ok(reach.angleTo(point.clone().sub(new Vector3(0,1.31,0)))<.001)
  }
})

test('A late turn or obstruction replans the live cast without swapping arms mid-reach',()=>{
  const first=block(1,12,-130,25,75,200),second=block(2,34,-49,20,13,196)
  const open=city([first,second])
  // A screen between the glove and the first facade leaves another
  // viable right-handed shot about thirty degrees farther out.
  const screen={...block(9,1,-41,7,6,184),anchorable:false}
  const detour=city([first,second,screen]),closed=city([first,screen])
  for(const hz of [24,60,120])for(const route of ['straight','turn','detour','closed','cancel']){
    let world=open,change=false,shots=0
    const s=new Motion({...open,query:(...args)=>world.query(...args)},e=>{if(e.type==='attach')shots++})
    s.teleport(new Vector3(0,82,0),north)
    s.setVelocity(new Vector3(0,-24,-16))
    const {player,joint}=probe()
    let fired=false
    try{
      for(let k=0;k<1.83*hz;k++){
        const prior=s.reachLead
        if(!change&&prior>.94){
          assert.equal(s.nextGrip?.buildingId,1)
          assert.equal(s.nextGrip?.side,1)
          change=true
          if(route==='detour')world=detour
          if(route==='closed')world=closed
        }
        const cancel=change&&route==='cancel'
        const forward=change&&route==='turn'?new Vector3(.765,0,-.644).normalize():north
        s.update(1/hz,{move:forward,forward,swing:!cancel,dive:true})
        player.update(1/hz,s)
        if(cancel){
          assert.ok(prior>=s.reachLead&&prior-s.reachLead<3.2/hz,'arm dropped on release')
          assert.equal(!!s.nextGrip,s.reachLead>0)
        }
        if(s.mode==='dive'&&s.reachLead>0){
          assert.equal(s.nextGrip?.buildingId,1)
          assert.equal(s.nextGrip?.side,1)
        }
        const line=s.anchors[0]
        if(!line)continue
        assert.ok(!cancel&&route!=='closed','forecast fired through an obstruction or after cancellation')
        assert.equal(line.buildingId,route==='detour'?2:1)
        assert.equal(line.side,route==='turn'?-1:1)
        assert.equal(!!line.windup,route!=='straight')
        if(line.age<(line.windup??0)){
          assert.equal(shots,0)
          continue
        }
        const wrist=joint('wrist'+suffix(line.side))
        const arm=wrist.clone().sub(joint('upperarm'+suffix(line.side))).normalize()
        assert.ok(arm.dot(line.point.clone().sub(wrist).normalize())>.97,route+' at '+hz+' Hz')
        fired=true
        if(line.age>=line.flight!)break
      }
      assert.ok(change)
      assert.equal(fired,route!=='closed'&&route!=='cancel')
      assert.equal(shots,Number(fired))
    }finally{player.dispose()}
  }
})

test('Midtown turns clear the mask, aim before firing and leave room to reel over',async()=>{
  const world=await midtown(true)
  // Right strafe, early and late mouse reversals, then a 63 degree
  // turn followed by a double pull as soon as the strand takes load.
  const routes=[[110,0],[100,2.7],[130,2.7],[125,-2.7],[105,1.1]]
  for(const hz of [24,60,120])for(const [start,angle] of routes){
    const s=new Motion(world),camera=new ChaseCamera(world)
    const {player,joint,sleeveGap}=probe()
    const forward=new Vector3(START.dx,0,START.dz).normalize()
    s.teleport(new Vector3(START.x,surfaceHeight(world,START.x,START.z),START.z),forward,true)
    camera.resize(1920,1080)
    camera.reset(s)
    const input:Control={forward,move:new Vector3(),yaw:0,pitch:0,zoom:0,vertical:0,horizontal:0,
      strike:false,snare:false,surge:false}
    const reel=angle===1.1
    let lifted=0,preview=0,fired=false
    try{
      for(let k=0;k<(reel?4.25:2.8)*hz;k++){
        const t=k*60/hz
        input.vertical=+(t>=30)
        input.horizontal=+(!angle&&t>=start)
        input.swing=t>=30
        input.dive=t>=30&&(!reel||t<150)
        input.yaw=t>=start&&t<start+10?angle*6/hz:0
        input.glide=reel&&(t>=165&&t<170||t>=175)
        controlsAtPhysicsRate(1/hz,input,dt=>{camera.steer(dt,s,input);s.update(dt,input)})
        camera.update(1/hz,s)
        player.update(1/hz,s)
        if(s.nextGrip&&s.mode==='dive')preview=s.nextGrip.side
        const line=s.anchors[0]
        if(t>=start&&(!line||line.age<.28)){
          for(const side of SIDES)
            assert.ok(sleeveGap(side)>.15,'sleeve crossed mask at '+t+', turn '+angle)
        }
        if(line&&!fired&&line.age>=(line.windup??0)){
          const id=suffix(line.side),wrist=joint('wrist'+id)
          const aim=wrist.clone().sub(joint('upperarm'+id)).normalize()
          assert.ok(aim.dot(line.point.clone().sub(wrist).normalize())>.96,'off-axis shot at '+t)
          if(reel){
            assert.equal(line.side,preview)
            assert.equal(line.windup,0)
          }
          fired=true
        }
        assert.notEqual(s.mode,'wallrun')
        lifted=Math.max(lifted,player.inversion)
      }
      assert.ok(fired)
      if(reel)assert.ok(preview===-1&&lifted>.95)
    }finally{player.dispose()}
  }
})
