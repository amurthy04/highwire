import {Earcut} from 'three/src/extras/Earcut.js'
import type {Building,GeoPolygon} from '../geo/types'
import {plan,type BuildingPlan} from './style'

/** Interior ridge vertices use Earcut's one-point ring convention. They
 * contribute to the roof, never a wall or a second body in the spatial grid. */
export interface PitchSurface extends GeoPolygon {
  roofY:number[]
  roofTriangles:number[]
}

const epsilon=1e-6

export function ridgeOffset(s:BuildingPlan,x:number,z:number){
  const d=(x-s.cx)*s.nz-(z-s.cz)*s.nx
  return Math.abs(d)<epsilon?0:d
}

/** A pyramid needs an interior apex with a clear line to every eave.
 * On a hip roof the ridge stops one half-width short of either end. */
export function hipRun(b:Building,s:BuildingPlan) {
  if(b.roof!=='pyramidal'&&b.roof!=='hipped')return
  const p=b.points
  let halfWidth=Infinity,halfLength=Infinity
  for(let j=p.length-2,i=0;i<p.length;j=i,i+=2){
    const x=p[j],z=p[j+1],dx=p[i]-x,dz=p[i+1]-z
    const cross=dx*(s.cz-z)-dz*(s.cx-x)
    if(cross<=epsilon)return
    halfWidth=Math.min(halfWidth,cross/Math.hypot(dx,dz))
    halfLength=Math.min(halfLength,cross/Math.abs(dx*s.nz-dz*s.nx))
  }
  return b.roof==='hipped'&&halfLength-halfWidth>.1?halfLength-halfWidth:0
}

function hip(b:Building,s:BuildingPlan,run:number):PitchSurface{
  const points=b.points.slice(),roofY:number[]=Array(points.length/2).fill(s.eave),holes:number[]=[]
  for(const u of run?[-run,run]:[0]){
    holes.push(roofY.length)
    points.push(s.cx+s.nx*u,s.cz+s.nz*u)
    roofY.push(b.height)
  }
  return {points,holes,roofY,roofTriangles:Earcut.triangulate(points,holes)}
}

/** Cut both slopes on one ridge. Preserve the original footprint's
 * triangulation, including valleys and returns of concave houses. A fresh
 * triangulation of the perimeter alone could connect two eaves across the
 * ridge and leave a flat strip where the pitched faces should meet. */
function gable(b:Building,s:BuildingPlan):PitchSurface {
  const p=b.points,n=p.length/2
  const points:number[]=[],roofY:number[]=[],holes:number[]=[],roofTriangles:number[]=[]
  const ridge:number[]=[],vertex:number[]=[],cuts=new Map<number,number>()
  for(let i=0;i<n;i++)ridge.push(ridgeOffset(s,p[2*i],p[2*i+1]))
  function intersection(i:number,j:number,internal:boolean){
    const key=Math.min(i,j)*n+Math.max(i,j)
    const existing=cuts.get(key)
    if(existing!==undefined)return existing
    const u=ridge[i]/(ridge[i]-ridge[j])
    const x=p[2*i],z=p[2*i+1],k=roofY.length
    if(internal)holes.push(k)
    points.push(x+u*(p[2*j]-x),z+u*(p[2*j+1]-z))
    roofY.push(b.height)
    cuts.set(key,k)
    return k
  }
  // Sample the gable ends explicitly so sweeps and web anchors interpolate
  // the same wall height as the rendered triangle, including at the peak.
  for(let i=0;i<n;i++){
    const j=(i+1)%n
    vertex.push(roofY.length)
    points.push(p[2*i],p[2*i+1])
    roofY.push(ridge[i]===0?b.height:s.eave)
    if(ridge[i]*ridge[j]<0)intersection(i,j,false)
  }
  const triangles=Earcut.triangulate(p)
  const half:number[]=[]
  for(let k=0;k<triangles.length;k+=3){
    for(let sign=-1;sign<=1;sign+=2){
      half.length=0
      for(let v=0;v<3;v++){
        const i=triangles[k+v],j=triangles[k+(v+1)%3]
        if(ridge[i]*sign>=0)half.push(vertex[i])
        if(ridge[i]*ridge[j]<0)half.push(intersection(i,j,true))
      }
      for(let v=2;v<half.length;v++)roofTriangles.push(half[0],half[v-1],half[v])
    }
  }
  return {points,roofY,holes:holes.length?holes:undefined,roofTriangles}
}

export function pitchSurface(b:Building,s:BuildingPlan):PitchSurface {
  const run=hipRun(b,s)
  return run===undefined?gable(b,s):hip(b,s,run)
}

/** Called once on tile registration. Measured and authored forms retain
 * their original objects and topology. Facade workers keep the source plan. */
export function roofSupport(b:Building):Building {
  if(b.roofY||'style' in b||b.holes?.length||b.roof==='flat'||b.roof==='dome')return b
  const s=plan(b)
  return s.pitch>0&&s.area>=.03&&s.h>=.04?{...b,...pitchSurface(b,s)}:b
}
