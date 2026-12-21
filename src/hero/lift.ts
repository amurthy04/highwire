import {InterleavedBuffer,InterleavedBufferAttribute,type BufferGeometry} from 'three'
import {restSignature} from './crouch'

/** Two garment corrections in skin space for the free and tucked leg.
 * Sidecar records contain one shared vertex ID and two sets of seven
 * signed bytes (displacement, normal, influence). */
export const liftFormat=0x314c5248
export const liftRange=.079

export function readLift(positions:Float32Array,bytes?:ArrayBuffer){
  if(!bytes||bytes.byteLength<16)return
  const [magic,hash,count,entries]=new Uint32Array(bytes,0,4)
  if(magic!==liftFormat||count*3!==positions.length||entries>count||
    bytes.byteLength!==16+16*entries||hash!==restSignature(positions))return
  const packed=new DataView(bytes)
  const data=new Int8Array(count*16)
  let prior=-1
  for(let j=16;j<bytes.byteLength;j+=16){
    const i=packed.getUint16(j,true)
    if(i>=count||i<=prior)return
    prior=i
    data.set(new Int8Array(bytes,j+2,7),16*i)
    data.set(new Int8Array(bytes,j+9,7),16*i+8)
  }
  return data
}

export function installLift(geometry:BufferGeometry,bytes?:ArrayBuffer){
  const p=geometry.getAttribute('position')
  const data=readLift(p.array as Float32Array,bytes)
  const buffer=new InterleavedBuffer(data??new Int8Array(p.count*16),16)
  for(const [i,name] of ['hStride','hTuck'].entries()){
    geometry.setAttribute(name+'Offset',new InterleavedBufferAttribute(buffer,3,i*8,true))
    geometry.setAttribute(name+'Normal',new InterleavedBufferAttribute(buffer,4,i*8+3,true))
  }
  return !!data
}
