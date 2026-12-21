import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Vector3} from 'three'
import {Motion} from '../../src/motion'
import {facades,type Facade} from '../../src/motion/facades'
import {block,city,still} from '../motion/fixtures'
import {motion} from './fixture'
import {probe} from './player'

test('A fast catch extends the arms without throwing the torso into the wall',()=>{
  const world=city([block(1,-200,-25,400,25,110)])
  for(const hz of [30,60,120,144])for(const [closing,along] of [[54,0],[53,46],[30,-33]]){
    const {player,mesh,joint,sample}=probe(),skin=sample()
    const m=new Motion(world),steps=Math.ceil(120/hz)
    const forward=new Vector3(along,0,-closing).normalize()
    m.teleport(new Vector3(0,80,9.4),forward)
    m.setVelocity(new Vector3(along,0,-closing))
    try{
      player.update(1/hz,m)
      // A planted hand can stay still while the controller covers its
      // final half metre. Measure the torso in world space throughout.
      const torso=()=>joint('pelvis').lerp(joint('spine03'),.5)
      let last=torso(),incoming=0,peak=0,touched=false
      for(let i=0;i<hz*.6&&m.pos.z>.402;i++){
        for(let j=0;j<steps;j++)m.update(1/(hz*steps),{forward,move:still})
        player.update(1/hz,m)
        const now=torso()
        if(m.braced||incoming){
          if(!incoming)incoming=m.vel.length()
          peak=Math.max(peak,now.distanceTo(last)*hz)
          skin.update()
          const inv=mesh.getWorldQuaternion(new Quaternion()).invert()
          const depth=mesh.getWorldPosition(new Vector3()).z+skin.supportAlong(new Vector3(0,0,1).applyQuaternion(inv))
          assert.ok(depth>=-.0011,'skin penetrated the wall by '+(-depth))
          if(depth<.01)touched=true
        }
        last=now
      }
      assert.ok(touched&&incoming>0&&m.pos.z<.402)
      assert.ok(peak<incoming*(along?1.12:1.25),JSON.stringify({hz,closing,along,incoming,peak}))
    }finally{skin.depth.dispose();player.dispose()}
  }
})

test('The suit clears a corner on a loaded swing without a sideways jump at the second face',()=>{
  const world=city([block(1,0,-25,80,25,33)])
  for(const hz of [30,60,120,144]){
    const {player,mesh,joint,sample}=probe(),skin=sample()
    const s={...motion({mode:'swing',grounded:false,forward:new Vector3(41,0,-21).normalize(),
      anchors:[{side:1,age:.7,point:new Vector3(14,64,-6),buildingId:2,length:36,tension:.65}]}),world}
    const walls:Facade[]=[]
    let last:Vector3|undefined,peak=0,nearest=Infinity
    try{
      // Approach the exposed vertex, then travel along the next pane.
      // Hold the path fixed so only the rendered clearance changes.
      for(let i=-Math.ceil(hz*.23);i<=Math.ceil(hz*.1);i++){
        const t=i/hz
        s.vel.set(t>=0?37:41,-5,t>=0?5.8:-21)
        s.pos.set(.2,30,.435).addScaledVector(s.vel,t)
        s.age=s.anchors[0].age=.7+t
        player.update(1/hz,s)
        const pelvis=joint('pelvis').sub(s.pos)
        if(last)peak=Math.max(peak,pelvis.distanceTo(last)*hz)
        last=pelvis
        if(!facades(world,s.pos,walls,1.8))continue
        const {normal,gap}=walls[0]
        const inv=mesh.getWorldQuaternion(new Quaternion()).invert()
        const offset=mesh.getWorldPosition(new Vector3()).sub(s.pos)
        skin.update()
        const shell=skin.supportAlong(normal.clone().applyQuaternion(inv))
        nearest=Math.min(nearest,gap+offset.dot(normal)+shell)
      }
      assert.ok(nearest>=-.0011&&nearest<.01,'skin gap '+nearest)
      assert.ok(peak<11,hz+' Hz sideways correction reached '+peak+' m/s')
    }finally{skin.depth.dispose();player.dispose()}
  }
})
