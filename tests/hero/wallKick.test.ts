import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Quaternion,Vector3} from 'three'
import {Relief} from '../../src/city/relief'
import {movement} from '../../src/hero/movement'
import {resetScratch,turn} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {trickChoice} from '../../src/motion/tricks'
import {wallChoice} from '../../src/motion/wallKick'
import {block,city,north,still} from '../motion/fixtures'
import {motion} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

test('A loaded toe stays on one patch through compression and extension on angled glass and trim',()=>{
  const {rig,groups,update,transform,palette}=makeProbe()
  try{
    for(const horizontal of [0,-1,1])for(const trim of [0,.142])for(const speed of [11.9,19]){
      const yaw=horizontal*.843
      const normal=new Vector3(-Math.sin(yaw),0,Math.cos(yaw))
      const tangent=new Vector3(normal.z,0,-normal.x)
      const incoming=tangent.clone().multiplyScalar(3.21).setY(speed)
      const exit=normal.clone().multiplyScalar(17).setY(16)
      const choice=wallChoice(trickChoice({forward:north,move:still,horizontal,vertical:0},0))
      const side=horizontal===-1?1:-1
      const origin=new Vector3(2,12,7)
      const drive=1.05/incoming.length(),load=.474/incoming.length()
      const planted=side===1?1:0
      let contact:Vector3|undefined
      for(const t of [-.15*drive,0,.14*drive]){
        const wallKick={normal,incoming,exit,choice,origin,side,load,drive,age:load+t} as const
        // Integrate the same smooth acceleration as the launch controller.
        const f=Math.max(0,t/drive)
        const amount=f*f*t*(1-.5*f)
        const delta=incoming.clone().multiplyScalar(t-amount).addScaledVector(exit,amount)
        const s=motion({mode:t<0?'wallrun':'trick',age:Math.max(t,0),pos:origin.clone().add(delta),
          vel:incoming,grounded:false,phase:0,wallKick})
        const heading=yaw+.593
        resetScratch()
        movement(rig,s,{time:0,heading,stride:0,bank:0,previousSide:1,wallDepth:.675*trim,
          wallFace:{maximum:trim,at:()=>trim,lip:()=>0}})
        const frame=turn(0,heading)
        rig.base.applyQuaternion(frame).add(delta)
        rig.orientation.premultiply(frame)
        update()
        let closest=0
        for(const [j,group] of groups.entries()){
          let low=Infinity
          for(const index of group){
            const gap=transform(index).dot(normal)+.4001-trim
            if(gap>=low)continue
            low=gap
            if(j===planted)closest=index
          }
          if(j===planted)assert.ok(Math.abs(low)<.001)
          else assert.ok(low>.054)
        }
        const toe=transform(closest).clone()
        assert.ok(Math.abs(toe.dot(tangent)-.21*side)<.023&&toe.y>.32&&toe.y<.675)
        if(contact)assert.ok(toe.distanceTo(contact)<.009)
        else contact=toe
      }
    }
  }finally{palette.depth.dispose()}
})

