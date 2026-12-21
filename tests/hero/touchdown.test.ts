import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Quaternion,Vector3} from 'three'
import {type Clock,movement} from '../../src/hero/movement'
import {SIDES,resetScratch} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {block,city,north,still} from '../motion/fixtures'
import {motion,suit} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

const up=new Vector3(0,1,0)
const clock=(heading=0):Clock=>({heading,stride:0,time:0,bank:0,previousSide:1})

test('The staggered boots and all five glove pads load the pavement, including against angled glass',()=>{
  const {rig,groups,pads,palette,minimumHeights,transform,update}=makeProbe()
  try{
    for(const [impact,gap,offset] of [[13,0,0],[51,0,0],[31,.4,.76],[45,.485,-.71]]){
      const normal=new Vector3(.8,0,.6)
      const c=clock(Math.atan2(-normal.x,normal.z)+offset)
      const n=normal.clone().applyAxisAngle(up,c.heading)
      const s=motion({mode:'land',impact,vel:new Vector3(),
        landingWall:gap?{normal,gap,contact:1}:undefined})
      const pinned:Vector3[]=[]
      for(const phase of [0,.16,.326,.38,.414,.562,.685,.788,.863,.937,1]){
        resetScratch()
        s.phase=phase
        movement(rig,s,c)
        update()
        const feet=minimumHeights()
        assert.ok(Math.min(...feet)>-.002,'floor at '+phase)
        assert.ok(Math.min(feet[0],feet[1])<.003,'both soles lifted at '+phase)
        const load=phase>.32&&phase<.42
        if(load){
          assert.ok(Math.max(feet[0],feet[1])<.002)
          assert.ok(feet[3]>.008&&feet[2]>.15)
          for(const [j,pad] of pads.entries()){
            const low=new Vector3(0,1,0)
            for(const i of pad){
              const pos=transform(i)
              if(pos.y<low.y)low.copy(pos)
            }
            assert.ok(Math.abs(low.y)<.001,'finger '+(j+1)+' at '+phase)
            pinned[j]??=low.clone()
            assert.ok(low.distanceTo(pinned[j])<.001,'slipping finger '+(j+1))
          }
        }
        if(gap){
          const depth=groups.map(g=>g.reduce((d,i)=>Math.min(d,gap+transform(i).dot(n)),2))
          assert.ok(Math.min(...depth)>-.0015,'wall at '+phase)
          assert.ok(depth[6]>.036)
          if(load)assert.ok(Math.abs(depth[4])<.0015)
          if(phase>.55&&phase<.8)assert.ok(depth[4]>.06)
        }
      }
    }
  }finally{palette.depth.dispose()}
})

test('The released glove folds in when the runner turns across the face of a building',()=>{
  const {rig,groups,palette,transform,update}=makeProbe()
  try{
    const c=clock(.8)
    const normal=new Vector3(0,0,1)
    const n=normal.clone().applyAxisAngle(up,c.heading)
    const gap=.69
    const s=motion({mode:'land',impact:39,vel:new Vector3(6.5,0,0),
      landingWall:{normal,gap,contact:.2}})
    for(const phase of [.62,.67,.71,.75,.79,.83]){
      resetScratch()
      s.phase=phase
      movement(rig,s,c)
      update()
      const clearance=groups[4].reduce((d,i)=>Math.min(d,gap+transform(i).dot(n)),2)
      assert.ok(clearance>.005,'fingers in wall at '+phase)
    }
  }finally{palette.depth.dispose()}
})

