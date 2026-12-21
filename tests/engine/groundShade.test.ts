import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Line3,Matrix4,MeshDepthMaterial,PerspectiveCamera,Scene,Skeleton,SkinnedMesh,Vector3} from 'three'
import {Contact} from '../../src/engine/contact'
import {groundField} from '../../src/engine/groundShade'
import {Footing} from '../../src/hero/footing'
import {movement} from '../../src/hero/movement'
import {resetScratch} from '../../src/hero/pose'
import {motion} from '../hero/fixture'
import {makeProbe} from '../hero/skin'
import {city} from '../motion/fixtures'

test('Ground shadows follow the skinned soles across grades, turns and a moving lens',()=>{
  const {rig,update,transform,groups}=makeProbe()
  const bones:Bone[]=[]
  rig.pelvis.node.traverse(node=>{if(node instanceof Bone)bones.push(node)})
  const mesh=new SkinnedMesh(),hero=new Group(),frame=new Group()
  const scene=new Scene(),camera=new PerspectiveCamera(),contact=new Contact()
  mesh.bind(new Skeleton(bones),new Matrix4())
  mesh.customDepthMaterial=new MeshDepthMaterial()
  mesh.position.copy(rig.center).negate()
  hero.name='Hero'
  scene.add(hero)
  hero.add(frame)
  frame.add(mesh)
  const world=city()
  const s=Object.assign(motion({vel:new Vector3()}),{world})
  const point=(id:number)=>new Vector3().fromArray(groundField.uBodyPoints.value,4*id)
    .add(groundField.uGroundOrigin.value)
  const foot=new Line3(),q=new Vector3(),low=new Vector3()
  try {
    for(const [x,y,z,slope] of [[0,.132,1,0],[-56540.13,63.125,44518.76,-.018],[78510.3,234.3,-384096.1,.013]]){
      world.floor=(a,b)=>y+slope*(a-x+.14*(b-z))
      s.pos.set(x,y,z)
      hero.position.copy(s.pos)
      for(const heading of [0,1.742,-2.22])for(const mode of ['idle','charge'] as const){
        s.mode=mode
        s.age=1.61
        s.charge=mode==='charge'?1:0
        resetScratch()
        const footing=new Footing().update(s,heading,1/60,true)
        movement(rig,s,{time:1.61,heading,stride:0,bank:0,previousSide:1,footing})
        update()
        frame.position.copy(rig.base)
        frame.quaternion.copy(rig.orientation)
        hero.rotation.y=-heading
        scene.updateMatrixWorld(true)
        camera.position.set(x-3,y+1.55,z)
        contact.prepare(scene,camera,false)
        assert.equal(groundField.uGroundStrength.value,1)
        const shoeIndices=[5,6,13,14]
        const shoePoints=shoeIndices.map(point)
        for(let side=0;side<2;side++){
          let gap=Infinity
          for(const index of groups[side]){
            q.copy(transform(index)).applyMatrix4(hero.matrixWorld)
            const dy=q.y-world.floor(q.x,q.z)
            if(dy<gap){gap=dy;low.copy(q)}
          }
          assert.ok(Math.abs(gap)<.002,mode+' boot gap '+gap)
          foot.set(shoePoints[side*2],shoePoints[side*2+1])
          foot.closestPointToPoint(low,true,q)
          assert.ok(q.distanceTo(low)<.075,mode+' shadow missed boot by '+q.distanceTo(low))
        }
        // Cross a 64 m origin boundary with only the camera. The foot
        // points in world metres should remain fixed to within 10 μm.
        const anchor=groundField.uGroundOrigin.value.clone()
        camera.position.set(anchor.x+(x<anchor.x?-33:33),y+1.4,z+7)
        contact.prepare(scene,camera,true)
        assert.ok(groundField.uGroundStrength.value>0)
        assert.notDeepEqual(groundField.uGroundOrigin.value,anchor)
        for(const [index,id] of shoeIndices.entries())assert.ok(point(id).distanceTo(shoePoints[index])<.00001)
      }
    }
    hero.visible=false
    contact.prepare(scene,camera,false)
    assert.equal(groundField.uGroundStrength.value,0)
    hero.visible=true
    camera.position.copy(hero.position).addScalar(85)
    contact.prepare(scene,camera,false)
    assert.equal(groundField.uGroundStrength.value,0)
  } finally {
    contact.dispose()
    mesh.skeleton.dispose()
    mesh.customDepthMaterial.dispose()
    mesh.geometry.dispose()
    if(!Array.isArray(mesh.material))mesh.material.dispose()
  }
})
