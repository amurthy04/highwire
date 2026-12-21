import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import type {Control} from '../../src/engine/input'
import {Motion,surfaceHeight} from '../../src/motion'
import {probe} from './player'
import {START} from '../../src/world/landmarks/perch'
import {avenue,north} from '../motion/fixtures'
import {midtown} from '../motion/midtown'

test('Midtown dive leads with one shoulder and a bent knee. A surprise catch waits until the firing arm is up',async()=>{
  const world=await midtown(true)
  const spawn=new Vector3(START.x,surfaceHeight(world,START.x,START.z),START.z)
  const aim=new Vector3(START.dx,0,START.dz).normalize()
  for(const fps of [30,60,120,144])for(const start of [.5,2,2.09,2.17,2.33,2.43]){
    const planned=start===.5
    const {player,joint,sleeveGap}=probe()
    const c=new ChaseCamera(world)
    let casts=0
    const m=new Motion(world,e=>{if(e.type==='attach')casts++})
    m.teleport(spawn,aim,true)
    c.resize(1360,768)
    c.reset(m)
    const f:Control={forward:aim.clone(),move:new Vector3(),yaw:0,pitch:0,zoom:0,vertical:0,horizontal:0,
      strike:false,snare:false,surge:false}
    let preview=0,unloaded=0,loaded=0,windup=0
    let worst=1,spread=0,bend=0
    const trunk=new Vector3(),velocity=new Vector3()
    try{
      for(let i=0;i<fps*2.9;i++){
        f.vertical=+(i>=fps/2)
        f.swing=i>=fps*start
        f.dive=i>=fps/2
        controlsAtPhysicsRate(1/fps,f,d=>{c.steer(d,m,f);m.update(d,f)})
        c.update(1/fps,m)
        player.update(1/fps,m)
        if((m.reachLead??0)>.08&&m.nextGrip&&m.mode==='dive')preview+=1/fps
        const line=m.anchors[0]
        // At these two late presses there is no preview. Include the last
        // dive frame and the time after the web fires in the speed check.
        if(start>=2.33){
          const axis=joint('head').sub(joint('pelvis')).normalize()
          const turn=new Vector3().crossVectors(trunk,axis).setLength(trunk.angleTo(axis)*fps)
          if(line&&line.age<line.flight!+.04){
            assert.ok(turn.distanceTo(velocity)<9,'abrupt dive recovery at '+fps+' Hz')
            assert.ok(sleeveGap(line.side)>.15)
          }
          velocity.copy(turn)
          trunk.copy(axis)
        }
        if(!line)continue
        if(line.age<(line.windup??0)) {
          assert.ok(!casts)
          windup+=1/fps
          continue
        }
        const hand=line.side===1?'R':'L'
        const wrist=joint('wrist_'+hand)
        const toward=line.point.clone().sub(wrist).normalize()
        const arm=wrist.clone().sub(joint('upperarm_'+hand)).normalize()
        if(line.age<line.flight!){
          assert.equal(line.tension,0)
          unloaded++
        }
        if(line.age<line.flight!+.062) {
          worst=Math.min(worst,arm.dot(toward))
          spread=Math.max(spread,joint('foot_L').distanceTo(joint('foot_R')))
          const leg=(side:string)=>joint('foot_'+side).distanceTo(joint('upperleg_'+side))
          bend=Math.max(bend,Math.abs(leg('L')-leg('R')))
          assert.ok(joint('head').y>joint('pelvis').y-.03,'line firing from inverted pose at '+fps+' Hz')
        }
        if(line.tension>.2)loaded+=1/fps
      }
      assert.equal(casts,1)
      assert.ok(loaded>.19&&unloaded>0)
      assert.ok(planned?windup===0&&preview>.24:windup>0||preview>.22,'windup at '+start+'s, '+fps+' Hz, preview '+preview)
      assert.ok(worst>.93,'wrist must point at the selected building '+JSON.stringify({fps,start,worst}))
      assert.ok(spread>.5&&bend>.084,'knee separation at the catch '+JSON.stringify({fps,planned,spread,bend}))
    }finally{player.dispose()}
  }
})

