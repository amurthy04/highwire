import { Matrix4, Vector3 } from 'three'
import type { BufferGeometry, Object3D } from 'three'
import { armorParts } from './wrap'

/** Samples between two adhesive contacts. The fixed endpoints are on the
 * part itself. All measurements here are in actor space, including depth. */
export class Span {
  readonly points:Vector3[]
  readonly mids:Vector3[]
  readonly width:Float32Array
  readonly stack:Int16Array
  opacity=0
  color=0
  constructor(readonly steps:number,readonly back:boolean){
    this.points=Array.from({length:steps+1},()=>new Vector3())
    this.mids=Array.from({length:steps},()=>new Vector3())
    this.width=new Float32Array(steps+1)
    this.stack=new Int16Array(steps+1)
  }
  /** The shortest taut path over obstacles is the upper envelope of their
   * samples. A string bridges gaps rather than following the armor inward. */
  tighten(){
    const {steps,points,stack}=this, sign=this.back?-1:1
    // A narrow buckle or strap can lie between two centerline samples.
    for(let i=1;i<steps;i++){
      points[i].z=sign*Math.max(sign*points[i].z,sign*this.mids[i-1].z,sign*this.mids[i].z)
    }
    let size=0
    for(let i=0;i<=steps;i++){
      while(size>1){
        const a=stack[size-2],b=stack[size-1]
        if(sign*((points[b].z-points[a].z)*(i-b)-(points[i].z-points[b].z)*(b-a))>0)break
        size--
      }
      stack[size++]=i
    }
    for(let i=1;i<size;i++){
      const a=stack[i-1],b=stack[i],slope=(points[b].z-points[a].z)/(b-a)
      for(let k=a+1;k<b;k++)points[k].z=points[a].z+slope*(k-a)
    }
  }
}

const size=128,half=size*.5
const bin=(x:number)=>Math.min(size-1,Math.max(0,Math.floor((x+1)*half)))

// Consecutive faces usually belong to the same small plate. Skip whole
// batches that miss every sample by testing their projected bounding boxes.
const batch=24*3, stride=size+1
const boxes=new WeakMap<BufferGeometry,{version:number,data:Float32Array}>()
export function bounds(g:BufferGeometry){
  const positions=g.getAttribute('position')
  const version='version' in positions?positions.version:positions.data.version
  const cached=boxes.get(g)
  if(cached?.version===version)return cached.data
  const faces=g.index?.array
  if(!faces)return new Float32Array()
  const pos=positions.array
  const data=cached?.data??new Float32Array(Math.ceil(faces.length/batch)*6)
  for(let base=0,k=0;base<faces.length;base+=batch,k+=6){
    const end=Math.min(faces.length,base+batch)
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity
    for(let i=base;i<end;i++){
      const j=faces[i]*3
      x0=Math.min(x0,pos[j]);x1=Math.max(x1,pos[j])
      y0=Math.min(y0,pos[j+1]);y1=Math.max(y1,pos[j+1])
      z0=Math.min(z0,pos[j+2]);z1=Math.max(z1,pos[j+2])
    }
    data[k]=(x0+x1)*.5;data[k+3]=(x1-x0)*.5
    data[k+1]=(y0+y1)*.5;data[k+4]=(y1-y0)*.5
    data[k+2]=(z0+z1)*.5;data[k+5]=(z1-z0)*.5
  }
  if(cached)cached.version=version
  else boxes.set(g,{version,data})
  return data
}

/** Batch depth queries at just the filament samples. Bin the points rather
 * than the triangles, so a small crossing on the edge of a buckle still
 * sees the exact metal profile without firing hundreds of scene raycasts. */
