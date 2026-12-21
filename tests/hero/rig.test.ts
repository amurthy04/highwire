import { test } from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { motion, suit, attribute, model, primitive } from './fixture'
import { makeProbe } from './skin'
import { action } from '../../src/hero/action'
import { movement } from '../../src/hero/movement'
import { resetScratch, SIDES } from '../../src/hero/pose'
import { Wings } from '../../src/hero/wings'
import type { Clock } from '../../src/hero/movement'
import type { MotionMode } from '../../src/motion/types'
import type { HeroCombat } from '../../src/hero/types'

const clock=(t:number):Clock=>({time:t*6,stride:t,heading:0,bank:.32*Math.sin(t*6),previousSide:1})

test('Packaged suit has valid UVs, unit normals and sorted normalized skin weights',()=>{
  const count=model.skins[0].joints.length
  const xyz=attribute(primitive.attributes.POSITION)
  const uv=attribute(primitive.attributes.TEXCOORD_0)
  const n=attribute(primitive.attributes.NORMAL)
  const joint=attribute(primitive.attributes.JOINTS_0)
  const w=attribute(primitive.attributes.WEIGHTS_0)
  const ind=attribute(primitive.indices)
  assert.ok(count>50)
  assert.equal(xyz.length/3,w.length/4)
  assert.ok(xyz.every(Number.isFinite))
  assert.ok(uv.every(x=>x>=0&&x<=1))
  assert.ok(ind.every(x=>x<xyz.length/3))
  assert.ok(joint.every(x=>x>=0&&x<count))
  for(let k=0;k<w.length;k+=4){
    assert.equal(w[k]+w[k+1]+w[k+2]+w[k+3],255)
    // A quantization adjustment of at most two is made on the first weight.
    assert.ok(w[k]+2>=w[k+1]&&w[k+1]>=w[k+2]&&w[k+2]>=w[k+3])
  }
  for(let k=0;k<n.length;k+=3)assert.ok(Math.abs(Math.hypot(n[k],n[k+1],n[k+2])-1)<1e-4)
})

test('Perch braces on both toes and all five finger pads with the knees clear throughout a breath and survey',()=>{
  const data=readFileSync(new URL('../../src/hero/crouch.bin',import.meta.url))
  const {rig,update,minimumHeights,palette,groups,transform,pads}=makeProbe(Uint8Array.from(data).buffer)
  const s=motion({mode:'perch'})
  const contacts=pads.map(()=>new Vector3())
  try{
    for(let i=0;i<=20;i++){
      resetScratch()
      movement(rig,s,{...clock(i/20),time:9.7*i/20})
      update()
      const min=minimumHeights()
      assert.ok(min.every(y=>y>-.003&&Number.isFinite(y)))
      for(const j of [0,1,5])assert.ok(Math.abs(min[j])<.002)
      assert.ok(min[2]>.16&&min[3]>.16)
      assert.ok(rig.legs.get(-1)!.lower.position.y-rig.legs.get(1)!.lower.position.y>.19)
      // Several digits must take the load, not just the lowest fingertip.
      let left=Infinity,right=-Infinity
      for(const index of groups[5]){
        const {x,y}=transform(index)
        if(y>.005)continue
        left=Math.min(left,x);right=Math.max(right,x)
      }
      assert.ok(right-left>.085)
      for(const [finger,group] of pads.entries()){
        const lowest=new Vector3(0,2,0)
        for(const index of group){
          const p=transform(index)
          if(p.y<lowest.y)lowest.copy(p)
        }
        assert.ok(Math.abs(lowest.y)<.0007,'off-plane finger '+(finger+1))
        if(!i)contacts[finger].copy(lowest)
        else assert.ok(contacts[finger].distanceTo(lowest)<.0006,'sliding finger '+(finger+1))
      }
      const elbow=rig.arms.get(-1)!.lower.position,knee=rig.legs.get(-1)!.lower.position
      assert.ok(elbow.y-knee.y>.10&&elbow.z-knee.z>.04)
    }
  }finally{palette.depth.dispose()}
})

