import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Vector3} from 'three'
import {action} from '../../src/hero/action'
import {movement,trackAttention,trackThreat,type Clock} from '../../src/hero/movement'
import {gripContact,resetScratch,SIDES,type Pose,type Side} from '../../src/hero/pose'
import {attribute,motion,primitive,suit} from './fixture'
import {makeProbe} from './skin'

const dt=1/120
const clock=(previousSide:Side=1):Clock=>({time:0,heading:0,bank:0,stride:0,previousSide})
const direction=(q:Quaternion)=>new Vector3(0,0,-1).applyQuaternion(q)
const world=(rig:Pose,p:Vector3)=>p.clone().applyQuaternion(rig.orientation).add(rig.base)

/** Measure actual local rotations, including the twist bone and fingers.
 * Checking only the body misses a pole or palm reversal during a bend. */
function jointSteps(rig:Pose){
  const previous=new Map(Array.from(rig.joints,([key,j])=>[key,j.local.clone()]))
  let started=false
  return (limit:number,frame:number)=>{
    for(const [key,joint] of rig.joints){
      const q=previous.get(key)!
      if(started&&!(q.angleTo(joint.local)<limit))assert.fail(key+' at frame '+frame)
      q.copy(joint.local)
    }
    started=true
  }
}

test('A nearby face leads the shoulder turn, yields to a threat and resets after travel',()=>{
  const {rig}=suit(),s=motion(),c=clock()
  const passerby=new Vector3(2,1.55,-1),threat=new Vector3(2,3,-1)
  const before=rig.head.rotation.clone()
  for(let k=0;k<331;k++){
    resetScratch()
    c.time=k*dt
    if(k===79)passerby.x=-2
    trackThreat(c,s,k>226?threat:undefined,dt,k===0)
    trackAttention(c,s,passerby,dt,k===0)
    movement(rig,s,c)
    if(k)assert.ok(before.angleTo(rig.head.rotation)<.082)
    before.copy(rig.head.rotation)
    const look=direction(rig.head.rotation),chest=direction(rig.chest.rotation)
    if(k===24)assert.ok(look.x>.70&&chest.x<.37)
    if(k===123)assert.ok(look.x<-.2&&chest.x>.32)
    if(k===199)assert.ok(look.x<-.8&&!c.guard)
    if(k===330)assert.ok(look.y>.4&&look.x>.7&&c.guard===1)
  }
  trackAttention(c,s,undefined,dt,true)
  assert.equal(c.interest,0)
  assert.equal(c.glanceChest,0)
})

test('Waves and posed photos keep the idle footprints and turn the palm gradually',()=>{
  const {rig,update,groups,transform,palette}=makeProbe()
  const s=motion(),c=clock(),aim=new Vector3(.56,0,-.83)
  try{
    for(const kind of ['wave','selfie'] as const){
      const steps=jointSteps(rig),frames=kind==='wave'?198:270
      c.time=0
      resetScratch()
      movement(rig,s,c)
      const planted=SIDES.map(i=>world(rig,rig.legs.get(i)!.end.position))
      for(let k=0;k<=frames;k++){
        resetScratch()
        c.time=k*dt
        action(rig,s,c,{action:kind,actionPhase:k/frames,aim})
        steps(.11,k)
        for(const [slot,i] of SIDES.entries()){
          const ankle=world(rig,rig.legs.get(i)!.end.position)
          assert.ok(ankle.distanceTo(planted[slot])<.001)
        }
        if(k%18===0){
          update()
          for(const sole of groups.slice(0,2)){
            const y=sole.reduce((a,i)=>Math.min(a,transform(i).y),1)
            assert.ok(Math.abs(y)<.001)
          }
        }
        if(k===Math.floor(frames*.52)){
          const hand=rig.hands.get(1)!
          const back=hand.dorsal.clone().applyQuaternion(hand.wrist.rotation)
          assert.ok(back.dot(aim)<-.88)
          assert.ok(direction(rig.head.rotation).dot(aim)>.97)
          assert.ok(hand.forward.clone().applyQuaternion(hand.wrist.rotation).y>.84)
        }
      }
    }
  }finally{palette.depth.dispose()}
})

