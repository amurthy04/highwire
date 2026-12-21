import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Mesh, Vector3 } from 'three'
import { BUILDERS, Rig, RigLibrary } from '../../src/combat/rigs'
import { Fighter } from '../../src/combat/actors'

test('Doom opens both hands independently and the moving garments clear the thighs during a cast',t=>{
  const at=new Vector3(-88164,14,66012)
  const fighter=new Fighter({id:'sovereign',kind:'doom',position:at},at)
  const lib=new RigLibrary(),rig=new Rig(lib,fighter)
  t.after(()=>{rig.dispose();lib.dispose()})
  BUILDERS.doom(rig)
  function meshes(name:string){
    const found:Mesh[]=[]
    rig.root.traverse(o=>{if(o instanceof Mesh&&o.name===name)found.push(o)})
    return found
  }
  const fingers=meshes('doom/Fingers'),cloth=meshes('doom/Tabard')
  const legs=meshes('doom/Thigh'),cape=meshes('Emerald mantle')[0]
  assert.equal(fingers.length,2)
  assert.equal(cloth.length,2)
  assert.equal(legs.length,2)
  const bind=lib.parts.get('doom/Fingers')!.getAttribute('position')
  const rest=Float32Array.from(bind.array)
  const capePositions=cape.geometry.getAttribute('position')
  const uv=cape.geometry.getAttribute('uv')
  let width=1
  while(uv.getY(width)===0)width++
  const shoulder=Float32Array.from(capePositions.array.slice(0,width*3))
  const hem=new Vector3().fromBufferAttribute(capePositions,capePositions.count-1)
  const span=(m:Mesh)=>{
    const bounds=new Box3().setFromArray(m.geometry.getAttribute('position').array)
    return bounds.getSize(new Vector3())
  }
  const point=new Vector3(),axis=new Vector3()
  let closest=Infinity,longest=0,travel=0
  function checkClearance(){
    for(let j=0;j<2;j++) {
      const p=cloth[j].geometry.getAttribute('position'),leg=legs[j]
      axis.set(0,-.491,0).applyQuaternion(leg.quaternion)
      for(let i=0;i<p.count;i++){
        point.fromBufferAttribute(p,i)
        if(point.y>-.22||point.y<-.51)continue
        point.sub(leg.position)
        const k=Math.max(0,Math.min(1,point.dot(axis)/axis.lengthSq()))
        closest=Math.min(closest,point.addScaledVector(axis,-k).length())
      }
    }
    for(let i=width;i<capePositions.count;i++) {
      point.fromBufferAttribute(capePositions,i)
      axis.fromBufferAttribute(capePositions,i-width)
      longest=Math.max(longest,point.distanceTo(axis))
    }
    point.fromBufferAttribute(capePositions,capePositions.count-1)
    travel=Math.max(travel,point.distanceTo(hem))
  }
  fighter.elapsed=0
  rig.update(1/60)
  const resting=fingers.map(span)
  assert.notEqual(fingers[0].geometry,fingers[1].geometry)
  assert.notEqual(cloth[0].geometry,cloth[1].geometry)
  assert.ok(Math.abs(resting[0].y-resting[1].y)>.009)
  fighter.enter('charge')
  fighter.threat='wave'
  for(let i=0;i<84;i++) {
    const dt=i%3===0?1/30:1/90
    fighter.elapsed+=dt
    fighter.charge=Math.min(1,i/52)
    fighter.yaw+=dt*5.4
    fighter.velocity.set(11*Math.sin(.12*i),3*Math.sin(.19*i),8*Math.cos(.12*i))
    rig.update(dt)
    if(i%4===0)checkClearance()
  }
  for(let j=0;j<2;j++){
    const casting=span(fingers[j])
    assert.ok(casting.y>resting[j].y+.009,'fingers extend for the cast')
    assert.ok(casting.z>resting[j].z+.01,'spread increases as the palm opens')
  }
  assert.ok(Number.isFinite(closest)&&closest>.123,'cloth reached the thigh at '+closest)
  assert.ok(longest<.122,'a vertical cloak edge stretched to '+longest)
  assert.ok(travel>.08&&travel<2,'hem travel '+travel)
  assert.deepEqual(capePositions.array.slice(0,width*3),shoulder)
  assert.deepEqual(bind.array,rest)
  for(const geom of rig.dynamic) {
    assert.ok(geom.getAttribute('position').array.every(Number.isFinite))
    assert.ok(geom.getAttribute('normal').array.every(Number.isFinite))
  }
  for(const m of [cape,...cloth]){
    const reference=m.geometry.clone()
    reference.computeVertexNormals()
    const normals=m.geometry.getAttribute('normal').array
    const expected=reference.getAttribute('normal').array
    assert.ok(normals.every((v,i)=>Math.abs(v-expected[i])<1e-5))
    reference.dispose()
  }
})
