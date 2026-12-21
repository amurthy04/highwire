import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import {Strands} from '../../src/engine/strands'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {suffix} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {ROLL_TIME} from '../../src/motion/airRoll'
import {avenue,city,north,still} from '../motion/fixtures'
import {probe} from './player'

test('A dodge completes its bank around the flight path without reversing or passing a glove through a knee',()=>{
  for(const hz of [24,60,144])for(const side of [-1,1])for(const mode of ['dive','rise','web']){
    const {player,mesh,joint}=probe()
    try{
      const m=new Motion(mode==='web'?avenue(54,241):city())
      m.teleport(new Vector3(0,135,0),north)
      m.setVelocity(mode==='dive'?new Vector3(0,-56,-25):mode==='rise'?new Vector3(0,31,-49):new Vector3(0,-14,-21))
      const dt=1/hz
      for(let k=0;k<hz*(mode==='web'?.87:.24);k++){
        m.update(dt,{move:still,forward:north,dive:mode==='dive',swing:mode==='web'})
        player.update(dt,m)
      }
      if(mode==='web')assert.equal(m.mode,'swing')
      const frame=mesh.parent!,previous=frame.quaternion.clone()
      let bank=0
      for(let k=1;k*dt<ROLL_TIME;k++){
        m.update(dt,{move:new Vector3(side,0,0),forward:north,evade:true})
        player.update(dt,m)
        assert.equal(m.mode,'evade')
        const pitch=m.airRollPitch!
        const delta=frame.quaternion.clone().multiply(previous.invert())
        previous.copy(frame.quaternion)
        const vector=new Vector3(delta.x,delta.y,delta.z)
        const angle=2*Math.atan2(vector.length(),Math.abs(delta.w))
        const along=new Vector3(0,-Math.sin(pitch),-Math.cos(pitch))
        const actual=side*angle*vector.normalize().dot(along)*Math.sign(delta.w)
        assert.ok(actual>0&&angle*hz<22.7,'roll changed direction or snapped')
        bank+=actual
        for(const suffix of ['_L','_R']){
          for(const id of ['wrist','finger3-3','finger5-2']){
            const hand=joint(id+suffix)
            assert.ok(hand.distanceTo(joint('head'))>.235)
            for(const other of ['_L','_R'])assert.ok(hand.distanceTo(joint('lowerleg'+other))>.124)
          }
        }
        assert.ok(joint('foot_L').distanceTo(joint('foot_R'))>.218)
      }
      // At most one frame remains before the final zero-velocity pose.
      assert.ok(bank>5.96&&bank<6.45,mode+' at '+hz+' Hz, turn '+bank)
    }finally{player.dispose()}
  }
})

test('A bank interrupted by a wall sights the next web before it leaves the wrist',()=>{
  for(const hz of [24,30,60,120,144])for(const side of [-1,1]){
    // Contact can go straight into the cast or leave a short brace first.
    for(const [gap,vy,speed] of [[1.25,7,25],[1.65,7,50],[1.25,-24,25],[1.65,-24,25],[1.85,-24,25],[2.05,-24,25]]){
      const world=avenue(48,215,22),m=new Motion(world),camera=new ChaseCamera(world)
      const {player,joint,mesh,sleeveGap}=probe(),scene=new Scene(),lines=new Strands(scene)
      m.teleport(new Vector3(side*(24-gap),115,0),north)
      m.setVelocity(new Vector3(0,vy,-speed))
      camera.resize(1320,744)
      camera.reset(m)
      const dt=1/hz
      let bank=0,shots=0,contact=false
      try{
        for(let i=0;i<hz;i++){
          const f={forward:north.clone(),move:new Vector3(),yaw:0,pitch:0,zoom:0,
            horizontal:i*dt<.12?side:0,vertical:i*dt>=.12?1:0,
            swing:i>=2,evade:i>=2&&i<=6,strike:false,snare:false,surge:false}
          controlsAtPhysicsRate(dt,f,d=>{camera.steer(d,m,f);m.update(d,f)})
          camera.update(dt,m)
          const a=m.anchors[0],hand=a&&suffix(a.side)
          const arm=a&&mesh.skeleton.getBoneByName('upperarm'+hand)!
          const prior=arm?.quaternion.clone()
          player.update(dt,m)
          lines.update(dt,m,player,744)
          if(m.mode==='evade')bank=m.phase
          if(m.pos.x*side>23.59)contact=true
          if(!a)continue
          assert.ok(prior.angleTo(arm.quaternion)<24.01*dt)
          assert.ok(sleeveGap(a.side)>.15)
          if(m.pos.z< -5)for(let finger=1;finger<=5;finger++)
            assert.ok(joint('finger'+finger+'-3'+hand).x*side<24,'glove crossed glass')
          const web=scene.getObjectByName(a.side===1?'Right web':'Left web')!
          if(a.age<=a.windup!){assert.ok(!web.visible);continue}
          if(a.age>=a.flight!)break
          assert.ok(web.visible)
          assert.equal(a.tension,0)
          const socket=player.wrist(a.side,new Vector3())
          assert.ok(socket.distanceTo(web.position)<1e-6)
          const ray=a.point.clone().sub(socket)
          const forearm=joint('wrist'+hand).sub(joint('lowerarm'+hand))
          assert.ok(socket.sub(joint('upperarm'+hand)).angleTo(ray)<.15)
          assert.ok(forearm.angleTo(ray)<.15)
          shots++
        }
        assert.ok(contact&&bank>.32&&bank<.7&&shots>1)
      }finally{lines.dispose();player.dispose()}
    }
  }
})