export class Contacts {
  private readonly transform=new Matrix4()
  private readonly occupied=new Int16Array(stride*stride)
  private readonly heads=new Int16Array(size*size)
  private readonly next:Int16Array
  private readonly offsets:Float32Array
  private readonly samples:Vector3[]=[]
  private xyz=new Float32Array(0)
  constructor(private readonly paths:Span[]){
    let count=0
    for(const path of paths)count+=2*path.steps-1
    this.next=new Int16Array(count)
    this.offsets=new Float32Array(count)
  }
  fit(root:Object3D,inverse:Matrix4){
    const {heads,next,offsets,samples,occupied}=this
    heads.fill(-1)
    let count=0
    for(const path of this.paths){
      if(path.opacity<=0)continue
      for(let j=1;j<path.steps*2;j++){
        const t=j>>1
        const p=samples[count]=(j&1)?path.mids[t].lerpVectors(path.points[t],path.points[t+1],.5):path.points[t]
        if(j&1)p.z=path.back?Infinity:-Infinity
        const slot=bin(p.x)+size*bin(p.y)
        next[count]=heads[slot]
        heads[slot]=count
        offsets[count++]=(path.back?-1:1)*(.0044+path.width[t])
      }
    }
    if(!count)return
    // Summed occupancy lets each rectangle test use four reads.
    for(let y=0;y<size;y++){
      let sum=0
      for(let x=0;x<size;x++){
        if(heads[x+size*y]>=0)sum++
        const i=(y+1)*stride+x+1
        occupied[i]=occupied[i-stride]+sum
      }
    }
    for(const mesh of armorParts(root)){
      if(!mesh.visible)continue
      const m=this.transform.multiplyMatrices(inverse,mesh.matrixWorld).elements
      const pos=mesh.geometry.getAttribute('position').array
      const faces=mesh.geometry.index?.array
      if(!faces)continue
      if(this.xyz.length<pos.length)this.xyz=new Float32Array(pos.length)
      const xyz=this.xyz
      for(let j=0;j<pos.length;j+=3){
        const x=pos[j],y=pos[j+1],z=pos[j+2]
        xyz[j]=m[0]*x+m[4]*y+m[8]*z+m[12]
        xyz[j+1]=m[1]*x+m[5]*y+m[9]*z+m[13]
        xyz[j+2]=m[2]*x+m[6]*y+m[10]*z+m[14]
      }
      const boxes=bounds(mesh.geometry)
      for(let base=0,b=0;base<faces.length;base+=batch,b+=6){
        const x=boxes[b],y=boxes[b+1],z=boxes[b+2],dx=boxes[b+3],dy=boxes[b+4],dz=boxes[b+5]
        const u=m[0]*x+m[4]*y+m[8]*z+m[12],v=m[1]*x+m[5]*y+m[9]*z+m[13]
        const w=Math.abs(m[0])*dx+Math.abs(m[4])*dy+Math.abs(m[8])*dz
        const h=Math.abs(m[1])*dx+Math.abs(m[5])*dy+Math.abs(m[9])*dz
        const left=bin(u-w),right=bin(u+w)+1,top=bin(v-h)*stride,bottom=(bin(v+h)+1)*stride
        if(occupied[bottom+right]-occupied[bottom+left]===occupied[top+right]-occupied[top+left])continue
        const end=Math.min(faces.length,base+batch)
        for(let f=base;f<end;f+=3){
          const a=faces[f]*3,b=faces[f+1]*3,c=faces[f+2]*3
          const ax=xyz[a],ay=xyz[a+1],bx=xyz[b],by=xyz[b+1],cx=xyz[c],cy=xyz[c+1]
          const x0=bin(Math.min(ax,bx,cx)),x1=bin(Math.max(ax,bx,cx))
          const y0=bin(Math.min(ay,by,cy)),y1=bin(Math.max(ay,by,cy))
          if(x0===x1&&y0===y1&&heads[y0*size+x0]<0)continue
          const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay
          const determinant=ux*vy-uy*vx
          if(Math.abs(determinant)<1e-10)continue
          const reciprocal=1/determinant
          for(let j=y0*size;j<=y1*size;j+=size)for(let i=j+x0;i<=j+x1;i++){
            for(let k=heads[i];k>=0;k=next[k]){
              const p=samples[k],x=p.x-ax,y=p.y-ay
              const u=(x*vy-y*vx)*reciprocal
              if(u<0||u>1)continue
              const v=(y*ux-x*uy)*reciprocal
              if(v<0||v+u>1)continue
              const z=xyz[a+2]*(1-u-v)+xyz[b+2]*u+xyz[c+2]*v+offsets[k]
              if((z-p.z)*offsets[k]>0)p.z=z
            }
          }
        }
      }
    }
    for(const path of this.paths)if(path.opacity>0)path.tighten()
  }
}
