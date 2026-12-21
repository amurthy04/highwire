/**
 * Fit the compression garment over a flexing hip. Rebuild after changing
 * the bind geometry, tailoring or skeleton. The shipped GLB and the H200
 * tables are read only. Only these pose-space residuals are exported.
 *
 * node_modules/.bin/tsx tools/hero/lift.ts
 */
import {writeFileSync} from 'node:fs'
import {Quaternion,Vector3} from 'three'
import {attribute,primitive,model,motion} from '../../tests/hero/fixture'
import {makeProbe} from '../../tests/hero/skin'
import {restSignature} from '../../src/hero/crouch'
import {liftFormat,liftRange} from '../../src/hero/lift'
import {movement} from '../../src/hero/movement'
import {resetScratch,smooth,SIDES,type Side} from '../../src/hero/pose'

const xyz=Float32Array.from(attribute(primitive.attributes.POSITION))
const index=attribute(primitive.indices)
const n=xyz.length/3
if(n>65536)throw Error('Lift data requires 16-bit vertex indices')
const joints=attribute(primitive.attributes.JOINTS_0)
const skin=attribute(primitive.attributes.WEIGHTS_0)
const originalSkin=skin.slice(),originalJoints=joints.slice()
const names=model.skins[0].joints.map(k=>model.nodes[k].name)
const pelvis=names.indexOf('pelvis')
const femur=[names.indexOf('upperleg_L'),names.indexOf('upperleg_R')]
const weld=new Int32Array(n),hash=new Map<string,number>()
const weight=new Float32Array(n),active:number[]=[]
const neighbours=Array.from({length:n},()=>new Set<number>())
for(let i=0;i<n;i++){
  const x=Math.abs(xyz[i*3]),y=xyz[i*3+1],z=xyz[i*3+2]
  const key=xyz[i*3]+','+y+','+z
  const found=hash.get(key)
  if(found!==undefined){weld[i]=found;continue}
  weld[i]=i
  hash.set(key,i)
  weight[i]=smooth(.731,.868,y)*smooth(1.094,.989,y)*smooth(.024,.117,x)*smooth(.278,.22,x)
  if(weight[i]>.0001)active.push(i)
}
for(let i=0;i<index.length;i+=3){
  const a=weld[index[i]],b=weld[index[i+1]],c=weld[index[i+2]]
  neighbours[a].add(b).add(c)
  neighbours[b].add(c).add(a)
  neighbours[c].add(a).add(b)
}

// The belt uses pinned pelvis weights. In the fitting pass, roll the
// outer hip around the femur over a longer interval. Preserve the sum of
// the two weights and keep the strongest influence first for the DQ sign.
function retarget(){
  for(let i=0;i<n;i++){
    const x=Math.abs(xyz[i*3]),y=xyz[i*3+1]
    const front=.17+.83*smooth(-.118,-.018,xyz[3*i+2])
    const amount=front*smooth(.026,.166,x)*smooth(.774,.853,y)*smooth(1.047,.987,y)
    if(!amount||x>.28)continue
    const leg=femur[xyz[i*3]<0?0:1]
    const start=4*i
    let a=-1,b=-1,free=-1
    for(let k=start;k<start+4;k++){
      if(!skin[k]){if(free<0)free=k}
      else if(joints[k]===pelvis)a=k
      else if(joints[k]===leg)b=k
    }
    if(a<0&&b<0)continue
    if(a<0||b<0){
      if(free<0)continue
      if(a<0){a=free;joints[a]=pelvis}
      else{b=free;joints[b]=leg}
    }
    const center=1.012-.016*smooth(.16,.23,x)
    const f=smooth(center-.173,center+.173,y)
    const total=skin[a]+skin[b]
    skin[a]=Math.round(skin[a]+amount*(f*total-skin[a]))
    skin[b]=total-skin[a]
    for(let k=start+1;k<start+4;k++){
      for(let t=k;t>start&&skin[t]>skin[t-1];t--){
        const count=skin[t],id=joints[t]
        skin[t]=skin[t-1];skin[t-1]=count;joints[t]=joints[t-1];joints[t-1]=id
      }
    }
  }
}

