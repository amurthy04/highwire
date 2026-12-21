import { ShapeUtils, Vector2 } from 'three'
import type { Vector3 } from 'three'
import type { MotionBuilding } from './types'

const EPS=1e-7

/** The foundation follows the lowest surveyed vertex. Preserve elevated parts. */
export function baseOf(b:MotionBuilding):number {
  if (b.ground===undefined || b.minGround===undefined || b.base>b.ground+0.01) return b.base
  return Math.min(b.base,b.minGround)
}

interface Face {
  x:number; z:number; y:number
  ux:number; uz:number; vx:number; vz:number; inv:number
  gx:number; gz:number
}

/** Lazily triangulate measured roof patches. Weak keys let streamed tiles go. */
const cache=new WeakMap<MotionBuilding,Face[]|null>()
export function facesOf(b:MotionBuilding & {roofTriangles?:number[]}):Face[]|null {
  const y=b.roofY
  if (!y || y.length*2!==b.points.length) return null
  const cached=cache.get(b)
  if (cached!==undefined) return cached
  if (!y.some(h=>Math.abs(b.height-h)>0.001)) {
    cache.set(b,null)
    return null
  }
  const xy=b.points
  const out:Face[]=[]
  const triangle=(a:number,u:number,v:number)=>{
    const x=xy[a*2], z=xy[a*2+1]
    const ux=xy[u*2]-x, uz=xy[u*2+1]-z
    const vx=xy[v*2]-x, vz=xy[v*2+1]-z
    const det=ux*vz-uz*vx
    if (Math.abs(det)<EPS) return
    const uy=y[u]-y[a], vy=y[v]-y[a], inv=1/det
    out.push({ x,z,y:y[a],ux,uz,vx,vz,inv,
      gx:(uy*vz-vy*uz)*inv, gz:(vy*ux-uy*vx)*inv })
  }
  // Procedural roofs already have a constrained ridge. Measured patches
  // use their original contours and courtyard rings.
  if (b.roofTriangles) {
    const t=b.roofTriangles
    for(let i=0;i<t.length;i+=3)triangle(t[i],t[i+1],t[i+2])
  } else {
    const points=y.map((_,i)=>new Vector2(xy[i*2],xy[i*2+1]))
    const holes=b.holes?.map((h,i,a)=>points.slice(h,a[i+1])) ?? []
    const outer=points.slice(0,b.holes?.[0])
    for (const [a,u,v] of ShapeUtils.triangulateShape(outer,holes))triangle(a,u,v)
  }
  const result=out.length ? out : null
  cache.set(b,result)
  return result
}

function covers(f:Face,x:number,z:number):boolean {
  const dx=x-f.x, dz=z-f.z
  const u=(dx*f.vz-dz*f.vx)*f.inv
  const v=(dz*f.ux-dx*f.uz)*f.inv
  return u>=-EPS && v>=-EPS && u+v<=1+EPS
}

/** Height under the axis, falling back to the closest rim if only the
 * cylinder's radius overlaps. Return -Infinity outside the polygon. */
export function slopeAt(b:MotionBuilding,faces:Face[],x:number,z:number,radius:number):number {
  for (const f of faces) {
    if (covers(f,x,z)) return f.y+f.gx*(x-f.x)+f.gz*(z-f.z)
  }
  if (radius<=0) return -Infinity
  let r2=radius*radius+EPS*EPS, height=-Infinity
  const p=b.points, y=b.roofY!, holes=b.holes
  const last=holes?.length ?? 0
  for (let ring=0,from=0;ring<=last;ring++) {
    const end=ring===last ? p.length : holes![ring]*2
    for (let i=from,j=end-2;i<end;j=i,i+=2) {
      const ex=p[i]-p[j], ez=p[i+1]-p[j+1]
      const len2=ex*ex+ez*ez
      if (len2<EPS*EPS) continue
      const dx=x-p[j], dz=z-p[j+1]
      const u=Math.max(0,Math.min(1,(dx*ex+dz*ez)/len2))
      const px=dx-u*ex, pz=dz-u*ez
      const d2=px*px+pz*pz
      if (d2<=r2) {
        height=y[j/2]+u*(y[i/2]-y[j/2])
        r2=d2
      }
    }
    from=end
  }
  return height
}

interface RoofHit { t:number; nx:number; ny:number; nz:number }

/** Continuous collision with the slopes and rims of a surveyed roof. */
export function sweepRoof(
  b:MotionBuilding, faces:Face[], start:Vector3, end:Vector3,
  radius:number, below:number, max:number,
):RoofHit|null {
  const x=start.x, y=start.y-below, z=start.z
  const vx=end.x-x, vy=end.y-start.y, vz=end.z-z
  let t=max, gx=0, gz=0
  for (const f of faces) {
    const rate=vy-vx*f.gx-vz*f.gz
    if (rate>=-EPS) continue
    const u=(f.y+f.gx*(x-f.x)+f.gz*(z-f.z)-y)/rate
    if (u< -EPS || u>=t || !covers(f,x+u*vx,z+u*vz)) continue
    t=Math.max(0,u)
    gx=f.gx
    gz=f.gz
  }
  if (radius>0) {
    // Outside the polygon the closest surface may be an edge or a vertex.
    const p=b.points, h=b.roofY!, holes=b.holes
    const last=holes?.length ?? 0
    for (let ring=0,from=0;ring<=last;ring++) {
      const count=ring===last ? p.length : holes![ring]*2
      for (let i=from,j=count-2;i<count;j=i,i+=2) {
        const ex=p[i]-p[j], ez=p[i+1]-p[j+1], ey=h[i/2]-h[j/2]
        const len2=ex*ex+ez*ez
        if (len2<EPS*EPS) continue
        const dx=x-p[j], dz=z-p[j+1]
        const a=(dx*ex+dz*ez)/len2, da=(vx*ex+vz*ez)/len2
        const rate=vy-da*ey
        if (rate< -EPS) {
          const u=(h[j/2]+a*ey-y)/rate
          const f=a+da*u
          if (u>=-EPS && u<t && f>=0 && f<=1) {
            const sx=dx+u*vx-f*ex, sz=dz+u*vz-f*ez
            if (sx*sx+sz*sz<=radius*radius && !faces.some(k=>covers(k,x+u*vx,z+u*vz))) {
              t=Math.max(0,u)
              gx=ex*ey/len2
              gz=ez*ey/len2
            }
          }
        }
        if (vy< -EPS) {
          const u=(h[j/2]-y)/vy
          if (u< -EPS || u>=t) continue
          const sx=dx+u*vx, sz=dz+u*vz
          if (sx*sx+sz*sz<=radius*radius && !faces.some(k=>covers(k,x+u*vx,z+u*vz))) {
            t=Math.max(0,u)
            gx=gz=0
          }
        }
      }
      from=count
    }
  }
  if (t===max) return null
  const len=Math.hypot(gx,gz,1)
  return {t,nx:-gx/len,ny:1/len,nz:-gz/len}
}
