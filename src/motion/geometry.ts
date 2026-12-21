import { Vector3 } from 'three'
import type { Hit, MotionBuilding, MotionWorld } from './types'
import { baseOf, facesOf, slopeAt, sweepRoof } from './roof'

const EPS = 1e-7
const clamp01 = (t:number) => Math.max(0, Math.min(1, t))

/** Even/odd footprint test. A nonzero radius includes a disk touching a wall. */
export function touches(building:MotionBuilding, x:number, z:number, radius=0):boolean {
  const { points:p, holes } = building
  let inside = false
  const r2 = radius*radius + EPS*EPS
  const last = holes?.length ?? 0
  for (let ring=0, start=0; ring<=last; ++ring) {
    const end = ring === last ? p.length : 2*holes![ring]
    for (let i=start, j=end-2; i<end; j=i, i+=2) {
      const px=p[j], pz=p[j+1], ex=p[i]-px, ez=p[i+1]-pz
      const dx=x-px, dz=z-pz
      if ((pz>z) !== (p[i+1]>z) && dx < dz*ex/ez) inside=!inside
      const d2=ex*ex+ez*ez
      if (d2 < EPS*EPS) continue
      const u=clamp01((dx*ex+dz*ez)/d2)
      const sx=dx-u*ex, sz=dz-u*ez
      if (sx*sx+sz*sz <= r2) return true
    }
    start=end
  }
  return inside
}

export function roofAt(b:MotionBuilding,x:number,z:number,radius=0):number {
  const faces=facesOf(b)
  return faces ? slopeAt(b,faces,x,z,radius) : touches(b,x,z,radius) ? b.height : -Infinity
}

/** Highest ground/roof below a chosen ceiling. */
export function surfaceHeight(world:MotionWorld, x:number, z:number, ceiling=Infinity, radius=0):number {
  let top=world.floor(x,z)
  const nearby=world.query(x,z,radius+0.001)
  for (const b of nearby) {
    if (b.height<=top) continue
    const surface=roofAt(b,x,z,radius)
    if (surface>top && surface<=ceiling) top=surface
  }
  return top
}

/**
 * Sweep a vertical cylinder through extruded footprints, including the walls
 * of courtyards, exposed roof edges and elevated undersides. Use the segment
 * normal for face contacts and the time of impact with a circle for corners.
 * This keeps a high-speed launch from tunneling through thin facades. Start
 * and end are cylinder centres for the ray API, feet for the motion solver.
 */
export function sweep(
  buildings:readonly MotionBuilding[],
  start:Vector3, end:Vector3,
  radius=0, below=radius, above=radius,
):Hit|null {
  const x=start.x, y=start.y, z=start.z
  const vx=end.x-x, vy=end.y-y, vz=end.z-z
  const a=vx*vx+vz*vz, r2=radius*radius
  let best=1+EPS, nx=0, ny=0, nz=0
  let obstacle:MotionBuilding | null = null
  const bottom=Math.min(y,end.y)-below
  const top=Math.max(y,end.y)+above
  for (const b of buildings) {
    const base=baseOf(b)
    if (b.height<bottom-EPS || base>top+EPS) continue
    const faces=facesOf(b)
    if (faces) {
      const hit=sweepRoof(b,faces,start,end,radius,below,best)
      if (hit) {
        obstacle=b; best=hit.t; nx=hit.nx; ny=hit.ny; nz=hit.nz
      }
    } else if (vy<0 && y-below >= b.height-EPS) {
      const t=Math.max(0,(b.height+below-y)/vy)
      if (t<best && touches(b,x+t*vx,z+t*vz,radius)) {
        obstacle=b; best=t; nx=0; ny=1; nz=0
        continue
      }
    }
    if (vy>0 && y+above <= base+EPS) {
      const t=Math.max(0,(base-above-y)/vy)
      if (t<best && touches(b,x+t*vx,z+t*vz,radius)) {
        obstacle=b; best=t; nx=0; ny=-1; nz=0
        continue
      }
    }
    if (a<EPS*EPS || b.height<=bottom+EPS || base>=top-EPS) continue

    const p=b.points, holes=b.holes
    const last=holes?.length ?? 0
    for (let ring=0, from=0; ring<=last; ++ring) {
      const endIndex=ring===last ? p.length : holes![ring]*2
      for (let i=from, j=endIndex-2; i<endIndex; j=i, i+=2) {
        const px=p[j], pz=p[j+1], ex=p[i]-px, ez=p[i+1]-pz
        const len2=ex*ex+ez*ez
        if (len2<EPS*EPS) continue
        const dx=x-px, dz=z-pz
        const d=dx*ez-dz*ex, approach=vx*ez-vz*ex
        if (Math.abs(approach)>EPS) {
          const len=Math.sqrt(len2)
          // Both exterior and courtyard orientations work, even on reversed data.
          const sign=approach<0 ? 1 : -1
          const raw=(sign*radius*len-d)/approach
          // A just-streamed wall, or a spawn on a curb, may already be
          // touching the outer shell. Still reject motion into the face.
          const t=raw<0 && d*sign>=0 ? 0 : raw
          if (t>=-EPS && t<best) {
            const at=y+vy*t
            const along=(dx+t*vx)*ex+(dz+t*vz)*ez
            if (along>=-EPS && along<=len2+EPS && at+above>base+EPS) {
              const lip=faces ? b.roofY![j/2]+(b.roofY![i/2]-b.roofY![j/2])*along/len2 : b.height
              if (at-below<lip-EPS) {
                obstacle=b; best=Math.max(0,t)
                nx=sign*ez/len; ny=0; nz=-sign*ex/len
              }
            }
          }
        }
        if (radius>0) {
          const dot=dx*vx+dz*vz
          if (dot>=0) continue
          const c=dx*dx+dz*dz-r2
          const disc=dot*dot-a*c
          if (disc<=0) continue
          const t=c<=0 ? 0 : (-dot-Math.sqrt(disc))/a
          if (t < -EPS || t>=best) continue
          const at=y+vy*t
          if (at-below>=(faces ? b.roofY![j/2] : b.height)-EPS || at+above<=base+EPS) continue
          const length=c<0 ? Math.hypot(dx,dz) : radius
          if (length<EPS) continue
          obstacle=b; best=Math.max(0,t)
          nx=(dx+t*vx)/length; ny=0; nz=(dz+t*vz)/length
        }
      }
      from=endIndex
    }
  }
  if (obstacle===null) return null
  const t=Math.min(1,best)
  return {
    building:obstacle, t, distance:t*Math.sqrt(a+vy*vy),
    point:new Vector3(x+vx*t,y+vy*t,z+vz*t),
    normal:new Vector3(nx,ny,nz),
  }
}

/** First building hit between start and end. Radius expands the ray for a camera. */
export function raycast(world:MotionWorld, start:Vector3, end:Vector3, radius=0):Hit|null {
  const nearby=world.query(
    (start.x+end.x)/2, (start.z+end.z)/2,
    radius+Math.hypot(end.x-start.x,end.z-start.z)/2+0.001,
  )
  return sweep(nearby,start,end,radius)
}
