import * as T from 'three'

export const MOTOR_MAGIC=0x31435748 // "HWC1" viewed as little-endian
export const DETAIL_MAGIC=0x31445748 // "HWD1"
export const FIRST_FITTED=15
export const MOTOR_ATTRIBUTES=[['position',3],['normal',3],['trim',4],['axle',2]] as const

/** Draw a closed, opaque vehicle and its physical interior before the
 * front-facing glass. Both passes share vertices, transform and lighting. */
export function separatePanes(geometry:T.BufferGeometry){
  const idx=geometry.index!,trim=geometry.getAttribute('trim')
  const source=idx.array,target=new Uint16Array(idx.count)
  let head=0,tail=idx.count
  for(let i=0;i<idx.count;i+=3){
    const tag=trim.getW(source[i])
    const glass=tag===2||tag===10||tag===11
    const off=glass?(tail-=3):head
    if(!glass)head+=3
    target[off]=source[i];target[off+1]=source[i+1];target[off+2]=source[i+2]
  }
  if(head<=0||head>=idx.count)throw Error('Car is missing its body or glass')
  geometry.setIndex(new T.BufferAttribute(target,1))
  geometry.clearGroups()
  geometry.addGroup(0,head,0)
  geometry.addGroup(head,idx.count-head,1)
  return geometry
}

/** The shared model pack stores the generator's exact IEEE floats. Keep
 * typed array views into the inflated buffer so the first nearby car only
 * needs an instance buffer and upload. Wheels must keep their exact pivots. */
function decode(bytes:ArrayBuffer,fitted:boolean){
  const view=new DataView(bytes)
  if(bytes.byteLength<4||view.getUint32(0,true)!==(fitted?DETAIL_MAGIC:MOTOR_MAGIC))
    throw Error('Unexpected car geometry header')
  const models=new Map<number,T.BufferGeometry>()
  let offset=4
  for(let kind=0;kind<3;kind++)for(let level=0;level<(fitted?1:2);level++){
    if(offset+(fitted?12:8)>bytes.byteLength)throw Error('Missing car geometry')
    const vertices=view.getUint32(offset,true),indices=view.getUint32(offset+4,true)
    const body=fitted?view.getUint32(offset+8,true):0
    offset+=fitted?12:8
    const end=offset+vertices*48+indices*2
    if(!vertices||vertices>65535||!indices||indices%3||end>bytes.byteLength)
      throw Error('Invalid car geometry dimensions')
    const geometry=new T.BufferGeometry()
    for(const [name,size] of MOTOR_ATTRIBUTES){
      const data=new Float32Array(bytes,offset,vertices*size)
      geometry.setAttribute(name,new T.BufferAttribute(data,size))
      offset+=data.byteLength
    }
    const triangles=new Uint16Array(bytes,offset,indices)
    for(let i=0;i<indices;i++)if(triangles[i]>=vertices)throw Error('Invalid car geometry index')
    geometry.setIndex(new T.BufferAttribute(triangles,1))
    if(fitted){
      if(!body||body%3||body>=indices)throw Error('Invalid automotive glazing range')
      geometry.addGroup(0,body,0)
      geometry.addGroup(body,indices-body,1)
    }
    offset=end+(indices%2)*2
    models.set(fitted?FIRST_FITTED+kind:kind*3+level,geometry)
  }
  if(offset!==bytes.byteLength)throw Error('Extra car geometry data')
  return models
}

export const decodeMotors=(bytes:ArrayBuffer)=>decode(bytes,false)
export const decodeMotorDetail=(bytes:ArrayBuffer)=>decode(bytes,true)

export async function preloadMotors(signal:AbortSignal,fitted=false){
  if(typeof document==='undefined'||typeof DecompressionStream==='undefined')return
  const response=await fetch(fitted?'/street/motor-detail.hwc':'/street/motors.hwc',{signal})
  if(!response.ok||!response.body)return
  const raw=await response.arrayBuffer()
  const data=new Uint8Array(raw)[0]===31?
    await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'),{signal})).arrayBuffer():raw
  if(!signal.aborted)return decode(data,fitted)
}