test('Turning into a late dive catch clears the mask and sights the web as the valve opens',()=>{
  const world=avenue(48,215,22)
  for(const hz of [30,60,120])for(const yaw of [-2.8,.92,2.8]){
    const m=new Motion(world),camera=new ChaseCamera(world)
    const {player,joint,sleeveGap}=probe()
    m.teleport(new Vector3(0,43,0),north)
    m.setVelocity(new Vector3(0,-28,-18))
    camera.resize(1320,744)
    camera.reset(m)
    const dt=1/hz,turn=Math.round(.4*hz)
    let shots=0
    try{
      for(let i=0;i<.7*hz;i++){
        // Turn and request the web on the same frame, with no forecast.
        const input:Control={forward:north.clone(),move:new Vector3(),vertical:1,horizontal:0,
          yaw:i===turn?yaw:0,pitch:0,zoom:0,dive:true,swing:i>=turn,strike:false,snare:false,surge:false}
        controlsAtPhysicsRate(dt,input,d=>{camera.steer(d,m,input);m.update(d,input)})
        camera.update(dt,m)
        player.update(dt,m)
        const line=m.anchors[0]
        if(!line)continue
        if(line.age>=line.flight!)break
        const side=line.side===1?'_R':'_L'
        assert.ok(sleeveGap(line.side)>.15)
        if(line.age<=line.windup!)continue
        const socket=player.wrist(line.side,new Vector3())
        const ray=line.point.clone().sub(socket)
        assert.ok(socket.sub(joint('upperarm'+side)).angleTo(ray)<.15)
        assert.ok(joint('wrist'+side).sub(joint('lowerarm'+side)).angleTo(ray)<.15)
        shots++
      }
      assert.ok(shots>1)
    }finally{player.dispose()}
  }
})

test('Approaching the anchor faster than the reel still gives one loaded inversion and one exit',()=>{
  // Approaches captured from two high-speed playtest pulls. The normal
  // 11 m/s winch used to take most of the swing to pick up the line.
  const starts=[
    {hook:[-13.27,75.69,-74.34],vel:[-26.40,8.60,-17.73],hand:1 as const,age:.30},
    {hook:[-39.94,40.59,-13.95],vel:[-13.55,11.05,-9.66],hand:-1 as const,age:1.17}
  ]
  for(const hz of [24,30,60,120,144])for(const {hook,vel,hand,age} of starts){
    const {player,joint}=probe()
    const origin=new Vector3(0,80,0)
    const m=new Motion({query:()=>[],floor:()=>0,water:()=>false})
    const forward=new Vector3(vel[0],0,vel[2]).normalize()
    const point=origin.clone().add(new Vector3().fromArray(hook))
    const length=origin.clone().add(new Vector3(0,1.32,0)).distanceTo(point)
    const line={point,side:hand,age,buildingId:4,length,tension:.1,stretch:0,flight:.24}
    m.teleport(origin,forward)
    m.setVelocity(new Vector3().fromArray(vel))
    m.anchors.push(line)
    const dt=1/hz
    let last=0,full=false,turns=0,active=0,peak=0,exit=false
    try{
      for(let i=0;i<2.05*hz;i++){
        const t=i/hz
        const v=m.vel.clone()
        m.update(dt,{swing:true,glide:t>.045&&t<.117||t>=.21,move:new Vector3(),forward})
        player.update(dt,m)
        const tilt=player.inversion
        if(!last&&tilt){
          turns++
          assert.ok(line.tension>.16&&line.age>line.flight)
        }
        if(tilt>.95)full=true
        if(full&&tilt<.95)exit=true
        if(exit)assert.ok(tilt<=last+.0001,'spurious second kick')
        if(joint('head').y<joint('pelvis').y-.2)active+=dt
        if(t<1.1)assert.ok(v.distanceTo(m.vel)*hz<42,'sudden pull')
        last=tilt
        peak=Math.max(peak,m.reelSpeed)
      }
      assert.ok(full&&exit&&last===0,'one complete pull at '+hz+' Hz')
      assert.equal(turns,1)
      assert.ok(active>.23&&active<.85)
      assert.ok(peak>13&&peak<20,'approach speed sets the limit')
    }finally{player.dispose()}
  }
})

