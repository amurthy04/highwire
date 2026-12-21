import * as T from 'three'
import {motorcar} from '../../../src/street/motorcar.ts'
import {VEHICLES} from '../../../src/street/vehicleMesh.ts'
for(let i=0;i<3;i++){
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),n=new T.Vector3(),start=performance.now()
 const model=motorcar(i,VEHICLES[i],true,true)
 model.computeBoundingBox()
 const {position:p,normal:ns,trim:t,axle:w}=model.attributes
 const idx=model.index.array,roles={}
 let tiny=0,flipped=0,bad=0,center=0
 for(let j=0;j<idx.length;j+=3){
  const x=idx[j],y=idx[j+1],z=idx[j+2]
  a.fromBufferAttribute(p,x)
  b.fromBufferAttribute(p,y).sub(a).cross(c.fromBufferAttribute(p,z).sub(a))
  let size=b.length(),where=[a.x,a.y,a.z].map(x=>x.toFixed(4)).join(',')
  let key=t.getW(x)
  roles[key]=(roles[key]??0)+1
  if(size<1e-8)if(tiny++<3)console.log('tiny',j,size,key,where)
  n.fromBufferAttribute(ns,x).add(a.fromBufferAttribute(ns,y)).add(c.fromBufferAttribute(ns,z))
  const test=b.normalize().dot(n.normalize())
  if(test<=-.15)if(flipped++<8)console.log('flipped',j,test.toFixed(3),key,where)
  if(!Number.isFinite(test))bad++
 }
 console.log(i,'verts',p.count,'tris',idx.length/3,'tiny',tiny,'flip',flipped,'NaN',bad,'ms',Math.round(performance.now()-start),model.boundingBox.min.toArray().map(x=>x.toFixed(3)),model.boundingBox.max.toArray().map(x=>x.toFixed(3)))
 if(i===0)console.log(roles)
}
