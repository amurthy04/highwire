import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Vector3,type SkinnedMesh} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import type {Control} from '../../src/engine/input'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {Motion} from '../../src/motion'
import {castTime} from '../../src/motion/cast'
import {block,city,north} from '../motion/fixtures'
import {motion} from './fixture'
import {probe} from './player'

function aheadOfChest(mesh:SkinnedMesh,socket:Vector3,chest:Vector3){
  const bone=mesh.skeleton.getBoneByName('spine01')!
  const front=new Vector3(0,0,-1).applyQuaternion(bone.getWorldQuaternion(new Quaternion()))
    .applyQuaternion(mesh.getWorldQuaternion(new Quaternion()))
  return socket.clone().sub(chest).dot(front)
}

test('A surprise cast off a roof carries the dive through the turn and sights the valve before firing',()=>{
  // Run off the edge holding W+C. Swap C for Shift once the feet are
  // rising, first early in the dive and then at near-horizontal pitch.
  for(const hz of [24,30,60,90,120,144])for(const side of [-1,1] as const)for(const press of [.43,.5]){
    const dt=1/hz,cast=Math.round(press*hz)
    const world=city([block(1,-24,-3,48,36,110),block(2,side===1?14:-44,-144,30,120,240)])
    const m=new Motion(world),camera=new ChaseCamera(world)
    m.teleport(new Vector3(0,110,0),north)
    m.setVelocity(new Vector3(0,0,-10.5))
    camera.reset(m)
    const input:Control={forward:north.clone(),move:new Vector3(),yaw:0,pitch:0,zoom:0,
      vertical:1,horizontal:0,strike:false,snare:false,surge:false}
    const {player,joint,sleeveGap}=probe()
    const label=hz+' Hz, '+side+' at '+press
    const previous=new Vector3(),velocity=new Vector3()
    const feet=['foot_L','foot_R'],last=feet.map(()=>new Vector3()),speed=feet.map(()=>new Vector3())
    let fired=false,loaded=false
    try{
      for(let i=0;i<cast+.45*hz;i++){
        input.dive=i<cast
        input.swing=i>=cast
        controlsAtPhysicsRate(dt,input,h=>{camera.steer(h,m,input);m.update(h,input)})
        camera.update(dt,m)
        player.update(dt,m)
        const line=m.anchors[0]
        const axis=joint('head').sub(joint('pelvis')).normalize()
        const rate=new Vector3().crossVectors(previous,axis).setLength(previous.angleTo(axis)*hz)
        if(i===cast-1)assert.equal(m.mode,'dive')
        if(i===cast){
          assert.equal(line?.side,side)
          assert.ok(velocity.length()>6,label)
          assert.ok(rate.distanceTo(velocity)<8.5,label+' reversed the trunk at the cast')
        }
        for(const [j,key] of feet.entries()){
          const foot=joint(key).sub(m.pos)
          const v=foot.clone().sub(last[j]).multiplyScalar(hz)
          if(i===cast&&hz>=60)assert.ok(v.dot(speed[j])>0,label+' reversed '+key)
          last[j].copy(foot)
          speed[j].copy(v)
        }
        if(line){
          assert.ok(Math.min(sleeveGap(-1),sleeveGap(1))>.17,label+' sleeve through mask')
          if(line.age<=line.flight!){
            assert.ok(rate.distanceTo(velocity)*hz<530,label+' abrupt turn during flight')
            if(line.age>=line.windup!){
              const socket=player.wrist(side,new Vector3()),ray=line.point.clone().sub(socket)
              const suffix=side===1?'_R':'_L'
              const arm=socket.sub(joint('upperarm'+suffix))
              const forearm=joint('wrist'+suffix).sub(joint('lowerarm'+suffix))
              assert.ok(arm.angleTo(ray)<.09&&forearm.angleTo(ray)<.12,label+' shot missed the hook')
              assert.ok(axis.y>.16,label+' fired while inverted')
              fired=true
            }
          }else if(line.tension>0){loaded=true;break}
        }
        previous.copy(axis)
        velocity.copy(rate)
      }
      assert.ok(fired&&loaded,label)
    }finally{player.dispose()}
  }
})

