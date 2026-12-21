import { Matrix4, Mesh, Vector3 } from 'three'
import type { Object3D } from 'three'

const directions=32, halves=directions/2
const steps=160, density=64, halfHeight=steps*.5
const x=Float64Array.from({length:directions},(_,i)=>Math.cos(i*Math.PI/halves))
const z=Float64Array.from({length:directions},(_,i)=>Math.sin(i*Math.PI/halves))
const parts=new Set(['Brigandine','Belt','Pauldron','Gauntlet','Disc','Palm','Fingers','Tabard','Thigh']
 .map(key=>'doom/'+key))

const nodes=new WeakMap<Object3D,Mesh[]>()
export function armorParts(root:Object3D){
  const existing=nodes.get(root)
  if(existing)return existing
  const fixed:Mesh[]=[]
  root.traverse(o=>{if(o instanceof Mesh && parts.has(o.name))fixed.push(o)})
  nodes.set(root,fixed)
  return fixed
}

/**
 * Convex support of the animated armor in horizontal slices. The visible
 * render meshes, including the mirrored arm and raised clasps, define the
 * wrap. Each vertex contributes to the two planes bracketing its height.
 * Taking the upper hull in each azimuth includes triangles and not just
 * their vertices, so a taut thread bridges the hollow between the arms.
 * Support is measured locally to preserve precision in the statewide map.
 */
export class ArmorWrap {
 private readonly inverse=new Matrix4()
 private readonly transform=new Matrix4()
 private readonly samples=new Float32Array(steps*directions)
 private readonly stack=new Int16Array(steps)
 fit(root:Object3D) {
   const list=armorParts(root)
   if(!list.length)return false
   const samples=this.samples
   samples.fill(-Infinity)
   this.inverse.copy(root.matrixWorld).invert()
   for(const mesh of list) {
     if(!mesh.visible)continue
     const m=this.transform.multiplyMatrices(this.inverse,mesh.matrixWorld).elements
     const vertices=mesh.geometry.getAttribute('position').array
     for(let i=0;i<vertices.length;i+=3) {
       const a=vertices[i],b=vertices[i+1],c=vertices[i+2]
       const px=m[0]*a+m[4]*b+m[8]*c+m[12]
       const py=m[1]*a+m[5]*b+m[9]*c+m[13]
       const pz=m[2]*a+m[6]*b+m[10]*c+m[14]
       const row=Math.floor(py*density+halfHeight)
       if(row<0||row>=steps-1)continue
       let base=row*directions
       for(let j=0;j<halves;j++,base++){
         const d=x[j]*px+z[j]*pz
         if(samples[base]<d)samples[base]=d
         if(samples[base+halves]<-d)samples[base+halves]=-d
       }
     }
   }
   const indices=this.stack
   for(let j=0;j<directions;j++){
     // Duplicate each bin's maximum at its top edge without feeding values
     // from the row just modified back into the next bin.
     for(let k=steps-1;k>0;k--){
       const i=j+k*directions
       if(samples[i-directions]>samples[i])samples[i]=samples[i-directions]
     }
     let count=0
     for(let k=0;k<steps;k++){
       const i=k*directions+j
       if(samples[i]===-Infinity)continue
       while(count>=2){
         const a=indices[count-2],b=indices[count-1]
         const va=samples[a*directions+j],vb=samples[b*directions+j]
         if((vb-va)*(k-b)>(samples[i]-vb)*(b-a))break
         count--
       }
       indices[count++]=k
     }
     if(count<2)return false
     for(let k=1;k<count;k++){
       const a=indices[k-1],b=indices[k]
       const va=samples[a*directions+j],slope=(samples[b*directions+j]-va)/(b-a)
       for(let row=a+1;row<b;row++)samples[row*directions+j]=va+(row-a)*slope
     }
   }
   return true
 }
 /** Ray contact on the convex shell measured from the root's vertical axis. */
 radius(dx:number,dz:number,y:number,clearance=.006) {
   const f=y*density+halfHeight,k=Math.floor(f),mix=f-k
   let limit=Infinity
   if(k<0||k>=steps-1)return limit
   for(let j=0;j<directions;j++){
     const dot=dx*x[j]+dz*z[j]
     if(dot<=1e-5)continue
     const ix=k*directions+j
     const a=this.samples[ix],b=this.samples[ix+directions]
     const d=(a+(b-a)*mix+clearance)/dot
     if(d<limit)limit=d
   }
   return limit
 }
 position(angle:number,y:number,into:Vector3){
   const u=Math.cos(angle),v=Math.sin(angle)
   const d=this.radius(u,v,y)
   return into.set(u*d,y,v*d)
 }
}
