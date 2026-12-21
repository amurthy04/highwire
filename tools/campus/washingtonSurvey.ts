/**
 * Recheck the Washington Square geometry against the packaged survey,
 * OSM water polygon and OSM trails. No external network access is needed.
 * Run with npx tsx tools/campus/washingtonSurvey.ts from the project root.
 */
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {loadTile} from '../../src/geo'
import {loadRoofs} from '../../src/world/roofs'

/** Algebraic least-squares circle in centroid coordinates. */
function fit(points:number[]){
  const n=points.length/2
  let mx=0,mz=0
  for(let i=0;i<points.length;i+=2){mx+=points[i]/n;mz+=points[i+1]/n}
  let xx=0,xz=0,zz=0,xr=0,zr=0
  for(let i=0;i<points.length;i+=2){
    const u=points[i]-mx,v=points[i+1]-mz,r=u*u+v*v
    xx+=u*u;xz+=u*v;zz+=v*v;xr+=u*r;zr+=v*r
  }
  const determinant=2*(xx*zz-xz*xz)
  if(!(determinant>.0001))throw Error('Too few distinct points for a circle fit')
  const x=mx+(xr*zz-zr*xz)/determinant,z=mz+(zr*xx-xr*xz)/determinant
  const radius=Math.sqrt((xx+zz)/n+(x-mx)**2+(z-mz)**2)
  let maxResidual=0,minDistance=Infinity
  for(let i=0,j=points.length-2;i<points.length;j=i,i+=2){
    const u=points[i]-x,v=points[i+1]-z,s=points[j]-x,t=points[j+1]-z
    maxResidual=Math.max(maxResidual,Math.abs(radius-Math.hypot(u,v)))
    const chord=Math.hypot(u-s,v-t)
    if(chord>.00001)minDistance=Math.min(minDistance,Math.abs(u*t-v*s)/chord)
  }
  return {x,z,radius,maxResidual,minDistance}
}

export async function washingtonSurvey(){
  const [tile,cell]=await Promise.all([loadTile(-2,3),loadRoofs(-1,0)])
  const arch=tile.buildings.find(b=>b.doittId===442932)
  if(!arch||arch.points.length!==8)throw Error('Missing NYC OTI Arch rectangle')
  const [x0,z0,x1,z1,x2,z2,x3,z3]=arch.points
  const x=(x0+x1+x2+x3)*.25,z=(z0+z1+z2+z3)*.25
  const angle=Math.atan2(z0-z3,x0-x3)
  const patch=cell?.read(arch)
  if(!patch)throw Error('Missing CityGML roof')
  const waterOutline=tile.areas.find(a=>a.kind==='water'&&a.points.some((u,i)=>
    i%2===0&&Math.hypot(u-x,a.points[i+1]-z)<72))
  if(!waterOutline)throw Error('Missing water polygon')
  const fountain=fit(waterOutline.points)
  const dx=fountain.x-x,dz=fountain.z-z
  const trailRings=[385103716,1232818464].map(id=>{
    const path=tile.roads.find(r=>r.id===id)
    if(!path)throw Error('Missing path '+id)
    return {id,...fit(path.points)}
  })
  return {
    arch:{x,z,angle:angle*180/Math.PI,width:Math.hypot(x0-x3,z0-z3),depth:Math.hypot(x1-x0,z1-z0),
      sourceId:arch.id,doittId:arch.doittId,outlineHeight:arch.height,cityGmlHeight:Math.max(...patch.map(b=>b.height))},
    fountain:{...fountain,localX:dx*Math.cos(angle)+dz*Math.sin(angle),localZ:dz*Math.cos(angle)-dx*Math.sin(angle)},
    trailRings,
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  globalThis.fetch=async input=>new Response(new Uint8Array(await readFile('public'+String(input))))
  console.log(JSON.stringify(await washingtonSurvey(),null,2))
}
