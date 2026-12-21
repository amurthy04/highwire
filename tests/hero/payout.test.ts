import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {north,block,city} from '../motion/fixtures'
import {probe} from './player'

test('Payout carries the free hand off and back to a moving line as the second knee drives through',()=>{
  for(const side of [-1,1])for(const hz of [24,30,60,120,144]){
    const m=new Motion(city([block(1,side>0?47.5:-77.5,-172,30,25,242)]))
    const {player,joint}=probe(),dt=1/hz,back=north.clone().negate()
    m.teleport(new Vector3(0,142,0),north)
    m.setVelocity(new Vector3(0,-23.5,-29.8))
    const free=side>0?'_L':'_R'
    let lo=1,hi=-1,drop=1,grasp=0,speed=0,accel=0
    let last:Vector3|undefined,prev:Vector3|undefined
    try{
      for(let i=0;i<5*hz;i++){
        m.update(dt,{forward:north,move:back,swing:true})
        player.update(dt,m)
        if(i<2*hz)continue
        const line=m.anchors[0]
        assert.equal(line?.side,side)
        const arm=joint('wrist'+free).sub(joint('pelvis'))
        const knees=side*(joint('lowerleg_L').y-joint('lowerleg_R').y)
        lo=Math.min(lo,knees)
        hi=Math.max(hi,knees)
        const held=player.poseTiming.handover??0
        drop=Math.min(drop,held)
        if(drop<.42)grasp=Math.max(grasp,held)
        if(last){
          const v=arm.clone().sub(last).multiplyScalar(hz)
          speed=Math.max(speed,v.length())
          if(prev)accel=Math.max(accel,prev.distanceTo(v)*hz)
          prev=v
        }
        last=arm
      }
      // On the second half of the same arc both legs take a turn. The
      // original pose kept one knee up for the entire 3-second sample.
      assert.ok(lo<-.22&&hi>.22,'knee heights '+[lo,hi])
      assert.ok(drop<.35&&grasp>.96,'lower hand did not come off and rejoin')
      assert.ok(speed<6.6&&accel<105,'abrupt wrist return at '+hz+'Hz '+[speed,accel])
    }finally{player.dispose()}
  }
})
