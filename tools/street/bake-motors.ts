/** Run from the project root with npx tsx tools/street/bake-motors.ts */
import {writeFile} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import {motorcar} from '../../src/street/motorcar'
import {MOTOR_MAGIC,MOTOR_ATTRIBUTES} from '../../src/street/motorLibrary'
import {VEHICLES} from '../../src/street/vehicleMesh'

const header=Buffer.alloc(4)
header.writeUInt32LE(MOTOR_MAGIC)
const chunks=[header]
for(let kind=0;kind<3;kind++)for(const close of [true,false]){
  const mesh=motorcar(kind,VEHICLES[kind],close)
  const count=mesh.getAttribute('position').count
  const idx=mesh.index!
  if(count>65535||!(idx.array instanceof Uint16Array))throw Error('Car index exceeds uint16 capacity')
  const sizes=Buffer.alloc(8)
  sizes.writeUInt32LE(count)
  sizes.writeUInt32LE(idx.count,4)
  chunks.push(sizes)
  for(const [name,size] of MOTOR_ATTRIBUTES){
    const a=mesh.getAttribute(name)
    if(a.count!==count||a.itemSize!==size||!(a.array instanceof Float32Array))
      throw Error('Incompatible car geometry attribute '+name)
    chunks.push(Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength))
  }
  chunks.push(Buffer.from(idx.array.buffer,idx.array.byteOffset,idx.array.byteLength))
  if(idx.count%2)chunks.push(Buffer.alloc(2))
  mesh.dispose()
}
const packed=gzipSync(Buffer.concat(chunks),{level:9})
await writeFile('public/street/motors.hwc',packed)
console.log('6 indexed meshes,',packed.length,'bytes')
