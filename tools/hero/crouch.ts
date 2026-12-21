/**
 * Bake the cloth fairing for the extreme compression in the opening pose.
 * Run after changing the bind mesh, tailoring or rooftop posture.
 *
 * node_modules/.bin/tsx tools/hero/crouch.ts
 */
import {writeFileSync} from 'node:fs'
import {Quaternion,Vector3} from 'three'
import {attribute,primitive,motion} from '../../tests/hero/fixture'
import {makeProbe} from '../../tests/hero/skin'
import {crouchFormat,crouchRange,restSignature} from '../../src/hero/crouch'
import {movement} from '../../src/hero/movement'
import {resetScratch,smooth} from '../../src/hero/pose'

const xyz=Float32Array.from(attribute(primitive.attributes.POSITION))
const index=attribute(primitive.indices)
const n=xyz.length/3
if(n>65536)throw Error('Crouch sidecar requires a 16-bit vertex index')
const {rig,update,transform,palette}=makeProbe()
resetScratch()
movement(rig,motion({mode:'perch'}),{time:2.4,stride:0,heading:0,bank:0,previousSide:1})
update()
const rotation=Array.from({length:n},()=>new Quaternion())
const raw=rotation.map((q,i)=>transform(i,q).clone())
palette.depth.dispose()

// Equal positions split across UV islands must follow exactly the same
// surface throughout relaxation, including at the throat and shoulders.
const weld=new Int32Array(n),hash=new Map<string,number>()
const weight=new Float32Array(n),act:number[]=[]
const neighbours=Array.from({length:n},()=>new Set<number>())
for(let i=0;i<n;i++){
  const x=Math.abs(xyz[i*3]),y=xyz[i*3+1],z=xyz[i*3+2]
  const key=xyz[i*3]+','+y+','+z
  const found=hash.get(key)
  if(found!==undefined){weld[i]=found;continue}
  weld[i]=i
  hash.set(key,i)
  // Keep the patellar ridge, heel, waistband, lenses and finger pads.
  const knee=smooth(.401,.490,y)*smooth(.714,.622,y)*(1-.59*smooth(-.013,-.058,z))
  const hip=smooth(.744,.879,y)*smooth(1.075,.965,y)*smooth(.024,.101,x)*smooth(.278,.22,x)
  const axilla=smooth(1.225,1.312,y)*smooth(1.526,1.434,y)*smooth(.08,.146,x)*smooth(.311,.228,x)
  const collar=smooth(1.502,1.558,y)*smooth(1.646,1.602,y)*smooth(.141,.074,x)*smooth(-.127,-.08,z)
  weight[i]=Math.min(.94,.82*knee+.94*hip+.81*axilla+.71*collar)
  if(weight[i]>.0001)act.push(i)
}
for(let i=0;i<index.length;i+=3){
  const a=weld[index[i]],b=weld[index[i+1]],c=weld[index[i+2]]
  neighbours[a].add(b).add(c)
  neighbours[b].add(c).add(a)
  neighbours[c].add(a).add(b)
}
const target=raw.map(p=>p.clone()),next=raw.map(p=>p.clone())
const v=new Vector3(),u=new Vector3(),normal=new Vector3()
function relax(steps:number,vertices:number[],blend:Float32Array){
  for(let pass=0;pass<steps;pass++){
    for(const i of vertices){
      v.set(0,0,0)
      const list=neighbours[i]
      if(!list.size)continue
      for(const j of list)v.add(target[j])
      next[i].lerpVectors(target[i],v.multiplyScalar(1/list.size),blend[i])
    }
    for(const i of vertices)target[i].copy(next[i])
  }
}
relax(8,act,weight)