test('Jump, web release and wall exit retain distinct opposing arm and leg motions through free fall',()=>{
  const {rig}=suit()
  for(const side of SIDES)for(const from of ['perch','swing','wallrun','trick','glide'] as const){
    const other=side===1?-1:1
    const c=clock(side),steps=jointSteps(rig)
    c.bank=.071*side
    const s=motion({mode:from,grounded:false,vel:new Vector3(0,6,-31)})
    if(from==='swing')s.anchors=[{side,age:1.55,point:new Vector3(side*38,33,-20),length:53,tension:.83,buildingId:6}]
    resetScratch()
    movement(rig,s,c)
    s.anchors=[]
    for(let k=0;k<127;k++){
      resetScratch()
      c.time=k*dt
      s.mode=from==='perch'&&k<26?'jump':'fall'
      s.age=from==='perch'&&k>=26?(k-26)*dt:c.time
      s.vel.y=6-16*c.time
      movement(rig,s,c)
      assert.equal(c.flightSource,from)
      steps(.154,k)
      for(const i of SIDES){
        const arm=rig.arms.get(i)!,hand=rig.hands.get(i)!
        const axis=arm.end.position.clone().sub(arm.lower.position)
        assert.ok(axis.angleTo(hand.forward.clone().applyQuaternion(arm.end.rotation))<.22)
      }
      const wrist=world(rig,rig.arms.get(side)!.end.position)
      const second=world(rig,rig.arms.get(other)!.end.position)
      const knee=world(rig,rig.legs.get(side)!.lower.position)
      const back=world(rig,rig.legs.get(other)!.lower.position)
      // The thumb slips free first. Check the stagger in the release
      // itself, then confirm the little finger also clears the line.
      if(from==='swing'&&k===11){
        const fingers=rig.hands.get(side)!.digits
        assert.ok(fingers[0].bones[1].local.angleTo(new Quaternion())<.10)
        assert.ok(fingers[4].bones[1].local.angleTo(new Quaternion())>.21)
      }
      if(k===24){
        if(from==='perch')assert.ok(second.y>wrist.y+.29&&knee.y>back.y+.33)
        if(from==='wallrun')assert.ok(wrist.y>second.y+.14&&knee.z<back.z-.45)
        if(from==='swing'){
          const fingers=rig.hands.get(side)!.digits
          assert.ok(fingers[0].bones[1].local.angleTo(new Quaternion())<.10)
          assert.ok(fingers[4].bones[1].local.angleTo(new Quaternion())<.10)
          assert.ok(wrist.y>1.41&&knee.z<back.z-.15)
        }
      }
      if(from==='swing'&&k===68)assert.ok(wrist.y<1.19&&knee.z>back.z+.03)
    }
  }
})

test('A roof entering or leaving the braking probe does not flip the arm or knee',()=>{
  const {rig}=suit()
  for(const mode of ['glide','dive','fall'] as const)for(const side of SIDES){
    const s=motion({mode,grounded:false,vel:new Vector3(0,-21,-29)})
    const c=clock(side),steps=jointSteps(rig)
    c.lastMove='trick'
    c.heading=.87
    c.bank=.51*side
    for(let k=0;k<=79;k++){
      resetScratch()
      c.time=s.age=.11+k*dt
      c.prep=Math.max(0,Math.min(1,(k-4)*5.6*dt,1-(k-36)*3.4*dt))
      movement(rig,s,c)
      steps(.26,k)
    }
  }
})

