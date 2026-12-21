import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {BodyDynamics} from '../../src/hero/dynamics'
import {movement,type Clock} from '../../src/hero/movement'
import {resetScratch,gripContact,SIDES,type Pose,type Side} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {avenue,north} from '../motion/fixtures'
import {motion,suit} from './fixture'
import {probe} from './player'

const at=(p:Pose,v:Vector3)=>v.clone().applyQuaternion(p.orientation).add(p.base)
function grip(p:Pose,i:Side) {
  const f=p.hands.get(i)!.digits[2].bones
  return at(p,f[0].position.clone().lerp(f[1].position,gripContact))
}

test('On an accelerating low side hook the knee leads change and the thorax extends without losing the line',()=>{
  // Velocity in the cast frame plus normalized tension, at thirds of a
  // second from an assisted diagonal hook across the Princeton lawns.
  const path=[
    [2.34,-4.32,-48.89,0],[5.03,-7.03,-47.68,.13],[6.01,-3.12,-47.32,.36],
    [5.68,4.72,-46.17,.42],[7.95,3.85,-46.76,.49],[11.82,2.65,-50.21,.74],
    [16.86,2.88,-55.32,1],[25.96,4.86,-60.34,1],[39.79,7.9,-61.7,1],[58.13,11.73,-56.24,1]
  ]
  for(const side of SIDES)for(const hz of [24,30,60,120,144]){
    const {rig}=suit()
    const c:Clock={time:0,stride:0,heading:0,bank:0,previousSide:side,response:new BodyDynamics()}
    const line={point:new Vector3(126.23*side,28.53,-119.06),age:0,length:176,tension:0,side,buildingId:29,flight:.293}
    const s=motion({mode:'swing',grounded:false,anchors:[line],lineExit:2})
    let min=1,max=-1,near=2,stretch=0,top=-1,bottom=2,pace=0
    const last=new Vector3()
    for(let k=0;k<=3*hz;k++){
      resetScratch()
      const t=k/hz,index=Math.min(8,Math.floor(t*3))
      const a=path[index],b=path[index+1]
      const val=(j:number)=>a[j]+(b[j]-a[j])*(3*t-index)
      if(k)s.pos.addScaledVector(s.vel,.5/hz)
      s.vel.set(side*val(0),val(1),val(2))
      if(k)s.pos.addScaledVector(s.vel,.5/hz)
      line.length=s.pos.distanceTo(line.point)
      line.tension=val(3)
      c.time=s.age=line.age=t
      c.heading=Math.atan2(s.vel.x,-s.vel.z)
      c.response!.advance(s,c.heading,1/hz,!k)
      movement(rig,s,c)
      const lead=at(rig,rig.legs.get(side)!.end.position)
      const free=at(rig,rig.legs.get(-side as Side)!.end.position)
      if(t>1.29){
        const dy=lead.y-free.y
        min=Math.min(min,dy);max=Math.max(max,dy)
        const mask=at(rig,rig.head.position)
        top=Math.max(top,mask.y);bottom=Math.min(bottom,mask.y)
        near=Math.min(near,lead.distanceTo(free))
        pace=Math.max(pace,lead.distanceTo(last)*hz)
        const hand=grip(rig,side)
        const other=grip(rig,-side as Side)
        const hook=line.point.clone().sub(s.pos).applyAxisAngle(new Vector3(0,1,0),c.heading)
        const axis=hook.sub(hand).normalize()
        stretch=Math.max(stretch,other.sub(hand).cross(axis).length())
      }
      last.copy(lead)
    }
    const stats=JSON.stringify({side,hz,min,max,near,pace,stretch,top,bottom})
    assert.ok(min<-.21&&max>.21&&near>.25&&pace<6.5,stats)
    assert.ok(stretch<.003&&top-bottom>.14,stats)
  }
})

test('The unweighted glove comes free ahead of the tangent, keeping the loaded wrist on the web',()=>{
  for(const hz of [30,60,120]){
    const m=new Motion(avenue(46,240,20))
    m.teleport(new Vector3(0,160,0),north,false)
    m.setVelocity(new Vector3(0,-40,-20))
    const {player,joint}=probe()
    let spread=0,both=0,exited=false,progress=0,elapsed=0
    const dt=1/hz,last=new Vector3()
    for(let k=0;k<hz*8;k++){
      m.update(dt,{forward:north,move:north,dive:true,swing:true})
      player.update(dt,m)
      const a=m.anchors[0]
      if(!a){if(elapsed){exited=true;break}continue}
      elapsed=a.age
      const hand=player.wrist(a.side,new Vector3())
      const free=joint(a.side===1?'wrist_L':'wrist_R')
      const grip=player.poseTiming.handover??0
      if(a.age>1.32){
        assert.ok(joint('head').distanceTo(hand)>.19)
        if(m.lineExit>.96&&grip>.995)both+=dt
        if(m.lineExit<.4&&grip<.6)spread=Math.max(spread,free.distanceTo(hand))
        progress=Math.max(progress,free.sub(m.pos).distanceTo(last)*hz)
      }else free.sub(m.pos)
      last.copy(free)
    }
    player.dispose()
    assert.ok(both>.66&&spread>.84&&exited&&progress<7.5,JSON.stringify({hz,both,spread,exited,progress}))
  }
})
