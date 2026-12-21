import { DynamicDrawUsage, Float32BufferAttribute, Sphere, Vector3 } from 'three'
import type { Mesh } from 'three'
import { cloth, shade } from './forge'
import type { Forge, Point } from './forge'
import type { Rig } from './skeleton'
import { clamp } from '../actors'
import { drapeNormals } from './cloth-normals'

const GREEN=cloth(0x193924,.8)
const TUCK=cloth(0x0c221b,.81)
const BRAID=cloth(0x514930,.71)

/** The two front ends overlap off centre. More cloth is cut on the
 * diagonal, biasing the folds from the belt towards the inside knee. */
export function tabard(b:Forge) {
  const skirt=(u:number,v:number):Point=>{
    const a=3.29-u*3.47+.113*v*v
    const side=Math.sin(a),front=Math.cos(a)
    const fold=11*a+1.1*Math.sin(v*3.4)-.87*v+.8*Math.sin(a*3.2-.8*v)
    const ridge=Math.cos(fold)+.4*Math.sin(21*a-2*v)
    const cross=.01*Math.sin(13*v+6*a+.89*Math.cos(4*a))*(1-v)
    const pleat=.005+Math.min(1,v*5)*((.006+.009*v)*ridge+cross)
    return [
      side*(.199+.068*v+pleat+.008*Math.sin(v*Math.PI)),
      -.113-(.491-.044*side**3+.009*Math.sin(a*3))*v-.012*Math.sin(a*5+v)*v,
      front*(.131+.044*v+pleat)+.023*v,
    ]
  }
  b.grid(40,22,skirt,(u,v)=>{
    const edge=u<.024||u>.971||v>.954
    const ao=.76+.13*Math.cos(11*(3.29-u*3.47)+Math.sin(v*3.2))+.15*v
    return shade(edge?TUCK:GREEN,ao)
  })
  const hem=(v:number)=>Array.from({length:41},(_,i)=>skirt(i/40,v))
  b.cable(hem(.95),.0017,BRAID,4,43)
  b.cable(hem(1),.0031,TUCK,5,44)
  b.cable(Array.from({length:21},(_,i)=>skirt(1,i/20)),.0028,TUCK,5,22)
}

/** Slide the fabric over both moving cuisses. The cut is shared between
 * sides. The left and right lapels retain different lengths and clearance
 * on the centreline, including when the forward leg changes sides. */
export function tailor(rig:Rig,panel:Mesh,side:number) {
  const g=panel.geometry.clone(), rest=panel.geometry.getAttribute('position')
  rig.dynamic.push(g)
  g.boundingSphere=new Sphere(new Vector3(.135,-.34,0),.71)
  const p=g.getAttribute('position') as Float32BufferAttribute
  p.setUsage(DynamicDrawUsage)
  const normals=drapeNormals(g)
  const src=rest.array,dest=p.array
  const axis=new Vector3(),opposite=new Vector3()
  const fall=new Float32Array(p.count)
  const center=new Float32Array(p.count)
  const radius=new Float32Array(p.count)
  const lateral=new Float32Array(p.count),front=new Float32Array(p.count)
  for(let i=0;i<p.count;i++){
    const x=rest.getX(i),y=rest.getY(i),z=rest.getZ(i)
    fall[i]=clamp((-y-.136)/.466)
    center[i]=clamp((z-.054)/.06)*clamp((.115-x)/.102)
    radius[i]=.13+.009*Math.sin(fall[i]*Math.PI)
    lateral[i]=clamp(x/.235)
    front[i]=.68+.26*clamp(z*9)
  }
  let slip=0,speed=0
  return (leg:Mesh,other:Mesh,t:number,flight:number,dt:number)=>{
    panel.geometry=g
    axis.set(0,-1,0).applyQuaternion(leg.quaternion)
    opposite.set(0,-1,0).applyQuaternion(other.quaternion)
    const h=clamp(dt,0,.04)
    const lift=clamp(.58*flight+.114*Math.sin(t*2.27+.66*side),-.38,.92)
    speed+=(93*(lift-slip)-13*speed)*h
    slip+=speed*h
    const drag=.068*slip
    const hem=.005*Math.sin(3.5*t+side)+.021*slip
    const raise=hem+.012*side+.124*axis.z*axis.z
    const length=1/Math.max(.4,-axis.y),otherLength=1/Math.max(.4,-opposite.y)
    for(let i=0;i<p.count;i++){
      const k=i*3,v=fall[i],v2=v*v
      const y=src[k+1]+v2*raise
      const track=clamp((-.218-y)*length,0,.491)
      const reach=clamp((-.218-y)*otherLength,0,.491)
      const centerX=.126+axis.x*track,centerZ=axis.z*track
      const across=opposite.z*reach
      // Let the centre seam clear the leading thigh and the back panel
      // lag the hip. The overlap is carried by the longer panel.
      const w=center[i]
      let x=src[k]+axis.x*track*lateral[i]+v2*.009*side
      let z=src[k+2]+centerZ*front[i]
      z+=w*(Math.max(centerZ,across)-centerZ+.014*side*v)
      z-=drag*v2
      const reachX=x-centerX,reachZ=z-centerZ
      const r2=reachX*reachX+reachZ*reachZ
      // The plane cuts an ellipse across a tilted thigh. Scale the radial
      // clearance along the advancing axis on high knee lifts.
      const extension=reachX*axis.x+reachZ*axis.z
      const gap=Math.max(.39*r2,r2-extension*extension)
      const r=radius[i]
      if(gap<r*r&&v>0) {
        const weight=(r/Math.sqrt(Math.max(.0001,gap))-1)*clamp(v*6)
        x+=weight*reachX
        z+=weight*reachZ
      }
      dest[k]=x
      dest[k+1]=y
      dest[k+2]=z
    }
    p.needsUpdate=true
    normals()
  }
}
