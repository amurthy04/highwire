import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {Motion,type StreetObstacle} from '../../src/motion'
import {streetGap} from '../../src/motion/street'
import {block,city,north,still} from '../motion/fixtures'
import {probe} from './player'

test('The last running arm stroke clears a parked van through the transition into a short jump',()=>{
  const w=city([block(111,-18,-48,36,10,150)])
  const van:StreetObstacle={kind:'vehicle',id:2,x:0,z:-14,dx:1,dz:0,base:0,height:2.24,
    halfLength:2.8,halfWidth:1.035,speed:0}
  w.obstacles=()=>[van]
  const n=new Vector3(),origin=n.clone(),q=new Quaternion(),up=n.clone(),axis=n.clone()
  const m=new Motion(w)
  const {player,mesh,sample}=probe(),skin=sample()
  try {
    for(const hz of [30,60,144])for(const gap of [.451,.6]){
      m.teleport(still,north)
      let tapped=false
      for(let i=0;i<hz*2;i++){
        const press=!tapped&&streetGap(van,m.pos.x,m.pos.z,n)<=gap
        m.update(1/hz,{forward:north,move:north,walk:press,zip:press})
        tapped||=press
        player.update(1/hz,m)
        if(m.mode==='zip'&&m.age>.15)break
        if(streetGap(van,m.pos.x,m.pos.z,n)>1.05)continue
        skin.update()
        mesh.getWorldPosition(origin)
        mesh.getWorldQuaternion(q).invert()
        up.set(0,1,0).applyQuaternion(q)
        axis.set(0,0,1).applyQuaternion(q)
        const front=origin.z+skin.supportAlong(axis,up,-origin.y,van.height-origin.y)
        assert.ok(front>van.z+van.halfWidth-.002,'skin overlap at '+hz+' Hz on '+m.mode)
      }
      assert.ok(tapped&&m.pointHop)
    }
  }finally{skin.depth.dispose();player.dispose()}
})
