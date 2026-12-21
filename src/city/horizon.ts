import type {Building} from '../geo/types'
import type {BuildingPlan} from './style'
import {reflectionTree} from './reflections'

export interface HorizonJob {
  kind:'horizon'
  x:number
  z:number
  size:number
  resolution:number
  ux:number
  uz:number
  slope:number
}

export interface HorizonResult extends HorizonJob {
  floor:number
  pixels:Uint8Array
  planes?:Float32Array
}

/**
 * Draw a bird's-eye elevation field in sun-aligned space. Because every
 * shadow ray now runs horizontally, we can solve the upper envelope of all
 * occluders in one pass. Decimetre survey data stays on the worker.
 */
export function generateHorizon(job:HorizonJob, tiles:Iterable<Building[]>,
  reflectors?:WeakMap<Building,BuildingPlan>):HorizonResult {
  const {resolution:n,size,ux,uz,x:cx,z:cz,slope}=job
  const pixels=new Uint8Array(n*n*4)
  const hills=new Float32Array(n*n)
  const scale=n/size
  const buildings:Building[]=[]
  let ground=0, samples=0
  const radius2=size*size*.66
  for (const list of tiles) for (const b of list) {
    const dx=b.points[0]-cx,dz=b.points[1]-cz
    if (dx*dx+dz*dz>radius2) continue
    buildings.push(b)
    if (b.ground!=null) { ground+=b.ground; samples++ }
  }
  const floor=Math.max(0,Math.round(ground/Math.max(1,samples)-28))
  const x:number[]=[], y:number[]=[],cross:number[]=[]
  const sort=(a:number,b:number)=>a-b
  for (const b of buildings) {
    const p=b.points,count=p.length/2
    let top=n,bottom=0,left=n,right=0
    for (let i=0;i<count;i++) {
      const dx=p[2*i]-cx,dz=p[2*i+1]-cz
      const a=x[i]=(dx*ux+dz*uz)*scale+n*.5
      const f=y[i]=(dz*ux-dx*uz)*scale+n*.5
      if (a<left) left=a
      if (a>right) right=a
      if (f<top) top=f
      if (f>bottom) bottom=f
    }
    if (left>=n || top>=n || bottom<=0 || right<=0) continue
    const elevation=b.height-floor
    const parcel=reflectors?.get(b)?.seed??80
    const end=Math.min(n,Math.ceil(bottom-.5))
    for (let row=Math.max(0,Math.ceil(top-.5));row<end;row++) {
      const fy=row+.5
      cross.length=0
      let start=0
      for(let k=0;k<=(b.holes?.length??0);k++) {
        const stop=b.holes?.[k]??count
        for (let i=start,j=stop-1; i<stop; j=i++)
          if ((y[j]>fy)!==(y[i]>fy))
            cross.push(x[j]+(fy-y[j])*(x[i]-x[j])/(y[i]-y[j]))
        start=stop
      }
      if (cross.length>2) cross.sort(sort)
      else if (cross[0]>cross[1]) { const u=cross[0];cross[0]=cross[1];cross[1]=u }
      for(let j=0;j+1<cross.length;j+=2) {
        const l=Math.max(0,Math.ceil(cross[j]-.5)),r=Math.min(n,Math.ceil(cross[j+1]-.5))
        for(let i=row*n+l; i<row*n+r; i++) {
          if(hills[i]>=elevation) continue
          hills[i]=elevation
          pixels[4*i+3]=parcel
        }
      }
    }
  }
  const fall=slope/scale
  const blurred=new Float32Array(n*n)
  const radius=Math.max(2,Math.round(scale*24))
  const norm=1/(2*radius+1)
  // Store absolute height from a local datum, with 2 m quantisation in
  // R and G. The scan itself works in float so no step can accumulate.
  for(let row=0;row<n*n;row+=n) {
    let horizon=0,s=0
    for(let i=0;i<radius;i++) s+=hills[row+i]
    for(let col=0;col<n;col++) {
      const k=row+col,h=hills[k]
      horizon=Math.max(0,horizon-fall)
      pixels[4*k]=Math.min(255,Math.round(h*.5))
      pixels[4*k+1]=Math.min(255,Math.round(horizon*.5))
      horizon=Math.max(h,horizon)
      if (col+radius<n) s+=hills[k+radius]
      if (col>radius) s-=hills[k-radius-1]
      blurred[k]=s*norm
    }
  }
  // Mean neighbourhood height approximates the enclosed portion of the sky.
  for(let col=0;col<n;col++) {
    let s=0
    for(let row=0;row<radius;row++) s+=blurred[col+row*n]
    for(let row=0;row<n;row++) {
      const k=col+row*n
      if (row+radius<n) s+=blurred[k+radius*n]
      if (row>radius) s-=blurred[k-(radius+1)*n]
      pixels[4*k+2]=Math.max(0,Math.min(255,Math.round(s*norm)))
    }
  }
  const planes=n>=1536 && reflectors ? reflectionTree(buildings,reflectors,cx,cz) : undefined
  return {...job,floor,pixels,planes}
}