test('Compression precedes the head lift, push and recovery step, with both gloves clear of the thighs',()=>{
  const {rig}=suit()
  for(const [impact,speed,contact] of [[13,0,0],[45,0,1],[29,4.5,.5],[45,10.5,0],[13,10.5,0]]){
    const s=motion({mode:'land',impact,vel:new Vector3(0,0,-speed),
      landingWall:contact?{normal:new Vector3(0,0,1),gap:.74-.25*contact,contact}:undefined})
    const prior=new Map<string,Quaternion>()
    let gaze=0,hips=0
    for(let k=0;k<=120;k++){
      resetScratch()
      s.phase=k/120
      movement(rig,s,clock())
      const look=new Vector3(0,0,-1).applyQuaternion(rig.head.rotation)
      if(k===36){
        hips=rig.base.y
        gaze=look.y
        assert.ok(hips<.402&&gaze<-.36)
        assert.ok(rig.at('lowerleg_L').position.y-rig.at('lowerleg_R').position.y>.25)
      }
      if(k===57){
        assert.ok(look.y>gaze+.15)
        assert.ok(rig.base.y<hips+.055)
      }
      if(k===85){
        assert.ok(rig.base.x<-.05)
        assert.ok(rig.at('foot_R').position.y>rig.at('foot_L').position.y+.046)
      }
      for(const [name,joint] of rig.joints){
        const prev=prior.get(name)
        if(prev)assert.ok(prev.angleTo(joint.local)<.146,name+' snapped at '+s.phase)
        prior.set(name,joint.local.clone())
      }
      for(const i of SIDES){
        const arm=rig.arms.get(i)!,leg=rig.legs.get(i)!
        const thigh=new Line3(leg.upper.position,leg.lower.position)
        for(const j of [arm.end,arm.lower,...rig.hands.get(i)!.digits.map(d=>d.bones[2])]){
          const gap=thigh.closestPointToPoint(j.position,true,new Vector3()).distanceTo(j.position)
          assert.ok(gap>.12,'glove met thigh at '+s.phase)
        }
      }
    }
    assert.ok(rig.base.y>.9)
    const stride=rig.at('foot_R').position.z-rig.at('foot_L').position.z
    if(!speed)assert.ok(stride>.2)
    if(speed>9)assert.ok(stride<-.75)
  }
})

test('A live vertical fall arrests on the street or against glass and recovers into idle or a running start',()=>{
  const {player,joint,sample,mesh}=probe(),skin=sample()
  try{
    for(const hz of [30,60,120])for(const stop of ['street','glass','run']){
      const glass=stop==='glass'
      const m=new Motion(city(glass?[block(1,-40,-9,80,9,90)]:[]))
      m.teleport(new Vector3(0,16,glass?.4:0),north)
      m.setVelocity(new Vector3(0,-39,0))
      let low=Infinity,high=0,frames=0,landed=false,prior=Infinity
      let fixed:Vector3|undefined
      for(let i=0;i<2*hz;i++){
        m.update(1/hz,{forward:north,move:landed&&stop==='run'?north:still})
        player.update(1/hz,m)
        if(m.mode!=='land'){
          if(landed)break
          continue
        }
        landed=true
        assert.ok(!m.skid&&!m.rollout)
        assert.equal(!!m.landingWall,glass)
        const y=joint('pelvis').y
        low=Math.min(low,y)
        assert.ok((y-prior)*hz<5.2,'abrupt rise')
        high=prior=y
        skin.update()
        const base=mesh.getWorldPosition(new Vector3())
        const inv=mesh.getWorldQuaternion(new Quaternion()).invert()
        assert.ok(base.y+skin.supportAlong(up.clone().applyQuaternion(inv))>-.002)
        if(glass)assert.ok(base.z+skin.supportAlong(new Vector3(0,0,1).applyQuaternion(inv))>-.002)
        if(m.phase<.31||m.phase>.434)continue
        const hand=joint('wrist_R')
        fixed??=hand.clone()
        assert.ok(Math.abs(hand.y-.112)<.003)
        assert.ok(hand.distanceTo(fixed)<.012)
        if(glass)assert.ok(Math.abs(joint('wrist_L').z-.112)<.004)
        frames++
      }
      assert.equal(m.mode,stop==='run'?'run':'idle')
      assert.ok(frames>=Math.max(1,Math.floor(.032*hz)))
      assert.ok(low<.405&&high>.88)
    }
  }finally{skin.depth.dispose();player.dispose()}
})
