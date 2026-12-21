/** Deterministic offline visibility bake. Rasterise each rigid group separately
 * so that a raised arm never leaves a dark imprint on the body. Samples use a
 * spherical Fibonacci lattice and cosine weighting around each vertex normal.
 * A negative, otherwise unused, emissive coefficient stores occlusion, leaving
 * the existing four-attribute rig format and emissive inserts intact. */
import { Mesh, Vector3, Box3 } from 'three'
import type { Rig } from '../../src/combat/rigs'

export function bakeOcclusion(rig:Rig) {
  rig.root.updateMatrixWorld(true)
  const groups = new Map<string, Mesh[]>()
  const seen = new Set()
  rig.root.traverse(node => {
    if (!(node instanceof Mesh) || !node.name.startsWith('doom/') || seen.has(node.geometry)) return
    seen.add(node.geometry)
    const name=node.name.split('/')[1]
    const group = name==='Mask' || name==='Hood' ? 'helmet' : name
    const list=groups.get(group)??[]
    list.push(node)
    groups.set(group,list)
  })
  for (const batch of groups.values()) bake(batch)
}

function bake(batch:Mesh[]) {
  const width=768, samples=96
  const points:number[]=[], normals:number[]=[], triangles:number[]=[]
  const point=new Vector3(), bounds=new Box3()
  for(const mesh of batch) {
    const g=mesh.geometry
    const offset=points.length/3
    const p=g.getAttribute('position'), n=g.getAttribute('normal')
    for(let i=0;i<p.count;i++) {
      point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld)
      bounds.expandByPoint(point)
      points.push(point.x,point.y,point.z)
      point.fromBufferAttribute(n,i).transformDirection(mesh.matrixWorld)
      normals.push(point.x,point.y,point.z)
    }
    for(const index of g.index!.array) triangles.push(index+offset)
  }
  const center=bounds.getCenter(point)
  const scale=(width-3)/bounds.getSize(new Vector3()).length()
  const count=points.length/3
  const projected=new Float32Array(points.length)
  const depth=new Float32Array(width*width)
  const visible=new Float32Array(count), total=new Float32Array(count)
  const half=width/2
  for(let k=0;k<samples;k++) {
    const y=(2*k+1)/samples-1, s=Math.sqrt(1-y*y), a=k*2.399963229728653
    const c=Math.cos(a), h=Math.sin(a), x=c*s, z=h*s
    for(let i=0;i<points.length;i+=3) {
      const u=points[i]-center.x, v=points[i+1]-center.y, w=points[i+2]-center.z
      projected[i]=half+scale*(h*u-c*w)
      projected[i+1]=half+scale*(s*v-y*(c*u+h*w))
      projected[i+2]=scale*(x*u+y*v+z*w)
    }
    depth.fill(-Infinity)
    for(let i=0;i<triangles.length;i+=3) {
      const i0=triangles[i]*3, i1=triangles[i+1]*3, i2=triangles[i+2]*3
      const ax=projected[i0], ay=projected[i0+1], az=projected[i0+2]
      const bx=projected[i1], by=projected[i1+1], bz=projected[i1+2]
      const cx=projected[i2], cy=projected[i2+1], cz=projected[i2+2]
      const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
      if(Math.abs(det)<1e-7)continue
      const minX=Math.ceil(Math.min(ax,bx,cx)), maxX=Math.floor(Math.max(ax,bx,cx))
      const minY=Math.ceil(Math.min(ay,by,cy)), maxY=Math.floor(Math.max(ay,by,cy))
      const ux=(cy-ay)/det, uy=(ax-cx)/det, vx=(ay-by)/det, vy=(bx-ax)/det
      for(let py=minY;py<=maxY;py++){
        let u=ux*(minX-ax)+uy*(py-ay), v=vx*(minX-ax)+vy*(py-ay)
        for(let px=minX;px<=maxX;px++,u+=ux,v+=vx){
          if(u<0||v<0||u+v>1)continue
          const d=az+u*(bz-az)+v*(cz-az)
          const id=py*width+px
          if(d>depth[id])depth[id]=d
        }
      }
    }
    for(let i=0;i<count;i++) {
      const j=i*3
      const weight=normals[j]*x+normals[j+1]*y+normals[j+2]*z
      if(weight<=0)continue
      total[i]+=weight
      const d=depth[Math.round(projected[j+1])*width+Math.round(projected[j])]
      if(d<=projected[j+2]+.9/weight+.6)visible[i]+=weight
    }
  }
  let offset=0
  for(const mesh of batch) {
    const finish=mesh.geometry.getAttribute('finish')
    for(let i=0;i<finish.count;i++,offset++) {
      if(finish.getZ(i)>0)continue
      const ao=1-visible[offset]/Math.max(.001,total[offset])
      finish.setZ(i,-Math.round(ao*64)/64)
    }
  }
}