test('A held web passing behind the shoulder keeps the elbow clear of the grip axis',()=>{
  const {rig}=suit()
  const palm=(side:Side)=>{
    const fingers=rig.hands.get(side)!.digits[2].bones
    return world(rig,fingers[0].position.clone().lerp(fingers[1].position,gripContact))
  }
  for(const side of SIDES){
    const c=clock(side),steps=jointSteps(rig)
    c.bank=-.37*side
    c.pullIntent=1
    c.trail=.75
    const line={side,point:new Vector3(),length:0,age:0,tension:.85,buildingId:8}
    const s=motion({mode:'swing',grounded:false,anchors:[line]})
    for(let k=0;k<=96;k++){
      resetScratch()
      c.time=s.age=line.age=(265+k)*dt
      line.point.set(13*side,11,-51+29*s.age)
      line.length=line.point.length()
      s.vel.set(0,-11+13*s.age,-29)
      movement(rig,s,c)
      steps(.05,k)
      const origin=palm(side),axis=line.point.clone().sub(origin).normalize()
      const delta=palm(side===1?-1:1).sub(origin)
      assert.ok(delta.addScaledVector(axis,-.111).length()<.002)
    }
  }
})

test('The free sleeve clears the mask throughout the opening catch on either side',()=>{
  const {rig,groups,transform,update,palette}=makeProbe()
  const xyz=attribute(primitive.attributes.POSITION)
  const arms=groups[7].filter(i=>Math.abs(xyz[i*3])>.226&&xyz[i*3+1]>.831)
  // Rig-local bounds of the mask padded by 3–4 mm. Samples are real
  // facing-space line coordinates measured on the first downtown swing.
  const centre=new Vector3(0,.0405,-.0095),radii=new Vector3(.088,.126,.119)
  const samples=[
    [1.208,115.507,33.579,-60.387,-8.776,-26.003],
    [1.542,115.507,37.042,-51.523,-11.912,-27.136],
    [1.942,115.507,42.563,-40.419,-15.605,-28.328],
    [2.342,115.367,49.533,-29.319,-18.941,-29.525]
  ]
  try{
    for(const side of SIDES)for(const [age,x,y,z,vertical,forward] of samples){
      resetScratch()
      const point=new Vector3(side*x,y,z)
      const line={age,point,side,length:point.length(),tension:.1,buildingId:2}
      const c=clock(side)
      c.time=age
      const s=motion({mode:'swing',age,grounded:false,vel:new Vector3(0,vertical,forward),anchors:[line]})
      movement(rig,s,c)
      update()
      const body=rig.orientation.clone().invert(),head=rig.head.rotation.clone().invert()
      for(const i of arms){
        const vertex=transform(i).sub(rig.base).applyQuaternion(body)
        vertex.sub(rig.head.position).applyQuaternion(head).sub(centre).divide(radii)
        assert.ok(vertex.lengthSq()>1)
      }
    }
  }finally{palette.depth.dispose()}
})

test('After the toe push, opposite gloves and boots exchange the lead through the climb',()=>{
  const {rig}=suit()
  for(const hz of [24,60,144])for(const side of SIDES)for(const height of [9,33]){
    const back=side===1?-1:1
    const c=clock(back),steps=jointSteps(rig)
    const s=motion({grounded:false,mode:'spring',age:.413,phase:.995,vel:new Vector3(0,height,-23),
      pointTarget:{kind:'rail',id:side===1?48:53,edge:new Vector3(1,0,0),pos:new Vector3(0,0,11),distance:25}})
    resetScratch()
    movement(rig,s,c)
    s.mode='fall';s.pointTarget=undefined
    let exchanged=false,span=0
    for(let k=0;k<1.61*hz;k++){
      resetScratch()
      s.age=c.time=k/hz;s.vel.y=height-9.81*s.age
      movement(rig,s,c)
      steps(8/hz,k)
      const glove=world(rig,rig.arms.get(side)!.end.position)
      const other=world(rig,rig.arms.get(back)!.end.position)
      const boot=world(rig,rig.legs.get(side)!.end.position)
      const second=world(rig,rig.legs.get(back)!.end.position)
      if(!k){
        assert.ok(boot.z<second.z-.35)
        assert.ok(glove.z>other.z+.16)
      }
      if(boot.z>second.z+.32&&glove.z<other.z-.34)exchanged=true
      // Relative to the pelvis. On the flatter trajectory the whole body
      // pitches into the air, exchanging much of the height for depth.
      const dy=rig.legs.get(side)!.end.position.y-rig.legs.get(back)!.end.position.y
      span=Math.max(span,Math.abs(dy))
    }
    assert.ok(exchanged&&span>.23)
  }
})
