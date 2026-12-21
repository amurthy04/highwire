import {BufferAttribute,type BufferGeometry} from 'three'

// The two short radii are independent of the pose-dependent limb occluders.
// A different version of the mesh always gets neutral visibility.
export function installVisibility(g:BufferGeometry,bytes?:ArrayBuffer){
  const pos=g.getAttribute('position')
  const n=pos.count
  let data:Uint8Array|undefined
  if(bytes&&bytes.byteLength===16+2*n){
    const h=new Uint32Array(bytes,0,4)
    let sum=2166136261
    const p=pos.array
    for(const x of new Uint8Array(p.buffer,p.byteOffset,p.byteLength))sum=Math.imul(sum^x,16777619)
    if(h[0]===0x314f4148&&h[1]===(sum>>>0)&&h[2]===n&&h[3]===4096)data=new Uint8Array(bytes,16)
  }
  g.setAttribute('hVisibility',new BufferAttribute(data??new Uint8Array(n*2).fill(255),2,true))
  return !!data
}
