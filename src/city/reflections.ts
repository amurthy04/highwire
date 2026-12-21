import type {Building} from '../geo/types'
import type {BuildingPlan} from './style'

/**
 * A compact set of measured oriented volumes for glossy ray intersections.
 * Traverse depth first, skipping an entire branch on a miss. This keeps
 * per-pixel memory small enough for WebGL2, without screen-edge artifacts
 * when a reflecting wall faces a building that's behind the camera.
 *
 * A record occupies four RGBA32F texels. All positions use coordinates
 * relative to the local origin. Box directions lie in the XZ plane.
 */
export const REFLECTION_WIDTH = 256
export const REFLECTION_HEIGHT = 32
const BOX_LIMIT = REFLECTION_WIDTH * REFLECTION_HEIGHT / 8

interface Mass {
  minX:number; minZ:number; maxX:number; maxZ:number
  x:number; z:number; base:number; roof:number; ux:number; uz:number
  w:number; d:number; seed:number; bay:number; floor:number; style:number
  weight:number
}

function measure(b:Building,s:BuildingPlan,cx:number,cz:number):Mass|undefined {
  const display=s.style>=64
  if (!display && (s.area<57 || s.h<3 || s.extent<4)) return
  const range=(s.cx-cx)**2+(s.cz-cz)**2
  if(range>640*640 || range>320*320 && s.h<27 || range>465*465 && s.h<62) return
  const {nx:ux,nz:uz}=s
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
  const p=b.points
  for(let i=0;i<(b.holes?.[0]??p.length/2)*2;i+=2) {
    const x=p[i]-cx, z=p[i+1]-cz
    const a=x*ux+z*uz, v=z*ux-x*uz
    x0=Math.min(x0,a); x1=Math.max(x1,a)
    z0=Math.min(z0,v); z1=Math.max(z1,v)
  }
  const a=(x0+x1)*.5,v=(z0+z1)*.5
  const x=a*ux-v*uz,z=a*uz+v*ux
  const shape=Math.sqrt(Math.min(1,s.area/((x1-x0)*(z1-z0))))
  if (shape<.57) return
  const w=(x1-x0)*.5*shape,d=(z1-z0)*.5*shape
  if (!display && (w<1.28 || d<1.28)) return
  const dx=Math.abs(ux)*w+Math.abs(uz)*d
  const dz=Math.abs(uz)*w+Math.abs(ux)*d
  const size=Math.sqrt(s.area)*(s.h+7)
  return {minX:x-dx,minZ:z-dz,maxX:x+dx,maxZ:z+dz,x,z,
    base:b.base,roof:b.height,ux,uz,w,d,style:s.style,seed:s.seed,
    bay:s.bay,floor:Math.max(2.75,s.h/Math.max(1,s.floors+(s.floor0>0?1:0))),
    weight:display?1.e7:size/(range+8200)}
}

export function reflectionTree(buildings:Building[],plans:WeakMap<Building,BuildingPlan>,
  cx:number,cz:number) {
  const boxes:Mass[]=[]
  for(const b of buildings) {
    const s=plans.get(b)
    if (!s) continue
    const m=measure(b,s,cx,cz)
    if (m) boxes.push(m)
  }
  if (boxes.length>BOX_LIMIT) {
    boxes.sort((a,b)=>b.weight-a.weight)
    boxes.length=BOX_LIMIT
  }
  const data=new Float32Array(REFLECTION_WIDTH*REFLECTION_HEIGHT*4)
  let count=0
  function branch(subset:Mass[]) {
    const idx=count++, offset=idx*16
    if (subset.length===1) {
      const m=subset[0]
      data.set([m.x,m.z,m.w,m.d,m.base,m.roof,0,m.style,
        m.ux,m.uz,m.bay,m.floor,m.seed],offset)
      return
    }
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity,base=Infinity,roof=-Infinity
    for(const m of subset) {
      x0=Math.min(x0,m.minX); x1=Math.max(x1,m.maxX)
      z0=Math.min(z0,m.minZ); z1=Math.max(z1,m.maxZ)
      base=Math.min(base,m.base); roof=Math.max(roof,m.roof)
    }
    // Median bisection along the widest extent. An internal record stores
    // the index immediately after its whole subtree as a forward skip.
    const axis=x1-x0>z1-z0?'x':'z'
    subset.sort((a,b)=>a[axis]-b[axis])
    const half=subset.length>>1
    branch(subset.slice(0,half))
    branch(subset.slice(half))
    data.set([x0,z0,x1,z1,base,roof,count,-1],offset)
  }
  if(boxes.length)branch(boxes)
  data[15]=count
  return data
}