test('A fast approach picks up slack without a second inversion as the same cable reloads',()=>{
  for(const hz of [24,30,60,120,144]){
    const {player}=probe()
    const m=new Motion({query:()=>[],floor:()=>0,water:()=>false})
    const forward=new Vector3(-.588,0,.809).normalize()
    m.teleport(new Vector3(0,66.792,0),forward)
    m.setVelocity(new Vector3(-25.45,17.44,34.84))
    const point=new Vector3(-101.07,136.416,64.71)
    const line={point,side:1 as const,age:.333,buildingId:4,length:138.35,tension:.01,stretch:0,flight:.276}
    m.anchors.push(line)
    const dt=1/hz
    let started=0,count=0,prior=0,unloaded=false,reloaded=false,peak=0
    try{
      for(let i=0;i<2.95*hz;i++){
        const t=i/hz
        const v=m.vel.clone()
        m.update(dt,{swing:true,glide:true,trick:t>=.05&&t<=.165,move:new Vector3(),forward})
        player.update(dt,m)
        if(t<1.09)assert.ok(v.distanceTo(m.vel)*hz<35,'shock while taking up slack at '+hz)
        if(player.inversion&&!prior){
          count++
          started=t
          assert.ok(line.tension>.18,'must have a loaded line')
        }
        peak=Math.max(peak,player.inversion)
        prior=player.inversion
        if(peak>.9&&line.tension<.08)unloaded=true
        if(unloaded&&line.tension>.39)reloaded=true
      }
      assert.ok(reloaded&&peak>.95,'taut again after an unloaded interval at '+hz+' Hz')
      assert.ok(started<.371&&count===1&&prior===0,'start '+started+' turns '+count+' end '+prior)
    }finally{player.dispose()}
  }
})

test('The trailing glove clears the shoulder before firing out of a rooftop vault', async()=>{
  const world=await midtown(true)
  // Two Midtown departures on which the outgoing left glove used to be
  // almost perpendicular to the web when the sound and first strand fired.
  for(const [x,z,yaw] of [[197.601078,-181.765336,2.10760881],[99.133781,540.517666,.53795431]]){
    const top=surfaceHeight(world,x,z)
    const point=new Vector3(x,top,z)
    const aim=new Vector3(Math.sin(yaw),0,-Math.cos(yaw))
    for(const fps of [30,60,120]){
      const {player,joint}=probe(),m=new Motion(world)
      const c=new ChaseCamera(world)
      const perch=top>world.floor(x,z)+5
      m.teleport(point,aim,perch)
      m.level=3
      c.resize(880,495)
      c.reset(m)
      player.update(perch?2.4:.035,m,null,perch?yaw+.30:undefined)
      const f:Control={forward:aim.clone(),move:new Vector3(),yaw:0,pitch:0,zoom:0,vertical:0,horizontal:0,
        strike:false,snare:false,surge:false}
      let vault=false,fired=false
      try {
        for(let k=0;k<fps*5&&!fired;k++){
          f.vertical=+(k>0)
          f.swing=k>0
          if(m.mode==='vault')vault=true
          controlsAtPhysicsRate(1/fps,f,d=>{c.steer(d,m,f);m.update(d,f)})
          c.update(1/fps,m)
          player.update(1/fps,m)
          const a=m.anchors[0]
          if(vault&&a?.side===-1&&a.age>=(a.windup??0)&&a.age<=(a.windup??0)+1/fps+.009){
            const w=joint('wrist_L'),arm=w.clone().sub(joint('upperarm_L')).normalize()
            const aim=a.point.clone().sub(w).normalize()
            const fore=w.clone().sub(joint('lowerarm_L')).normalize()
            assert.ok(Math.min(arm.dot(aim),fore.dot(aim))>.93,'cast from the shoulder at '+fps+' Hz')
            assert.equal(a.tension,0)
            fired=true
          }
        }
        assert.ok(fired,'missing left cast at '+x+', '+fps+' Hz')
      } finally {player.dispose()}
    }
  }
})
