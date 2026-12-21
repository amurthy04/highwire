import { bakeOcclusion } from '../../tools/combat/occlusion'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Box3, Mesh, Vector3 } from 'three'
import { BUILDERS, Rig, RigLibrary } from '../../src/combat/rigs'
import { Fighter } from '../../src/combat/actors'
import type { EnemyKind } from '../../src/combat'

for (const kind of Object.keys(BUILDERS) as EnemyKind[]) {
  test(kind + ' rig matches packed assets and stays finite during combat', () => {
    const p = new Vector3(-5100,75,6470)
    const e = new Fighter({id:'test',kind,position:p},p)
    const lib = new RigLibrary()
    const rig = new Rig(lib,e)
    BUILDERS[kind](rig)
    if(kind==='doom') bakeOcclusion(rig)
    const pack=gunzipSync(readFileSync('public/combat/'+kind+'.rig'))
    const metaLength=pack.readUInt32LE(0)
    const meta=JSON.parse(pack.toString('utf8',4,4+metaLength)) as [string,number,number][]
    let offset=4+Math.ceil(metaLength/4)*4
    assert.equal(meta.length,lib.parts.size)
    for(const [key,n,idx] of meta) {
      const part=lib.parts.get(key)!
      assert.ok(part)
      for(const attr of ['position','normal','color','finish']) {
        const a=part.getAttribute(attr)
        assert.equal(a.count,n)
        assert.ok(a.array.every(Number.isFinite))
        const raw=Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength)
        assert.ok(raw.equals(pack.subarray(offset,offset+raw.length)),key+' needs rebaking')
        offset+=raw.length
      }
      const indices=new Uint32Array(part.index!.array)
      assert.equal(indices.length,idx)
      assert.ok(indices.every(i=>i<n))
      const raw=Buffer.from(indices.buffer)
      assert.ok(raw.equals(pack.subarray(offset,offset+raw.length)),key+' indices')
      offset+=raw.length
    }
    assert.equal(pack.length,offset)
    let triangles=0, draws=0
    rig.root.traverse(obj=>{
      if(obj instanceof Mesh) {
        draws++
        triangles+=(obj.geometry.index?.count??obj.geometry.getAttribute('position').count)/3
      }
    })
    assert.ok(triangles>1800&&triangles<85000)
    assert.ok(draws>0&&draws<50)
    e.enter('charge')
    for(let i=0;i<65;i++){
      e.elapsed+=1/60
      e.age+=1/60
      e.charge=i/64
      e.yaw+=.061
      e.velocity.set(Math.sin(i*.25)*10,3,Math.cos(i*.25)*7)
      rig.update(1/60)
    }
    const box = new Box3().setFromObject(rig.root,true)
    const size = box.getSize(new Vector3())
    assert.ok(size.length()<24 && size.length()>.45)
    assert.ok(box.distanceToPoint(p)<.5)
    rig.dispose()
    lib.dispose()
  })
}
