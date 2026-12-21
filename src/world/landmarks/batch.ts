import * as T from 'three'
import type { MotionBuilding } from '../../motion'

type Point=readonly [number,number,number]
const box=new T.BoxGeometry(1,1,1)
const tubes=new Map<number,T.CylinderGeometry>()
const up=new T.Vector3(0,1,0)
const axis=new T.Vector3(),at=new T.Vector3(),rot=new T.Quaternion(),normal=new T.Vector3(),v=new T.Vector3()
const tint=new T.Color()
/** A small local-coordinate geometry assembler for landmark metalwork.
 * Creating a draw call per strut would be prohibitive on suspension bridges. */
export class Details {
  p:number[]=[]
  n:number[]=[]
  c:number[]=[]
  ix:number[]=[]
  get size(){return this.p.length/3}
  emit(g:T.BufferGeometry,p:T.Vector3,r:T.Quaternion,sx:number,sy:number,sz:number,color:number){
    const o=this.size
    const a=g.getAttribute('position'),b=g.getAttribute('normal')
    tint.setHex(color)
    for(let i=0;i<a.count;i++){
      v.set(a.getX(i)*sx,a.getY(i)*sy,a.getZ(i)*sz).applyQuaternion(r).add(p)
      normal.set(b.getX(i)/sx,b.getY(i)/sy,b.getZ(i)/sz).normalize().applyQuaternion(r)
      this.p.push(v.x,v.y,v.z)
      this.n.push(normal.x,normal.y,normal.z)
      this.c.push(tint.r,tint.g,tint.b)
    }
    const index=g.getIndex()
    if(index)for(let i=0;i<index.count;i++)this.ix.push(o+index.getX(i))
    else for(let i=0;i<a.count;i++)this.ix.push(o+i)
  }
  box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,turn=0){
    this.emit(box,at.set(x,y,z),rot.setFromAxisAngle(up,turn),w,h,d,color)
  }
  beam(a:Point,b:Point,width:number,color:number,sides=0){
    axis.set(b[0]-a[0],b[1]-a[1],b[2]-a[2])
    const len=axis.length()
    if(len<.00001)return
    at.set((a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5)
    rot.setFromUnitVectors(up,axis.normalize())
    if(sides&&!tubes.has(sides))tubes.set(sides,new T.CylinderGeometry(.5,.5,1,sides))
    this.emit(sides?tubes.get(sides)!:box,at,rot,width,len,width,color)
  }
  cylinder(x:number,y:number,z:number,r:number,h:number,color:number,sides=16) {
    this.beam([x,y-h*.5,z],[x,y+h*.5,z],r*2,color,sides)
  }
  face(a:Point,b:Point,d:Point,color:number,other?:Point){
    const start=this.size
    normal.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).cross(axis.set(d[0]-a[0],d[1]-a[1],d[2]-a[2])).normalize()
    tint.setHex(color)
    for(const p of (other?[a,b,d,other]:[a,b,d])){
      this.p.push(p[0],p[1],p[2])
      this.n.push(normal.x,normal.y,normal.z)
      this.c.push(tint.r,tint.g,tint.b)
    }
    this.ix.push(start,start+1,start+2)
    if(other)this.ix.push(start,start+2,start+3)
  }
  mesh(metalness=.26,roughness=.53,unlit=false){
    const g=new T.BufferGeometry()
    g.setIndex(this.ix)
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3))
    const mat=unlit?new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}):
      new T.MeshStandardMaterial({vertexColors:true,metalness,roughness,side:T.DoubleSide})
    const m=new T.Mesh(g,mat)
    m.receiveShadow=m.castShadow=!unlit
    return m
  }
}

export class Site {
  root=new T.Group()
  forms:MotionBuilding[]=[]
  constructor(readonly x:number,readonly y:number,readonly z:number,readonly angle:number,readonly id:number) {
    this.root.position.set(x,y,z)
    this.root.rotation.y=-angle
  }
  point(u:number,v:number) {
    const a=Math.cos(this.angle),b=Math.sin(this.angle)
    return [this.x+a*u-b*v,this.z+b*u+a*v]
  }
  poly(points:number[],base:number,height:number,ys?:number[]){
    const p:number[]=[]
    for(let i=0;i<points.length;i+=2)p.push(...this.point(points[i],points[i+1]))
    const b={id:this.id-this.forms.length,points:p,base:base+this.y,height:height+this.y,roofY:ys?.map(y=>y+this.y)}
    this.forms.push(b)
    return b
  }
  prism(x0:number,x1:number,z0:number,z1:number,low:number,top:number) {
    return this.poly([x0,z0,x1,z0,x1,z1,x0,z1],low,top)
  }
  dispose(){
    this.root.removeFromParent()
    this.root.traverse(t=>{
      if(t instanceof T.Mesh){
        t.geometry.dispose()
        if(!t.userData.shared)t.material.dispose()
      }
    })
  }
}
