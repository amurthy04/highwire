import { DynamicDrawUsage } from 'three'
import type { BufferGeometry, Float32BufferAttribute } from 'three'

/**
 * The animated mantle and tabard are indexed triangle meshes with packed
 * float arrays. Cache the streams once and accumulate area-weighted face
 * normals without vector objects or attribute lookups in the inner loop.
 */
export function drapeNormals(g:BufferGeometry) {
  const triangles=g.index!.array
  const p=g.getAttribute('position').array
  const attribute=g.getAttribute('normal') as Float32BufferAttribute
  attribute.setUsage(DynamicDrawUsage)
  const n=attribute.array
  return ()=>{
    n.fill(0)
    for(let i=0;i<triangles.length;i+=3){
      const a=3*triangles[i],b=3*triangles[i+1],c=3*triangles[i+2]
      const x=p[a]-p[b],y=p[a+1]-p[b+1],z=p[a+2]-p[b+2]
      const u=p[c]-p[b],v=p[c+1]-p[b+1],w=p[c+2]-p[b+2]
      const nx=v*z-w*y,ny=w*x-u*z,nz=u*y-v*x
      n[a]+=nx; n[a+1]+=ny; n[a+2]+=nz
      n[b]+=nx; n[b+1]+=ny; n[b+2]+=nz
      n[c]+=nx; n[c+1]+=ny; n[c+2]+=nz
    }
    for(let i=0;i<n.length;i+=3) {
      const x=n[i],y=n[i+1],z=n[i+2]
      const scale=1/(Math.sqrt(x*x+y*y+z*z)||1)
      n[i]=x*scale; n[i+1]=y*scale; n[i+2]=z*scale
    }
    attribute.needsUpdate=true
  }
}
