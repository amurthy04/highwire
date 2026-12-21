import { BufferAttribute, Vector3 } from 'three'
import type { BufferGeometry, SkinnedMesh } from 'three'

/** Optional, bind-pose-specific index tables. Never use an old index table
 * with a reprocessed model. Every tier shares joints, normals and textile UVs. */
export function detailRanges(geometry:BufferGeometry,file:ArrayBuffer) {
  const index=geometry.getIndex(),points=geometry.getAttribute('position')
  if(!index || file.byteLength<16 || file.byteLength%2) return
  const [magic,expected,medium,far]=new Uint32Array(file,0,4)
  if(magic!==0x31444f4c||medium%3||far%3||!far||far>=medium||medium>=index.count||
      16+(medium+far)*2!==file.byteLength)return
  let hash=2166136261
  const p=points.array
  for(const k of new Uint8Array(p.buffer,p.byteOffset,p.byteLength))hash=Math.imul(hash^k,16777619)
  if((hash>>>0)!==expected) return
  const extra=new Uint16Array(file,16)
  if(extra.some(k=>k>=points.count))return
  const all=new Uint16Array(index.count+extra.length)
  all.set(index.array)
  all.set(extra,index.count)
  geometry.setIndex(new BufferAttribute(all,1))
  geometry.setDrawRange(0,index.count)
  return [[0,index.count],[index.count,medium],[index.count+medium,far]] as const
}

export function applyDetail(mesh:SkinnedMesh,file:ArrayBuffer) {
  const ranges=detailRanges(mesh.geometry,file)
  if(!ranges)return
  let level=0
  const center=new Vector3()
  mesh.onBeforeRender=(renderer,_,camera,geometry)=>{
    // Perspective silhouettes in vertical pixels. Re-evaluate after a zoom,
    // a resolution change or a camera cut. Leave a gap between thresholds.
    const distance=Math.max(.1,-center.set(0,1,0).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z)
    const pixels=.92*renderer.domElement.height*camera.projectionMatrix.elements[5]/distance
    if(pixels>(level===0?452:507))level=0
    else if(pixels<(level===2?251:219))level=2
    else level=1
    const [start,count]=ranges[level]
    geometry.setDrawRange(start,count)
  }
}