const pack=(x:number)=>Math.max(-127,Math.min(127,Math.round(x*127)))
const corrections=new Int8Array(n*14)
const {rig,update,transform,palette}=makeProbe()
const rotation=Array.from({length:n},()=>new Quaternion())
function bake(side:Side,tuck:boolean){
  resetScratch()
  const lead=tuck?side:side===1?-1:1
  const line={point:new Vector3(115*lead,42.56,-40.25),age:1.94,length:129.14,buildingId:1,side:lead,tension:.1}
  const s=motion({mode:'swing',grounded:false,age:1.94,vel:new Vector3(0,-15.6,-28.3),anchors:[line]})
  movement(rig,s,{time:4.73,heading:0,bank:0,stride:0,previousSide:lead,curl:tuck?.33:0})
  update()
  const raw=rotation.map((q,i)=>{
    const p=transform(i,q).clone()
    q.premultiply(rig.orientation).invert()
    return p
  })
  retarget()
  const target=raw.map((p,i)=>weight[i]>0?transform(i).clone():p.clone())
  skin.set(originalSkin);joints.set(originalJoints)
  const limb=rig.legs.get(side)!
  const hip=limb.upper.position.clone().applyQuaternion(rig.orientation).add(rig.base)
  const along=limb.lower.position.clone().sub(limb.upper.position).applyQuaternion(rig.orientation).normalize()
  const v=new Vector3(),u=new Vector3(),normal=new Vector3()
  // Supply a minimum posterior volume through the transition from the
  // gluteal fold to the hamstrings. Relax over welded adjacency so that the
  // result remains smooth across UV cuts and across the pinned waistband.
  for(const i of active){
    if(xyz[i*3]*side<=0)continue
    v.subVectors(target[i],hip)
    const t=v.dot(along)
    const r=v.addScaledVector(along,-t).length()
    const gain=weight[i]*smooth(-.029,.044,t)*smooth(.218,.129,t)*smooth(.009,.070,xyz[3*i+2])
    const radius=.079+.006*smooth(.055,.174,t)
    const delta=gain*Math.min(.039,Math.max(0,radius-r))*smooth(.003,.032,r)
    if(r>1e-5)target[i].addScaledVector(v,delta/r)
  }
  const next=raw.map(p=>p.clone())
  for(let pass=0;pass<13;pass++){
    for(const i of active){
      v.set(0,0,0)
      for(const j of neighbours[i])v.add(target[j])
      next[i].lerpVectors(target[i],v.multiplyScalar(1/neighbours[i].size),.97*weight[i])
    }
    for(const i of active)target[i].copy(next[i])
  }

  // Limit compression in the front fold without flattening the rest of
  // the mesh. Project violating triangles along their area gradients.
  const a0=new Vector3(),b0=new Vector3(),c0=new Vector3()
  const triangles:{a:number,b:number,c:number,ref:number}[]=[]
  for(let i=0;i<index.length;i+=3){
    const a=weld[index[i]],b=weld[index[i+1]],c=weld[index[i+2]]
    if(xyz[a*3]*side<=0||weight[a]+weight[b]+weight[c]<.05)continue
    a0.fromArray(xyz,a*3);b0.fromArray(xyz,b*3);c0.fromArray(xyz,c*3)
    const ref=normal.crossVectors(b0.sub(a0),c0.sub(a0)).length()
    if(ref>1e-8)triangles.push({a,b,c,ref})
  }
  const gradA=new Vector3(),gradB=new Vector3(),gradC=new Vector3()
  for(let pass=0;pass<3;pass++){
    for(const {a,b,c,ref} of triangles){
      const A=target[a],B=target[b],C=target[c]
      const area=normal.crossVectors(v.subVectors(B,A),u.subVectors(C,A)).length()
      const desired=Math.max(0.41*ref,Math.min(2.2*ref,area))
      if(area===desired||area<1e-12)continue
      normal.multiplyScalar(1/area)
      gradA.crossVectors(v.subVectors(B,C),normal)
      gradB.crossVectors(v.subVectors(C,A),normal)
      gradC.crossVectors(v.subVectors(A,B),normal)
      const denom=gradA.lengthSq()*weight[a]+gradB.lengthSq()*weight[b]+gradC.lengthSq()*weight[c]
      const step=.58*(desired-area)/Math.max(.000001,denom)
      A.addScaledVector(gradA,step*weight[a])
      B.addScaledVector(gradB,step*weight[b])
      C.addScaledVector(gradC,step*weight[c])
    }
  }
  let peak=0
  for(const i of active){
    const x=xyz[i*3]*side
    v.subVectors(target[i],raw[i]).multiplyScalar(smooth(.024,.079,x))
    peak=Math.max(peak,v.length())
    const excess=v.length()-(liftRange-.009)
    if(excess>0)v.setLength(liftRange-.009*Math.exp(-excess/.009))
    target[i].copy(raw[i]).add(v)
  }
  const normals=raw.map(()=>new Vector3())
  for(let i=0;i<index.length;i+=3){
    const a=weld[index[i]],b=weld[index[i+1]],c=weld[index[i+2]]
    normal.crossVectors(v.subVectors(target[b],target[a]),u.subVectors(target[c],target[a]))
    normals[a].add(normal);normals[b].add(normal);normals[c].add(normal)
  }
  for(let i=0;i<n;i++){
    const k=weld[i]
    if(xyz[3*i]*side<=0||weight[k]<.004||normals[k].lengthSq()<1e-20)continue
    v.subVectors(target[k],raw[i]).applyQuaternion(rotation[i])
    normal.copy(normals[k]).normalize().applyQuaternion(rotation[i])
    const j=i*14+(tuck?7:0)
    for(let axis=0;axis<3;axis++){
      corrections[j+axis]=pack(v.getComponent(axis)/liftRange)
      corrections[j+3+axis]=pack(normal.getComponent(axis))
    }
    corrections[j+6]=Math.max(1,pack(.82*smooth(.02,.42,weight[k])))
  }
  console.log(tuck?'raised':'trailing',side,'maximum displacement',Math.round(peak*1000),'mm')
}
for(const side of SIDES){bake(side,false);bake(side,true)}
palette.depth.dispose()
const file=Buffer.alloc(16+16*n)
let start=16
for(let i=0;i<n;i++){
  if(!corrections[i*14+6]&&!corrections[i*14+13])continue
  file.writeUInt16LE(i,start)
  file.set(corrections.subarray(i*14,i*14+14),start+2)
  start+=16
}
file.writeUInt32LE(liftFormat,0)
file.writeUInt32LE(restSignature(xyz),4)
file.writeUInt32LE(n,8)
file.writeUInt32LE((start-16)/16,12)
writeFileSync(new URL('../../src/hero/lift.bin',import.meta.url),file.subarray(0,start))
console.log('Corrected %d of %d vertices, %d bytes',(start-16)/16,n,start)
