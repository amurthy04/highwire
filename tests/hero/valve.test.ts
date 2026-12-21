import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,Scene,Vector3} from 'three'
import {Motion} from '../../src/motion'
import {Strands} from '../../src/engine/strands'
import {avenue,still,north} from '../motion/fixtures'
import {probe} from './player'

test('Both moving strands start inside their physical outlet and fit through the rim on a dive and switch',()=>{
  const scene=new Scene(),silk=new Strands(scene),{player}=probe()
  const origin=new Vector3(),axis=new Vector3(),start=new Vector3(),direction=new Vector3()
  try{
    for(const hz of [24,60,144]){
      const m=new Motion(avenue(48,215,32)),seen=new Set<number>(),dt=1/hz
      m.teleport(new Vector3(0,90,0),north)
      m.setVelocity(new Vector3(0,-46,-28))
      for(let k=0;k<1.6*hz;k++){
        m.update(dt,{forward:north,move:still,dive:k*dt<.3,swing:k*dt>.3,switchWeb:k===Math.floor(.6*hz)})
        player.update(dt,m)
        silk.update(dt,m,player,1080)
        for(const line of m.anchors){
          if(line.age<=(line.windup??0)||line.age>=line.flight!)continue
          const right=line.side===1
          const mouth=player.root.getObjectByName(right?'Valve R':'Valve L') as Mesh
          const web=scene.getObjectByName(right?'Right web':'Left web') as Mesh
          if(!web.visible)continue
          mouth.getWorldPosition(origin)
          mouth.localToWorld(axis.set(.08,.556,.831)).sub(origin).normalize()
          const p=web.geometry.getAttribute('position')
          start.fromBufferAttribute(p,0)
          direction.fromBufferAttribute(p,2).sub(start).normalize()
          assert.ok(start.add(web.position).distanceTo(origin)<1e-6)
          // Oblique cut through the initial 2.85 mm core. Include drift
          // from the origin to the outermost part of the 3.5 mm throat.
          const cos=direction.dot(axis)
          assert.ok(cos>0&&(2.85+1.92*Math.sqrt(Math.max(0,1-cos*cos)))/cos<3.5)
          seen.add(line.side)
        }
      }
      assert.equal(seen.size,2,hz+' Hz')
    }
  }finally{silk.dispose();player.dispose()}
})
