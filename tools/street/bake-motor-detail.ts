/** Run with node --import tsx tools/street/bake-motor-detail.ts. */
import {writeFile} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import {motorcar} from '../../src/street/motorcar'
import {DETAIL_MAGIC,MOTOR_ATTRIBUTES,separatePanes} from '../../src/street/motorLibrary'
import {VEHICLES} from '../../src/street/vehicleMesh'

const head=Buffer.alloc(4)
head.writeUInt32LE(DETAIL_MAGIC)
const chunks:Buffer[]=[head]
for(let kind=0;kind<3;kind++){
  const g=separatePanes(motorcar(kind,VEHICLES[kind],true,true))
  const count=g.getAttribute('position').count,idx=g.index!
  if(count>65535||!(idx.array instanceof Uint16Array))throw Error('Vehicle exceeds uint16 capacity')
  const row=Buffer.alloc(12)
  row.writeUInt32LE(count)
  row.writeUInt32LE(idx.count,4)
  row.writeUInt32LE(g.groups[0].count,8)
  chunks.push(row)
  for(const [name,size] of MOTOR_ATTRIBUTES){
    const a=g.getAttribute(name)
    if(a.count!==count||a.itemSize!==size||!(a.array instanceof Float32Array))
      throw Error('Incorrect vehicle attribute '+name)
    chunks.push(Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength))
  }
  chunks.push(Buffer.from(idx.array.buffer,idx.array.byteOffset,idx.array.byteLength))
  if(idx.count%2)chunks.push(Buffer.alloc(2))
  console.log(kind,count,'vertices',idx.count/3,'triangles including',g.groups[1].count/3,'glass')
  g.dispose()
}
const packed=gzipSync(Buffer.concat(chunks),{level:9})
await writeFile('public/street/motor-detail.hwc',packed)
console.log('Wrote',packed.length,'bytes')