// At this much abduction, the belt's pinned weights pull the outside of
// the hip into the body. Carry a tapered elliptical section from the hip
// into the quadriceps, while retaining the shorter inner hip crease.
const leg=rig.legs.get(1)!
const world=(p:Vector3)=>p.clone().applyQuaternion(rig.orientation).add(rig.base)
const hip=world(leg.upper.position),knee=world(leg.lower.position),ankle=world(leg.end.position)
const along=knee.clone().sub(hip).normalize()
const rear=along.clone().cross(new Vector3(0,1,0)).normalize()
const above=rear.clone().cross(along)
const blend=new Float32Array(n),thigh:number[]=[]
for(let i=0;i<n;i++){
  if(weld[i]!==i||xyz[3*i]<.014||xyz[3*i]>.278||xyz[3*i+1]<.72||xyz[3*i+1]>1.12)continue
  v.subVectors(target[i],hip)
  const t=v.dot(along),h=v.dot(above),z=v.dot(rear)
  const w=.94*smooth(-.044,.020,t)*smooth(.207,.108,t)*smooth(-.038,.017,h)*smooth(-.107,-.045,z)
  const radius=.066+.008*smooth(.039,-.034,t)+.033*smooth(.036,.155,t)
  const height=radius*Math.sqrt(Math.max(0,1-((z+.026)/.084)**2))
  const lift=w*(height-h)
  const fill=smooth(-.038,.034,t)*smooth(.222,.077,t)*smooth(-.087,.016,h)*smooth(-.028,.034,z)
  target[i].addScaledVector(above,lift<0?.31*lift:lift).addScaledVector(rear,.0094*fill)
  blend[i]=Math.min(.92,smooth(-.076,.016,t)*smooth(.198,.127,t)*smooth(-.093,.033,h))
  weight[i]=Math.max(weight[i],blend[i],w,fill)
  if(blend[i]>.0001)thigh.push(i)
}
relax(6,thigh,blend)

// Redistribute the cloth around the bent kneecap in the plane spanned
// by the thigh and shin. This leaves the boot and toe plant untouched.
const toHip=along.clone().negate(),toAnkle=ankle.sub(knee).normalize()
const back=toHip.clone().add(toAnkle).normalize()
const high=toHip.clone().sub(toAnkle).normalize()
const outer=high.clone().cross(back)
const lobe=(x:number,y:number,z:number)=>Math.exp(-(x*x+y*y+z*z))
for(const i of act){
  const y=xyz[3*i+1]
  if(xyz[3*i]<.014||y<=.401||y>=.714)continue
  v.subVectors(target[i],knee)
  const t=v.dot(back),h=v.dot(high),z=v.dot(outer)
  const w=smooth(.401,.478,y)*smooth(.714,.628,y)
  const cap=.0095*lobe((t+.046)/.038,(h-.030)/.041,(z-.008)/.038)
  const tendon=.0018*lobe((t+.052)/.039,(h+.017)/.019,(z-.007)/.04)
  const condyle=.004*lobe((t-.006)/.034,(h-.018)/.024,(z-.045)/.035)
  const fold=.0055*lobe((t-.067)/.062,(h+.013)/.027,(z-.041)/.028)
  target[i].addScaledVector(back,w*(tendon-cap))
    .addScaledVector(high,w*.49*(cap-tendon)).addScaledVector(outer,w*(condyle+fold))
}

// Ease the largest offsets towards the packed displacement range before
// deriving normals, so quantization cannot create a ridge at the limit.
for(let i=0;i<n;i++){
  if(weld[i]!==i)continue
  const length=v.subVectors(target[i],raw[i]).length()
  const excess=length-(crouchRange-.006)
  if(excess>0)target[i].copy(raw[i]).add(v.setLength(crouchRange-.006*Math.exp(-excess/.006)))
}
const normals=Array.from({length:n},()=>new Vector3())
for(let i=0;i<index.length;i+=3){
  const a=weld[index[i]],b=weld[index[i+1]],c=weld[index[i+2]]
  normal.crossVectors(v.subVectors(target[b],target[a]),u.subVectors(target[c],target[a]))
  normals[a].add(normal);normals[b].add(normal);normals[c].add(normal)
}
const file=Buffer.alloc(16+n*9)
let start=16
const pack=(x:number)=>Math.min(127,Math.max(-127,Math.round(x*127)))
const inverse=new Quaternion()
for(let i=0;i<n;i++){
  const k=weld[i]
  if(weight[k]<.004||normals[k].lengthSq()<1e-20)continue
  inverse.copy(rotation[i]).invert()
  v.subVectors(target[k],raw[i]).applyQuaternion(inverse).clampLength(0,crouchRange)
  normal.copy(normals[k]).normalize().applyQuaternion(inverse)
  file.writeUInt16LE(i,start)
  for(let axis=0;axis<3;axis++){
    file.writeInt8(pack(v.getComponent(axis)/crouchRange),start+2+axis)
    file.writeInt8(pack(normal.getComponent(axis)),start+5+axis)
  }
  file.writeInt8(Math.max(1,pack(.74*smooth(.02,.47,weight[k]))),start+8)
  start+=9
}
file.writeUInt32LE(crouchFormat,0)
file.writeUInt32LE(restSignature(xyz),4)
file.writeUInt32LE(n,8)
file.writeUInt32LE((start-16)/9,12)
writeFileSync(new URL('../../src/hero/crouch.bin',import.meta.url),file.subarray(0,start))
console.log('Corrected %d of %d vertices, %d bytes',(start-16)/9,n,start)