test('A late catch leads with the firing shoulder and carries both boots through the load',()=>{
  // The last dive frame has the heels overhead. Shift and a turn away
  // from the firing side leave only 132 ms to sight the nearby building.
  for(const hz of [24,30,60,90,120,144])for(const side of [-1,1] as const){
    const m=new Motion(city([block(1,side===1?3:-25,-16,22,2,60)]))
    m.teleport(new Vector3(0,45,0),north)
    m.setVelocity(new Vector3(0,-46,-11))
    m.mode='dive'
    m.age=3.33
    const {player,joint,sleeveGap,mesh}=probe()
    const dt=1/hz,steps=Math.ceil(120/hz),move=new Vector3(-.7*side,0,-1).normalize()
    const hand=side===1?'_R':'_L',other=side===1?'_L':'_R'
    const feet=()=>[joint('foot_L').sub(m.pos),joint('foot_R').sub(m.pos)]
    const trunk=()=>joint('head').sub(joint('pelvis')).normalize()
    const label=hz+' Hz, '+hand
    let fired=false,caught=false
    try{
      player.update(dt,m)
      let last=feet(),axis=trunk()
      assert.ok(axis.y<-.8,label)
      for(let k=0;k<hz*.47;k++){
        for(let j=0;j<steps;j++)m.update(dt/steps,{move,forward:north,swing:true})
        player.update(dt,m)
        const line=m.anchors[0]
        assert.equal(line?.side,side)
        const next=trunk(),now=feet()
        assert.ok(next.angleTo(axis)*hz<16,label+' abrupt trunk turn')
        for(const i of [0,1])assert.ok(now[i].distanceTo(last[i])*hz<10,label+' boot whipped through')
        assert.ok(Math.min(sleeveGap(-1),sleeveGap(1))>.18,label+' sleeve through mask')
        if(line.age>=line.windup!&&line.age<line.flight!){
          const shoulder=joint('upperarm'+hand),socket=player.wrist(side,new Vector3())
          const shot=line.point.clone().sub(socket)
          const forearm=joint('wrist'+hand).sub(joint('lowerarm'+hand))
          assert.ok(next.y>.12&&shoulder.y>joint('upperarm'+other).y+.07,label+' shoulder did not lead')
          assert.ok(aheadOfChest(mesh,socket,joint('spine01'))>.02,label+' web fired behind chest')
          assert.ok(socket.sub(shoulder).angleTo(shot)<.055&&forearm.angleTo(shot)<.086,label+' lost aim')
          fired=true
        }
        if(line.age>=line.flight!&&!caught){
          const high=Math.max(now[0].y,now[1].y)+m.pos.y
          assert.ok(high>joint('pelvis').y+.19,label+' legs dropped before the line caught')
          caught=true
        }
        axis=next
        last=now
      }
      assert.ok(fired&&caught&&m.anchors[0].tension>.8,label)
      assert.ok(Math.max(last[0].y,last[1].y)+m.pos.y<joint('pelvis').y-.34,label+' heels never followed')
    }finally{player.dispose()}
  }
})

test('High and wide hooks let the chest lead without whipping the boots under the body',()=>{
  // Isolate the cast from steering and hook selection. Compare a high
  // shot to a lower diagonal one and a long reach almost straight out.
  for(const [x,y,z] of [[20,84,-10],[17,70,-16],[50,70,-8]])for(const side of [-1,1] as const)for(const hz of [24,30,60,144]){
    const dt=1/hz,hand=side===1?'_R':'_L',other=side===1?'_L':'_R'
    const s=motion({mode:'dive',pos:new Vector3(0,45,0),vel:new Vector3(0,-48,-11),age:3.33,grounded:false})
    const point=new Vector3(x*side,y,z),length=point.distanceTo(s.pos.clone().add(new Vector3(0,1.32,0)))
    const line={point,side,buildingId:1,length,tension:0,age:0,windup:.132,flight:.132+castTime(length)}
    const {player,joint,mesh,sleeveGap}=probe()
    const label=x+' m, '+hand+' at '+hz+' Hz'
    const feet=()=>[joint('foot_L').sub(s.pos),joint('foot_R').sub(s.pos)]
    try{
      player.update(dt,s)
      let fired=false,last=feet()
      s.mode='swing'
      s.anchors=[line]
      for(let t=dt;t<line.flight;t+=dt){
        s.pos.addScaledVector(s.vel,dt)
        s.age=line.age=t
        player.update(dt,s)
        const now=feet()
        for(const i of [0,1])assert.ok(now[i].distanceTo(last[i])*hz<12,label+' boot speed')
        last=now
        if(t<line.windup)continue
        const shoulder=joint('upperarm'+hand),socket=player.wrist(side,new Vector3())
        const shot=point.clone().sub(socket)
        const forearm=joint('wrist'+hand).sub(joint('lowerarm'+hand))
        assert.ok(aheadOfChest(mesh,socket,joint('spine01'))>.02,label+' cast behind chest')
        assert.ok(shoulder.y>joint('upperarm'+other).y+.055,label+' firing shoulder stayed low')
        assert.ok(socket.sub(shoulder).angleTo(shot)<.06&&forearm.angleTo(shot)<.08,label+' glove lost aim')
        assert.ok(sleeveGap(side)>.18,label+' sleeve through mask')
        fired=true
      }
      assert.ok(fired,label)
    }finally{player.dispose()}
  }
})
