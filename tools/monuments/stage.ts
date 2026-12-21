import { BufferAttribute, BufferGeometry, CylinderGeometry, Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Details } from '../../src/world/landmarks/batch'
import type { Finish } from '../../src/world/landmarks/harbor/surface'
import type { XY } from '../../src/world/landmarks/harbor/plan'
import { Forge } from '../../src/combat/rigs/forge'

export type Point = [number,number,number]
const UP=new Vector3(0,1,0)

export class Carver extends Details {
  pier(x:number,z:number,base:number,top:number,r0:number,r1:number,c:number,n=16) {
    const g=new CylinderGeometry(r1,r0,top-base,n)
    this.emit(g,new Vector3(x,(top+base)*.5,z),new Quaternion(),1,1,1,c)
    g.dispose()
  }
  arc(x:number,y:number,z:number,a0:number,a1:number,r:number,t:number,d:number,c:number,n=16,turn=0) {
    for(let i=0;i<n;i++) {
      const a=a0+(a1-a0)*(i+.5)/n
      const p=new Vector3(r*Math.cos(a),r*Math.sin(a),0).applyAxisAngle(UP,turn)
      const rot=new Quaternion().setFromAxisAngle(UP,turn).multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),a))
      const start=this.size
      this.box(0,0,0,t,2*(r+t*.35)*Math.tan((a1-a0)/(2*n)),d,c)
      this.transform(start,new Matrix4().makeRotationFromQuaternion(rot).setPosition(p.x+x,p.y+y,p.z+z))
    }
  }
  transform(start:number,m:Matrix4) {
    const p=new Vector3()
    for(let i=start*3;i<this.p.length;i+=3){
      p.fromArray(this.p,i).applyMatrix4(m).toArray(this.p,i)
      p.fromArray(this.n,i).transformDirection(m).toArray(this.n,i)
    }
  }
  prism(loop:XY[],low:number,top:number|number[],color:number,deck=color) {
    const points=loop.map(([x,z])=>new Vector2(x,z))
    const point=(i:number,y=typeof top==='number'?top:top[i]):Point=>[loop[i][0],y,loop[i][1]]
    for(let i=0,j=loop.length-1;i<loop.length;j=i++)this.face(point(j,low),point(j),point(i),color,point(i,low))
    for(const [i,j,k]of ShapeUtils.triangulateShape(points,[]))this.face(point(i),point(k),point(j),deck)
  }
  slope(x:number,z:number,y0:number,y1:number,w0:number,d0:number,w1:number,d1:number,color:number,top=color) {
    const lp=(w:number,d:number,y:number):Point[]=>[
      [x-w/2,y,z-d/2],[x+w/2,y,z-d/2],[x+w/2,y,z+d/2],[x-w/2,y,z+d/2],
    ]
    const low=lp(w0,d0,y0),high=lp(w1,d1,y1)
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      this.face(low[i],high[i],high[j],color,low[j])
    }
    if(w1>.001&&d1>.001)this.face(high[0],high[3],high[2],top,high[1])
    this.face(low[0],low[1],low[2],color,low[3])
  }
}

/** Offline only. Parts of the same finish merge into one draw across an island. */
export class Stage {
  private details=new Map<Finish,Carver>()
  private carved=new Map<Finish,BufferGeometry[]>()
  constructor(readonly near:boolean){}

  layer(kind:Finish) {
    if(!this.details.has(kind))this.details.set(kind,new Carver())
    return this.details.get(kind)!
  }
  carve(kind:Finish,build:(b:Forge)=>void){
    const forge=new Forge()
    build(forge)
    const g=forge.build()
    g.deleteAttribute('finish')
    if(!this.carved.has(kind))this.carved.set(kind,[])
    this.carved.get(kind)!.push(g)
  }
  /** Place a row of detail in its own frame. */
  at(x:number,y:number,z:number,turn:number,build:()=>void){
    const starts=new Map<Finish,number>()
    for(const [key,value] of this.details)starts.set(key,value.size)
    build()
    const transform=new Matrix4().makeRotationY(turn).setPosition(x,y,z)
    for(const [key,value]of this.details)value.transform(starts.get(key)??0,transform)
  }
  end(){
    const result=new Map<Finish,BufferGeometry>()
    for(const [key,layer]of this.details) {
      if(!layer.size)continue
      const tmp=layer.mesh()
      tmp.material.dispose()
      if(!this.carved.has(key))this.carved.set(key,[])
      this.carved.get(key)!.push(tmp.geometry)
    }
    for(const [key,parts] of this.carved) {
      const g=parts.length===1?parts[0]:mergeGeometries(parts)
      if(parts.length>1)parts.forEach(p=>p.dispose())
      if(g.getAttribute('position').count>0)result.set(key,g)
    }
    return result
  }
}
