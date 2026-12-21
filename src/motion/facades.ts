import { Vector3 } from 'three'
import { baseOf } from './roof'
import type { MotionWorld } from './types'

export interface Facade {
  normal:Vector3
  gap:number
  top:number
  bottom:number
  id:number
}

const limit=4, eps=1e-7, low=-.21, high=2.5

// Keep the closest contacts in order. A parallel wall entirely behind a
// nearer one adds no constraint, but a storey above a setback still can.
function insert(out:Facade[],count:number,id:number,gap:number,nx:number,nz:number,top:number,bottom:number) {
  for(let i=count-1;i>=0;i--){
    const a=out[i]
    if(nx*a.normal.x+nz*a.normal.z<.99995)continue
    if(a.gap<=gap&&a.top>=Math.min(top,high)&&a.bottom<=Math.max(bottom,low))return count
    if(gap<=a.gap&&top>=Math.min(a.top,high)&&bottom<=Math.max(a.bottom,low)){
      for(let j=i+1;j<count;j++)out[j-1]=out[j]
      out[--count]=a
    }
  }
  if(count===limit&&out[limit-1].gap<=gap)return count
  let slot=Math.min(count,limit-1)
  const f=out[slot]??{normal:new Vector3(),gap,top,bottom,id}
  if(slot===count)count++
  while(slot>0&&out[slot-1].gap>gap){
    out[slot]=out[slot-1]
    slot--
  }
  f.normal.set(nx,0,nz)
  f.gap=gap;f.top=top;f.bottom=bottom;f.id=id
  out[slot]=f
  return count
}

/** Up to four walls, nearest first, with world normals pointing toward pos.
 * Heights relative to the feet include a trailing boot and an overhead hand.
 * Reuse out between frames and read only entries below the returned count. */
export function facades(world:MotionWorld,pos:Vector3,out:Facade[],radius=1.05):number {
  if(radius<0)return 0
  const {x,y,z}=pos,r2=(radius+eps)*(radius+eps)
  let count=0
  const nearby=world.query(x,z,radius)
  for(let bIndex=0;bIndex<nearby.length;bIndex++){
    const b=nearby[bIndex],bottom=baseOf(b)-y
    if(b.height-y<=low||bottom>=high)continue
    const p=b.points,holes=b.holes,last=holes?.length??0
    const h=b.roofY?.length===p.length/2?b.roofY:undefined
    for(let ring=0,end=0;ring<=last;ring++){
      const start=end
      end=ring===last?p.length:holes![ring]*2
      if(end-start<6)continue

      // Use only the boundary of the open space containing the player.
      // This also rejects the opposite side of a thin courtyard wall.
      let area=0,inside=false,onEdge=false
      for(let i=start,j=end-2;i<end;j=i,i+=2){
        const dx=x-p[j],dz=z-p[j+1],ex=p[i]-p[j],ez=p[i+1]-p[j+1]
        const d=dx*ez-dz*ex
        area-=d
        if((p[j+1]>z)!==(p[i+1]>z)&&d*ez<0)inside=!inside
        if(Math.abs(d)<eps&&dx*(x-p[i])+dz*(z-p[i+1])<=0)onEdge=true
      }
      if(Math.abs(area)<eps||!onEdge&&inside===(ring===0))continue
      const sign=(area>0)===(ring===0)?1:-1
      for(let i=start,j=end-2;i<end;j=i,i+=2){
        const dx=x-p[j],dz=z-p[j+1],ex=p[i]-p[j],ez=p[i+1]-p[j+1]
        const len2=ex*ex+ez*ez,along=dx*ex+dz*ez
        // Evaluate both incident edges relative to the shared endpoint.
        // Subtracting len2 from along can lose the corner for one frame.
        if(len2<eps*eps||(x-p[i])*ex+(z-p[i+1])*ez>0)continue
        let nx:number,nz:number,gap:number
        if(along<0){
          // Like the swept cylinder, round an exposed corner. The vertex
          // must be the nearest point on BOTH incident edges, otherwise a
          // split in a straight facade would create a diagonal push.
          const d2=dx*dx+dz*dz
          if(d2>r2)continue
          let k=j
          do {k=k===start?end-2:k-2} while(p[k]===p[j]&&p[k+1]===p[j+1])
          const ax=p[j]-p[k],az=p[j+1]-p[k+1]
          if(dx*ax+dz*az<=0||sign*(ax*ez-az*ex)<=0)continue
          gap=Math.sqrt(d2)
          nx=dx/gap;nz=dz/gap
        }else{
          const d=sign*(dx*ez-dz*ex)
          if(d< -eps||d*d>r2*len2)continue
          const inv=1/Math.sqrt(len2)
          gap=Math.max(0,d*inv)
          nx=sign*ez*inv;nz=-sign*ex*inv
        }
        const top=(h?h[j/2]+(h[i/2]-h[j/2])*Math.min(1,Math.max(0,along/len2)):b.height)-y
        if(top<=low||top<=bottom)continue
        count=insert(out,count,b.id,Math.min(gap,radius),nx,nz,top,bottom)
      }
      break
    }
  }
  return count
}
