import {InterleavedBuffer,InterleavedBufferAttribute,type BufferGeometry} from 'three'

/** Pose-space correction data from tools/hero/crouch.ts. Offsets are
 * expressed in the local frame of each skinned vertex. */
export const crouchFormat=0x31435248
export const crouchRange=.046

export function restSignature(positions:Float32Array){
  let sum=2166136261
  const bytes=new Uint8Array(positions.buffer,positions.byteOffset,positions.byteLength)
  for(const x of bytes)sum=Math.imul(sum^x,16777619)
  return sum>>>0
}

export function readCrouch(positions:Float32Array,bytes?:ArrayBuffer){
  if(!bytes||bytes.byteLength<16)return
  const [magic,hash,count,entries]=new Uint32Array(bytes,0,4)
  if(magic!==crouchFormat||count*3!==positions.length||entries>count||
    bytes.byteLength!==16+9*entries||hash!==restSignature(positions))return
  const packed=new DataView(bytes)
  const data=new Int8Array(count*8)
  let prior=-1
  for(let j=16;j<bytes.byteLength;j+=9){
    const i=packed.getUint16(j,true)
    if(i>=count||i<=prior)return
    prior=i
    // xyz offset, padding, xyz target normal, correction strength
    data.set(new Int8Array(bytes,j+2,3),8*i)
    data.set(new Int8Array(bytes,j+5,4),8*i+4)
  }
  return data
}

export function installCrouch(geometry:BufferGeometry,bytes?:ArrayBuffer){
  const p=geometry.getAttribute('position')
  const data=readCrouch(p.array as Float32Array,bytes)
  const buffer=new InterleavedBuffer(data??new Int8Array(p.count*8),8)
  geometry.setAttribute('hCrouchOffset',new InterleavedBufferAttribute(buffer,3,0,true))
  geometry.setAttribute('hCrouchNormal',new InterleavedBufferAttribute(buffer,4,4,true))
  return !!data
}
