import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Quaternion,Vector3} from 'three'
import {movement} from '../../src/hero/movement'
import {resetScratch,SIDES,suffix} from '../../src/hero/pose'
import {trickChoice} from '../../src/motion/tricks'
import type {MotionState} from '../../src/motion'
import {motion,suit} from './fixture'
import {probe} from './player'

const directions=[-1,0,1].flatMap(horizontal=>[-1,0,1].map(vertical=>({horizontal,vertical})))
function start(s:MotionState,direction:typeof directions[number],chain:number){
  const move=trickChoice({forward:s.forward,move:new Vector3(),...direction},chain-1)
  s.mode='trick'
  s.trickChain=chain
  s.trickAxis=move.axis
  s.trickForm=move.form
  s.trickSpin=move.spin
  return move
}

test('All six trick forms share the handoff and stay within the shoulder speed limit',()=>{
  const {rig}=suit()
  const forms=new Set()
  for(const direction of directions){
    const s=motion({mode:'trick',grounded:false})
    const prior=new Map<number,Quaternion>()
    for(const chain of [1,2]){
      const move=start(s,direction,chain)
      forms.add(move.form)
      for(let k=0;k<=120;k++){
        resetScratch()
        s.phase=k/120
        movement(rig,s,{time:s.phase,stride:0,bank:0,heading:0,previousSide:1})
        for(const i of SIDES){
          const arm=rig.arms.get(i)!
          const old=prior.get(i)
          if(old){
            const step=old.angleTo(arm.upper.local)
            assert.ok(step<(k===0?1e-6:20.4*move.duration/120),move.label+' shoulder at '+k)
          }
          prior.set(i,arm.upper.local.clone())
          if(k===60){
            const wrist=arm.end.position
            if(move.form==='star'||move.form==='layout')assert.ok(wrist.y>rig.head.position.y)
            else if(move.spin)assert.ok(i===move.spin?wrist.y>.35:wrist.y<.16)
            else assert.ok(wrist.z<-.49)
          }
        }
      }
    }
  }
  assert.equal(forms.size,6)
})

test('A rising swing carries the visible body straight into the requested rotation',()=>{
  // The Midtown upswing 4.75 s after starting the dive route, expressed
  // in the rider's heading. Blending the frame back to upright used to
  // pitch the torso forward by 41 degrees before a requested backflip.
  for(const hz of [24,60,120])for(const [horizontal,vertical] of [[0,0],[0,1],[-1,0],[1,0]]){
    const {player,joint}=probe(),dt=1/hz
    const line={point:new Vector3(5.86,51.62,18.33),side:1 as const,length:53.86,
      age:2.425,buildingId:1,tension:.789,flight:.099}
    const s=motion({mode:'swing',age:line.age,grounded:false,anchors:[line],lineExit:1.45,
      vel:new Vector3(.07,15.27,-36.86)})
    try{
      player.update(dt,s)
      const trunk=()=>joint('head').sub(joint('pelvis')).normalize()
      assert.ok(trunk().z>.3,'leaning back on release')
      s.anchors=[]
      const move=start(s,{horizontal,vertical},1)
      const axis=new Vector3(horizontal?0:vertical?-1:1,0,-horizontal)
      const projected=()=>trunk().projectOnPlane(axis).normalize()
      let last=projected(),reverse=0,turn=0,early=0
      for(let i=0;i<=Math.ceil(hz*move.duration);i++){
        s.age=i*dt
        s.phase=Math.min(1,s.age/move.duration)
        player.update(dt,s)
        const now=projected()
        const step=Math.atan2(axis.dot(new Vector3().crossVectors(last,now)),last.dot(now))
        if(s.age<.16){
          reverse+=Math.max(0,-step)
          early=Math.max(early,Math.abs(step)*hz)
        }
        turn+=step
        last=now
      }
      const label=move.label+' at '+hz+' Hz'
      assert.ok(reverse<.05,label+' reversed '+reverse+' rad')
      assert.ok(early<14,label+' initial speed '+early+' rad/s')
      assert.ok(turn>5&&turn<7.7&&trunk().y>.94,label+' incomplete turn '+turn)
    }finally{player.dispose()}
  }
})

test('Releasing a swing into a spin keeps the rendered elbows and gloves clear of the torso',()=>{
  // Check the actual rate-limited joints. The left wrist used to cross
  // the sternum on frames 25–28 of a barrel roll at 60 Hz.
  for(const hz of [24,60,120])for(const direction of directions){
    const {player,joint}=probe()
    const line={point:new Vector3(-15,64,-13),side:-1 as const,length:64,age:1.62,
      buildingId:1,tension:.81,flight:.163}
    const s=motion({mode:'swing',age:1.57,grounded:false,vel:new Vector3(0,12,-26),anchors:[line]})
    try{
      player.update(1/hz,s)
      s.anchors=[]
      s.age=0
      for(const chain of [1,2]){
        const move=start(s,direction,chain)
        for(let k=0;k<hz*move.duration;k++){
          s.phase=k/(hz*move.duration)
          player.update(1/hz,s)
          s.age+=1/hz
          const ribs=new Line3(joint('spine04'),joint('spine01').lerp(joint('neck01'),.53))
          const gap=(pt:Vector3)=>ribs.closestPointToPoint(pt,true,new Vector3()).distanceTo(pt)
          for(const i of SIDES){
            const id=suffix(i)
            const wrist=joint('wrist'+id),elbow=joint('lowerarm'+id),upper=joint('upperarm'+id)
            assert.ok(gap(wrist)>.21&&gap(joint('finger3-1'+id))>.21&&gap(elbow)>.21,
              move.label+' arm against chest at '+k+', '+hz+' Hz')
            const flex=elbow.clone().sub(upper).angleTo(wrist.clone().sub(elbow))
            assert.ok(flex<2.24,move.label+' elbow overfolded at '+k)
          }
        }
      }
    }finally{player.dispose()}
  }
})
