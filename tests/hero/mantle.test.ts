import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { type Clock, movement } from '../../src/hero/movement'
import { SIDES, type Side, resetScratch } from '../../src/hero/pose'
import { Motion } from '../../src/motion'
import { roofAt } from '../../src/motion/geometry'
import { block, city, north, still } from '../motion/fixtures'
import { motion, suit } from './fixture'
import { makeProbe } from './skin'

const clock=(previousSide:Side):Clock=>({previousSide,time:0,heading:0,bank:0,stride:0})
const up=new Vector3(0,1,0)

test('A paused climb loads the opposite boot, transfers both palms to the rim and then rests a knee on it',()=>{
  const {rig,groups,pads,transform,palette,update}=makeProbe()
  try{
    for(const side of SIDES)for(const gap of [2.05,1.97,1.92,1.83,1.78,1.58,1.48,1.42,1.29,1.14,.96,.78,.65,.49,.34,.23,.1,0]){
      const angle=side*1.16,heading=angle-.83
      const normal=new Vector3(0,0,1).applyAxisAngle(up,-angle)
      const wall=normal.clone().applyAxisAngle(up,heading)
      const s=motion({mode:'wallrun',grounded:false,clinging:true,vel:new Vector3(),
        mantleGap:gap,mantleOut:.4,wallNormal:normal})
      resetScratch()
      movement(rig,s,{...clock(side),wallHeading:angle,heading,wallPhase:.24})
      update()
      const distance=(indices:number[])=>indices.reduce((d,i)=>{
        const pt=transform(i)
        return Math.min(d,Math.max(pt.y-gap,pt.dot(wall)+.4))
      },3)
      const contact=groups.map(distance)
      const lead=side===1?1:0
      assert.ok(Math.min(...contact)>-.0045,'skin through rim at '+gap)
      assert.ok(contact[6]>.09,'mask too close to rim at '+gap)
      assert.ok(Math.min(contact[0],contact[1])<.002,'boots floating at '+gap)
      assert.ok(Math.min(contact[4],contact[5])<.006,'both hands released at '+gap)
      if(gap<=1.42)assert.ok(Math.abs(contact[4+lead])<.001)
      if(gap<=.78){
        assert.ok(Math.abs(contact[5-lead])<.001)
        for(const pad of pads)assert.ok(Math.abs(distance(pad))<.001)
      }
      if(gap<=.34){
        assert.ok(Math.abs(contact[lead])<.002)
        assert.ok(Math.abs(contact[2+lead])<.008)
      }
    }
  }finally{palette.depth.dispose()}
})

test('Climbing into the push and the first running step keeps joints continuous and clears the raised shin',()=>{
  const {rig}=suit()
  for(const side of SIDES)for(const phase of [.19,.463,.833]){
    const last=new Map<string,Quaternion>()
    const c=clock(side)
    const s=motion({grounded:false})
    for(let tick=-77;tick<=44;tick++){
      resetScratch()
      const t=tick/120,u=Math.max(0,Math.min(1,t/.36))
      c.time=2+t
      c.wallPhase=(phase+(5+t)*3.2/.944)%1
      s.mode=tick<0?'wallrun':'vault'
      s.clinging=tick<0
      s.phase=u
      s.mantleGap=tick<0?-t*3.2:-.175*Math.sin(Math.PI*u)
      s.mantleOut=.4-1.29*u
      movement(rig,s,c)
      for(const [name,bone] of rig.joints){
        const q=last.get(name)
        if(q){
          assert.ok(bone.local.angleTo(q)<(s.mantleGap>1.57?.4:.227),name+' at '+tick)
          q.copy(bone.local)
        }else last.set(name,bone.local.clone())
      }
      for(const i of SIDES){
        const arm=rig.arms.get(i)!,knee=rig.legs.get(i)!.lower.position
        assert.ok(arm.lower.position.distanceTo(knee)>.17)
        assert.ok(arm.end.position.distanceTo(knee)>.17)
      }
    }
  }
})

