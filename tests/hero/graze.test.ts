import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Vector3} from 'three'
import {Motion} from '../../src/motion'
import {facades,type Facade} from '../../src/motion/facades'
import {SIDES,type Side} from '../../src/hero/pose'
import {block,city} from '../motion/fixtures'
import {probe} from './player'

// Leave the line at 40 m/s. A short wall ends just beyond the point
// where the shoulder catches it. Extend the same wall for a full run.
function release(side:Side,hand:Side,length:number){
  const x=.4+12*.26
  const world=city([block(1,side===1?x:-x-15,-length,15,40+length,140)])
  const m=new Motion(world)
  const velocity=new Vector3(side*12,0,-38),forward=velocity.clone().normalize()
  m.teleport(new Vector3(0,80,38*.26),forward)
  m.setVelocity(velocity)
  m.mode='swing'
  m.anchors.push({side:hand,buildingId:2,age:1.4,length:37,tension:.7,point:new Vector3(hand*15,110,28)})
  return {m,world,x,input:{move:forward,forward}}
}

test('A glancing wall impulse leaves the rider in continuous flight on either lead',()=>{
  const bones=['pelvis','head','wrist_L','wrist_R','foot_L','foot_R']
  for(const hz of [24,30,60,90,120,144])for(const side of SIDES)for(const hand of SIDES){
    const {m,world,input}=release(side,hand,.4)
    const {player,mesh,joint,sleeveGap,sample}=probe(),skin=sample()
    const walls:Facade[]=[],dt=1/hz,steps=Math.ceil(120/hz)
    const last=bones.map(()=>new Vector3()),speed=bones.map(()=>new Vector3())
    const label=hz+' Hz, wall '+side+', hand '+hand
    let contact=0,nearest=Infinity
    try{
      player.update(dt,m)
      for(let k=1;k<=Math.round(hz*.43);k++){
        for(let j=0;j<steps;j++)m.update(dt/steps,input)
        const {mode}=m,velocity=m.vel.clone()
        player.update(dt,m)
        assert.ok(m.mode===mode&&m.vel.equals(velocity)&&player.root.position.equals(m.pos),label)
        if(mode==='wallrun')contact+=dt
        if(facades(world,m.pos,walls,1.7)){
          const {normal,gap}=walls[0]
          const inv=mesh.getWorldQuaternion(new Quaternion()).invert()
          const origin=mesh.getWorldPosition(new Vector3()).sub(m.pos)
          skin.update()
          nearest=Math.min(nearest,gap+origin.dot(normal)+skin.supportAlong(normal.clone().applyQuaternion(inv)))
          assert.ok(Math.min(sleeveGap(1),sleeveGap(-1))>.19,label+' sleeve through mask')
        }
        for(const [i,name] of bones.entries()){
          const p=joint(name).sub(m.pos),v=p.clone().sub(last[i]).multiplyScalar(hz)
          if(k*dt>.17){
            assert.ok(v.length()<[3.5,6,10,10,5.5,5.5][i],label+' excess speed at '+name)
            assert.ok(v.distanceTo(speed[i])<5.5,label+' jolt at '+name)
          }
          speed[i].copy(v)
          last[i].copy(p)
        }
      }
      assert.ok(contact>0&&contact<.075&&m.mode==='fall',label)
      assert.ok(nearest>=-.0011&&nearest<.24,label+' shell gap '+nearest)
    }finally{skin.depth.dispose();player.dispose()}
  }
})

test('A continuing facade receives the hand and foot as the wall run begins',()=>{
  for(const side of SIDES){
    const {m,x,input}=release(side,side,25)
    const {player,joint}=probe()
    const suffix=side===1?'_R':'_L'
    let hand=Infinity,foot=Infinity
    try{
      player.update(1/60,m)
      for(let k=0;k<27;k++){
        m.update(1/120,input)
        m.update(1/120,input)
        player.update(1/60,m)
        if(m.mode==='wallrun'&&m.age<.04){
          hand=Math.min(hand,x-side*joint('finger3-3'+suffix).x)
          foot=Math.min(foot,x-side*joint('toe'+suffix).x)
        }
      }
      assert.ok(m.mode==='wallrun'&&m.age>.12)
      assert.ok(hand<.105&&foot<.105,JSON.stringify({side,hand,foot}))
    }finally{player.dispose()}
  }
})