test('Traversal, social and combat poses preserve segment lengths and finite orientations',()=>{
  const {rig}=suit()
  const modes:MotionMode[]=['perch','idle','run','jump','fall','swing','glide','charge','burst','dive','wallrun','evade','trick','land','vault','skim']
  const overlays:HeroCombat['action'][]=['punchL','punchR','kick','uppercut','slam','snare','surge','dodge','hurt','down','block','wave','selfie']
  const cases=[...modes.map(mode=>({mode,kind:null})),...overlays.map(kind=>({kind,mode:'idle' as const}))]
  for(const {mode,kind} of cases){
    const s=motion({mode})
    for(let i=0;i<=24;i++){
      resetScratch()
      const t=i/24
      s.age=1.64*t
      s.phase=t
      s.charge=t
      s.vel.set(2,-14+31*t,-9)
      s.wallNormal.set(Math.sin(t*2.2),0,Math.cos(t*2.2))
      if(kind)action(rig,s,clock(t),{action:kind,actionPhase:t,aim:new Vector3(.24,2*t-1,-1).normalize()})
      else movement(rig,s,clock(t))
      for(const j of rig.joints.values()){
        assert.ok(Math.abs(j.local.lengthSq()-1)<1e-6)
        assert.ok(Number.isFinite(j.position.lengthSq()))
        if(j.parent)assert.ok(Math.abs(j.position.distanceTo(j.parent.position)-j.node.position.length())<1e-6)
      }
    }
  }
})

test('A swing passes through its lowest point without wrist flips and ends in a two-handed catch',()=>{
  const {rig}=suit()
  const s=motion({mode:'swing',grounded:false})
  for(const side of SIDES){
    const prior=new Map<string,Quaternion>()
    const line={point:new Vector3(),side,age:0,buildingId:1,length:40,tension:0}
    s.anchors=[line]
    for(let k=0;k<=240;k++){
      resetScratch()
      const t=k/240
      s.age=line.age=t*1.6
      line.point.set(11*side,31,-44+64*t)
      line.tension=Math.min(1,2*t)
      s.vel.set(0,25*Math.sin((t-.5)*Math.PI),-32)
      movement(rig,s,clock(t))
      for(const [name,j] of rig.joints){
        const previous=prior.get(name)
        if(previous) {
          assert.ok(previous.angleTo(j.local)<.23,name+' moved too fast at '+t)
          previous.copy(j.local)
        }else prior.set(name,j.local.clone())
      }
    }
    const leading=rig.arms.get(side)!.end.position
    const other=rig.arms.get(side===1?-1:1)!.end.position
    assert.ok(leading.y>rig.head.position.y)
    assert.ok(leading.distanceTo(other)<.175)
  }
})

test('Web membranes open on the forearms, billow with motion and retract',()=>{
  const {rig,root}=suit()
  const wings=new Wings()
  try {
    resetScratch()
    movement(rig,motion({mode:'glide',grounded:false}),clock(.1))
    rig.apply(1)
    root.updateMatrixWorld(true)
    wings.update(rig,true,.2,.11,35,.2)
    assert.ok(wings.mesh.visible)
    const pos=wings.mesh.geometry.getAttribute('position')
    const before=Float32Array.from(pos.array)
    assert.ok(before.every(Number.isFinite))
    assert.ok(Math.max(...before)>.6)
    wings.update(rig,true,.2,.21,39,-.5)
    assert.ok(pos.array.some((x,i)=>Math.abs(x-before[i])>.001))
    wings.update(rig,false,.2,.41,35,0)
    assert.equal(wings.mesh.visible,false)
  } finally {wings.dispose()}
})

test('Aerial charge gathers the legs asymmetrically and braces the arms on available strands',()=>{
  const {rig}=suit()
  for(const paired of [true,false]){
    const s=motion({mode:'charge',grounded:false})
    s.pos.set(0,61,0)
    s.vel.set(0,-2,-22)
    s.anchors=paired?SIDES.map(side=>({point:new Vector3(side*21,110,-35),side,age:.5,buildingId:1,length:60,tension:.5})):[]
    let last:Vector3|undefined
    for(let i=0;i<=60;i++){
      s.age=s.charge=i/60
      resetScratch()
      movement(rig,s,clock(s.age))
      const right=rig.arms.get(1)!.end.position,left=rig.arms.get(-1)!.end.position
      if(last)assert.ok(last.distanceTo(right)<.056)
      last=right.clone()
      for(const j of rig.joints.values())assert.ok(Math.abs(j.local.lengthSq()-1)<1e-6)
      assert.ok(rig.base.y>.864)
      if(i===60){
        assert.ok(Math.abs(rig.legs.get(-1)!.end.position.y-rig.legs.get(1)!.end.position.y)>.24)
        if(paired)assert.ok(left.distanceTo(right)>.5)
        else assert.ok(left.distanceTo(right)<.26)
      }
    }
  }
})