test('A moving wall step drives the free knee and joins one continuous inversion on each axis',()=>{
  const {rig,groups,update,transform,palette}=makeProbe()
  try{
    for(const [horizontal,vertical,hz,catching,at] of [
      [0,0,24,true,.19],[0,-1,60,true,.19],[1,0,30,false,.67],[-1,0,120,false,.67],
      [1,1,144,false,.67],[-1,-1,60,false,.67],[-1,0,60,false,.94],[-1,-1,144,false,.94]
    ] as const){
      const m=new Motion(city([block(78,-20,-30,40,20,90)]))
      m.teleport(new Vector3(0,catching?30:4,0),north)
      m.setVelocity(catching?new Vector3(0,0,-29):new Vector3(0,4,-20))
      const {player,joint,mesh}=probe(),previous=new Quaternion()
      const prior=mesh.skeleton.bones.map(()=>new Quaternion())
      const up=new Vector3(),look=new Vector3()
      let started=false,flips=0,inverted=false,facing=0,roll=0,lift=0,contact=Infinity
      try{
        for(let frame=0;frame<hz*2;frame++){
          const steps=Math.ceil(120/hz)
          const tap=Math.round(at*hz)
          for(let j=0;j<steps;j++)m.update(1/hz/steps,{forward:north,move:catching?still:north,
            horizontal,vertical,trick:frame===tap})
          player.update(1/hz,m)
          const k=m.wallKick
          const root=mesh.getWorldQuaternion(new Quaternion())
          if(k)assert.ok(previous.angleTo(root)*hz<26)
          previous.copy(root)
          for(const [index,bone] of mesh.skeleton.bones.entries()){
            if(k)assert.ok(prior[index].angleTo(bone.quaternion)*hz<36.001,bone.name)
            if(k&&m.mode==='trick'&&m.phase>.04&&bone.name.startsWith('foot_')){
              const across=new Vector3(1,0,0).applyQuaternion(bone.quaternion)
              assert.ok(across.x>Math.cos(.34),'ankle twisted after releasing the wall')
            }
            prior[index].copy(bone.quaternion)
          }
          if(!k){
            if(started)break
            continue
          }
          started=true
          const t=k.age-k.load
          const high=k.side===1?'_L':'_R',support=k.side===1?'_R':'_L'
          if(Math.abs(t)<.042){
            // Evaluate the rendered bones, including the transition from
            // a running stride or brace, with the actual skinned sole.
            mesh.parent!.getWorldPosition(rig.base)
            rig.orientation.copy(root)
            for(const b of mesh.skeleton.bones)rig.at(b.name).local.copy(b.quaternion)
            update()
            let a=Infinity,b=Infinity
            for(const index of groups[k.side===1?1:0])a=Math.min(a,transform(index).z+10)
            for(const index of groups[k.side===1?0:1])b=Math.min(b,transform(index).z+10)
            if(b>.063)contact=Math.min(contact,a)
          }
          if(m.phase<.21)lift=Math.max(lift,joint('lowerleg'+high).y-joint('lowerleg'+support).y)
          up.set(0,1,0).applyQuaternion(root)
          if(up.y<-.91&&!inverted){inverted=true;flips++}
          if(up.y>.9)inverted=false
          if(m.phase<.54){
            roll=Math.max(roll,horizontal*up.x)
            facing=Math.max(facing,horizontal*look.set(0,0,-1).applyQuaternion(root).x)
          }
          const ribs=new Line3(joint('spine04'),joint('spine01').lerp(joint('neck01'),.53))
          for(const side of [high,support])for(const name of ['wrist','lowerarm']){
            const pt=joint(name+side)
            assert.ok(ribs.closestPointToPoint(pt,true,new Vector3()).distanceTo(pt)>.21)
            assert.ok(joint('head').distanceTo(pt)>.19)
          }
        }
        assert.equal(flips,1)
        assert.ok(up.y>.94)
        assert.ok(contact>-.003&&contact<.034,'boot gap '+contact+' at '+hz+' Hz')
        assert.ok(lift>.282,'knee lift '+lift)
        if(horizontal)assert.ok((vertical?facing:roll)>.873)
      }finally{player.dispose()}
    }
  }finally{palette.depth.dispose()}
})

test('The leading glove meets the facade before the moving body brakes onto the other three contacts',()=>{
  const {rig,groups,update,transform,palette}=makeProbe()
  const normal=new Vector3(.482373,0,-.875966).normalize()
  const tangent=new Vector3(normal.z,0,-normal.x)
  const forward=normal.clone().negate()
  const building=block(111,-30,-25,60,25,130)
  for(let i=0;i<building.points.length;i+=2){
    const p=tangent.clone().multiplyScalar(building.points[i]).addScaledVector(normal,building.points[i+1])
    building.points[i]=p.x
    building.points[i+1]=p.z
  }
  const world=city([building]),patch=new Relief()
  const m=new Motion(world)
  const {player,mesh}=probe()
  try{
    for(const [speed,across,hz,trim] of [[30,0,24,0],[30,0,60,0],[30,9,120,.14],[54,0,144,.14]]){
      const sash=new Float64Array([0,0,tangent.x,tangent.z,30,31.101,31.279,trim])
      world.relief=(pos,n,gap)=>{
        patch.begin(pos,n,gap)
        patch.courses(sash)
        return patch
      }
      m.teleport(normal.clone().multiplyScalar(9.4).setY(30.745),forward)
      m.setVelocity(forward.clone().multiplyScalar(speed).setY(-3).addScaledVector(tangent,across))
      player.update(.35,m)
      let first=false,loaded=false
      for(let i=0;i<hz*.55;i++){
        const steps=Math.ceil(120/hz)
        for(let j=0;j<steps;j++)m.update(1/hz/steps,{forward,move:still,trick:i===Math.round(.15*hz)})
        player.update(1/hz,m)
        const gap=m.pos.dot(normal)
        if(!m.braced||gap>1.24)continue
        mesh.parent!.getWorldPosition(rig.base)
        mesh.parent!.getWorldQuaternion(rig.orientation)
        for(const b of mesh.skeleton.bones)rig.at(b.name).local.copy(b.quaternion)
        update()
        const surface=world.relief(m.pos,normal,gap)!
        const [a,b,l,r,mask]=[0,1,4,5,6].map(group=>groups[group].reduce((low,index)=>{
          const pt=transform(index)
          return Math.min(low,pt.dot(normal)-surface.at(0,pt.y-m.pos.y,0,0))
        },Infinity))
        assert.ok(Math.min(a,b,l,r)>-.003&&mask>.15)
        if(gap>.83&&gap<1.07&&hz===60)assert.ok(l>.032&&Math.min(a,b)>.04&&r<.005)
        if(gap>.68&&r<.015)first=true
        if(gap<.8&&Math.max(a,b,l,r)<.044)loaded=true
      }
      assert.ok(first&&loaded,'glove and boot contact at '+hz+' Hz')
    }
  }finally{player.dispose();palette.depth.dispose()}
})
