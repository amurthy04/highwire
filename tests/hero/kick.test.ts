import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {avenue,north,still} from '../motion/fixtures'
import {probe} from './player'

test('Opening the grip preserves arm, head, trunk and leg motion through a kick at every phase',()=>{
  const bones=['wrist_L','wrist_R','head','spine02','foot_L','foot_R','pelvis']
  const hold={swing:true,move:still,forward:north}
  for(const hz of [24,30,60,90,120,144])for(const time of [.58,1.5,2.21]){
    const {player,joint,sleeveGap}=probe(),dt=1/hz
    const m=new Motion(avenue(42,215,32))
    m.teleport(new Vector3(0,74,0),north)
    m.setVelocity(new Vector3(0,-9,-28))
    try{
      for(let i=0;i<time*hz;i++){m.update(dt,hold);player.update(dt,m)}
      const previous=bones.map(name=>joint(name).sub(m.pos))
      const velocity=bones.map(()=>new Vector3())
      let before=0,after=0,release=false
      for(let i=0;i<.6*hz;i++){
        m.update(dt,{...hold,swing:false,jump:i===0})
        player.update(dt,m)
        if(m.kickResult)release=true
        const hands=joint('wrist_L').distanceTo(joint('wrist_R'))
        if(m.webDraw)before=Math.max(before,hands)
        if(release)after=Math.max(after,hands)
        assert.ok(Math.min(sleeveGap(1),sleeveGap(-1))>.148,'glove swept through mask')
        for(const [n,name] of bones.entries()){
          const point=joint(name).sub(m.pos)
          const v=point.clone().sub(previous[n]).multiplyScalar(hz)
          assert.ok(v.length()<6.4,name+' speed '+v.length())
          if(i){
            const accel=velocity[n].distanceTo(v)*hz
            assert.ok(accel<[157,157,102,45,140,161,25][n],name+' acceleration '+accel+' at '+hz+' Hz, kick at '+time)
          }
          previous[n]=point
          velocity[n]=v
        }
      }
      assert.ok(release&&after>1.16)
      if(time===1.5)assert.ok(before<.22,'early hand peel during the two-handed pull')
    }finally{player.dispose()}
  }
})
