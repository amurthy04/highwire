import * as THREE from 'three'
import { TAU } from './math'

export type V3 = [number,number,number]
export function plus(a:V3,b:V3):V3 { return [a[0]+b[0],a[1]+b[1],a[2]+b[2]] }
export function minus(a:V3,b:V3):V3 { return [a[0]-b[0],a[1]-b[1],a[2]-b[2]] }
export function times(a:V3,s:number):V3 { return [a[0]*s,a[1]*s,a[2]*s] }
export function dot(a:V3,b:V3) {return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]}
export function cross(a:V3,b:V3):V3 {
  return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
}
export function norm(a:V3):V3 { return times(a,1/Math.max(1e-12,Math.sqrt(dot(a,a)))) }
const palette=new Map<number,THREE.Color>()
const ZERO:V3=[0,0,0]

/** Offline-style modelling helpers for the shared instances. Positions and
 * normals are baked once per vehicle/fixture type, never per street object. */
export class Sculpt {
  private pos:number[]=[]
  private normal:number[]=[]
  private trim:number[]=[]
  private indices:number[]=[]
  private axle:number[]=[]
  hingeY=0
  hingeZ=0

  private vertex(p:V3,n:V3,rgb:number,tag:number) {
    const id=this.pos.length/3
    this.pos.push(p[0],p[1],p[2])
    this.normal.push(n[0],n[1],n[2])
    let color=palette.get(rgb)
    if (!color) {
      color=new THREE.Color(rgb)
      palette.set(rgb,color)
    }
    this.trim.push(color.r,color.g,color.b,tag)
    this.axle.push(this.hingeY,this.hingeZ)
    return id
  }
  /** The outward guide lets the caller mirror a part without changing winding. */
  quad(a:V3,b:V3,c:V3,d:V3,rgb:number,tag=0,out:V3=ZERO,smooth?:V3[]) {
    let n=norm(cross(minus(b,a),minus(d,a)))
    const flip=dot(n,out)<0
    if (flip)n=times(n,-1)
    const v=this.vertex(a,smooth?.[0]??n,rgb,tag)
    this.vertex(b,smooth?.[1]??n,rgb,tag)
    this.vertex(c,smooth?.[2]??n,rgb,tag)
    this.vertex(d,smooth?.[3]??n,rgb,tag)
    if(flip) this.indices.push(v,v+2,v+1,v,v+3,v+2)
    else this.indices.push(v,v+1,v+2,v,v+2,v+3)
  }
  /** Labels reserve trim tags 20–39. Pack a two-bit corner in the fraction
   * for the vertex shader, so all plain surfaces can skip the UV attribute. */
  label(center:V3,right:V3,up:V3,cell:number) {
    const half=times(right,.5),lift=times(up,.5)
    const l=minus(center,half),r=plus(center,half)
    const n=norm(cross(right,up))
    const v=this.vertex(minus(l,lift),n,0xffffff,20+cell)
    this.vertex(minus(r,lift),n,0xffffff,20+cell+.125)
    this.vertex(plus(r,lift),n,0xffffff,20+cell+.25)
    this.vertex(plus(l,lift),n,0xffffff,20+cell+.375)
    this.indices.push(v,v+1,v+2,v,v+2,v+3)
  }
  tri(a:V3,b:V3,c:V3,rgb:number,tag=0,out:V3=ZERO) {
    let n=norm(cross(minus(b,a),minus(c,a)))
    const flip=dot(n,out)<0
    if (flip)n=times(n,-1)
    const v=this.vertex(a,n,rgb,tag)
    this.vertex(b,n,rgb,tag)
    this.vertex(c,n,rgb,tag)
    this.indices.push(v,v+(flip?2:1),v+(flip?1:2))
  }
  box(x:number,y:number,z:number,w:number,h:number,d:number,rgb:number,tag=0) {
    const a=x-w/2,b=x+w/2,c=y-h/2,e=y+h/2,f=z-d/2,g=z+d/2
    this.quad([a,c,g],[b,c,g],[b,e,g],[a,e,g],rgb,tag)
    this.quad([a,c,f],[a,e,f],[b,e,f],[b,c,f],rgb,tag)
    this.quad([a,e,g],[b,e,g],[b,e,f],[a,e,f],rgb,tag)
    this.quad([a,c,f],[b,c,f],[b,c,g],[a,c,g],rgb,tag)
    this.quad([b,c,g],[b,c,f],[b,e,f],[b,e,g],rgb,tag)
    this.quad([a,c,f],[a,c,g],[a,e,g],[a,e,f],rgb,tag)
  }
  tube(a:V3,b:V3,r0:number,r1:number,rgb:number,tag=0,steps=8,caps=true) {
    const axis=norm(minus(b,a))
    const x=norm(cross(axis,Math.abs(axis[1])<.9?[0,1,0]:[0,0,1]))
    const y=cross(axis,x)
    let o=x
    for(let j=1;j<=steps;j++) {
      const angle=j/steps*TAU
      const t=plus(times(x,Math.cos(angle)),times(y,Math.sin(angle)))
      const p0=plus(a,times(o,r0)),p1=plus(a,times(t,r0))
      const p2=plus(b,times(t,r1)),p3=plus(b,times(o,r1))
      this.quad(p0,p1,p2,p3,rgb,tag,o,[o,t,t,o])
      if(caps) {
        this.tri(a,p1,p0,rgb,tag,times(axis,-1))
        this.tri(b,p3,p2,rgb,tag,axis)
      }
      o=t
    }
  }
  /** Two-sided circumferential face is unnecessary; use a single plane with
   * winding chosen by the axis. Useful for wheel hubs, signal lenses and trim. */
  disc(center:V3,axis:V3,r:number,rgb:number,tag=0,steps=10) {
    const u=times(norm(cross(axis,Math.abs(axis[1])<.9?[0,1,0]:[0,0,1])),r)
    const v=cross(norm(axis),u)
    let last=plus(center,u)
    for(let j=1;j<=steps;j++) {
      const t=j/steps*TAU
      const p=plus(center,plus(times(u,Math.cos(t)),times(v,Math.sin(t))))
      this.tri(center,last,p,rgb,tag,axis)
      last=p
    }
  }
  geometry(rolling=false) {
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3))
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.normal,3))
    g.setAttribute('trim',new THREE.Float32BufferAttribute(this.trim,4))
    if(rolling) g.setAttribute('axle',new THREE.Float32BufferAttribute(this.axle,2))
    g.setIndex(this.indices)
    g.computeBoundingSphere()
    return g
  }
}
