import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, InstancedBufferGeometry, Matrix4, Mesh, MeshBasicMaterial, Ray, Scene, ShaderMaterial, Vector3 } from 'three'
import { Fighter, v3 } from '../../src/combat/actors'
import { armorPatches } from '../../src/combat/adhesion'
import { Restraint, shot } from '../../src/combat/restraint'
import { ParticleLayer } from '../../src/combat/particles'
import { BUILDERS, Rig, RigLibrary } from '../../src/combat/rigs'
import { Contacts, Span } from '../../src/combat/spans'

const position=v3(315522.523,210.3,-205428.087)
type Silk=Mesh<InstancedBufferGeometry,ShaderMaterial>
function surface(node:Mesh,p:Vector3){
  const ray=new Ray(v3(0,p.y,0),v3(p.x,0,p.z).normalize())
  const pos=node.geometry.getAttribute('position'),index=node.geometry.index!.array
  const a=v3(),b=v3(),c=v3(),hit=v3()
  let outer=-Infinity
  for(let i=0;i<index.length;i+=3){
    a.fromBufferAttribute(pos,index[i]);b.fromBufferAttribute(pos,index[i+1]);c.fromBufferAttribute(pos,index[i+2])
    if(ray.intersectTriangle(a,b,c,false,hit))outer=Math.max(outer,Math.hypot(hit.x,hit.z))
  }
  return Math.hypot(p.x,p.z)-outer
}

test('adhesive lands on both articulated arms and the chest at different poses',t=>{
  const lib=new RigLibrary()
  const e=new Fighter({id:'bound',kind:'doom',position},position)
  const rig=new Rig(lib,e)
  BUILDERS.doom(rig)
  const scene=new Scene(),material=new ParticleLayer(scene,4096,false),wrap=new Restraint()
  t.after(()=>{material.dispose();rig.dispose();lib.dispose()})
  const mesh=scene.children[0] as Silk
  const g=mesh.geometry,a=g.getAttribute('endpointA'),b=g.getAttribute('endpointB')
  e.distance=2.7;e.web=1.43;e.stun=1.41;e.recoil=.37;e.enter('stunned')
  const pose=(time:number)=>{
    e.elapsed=time;e.yaw=time*2.3
    rig.update(1/60)
    material.begin(position)
    wrap.draw(material,e,rig)
    material.finish()
    assert.ok(g.instanceCount>1300&&g.instanceCount<2600)
    let tapered=0
    for(let i=0;i<g.instanceCount;i++){
      assert.ok(a.getW(i)>0&&a.getW(i)<.01)
      assert.ok(b.getW(i)<0&&b.getW(i)>-.01)
      if(-b.getW(i)<.65*a.getW(i))tapered++
      for(const attr of [a,b]){
        const p=v3().fromBufferAttribute(attr,i)
        assert.ok(p.length()<1&&p.y<.33,'stay clear of the face')
      }
    }
    assert.ok(tapered>170)
    const patches=armorPatches(rig.root)
    assert.equal(patches.length,5)
    const anchors=[]
    for(const {node,pivot,fibres} of patches){
      assert.ok(Math.abs(surface(node,pivot)-.006)<1e-6)
      for(const {end} of fibres)assert.ok(Math.hypot(end.x,end.z)>.043)
      const contact=pivot.clone().applyMatrix4(node.matrixWorld).sub(position)
      anchors.push(contact.clone().applyAxisAngle(v3(0,1,0),-e.yaw))
      let closest=Infinity
      const p=v3()
      for(let i=0;i<g.instanceCount;i++)closest=Math.min(closest,contact.distanceTo(p.fromBufferAttribute(a,i)))
      assert.ok(closest<1e-6)
    }
    return anchors
  }
  const p=pose(12.15),q=pose(13.43)
  assert.ok(p.every((v,i)=>v.distanceTo(q[i])>.0001))
  e.web=0
  material.begin(position)
  wrap.draw(material,e,rig)
  material.finish()
  assert.equal(g.instanceCount,0)
})

test('taut spans clear narrow front and rear armor between samples without moving the endpoints',t=>{
  const root=new Group(),plate=new BoxGeometry(.007,.047,.39),buckle=new Mesh(plate,new MeshBasicMaterial())
  t.after(()=>{plate.dispose();buckle.material.dispose()})
  buckle.name='doom/Belt'
  buckle.position.x=.03125
  root.position.copy(position);root.rotation.y=1.25;root.add(buckle);root.updateMatrixWorld(true)
  const spans=[new Span(8,false),new Span(8,true)]
  for(const span of spans){
    span.opacity=1;span.width.fill(.002)
    span.points.forEach((p,i)=>p.set((i-4)/16,0,0))
  }
  new Contacts(spans).fit(root,new Matrix4().copy(root.matrixWorld).invert())
  for(const span of spans){
    assert.ok(span.points[0].equals(v3(-.25,0,0)))
    assert.ok(span.points[8].equals(v3(.25,0,0)))
    for(let i=4;i<=5;i++)assert.ok(span.points[i].z*(span.back?-1:1)>.201)
    for(let i=1;i<8;i++){
      const z=span.points.map(p=>p.z*(span.back?-1:1))
      assert.ok(2*z[i]+1e-8>=z[i-1]+z[i+1])
    }
  }
})

test('combat launch and machine restraints share one silk draw with finite, tapered ends',t=>{
  const lib=new RigLibrary(),scene=new Scene(),layer=new ParticleLayer(scene,4096,false)
  t.after(()=>{layer.dispose();lib.dispose()})
  const mesh=scene.children[0] as Silk
  const g=mesh.geometry,a=g.getAttribute('endpointA'),b=g.getAttribute('endpointB')
  const start=position.clone().add(v3(.02,1.25,-.1)),end=position.clone().add(v3(0,32,-.1))
  layer.begin(position)
  shot(layer,start,start,.022,1,.9,.1)
  shot(layer,start,end,.022,1,.9,.1)
  layer.finish()
  assert.equal(g.instanceCount%4,0)
  const count=g.instanceCount/4
  assert.ok(count>0&&count<=60)
  for(let i=0;i<4;i++){
    assert.ok(v3().fromBufferAttribute(a,i*count).add(position).distanceTo(start)<1e-5)
    assert.ok(v3().fromBufferAttribute(b,(i+1)*count-1).add(position).distanceTo(end)<1e-5)
  }
  const web=new Restraint()
  for(const kind of ['sentry','switchback','tempest','murmuration'] as const){
    const e=new Fighter({id:kind,kind,position},position)
    e.web=1.2;e.yaw=2.5;e.distance=12
    const rig=new Rig(lib,e)
    BUILDERS[kind](rig);rig.update(1/60)
    const old=g.instanceCount
    web.draw(layer,e,rig)
    layer.finish()
    assert.ok(g.instanceCount>old)
    rig.dispose()
  }
  assert.equal(scene.children.length,1)
  assert.ok(g.instanceCount<layer.capacity&&a.array.every(Number.isFinite)&&b.array.every(Number.isFinite))
})
