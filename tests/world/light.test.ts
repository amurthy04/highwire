import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import atlas from '../../src/city/atlas.json'
import {nearestField,readTransport} from '../../src/city/irradiance'
import {weatherAt,wetRoad} from '../../src/engine/weather'
import {installVisibility} from '../../src/hero/cavity'
import {BufferGeometry,BufferAttribute} from 'three'

test('Each CUDA field resolves to its own square, with correct hash for both transports',()=>{
  assert.equal(atlas.length,12)
  for(const entry of atlas){
    const {id,x,z}=entry
    assert.equal(nearestField(x,z)?.id,id)
    for(const [tag,suffix] of [['lite','-lite'],['full','']] as const){
      const input=readFileSync('public/city/'+id+suffix+'.gi')
      assert.equal(createHash('sha256').update(input).digest('hex'),entry[tag])
      if(tag==='full'&&id!=='midtown')continue
      const buf=gunzipSync(input),bytes=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length) as ArrayBuffer
      const n=tag==='lite'?128:512
      const {levels,grid,data}=readTransport(bytes,entry,n)
      assert.equal(data.length,n*n*32*12)
      assert.equal(grid.x,x-1023.5)
      assert.equal(grid.y,z-1023.5)
      assert.ok(Math.abs(levels.x-entry.datum-1.15)<.001)
      assert.throws(()=>readTransport(bytes,{...entry,z:z+4},n))
      assert.throws(()=>readTransport(bytes.slice(0,96),entry,n))
    }
  }
  assert.equal(nearestField(-320000,0),undefined)
})
test('Visibility is tightly bound to the released vertex order and fails neutral after edits',()=>{
  const buf=readFileSync('public/hero/suit.glb'),size=buf.readUInt32LE(12)
  const doc=JSON.parse(buf.toString('utf8',20,20+size))
  const pos=doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION]
  const offset=28+size+doc.bufferViews[pos.bufferView].byteOffset+(pos.byteOffset??0)
  const xyz=new Float32Array(buf.buffer,buf.byteOffset+offset,pos.count*3).slice()
  const g=new BufferGeometry().setAttribute('position',new BufferAttribute(xyz,3))
  const file=readFileSync('public/hero/suit.ao')
  const ab=file.buffer.slice(file.byteOffset,file.byteOffset+file.length) as ArrayBuffer
  assert.equal(installVisibility(g,ab),true)
  const v=g.getAttribute('hVisibility')
  assert.equal(v.count,58059)
  for(let i=0;i<v.count;i++)assert.ok(v.getX(i)>=v.getY(i))
  xyz[0]+=.001
  assert.equal(installVisibility(g,ab),false)
  assert.equal(g.getAttribute('hVisibility').getY(92),1)
})
test('The optional lighting cycle wraps and pavement dries more slowly at night',()=>{
  for(let i=0;i<1440;i++){
    const a=weatherAt('cycle',i),b=weatherAt('cycle',i+1)
    for(const k of ['rain','night','gold'] as const){
      assert.ok(a[k]>=0&&a[k]<=1)
      assert.ok(Math.abs(a[k]-b[k])<.04)
    }
  }
  assert.deepEqual(weatherAt('cycle',1440),weatherAt('afternoon',0))
  assert.ok(wetRoad(1,0,1,8)>wetRoad(1,0,0,8))
  const wet=wetRoad(0,1,0,6)
  assert.ok(wet>.6&&wet<.7)
})
