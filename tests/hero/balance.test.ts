import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {attribute,primitive} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'
import {north,still,city} from '../motion/fixtures'

// Estimate the centre from the actual deformed surface. No joints, phase
// weights or offsets from the live balance model enter the measurement.
function volumeProbe(){
  const skin=makeProbe()
  const {rig,transform,update}=skin
  const triangles=attribute(primitive.indices)
  const vertices=new Float64Array(attribute(primitive.attributes.POSITION).length)
  const measure=(mesh:ReturnType<typeof probe>['mesh'],pos:Vector3)=>{
    mesh.parent!.getWorldQuaternion(rig.orientation)
    mesh.parent!.getWorldPosition(rig.base).sub(pos)
    for(const b of mesh.skeleton.bones)rig.at(b.name).local.copy(b.quaternion)
    update()
    for(let i=0;i<vertices.length;i+=3)transform(i/3).toArray(vertices,i)
    // Signed tetrahedra around a point one metre above the origin.
    // Keep the origin nearby because clothing has seams and overlaps.
    const xyz=vertices
    let v=0,x=0,y=0,z=0
    for(let i=0;i<triangles.length;i+=3){
      const a=triangles[i]*3,b=triangles[i+1]*3,c=triangles[i+2]*3
      const ax=xyz[a],ay=xyz[a+1]-1,az=xyz[a+2]
      const bx=xyz[b],by=xyz[b+1]-1,bz=xyz[b+2]
      const cx=xyz[c],cy=xyz[c+1]-1,cz=xyz[c+2]
      const w=ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx)
      v+=w
      x+=w*(ax+bx+cx)
      y+=w*(ay+by+cy)
      z+=w*(az+bz+cz)
    }
    assert.ok(v/6>.06&&v/6<.11,'suit volume in cubic metres')
    return new Vector3(x/(4*v),y/(4*v)+1,z/(4*v))
  }
  return {measure,dispose:()=>skin.palette.depth.dispose()}
}

test('The torso moves against the legs to keep the volume of the spinning suit on the flight path',()=>{
  const shell=volumeProbe()
  const cases=[
    {move:'backflip',horizontal:0,vertical:0,bank:false,hz:30},
    {move:'frontflip to pike',horizontal:0,vertical:1,bank:false,hz:60},
    {move:'corkscrew',horizontal:1,vertical:1,bank:false,hz:120},
    {move:'roll to aerial',horizontal:-1,vertical:0,bank:false,hz:24},
    {move:'air dodge',horizontal:1,vertical:0,bank:true,hz:60}
  ]
  try{
    for(const {move,horizontal,vertical,bank,hz} of cases){
      const {player,mesh}=probe()
      try{
        const m=new Motion(city())
        m.teleport(new Vector3(11744,191,-28765),north)
        m.setVelocity(new Vector3(-3,1,-32))
        const dt=1/hz
        for(let i=0;i<.6*hz;i++){
          m.update(dt,{forward:north,move:still})
          player.update(dt,m)
        }
        const direction=new Vector3(horizontal,0,-vertical)
        const samples:Vector3[]=[]
        let last=-1
        for(let i=0;i<1.75*hz;i++){
          m.update(dt,{forward:north,move:direction,horizontal,vertical,trick:!bank,evade:bank})
          player.update(dt,m)
          if(bank?m.mode!=='evade':m.mode!=='trick'||(m.trickChain??0)>2)break
          const part=Math.floor(m.phase*4)+4*(m.trickChain??0)
          if(part===last)continue
          last=part
          samples.push(shell.measure(mesh,m.pos))
        }
        assert.ok(samples.length>=(bank?4:8),move+' should complete')
        for(const a of samples)for(const b of samples){
          assert.ok(a.distanceTo(b)<.05,move+' orbit '+a.distanceTo(b))
        }
      }finally{player.dispose()}
    }
  }finally{shell.dispose()}
})
