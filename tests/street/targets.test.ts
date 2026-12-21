import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Fixtures} from '../../src/street/fixtures'
import {makeCell} from '../../src/street/network'
import {LAMP,SIGNAL,PARKING,type Site} from '../../src/street/sites'

function cell(tx=0,tz=0){
  return makeCell({tx,tz,size:512,lod:'detail',roads:[],areas:[],buildings:[],trees:[]},1)
}
function pole(kind:number,x:number,z:number,yaw:number):Site{
  return {x,z,y:3.25,yaw,kind,phase:0,style:0,distance:0}
}
function fixtureScene(){
  const scene=new T.Scene(),texture=new T.Texture()
  const fixtures=new Fixtures(scene,'low',texture,{value:0})
  const camera=new T.PerspectiveCamera(65,1.77,.05,1000)
  const aim=(x:number,y:number,z:number)=>{
    camera.position.set(x,y,z)
    camera.lookAt(25,10,50)
    camera.updateMatrixWorld()
    fixtures.update(.4,camera,{add(){}} as Parameters<Fixtures['update']>[2])
    scene.updateMatrixWorld(true)
    return scene.children.filter(o=>o.visible&&/^(Streetlights|Traffic signals)/.test(o.name)) as T.InstancedMesh[]
  }
  return {fixtures,aim,dispose(){fixtures.dispose();texture.dispose()}}
}

test('landing points lie on the real rotated lamp caps and signal arms across detail levels',()=>{
  const {fixtures,aim,dispose}=fixtureScene()
  const block=cell()
  const sites=[pole(SIGNAL,22,50,Math.PI/3),pole(LAMP,29,54,-.87),pole(PARKING,25,51,1)]
  try{
    fixtures.add(block,sites)
    assert.equal(fixtures.perches(25,50,60).length,0)
    let first:number[][]|undefined
    for(const eye of [67,148,67]){
      const meshes=aim(25,10,eye)
      const points=fixtures.perches(25,50,60)
      assert.equal(points.length,2)
      assert.equal(meshes.length,2)
      assert.ok(meshes.every(m=>m.name.endsWith(' distant')===(eye===148)))
      for(const target of points){
        const {pos,edge,id}=target
        assert.ok(Number.isSafeInteger(id)&&id<-(2**50))
        assert.equal(target.kind,'rail')
        assert.ok(Math.abs(edge.length()-1)<1e-8&&edge.y===0)
        assert.ok(Math.abs(target.distance-Math.hypot(25-pos.x,50-pos.z))<1e-8)
        const ray=new T.Raycaster(pos.clone().add(new T.Vector3(0,2,0)),new T.Vector3(0,-1,0))
        const hit=ray.intersectObjects(meshes,false)[0]
        assert.ok(hit&&hit.point.distanceTo(pos)<.00001)
        const mesh=hit.object as T.InstancedMesh,m=new T.Matrix4()
        mesh.getMatrixAt(hit.instanceId!,m)
        assert.ok(edge.dot(new T.Vector3(1,0,0).transformDirection(m))>.9999)
        assert.ok(mesh.name.startsWith(pos.y>11?'Streetlights':'Traffic signals'))
        assert.equal(fixtures.perches(pos.x,pos.z,.005)[0].id,id)
      }
      const state=points.map(p=>[p.id,...p.pos.toArray()]).sort((a,b)=>a[0]-b[0])
      if(first)assert.deepEqual(state,first)
      first=state
      // Motion takes ownership of its result, including both vectors.
      points[0].pos.setScalar(0)
      points[1].edge.setScalar(0)
    }
    fixtures.remove(block)
    assert.equal(fixtures.perches(25,50,60).length,0)
    fixtures.add(block,structuredClone(sites))
    aim(25,10,67)
    assert.deepEqual(fixtures.perches(25,50,60).map(p=>p.id).sort(),first!.map(row=>row[0]).sort())
    assert.equal(fixtures.perches(22,50,1).length,0)
    assert.equal(fixtures.perches(25,50,-12).length,0)
  }finally{dispose()}
  assert.equal(fixtures.perches(25,50,100).length,0)
})

test('the fixture render budget, frustum and tile release also limit available points',()=>{
  const {fixtures,aim,dispose}=fixtureScene()
  const block=cell(),other=cell(-1)
  try{
    const props=Array.from({length:90},(_,i)=>pole(i%2,24+i%6,50-Math.floor(i/6)*2,i*.36))
    fixtures.add(block,props)
    fixtures.add(other,[pole(LAMP,0,46,.5)])
    const visible=aim(25,10,86)
    const targets=fixtures.perches(25,50,180)
    assert.equal(targets.length,45)
    assert.equal(targets.length,visible.reduce((n,m)=>n+m.count,0))
    assert.equal(new Set(targets.map(t=>t.id)).size,targets.length)
    fixtures.remove(block)
    aim(25,10,86)
    assert.equal(fixtures.perches(25,50,180).length,1)
    aim(20,10,50)
    assert.equal(fixtures.perches(25,50,180).length,0)
  }finally{dispose()}
})
