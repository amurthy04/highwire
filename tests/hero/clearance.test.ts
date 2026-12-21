import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {Relief} from '../../src/city/relief'
import {motion} from './fixture'
import {probe} from './player'
import {block,city} from '../motion/fixtures'

test('The free hand lifts over a sill while a diagonal grip stays against an oblique pier',()=>{
  for(const fps of [30,60,120]){
    const {player,joint,sample,mesh}=probe(),skin=sample()
    const patch=new Relief()
    const a=.7
    const x=new Vector3(Math.cos(a),0,Math.sin(a)),n=new Vector3(-x.z,0,x.x),up=new Vector3(0,1,0)
    const building=block(3,-7,-20,14,20,35)
    const p=building.points
    for(let i=0;i<p.length;i+=2){
      const u=p[i],v=p[i+1]
      p[i]=u*x.x+v*n.x
      p[i+1]=u*x.z+v*n.z
    }
    const world=city([building])
    const stone=new Float64Array([-.39*x.x,-.39*x.z,x.x,x.z,.312,0,34.99,.27, 0,0,x.x,x.z,5,10,10.234,.319])
    world.relief=(pos,normal,gap)=>{
      patch.begin(pos,normal,gap)
      patch.courses(stone)
      return patch
    }
    const s={...motion({mode:'wallrun',grounded:false,clinging:true,wallNormal:n,vel:new Vector3(0,3.2,0),
        forward:n.clone().negate()}),world}
    let previous=0,highest=0,largest=0,slip=0,worst=0
    try {
      for(let k=0;k<fps*2;k++){
        s.pos.copy(n).multiplyScalar(.4)
        s.pos.y=7+3.2*k/fps
        player.update(1/fps,s)
        const base=mesh.getWorldPosition(new Vector3()).sub(s.pos)
        const inv=mesh.getWorldQuaternion(new Quaternion()).invert()
        skin.update()
        const d=skin.supportOnRelief(n.clone().applyQuaternion(inv),up.clone().applyQuaternion(inv),
          x.clone().applyQuaternion(inv),base.dot(x),base.y,patch)+.4+base.dot(n)
        const offset=joint('pelvis').sub(s.pos).dot(n)
        worst=Math.min(d,worst)
        highest=Math.max(highest,offset)
        if(k)largest=Math.max(largest,Math.abs(offset-previous))
        previous=offset
        let nearest=Infinity
        for(const name of ['foot_L','foot_R','wrist_L','wrist_R']){
          const p=joint(name).sub(s.pos)
          const seat=name.startsWith('foot')?.102:.036
          nearest=Math.min(nearest,Math.abs(.4+p.dot(n)-seat-patch.at(p.dot(x),p.y,.078,.122)))
        }
        slip=Math.max(nearest,slip)
      }
      assert.ok(worst>-.004,'suit to stone '+worst)
      assert.ok(highest>.14&&highest<.29)
      assert.ok(largest<.033,'body bounced '+largest)
      assert.ok(slip<.04,'all contacts open by '+slip)
    }finally{skin.depth.dispose();player.dispose()}
  }
})
