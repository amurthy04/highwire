import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Line3, Quaternion, Vector3 } from 'three'
import { type Clock, movement } from '../../src/hero/movement'
import { type Pose, SIDES, gripContact, resetScratch, suffix } from '../../src/hero/pose'
import { Motion, type PointTarget } from '../../src/motion'
import { pullRelease } from '../../src/motion/cast'
import { block, city, north, still } from '../motion/fixtures'
import { motion, suit } from './fixture'
import { makeProbe } from './skin'

const clock=(time=0):Clock=>({time,heading:0,bank:0,stride:0,previousSide:1})
const point=(rig:Pose,name:string)=>rig.at(name).position.clone().applyQuaternion(rig.orientation).add(rig.base)
const target=(kind:PointTarget['kind'],id:number,y=12):PointTarget=>({
  kind,id,pos:new Vector3(0,y,-40),edge:new Vector3(1,0,0),distance:Math.hypot(y,40)
})

// Include climbing, level and descending approaches. A positive arc over
// the lip means the strands end up pointing down past the two shoulders.
function approach(to:PointTarget,phase:number,duration=1){
  const age=phase*duration
  const pos=to.pos.clone().multiplyScalar(phase)
  pos.y+=8*Math.sin(phase*Math.PI)
  const vel=to.pos.clone()
  vel.y+=8*Math.PI*Math.cos(phase*Math.PI)
  vel.multiplyScalar(1/duration)
  const anchors=SIDES.map(side=>{
    const point=to.pos.clone().addScaledVector(to.edge,.22*side)
    return {side,point,tension:.88,age,buildingId:to.id,length:point.distanceTo(pos)}
  })
  return motion({mode:'zip',pos,vel,phase,age,anchors,pointTarget:to,grounded:false})
}

test('Both wrists sight their own anchor, haul the lines in and open before touchdown',()=>{
  const {rig}=suit(),c=clock()
  for(const height of [-26,0,37]){
    const to=target('ledge',2,height)
    for(const t of [.07,.36,.91]){
      resetScratch()
      const s=approach(to,t)
      c.time=s.age
      movement(rig,s,c)
      for(const a of s.anchors){
        const arm=rig.arms.get(a.side)!
        const reach=arm.end.position.clone().sub(arm.upper.position).applyQuaternion(rig.orientation)
        if(t<.1){
          const socket=arm.upper.position.clone().applyQuaternion(rig.orientation).add(rig.base)
          const direction=a.point.clone().sub(s.pos).sub(socket)
          assert.ok(reach.angleTo(direction)<.11&&reach.length()>.49)
        }
        if(t===.36)assert.ok(reach.length()<.37)
        if(t>.9){
          const index=rig.hands.get(a.side)!.digits[1].bones[1]
          assert.ok(index.local.angleTo(new Quaternion())<.06)
        }
      }
    }
  }
})

test('Long two-hand pulls draw the elbows back a second time before releasing and tucking',()=>{
  const {rig}=suit(),dt=1/120
  // An equipment box level with the starting roof, then one above and
  // one below it. Exercise both lead hands through a queued launch.
  for(const [id,y,start] of [[2,10,10.75],[-3,29,12],[7,12,31]]){
    const box={...block(id,-10,-98,20,19,y),pointKind:'fixture' as const}
    const s=new Motion(city([box,block(77,-4,-1,8,8,start)]))
    s.teleport(new Vector3(0,start,0),north,true)
    const trail=suffix(id%2===0?-1:1)
    let extended=false,drawn=false,tucked=false,landed=false
    for(let frame=0;frame<360;frame++){
      s.update(dt,{forward:north,move:still,zip:!frame,jump:s.pointWindow})
      if(s.mode==='spring')break
      if(s.mode==='plant'){landed=true;continue}
      assert.equal(s.mode,'zip')
      resetScratch()
      movement(rig,s,clock(s.age))
      const t=s.phase
      for(const a of s.anchors){
        const side=suffix(a.side)
        const arm=point(rig,'upperarm'+side)
        // Same point inside the curled middle finger as Player.wrist().
        const palm=point(rig,'finger3-1'+side).lerp(point(rig,'finger3-2'+side),gripContact)
        const grip=rig.at('finger2-2'+side).local.angleTo(new Quaternion())
        if(t>.28&&t<=pullRelease(s.age,t,a.flight!)){
          const pin=a.point.clone().sub(s.pos)
          const reach=palm.clone().sub(arm)
          assert.ok(grip>.94&&reach.angleTo(pin.clone().sub(arm))<.125)
          const hip=point(rig,'upperleg'+side),knee=point(rig,'lowerleg'+side)
          const web=new Line3(palm,pin)
          assert.ok(hip.z-palm.z>.42,'grip fell behind the body')
          for(const joint of [hip,knee,hip.clone().lerp(knee,.5)]){
            assert.ok(web.closestPointToPoint(joint,true,new Vector3()).distanceTo(joint)>.35)
          }
          if(t>.55&&t<.59){assert.ok(reach.length()>.61);extended=true}
          if(t>.755&&t<.785){
            assert.ok(reach.length()<.45)
            assert.ok(rig.base.y>.9&&point(rig,'foot'+trail).z>.7)
            drawn=true
          }
        }
        if(t>.93&&t<.97){
          assert.ok(grip<.05&&rig.base.y<.75&&point(rig,'foot'+trail).z<.3)
          tucked=true
        }
      }
    }
    assert.ok(extended&&drawn&&tucked&&landed&&s.mode==='spring'&&s.pointPerfect)
  }
})

