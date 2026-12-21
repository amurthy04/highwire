import {readFileSync} from 'node:fs'
import {Bone, Skeleton, Vector3} from 'three'
import type {MotionState} from '../../src/motion/types'
import {Pose} from '../../src/hero/pose'

interface Accessor {
  type:'VEC2'|'VEC3'|'VEC4'|'SCALAR'|'MAT4'
  componentType:5121|5123|5126
  bufferView:number
  count:number
}
interface GLB {
  nodes:{name:string;children?:number[];translation:[number,number,number]}[]
  skins:{joints:number[]}[]
  accessors:Accessor[]
  meshes:{primitives:{attributes:Record<string,number>;indices:number}[]}[]
  bufferViews:{byteOffset:number;byteLength:number}[]
}

const data=readFileSync(new URL('../../public/hero/suit.glb',import.meta.url))
const jsonLength=data.readUInt32LE(12)
export const model:GLB=JSON.parse(data.toString('utf8',20,20+jsonLength))
export const primitive=model.meshes[0].primitives[0]

export function attribute(index:number){
  const accessor=model.accessors[index]
  const view=model.bufferViews[accessor.bufferView]
  const component={5121:Uint8Array,5123:Uint16Array,5126:Float32Array}[accessor.componentType]
  return new component(data.buffer,data.byteOffset+28+jsonLength+view.byteOffset,view.byteLength/component.BYTES_PER_ELEMENT)
}

export function suit(){
  const bones=new Map<number,Bone>()
  for(const i of model.skins[0].joints){
    const node=model.nodes[i]
    const bone=new Bone()
    bone.name=node.name
    bone.position.fromArray(node.translation)
    bones.set(i,bone)
  }
  for(const [i,bone] of bones)for(const k of model.nodes[i].children??[])bone.add(bones.get(k)!)
  const root=bones.get(model.skins[0].joints[0])!
  root.updateMatrixWorld(true)
  const skeleton=new Skeleton(Array.from(bones.values()))
  return {skeleton,rig:new Pose(skeleton),root}
}

export function motion(patch:Partial<MotionState>={}):MotionState {
  return {
    pos:new Vector3(),vel:new Vector3(0,0,-7),forward:new Vector3(0,0,-1),
    wallNormal:new Vector3(0,0,1),anchors:[],mode:'idle',age:2,phase:0,roll:0,
    trickAxis:'forward',grounded:true,impact:8,charge:0,boostCooldown:0,
    evadeCooldown:0,evadeAge:2,invulnerable:false,level:1,...patch
  }
}