test('A real climb near either corner of a narrow tower holds every pad on the roof and resumes into a vault',()=>{
  const {rig,groups,transform,palette,update}=makeProbe()
  try{
    for(const side of SIDES){
      const edge=side===1?-.287:-1.588
      const tower=block(2,edge,-11.97,1.875,1.97,21)
      const s=new Motion(city([tower]))
      s.teleport(new Vector3(0,11,-9),north)
      s.setVelocity(new Vector3(0,0,-12))
      const c=clock(side)
      let hold=0,vault=0
      for(let j=0;j<620;j++){
        const pause=(s.mantleGap??3)<.46&&hold<34&&s.mode==='wallrun'
        if(pause)hold++
        s.update(1/120,{forward:north,move:pause?still:north,glide:true})
        if(vault&&s.mode==='run')break
        const gap=s.mantleGap
        if(gap===undefined||gap>.74)continue
        if(s.mode==='vault')vault++
        if(j%5)continue
        resetScratch()
        c.time=j/120
        movement(rig,s,c)
        update()
        const min=(index:number)=>groups[index].reduce((d,i)=>{
          const p=transform(i).add(s.pos)
          if(p.y<21.002&&p.z< -10&&index>=4){
            assert.ok(p.x>edge+.01&&p.x<edge+1.865,'glove past the side of the tower')
          }
          return Math.min(d,Math.max(p.y-21,p.z+10))
        },3)
        if(s.mode==='wallrun'){
          for(const group of [4,5])assert.ok(Math.abs(min(group))<.001)
        }else{
          const boot=Math.min(min(0),min(1))
          assert.ok(boot>-.002&&boot<.061)
        }
      }
      assert.equal(hold,34)
      assert.ok(vault>40)
      assert.equal(s.mode,'run')
    }
  }finally{palette.depth.dispose()}
})

test('A pitched turret carries the palms and knee on the near facet while the pushing sole stays on vertical brick',()=>{
  const {rig,groups,pads,transform,palette,update}=makeProbe()
  try{
    // Dimensions and approach from the narrow, rotated turret at the starting perch.
    const eave=184.965408
    const tower={id:2155809357,base:179.17,height:eave+.305,holes:[4],
      points:[535.4375,-367.625,536.375,-369.25,538.0625,-368.25,537.125,-366.625,536.75,-367.9375],
      roofY:[eave,eave,eave,eave,eave+.305]}
    const world=city([tower])
    const n=new Vector3(1.625,0,.9375).normalize()
    const lip=new Vector3(537.26867,eave,-366.874027)
    for(const side of SIDES)for(const phase of [0,.27,.51,.67,.81,.9]){
      const held=!phase
      for(const gap of held?[1.41,.76,.51,.34,.17,0]:[-.175*Math.sin(Math.PI*phase)]){
        const out=.4-1.29*phase
        const pos=lip.clone().addScaledVector(n,out)
        pos.y-=gap
        const s={...motion({mode:held?'wallrun':'vault',grounded:false,clinging:held,pos,
          phase,mantleGap:gap,mantleOut:out,wallNormal:n}),world}
        resetScratch()
        movement(rig,s,clock(side))
        update()
        const distance=(indices:number[])=>indices.reduce((d,i)=>{
          const pt=transform(i).add(pos)
          const y=roofAt(tower,pt.x,pt.z)
          const wall=(pt.x-lip.x)*n.x+(pt.z-lip.z)*n.z
          return Math.min(d,Math.max(pt.y-(Number.isFinite(y)?y:eave),wall))
        },3)
        const lead=side===1?1:0
        if(held){
          assert.ok(Math.abs(distance(groups[4+lead]))<.0015)
          if(gap<.78){
            for(const pad of pads)assert.ok(Math.abs(distance(pad))<.0015)
            assert.ok(Math.abs(distance(groups[5-lead]))<.0015)
            assert.ok(Math.abs(distance(groups[1-lead]))<.001)
          }
          if(gap<=.34)assert.ok(Math.abs(distance(groups[2+lead]))<.009)
        }else{
          const near=Math.min(distance(groups[0]),distance(groups[1]))
          assert.ok(near>-.003&&near<.077,'step across ridge '+phase+' side '+side+' gap '+near)
        }
      }
    }
  }finally{palette.depth.dispose()}
})