test('Idle and perch casts keep the arms extended and both footprints until the strands arrive',()=>{
  const {rig,update,groups,palette,transform}=makeProbe()
  try {
    for(const perch of [false,true])for(const [distance,height] of [[8,3],[78,48],[137,58]]){
      const s=new Motion(city([block(2,-10,-distance-22,20,22,height)]))
      const c=clock(.4)
      s.teleport(still,north,perch)
      resetScratch()
      movement(rig,s,c)
      const feet=['foot_L','foot_R']
      const initial=feet.map(name=>point(rig,name))
      let samples=0,flight=0
      for(let frame=0;frame<40;frame++){
        s.update(1/120,{forward:north,move:still,zip:frame===0})
        assert.equal(s.mode,'zip')
        const line=s.anchors[0]
        flight=line.flight!
        if(s.age>flight){
          assert.ok(s.pos.y>0)
          break
        }
        resetScratch()
        c.time+=1/120
        movement(rig,s,c)
        update()
        for(const arm of rig.arms.values()){
          assert.ok(arm.upper.position.distanceTo(arm.end.position)>.97*(arm.a+arm.b))
        }
        for(const [i,name] of feet.entries()){
          const ankle=point(rig,name)
          assert.ok(initial[i].distanceTo(ankle)<.0001)
          const sole=groups[i].reduce((y,j)=>Math.min(y,transform(j).y),1)
          assert.ok(Math.abs(sole)<.001)
        }
        samples++
      }
      assert.ok(samples>=6&&samples<40&&Math.abs(samples/120-flight)<1/120)
    }
  } finally {palette.depth.dispose()}
})

test('Turning back toward the anchor keeps the sleeves clear of the knees without a shoulder snap',()=>{
  const {rig}=suit(),dt=1/120
  for(const side of SIDES){
    const s=new Motion(city([block(side,-10,-74,20,22,9)]))
    const c=clock()
    c.heading=side*2.65
    s.teleport(new Vector3(0,10,0),new Vector3(Math.sin(c.heading),0,-Math.cos(c.heading)))
    s.setVelocity(new Vector3(-side*7,0,-34))
    const previous=new Map<string,Quaternion>()
    let landed=false
    for(let frame=0;frame<200;frame++){
      s.update(dt,{forward:north,move:still,zip:frame===0,jump:s.pointWindow})
      if(s.mode==='spring')break
      if(s.mode==='plant')landed=true
      const delta=Math.atan2(s.forward.x,-s.forward.z)-c.heading
      c.heading+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-22*dt))
      c.bank+=(s.roll-c.bank)*(1-Math.exp(-8*dt))
      c.time+=dt
      resetScratch()
      movement(rig,s,c)
      for(const suffix of ['_L','_R']){
        const shoulder=rig.at('upperarm'+suffix).local
        const last=previous.get(suffix)
        if(last){
          assert.ok(last.angleTo(shoulder)<.19,'shoulder snapped at '+frame)
          last.copy(shoulder)
        }else previous.set(suffix,shoulder.clone())
        const knee=point(rig,'lowerleg'+suffix)
        assert.ok(point(rig,'wrist'+suffix).distanceTo(knee)>.19)
        assert.ok(point(rig,'finger3-3'+suffix).distanceTo(knee)>.19)
      }
    }
    assert.ok(landed&&s.mode==='spring')
  }
})

test('The skinned boots hold both contacts through compression and breathing on roofs, fixtures and rails',()=>{
  const {rig,update,groups,palette,transform}=makeProbe()
  try {
    for(const kind of ['ledge','fixture','rail'] as const)for(const id of [1,2]){
      const to=target(kind,id)
      const s=motion({mode:'plant',pointTarget:to,pos:to.pos.clone(),vel:new Vector3()})
      const feet=['foot_L','foot_R']
      let original:Vector3[]=[]
      for(const age of [0,.054,.1144,.155,.42,2.4]){
        resetScratch()
        s.age=age
        s.phase=Math.min(1,age/.16)
        movement(rig,s,clock(age))
        update()
        if(!age)original=feet.map(name=>point(rig,name))
        for(const [k,name] of feet.entries()){
          assert.ok(point(rig,name).distanceTo(original[k])<.0001,'slipping boot on '+kind)
          let bottom=1
          for(const j of groups[k]){
            const p=transform(j)
            bottom=Math.min(bottom,p.y)
            if(kind==='rail')assert.ok(Math.abs(p.x)<.2&&Math.abs(p.z)<.15)
          }
          assert.ok(Math.abs(bottom)<.0008,'floating sole on '+kind)
        }
        if(age===.1144){
          const glove=groups[id===1?5:4]
          const tip=glove.reduce((y,j)=>Math.min(y,transform(j).y),1)
          if(kind==='rail')assert.ok(tip>.02)
          else assert.ok(Math.abs(tip)<.001)
          assert.ok(rig.base.y<.46)
        }
        if(age>.4)assert.ok(rig.base.y>.46&&rig.base.y<.51)
      }
    }
  } finally {palette.depth.dispose()}
})

test('The shortest pull clears the ledge and the two transitions preserve joint continuity',()=>{
  const {rig}=suit(),dt=1/120
  for(const y of [-40,60])for(const hold of [.09,.15,.45]){
    const c=clock()
    const to=target(hold===.09?'rail':'fixture',y<0?1:2,y)
    const prior=new Map<string,Quaternion>()
    let head:Vector3|undefined
    for(let frame=0;frame*dt<=.5+hold+.39;frame++){
      resetScratch()
      c.time=frame*dt
      const age=c.time-.5
      const s=age<0?approach(to,2*c.time,.5):age<hold?
        motion({mode:'plant',age,phase:Math.min(1,age/.16),pointTarget:to,vel:new Vector3()}):
        motion({mode:'spring',age:age-hold,phase:(age-hold)/.39,pointTarget:to,
          vel:new Vector3(0,22,-40),grounded:false,pointPerfect:true})
      movement(rig,s,c)
      const now=point(rig,'head')
      if(head)assert.ok(head.distanceTo(now)<.084,'mask jump at '+frame)
      head=now
      for(const [name,j] of rig.joints){
        const q=prior.get(name)
        if(q){
          assert.ok(q.angleTo(j.local)<.186,name+' at '+s.mode+' '+s.phase)
          q.copy(j.local)
        }else prior.set(name,j.local.clone())
      }
      if(s.mode==='spring'&&s.phase>.47&&s.phase<.54){
        const [front,back]=to.id===2?['_R','_L']:['_L','_R']
        assert.ok(point(rig,'lowerleg'+front).z<point(rig,'lowerleg'+back).z-.52)
        assert.ok(point(rig,'wrist'+back).z<point(rig,'wrist'+front).z-.53)
        assert.ok(point(rig,'foot'+back).distanceTo(point(rig,'upperleg'+back))>.87)
        assert.ok(rig.base.y>.92)
      }
    }
  }
})

test('A real leg drive keeps the rear boot planted through toe-off on a ledge, fixture and signal',()=>{
  const {rig,update,groups,palette,transform}=makeProbe()
  const c=clock(),dt=1/120
  try {
    for(const kind of ['ledge','fixture','rail'] as const)for(const perfect of [false,true]){
      const y=kind==='rail'?0:21
      const box={...block(38,-9,-55,18,15,y+2.4),pointKind:kind==='fixture'?kind:undefined}
      const world=kind==='rail'?city():city([box,block(12,-6,-2,12,11,y)])
      if(kind==='rail')world.perches=()=>[target('rail',38,6.7)]
      const m=new Motion(world)
      m.teleport(new Vector3(0,y,0),north,true)
      const prior=new Map<string,Quaternion>()
      let start:Vector3|undefined,steps=0
      for(let i=0;i<370;i++){
        m.update(dt,{move:still,forward:north,zip:i===0,jump:perfect?m.pointWindow:i===4})
        if(m.mode!=='plant'&&m.mode!=='spring')continue
        assert.equal(m.pointTarget?.kind,kind)
        c.time=i*dt
        resetScratch()
        movement(rig,m,c)
        update()
        const pos=m.pos.clone().sub(m.pointTarget!.pos)
        const back=point(rig,'foot_L').add(pos)
        start??=back.clone()
        for(const [name,j] of rig.joints){
          const q=prior.get(name)
          if(q)assert.ok(q.angleTo(j.local)<.24,kind+' '+name+' '+m.age)
          prior.set(name,j.local.clone())
        }
        if(m.mode==='spring'){
          steps++
          assert.equal(m.pointPerfect,perfect)
          assert.ok(point(rig,'wrist_L').distanceTo(point(rig,'lowerleg_R'))>.35)
          if(m.age<=.0251){
            assert.ok(back.distanceTo(start)<.0016,kind+' ankle slide')
            const bottom=groups[0].reduce((h,index)=>Math.min(h,transform(index).y+pos.y),2)
            assert.ok(Math.abs(bottom)<.001,kind+' toe contact')
          }
          if(m.age>=.15)break
        }
        for(const foot of groups.slice(0,2))
          assert.ok(foot.every(j=>transform(j).y+pos.y>=-.0009),kind+' boot penetration')
      }
      assert.ok(steps>=18)
    }
  }finally{palette.depth.dispose()}
})
