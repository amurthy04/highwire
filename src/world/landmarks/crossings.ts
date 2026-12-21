import { Group, MeshBasicMaterial, MeshStandardMaterial, type Vector3 } from 'three'
import { spanGrade, type Span } from '../../bridges'
import { lightCycle } from '../../environment'
import { bridgeMesh, bridgeWires, structure } from './bridgeSurface'
import { skyline, detailData, type PackedBridgeMesh, type BridgeAssembly } from './bridgeStructure'
import type { LandmarkModel } from './manhattan'

function range2(b:Span,p:Vector3) {
  const dx=p.x-b.x,dz=p.z-b.z
  const along=Math.max(0,Math.abs(dx*b.ux+dz*b.uz)-b.length*.5)
  const across=-dx*b.uz+dz*b.ux
  return along*along+across*across
}

function assemble(b:Span,model:BridgeAssembly){
  const span=b.main*.5
  const group=new Group()
  const mesh=(batch:PackedBridgeMesh,finish:'steel'|'masonry'|'asphalt',label:string)=>{
    const part=structure(batch,finish,b.width)
    part.name=b.name+' • '+label
    group.add(part)
    return part
  }
  if(model.wire.p.length)group.add(bridgeWires(model.wire))
  mesh(model.road,'asphalt','Road decks')
  mesh(model.steel,'steel','Structural metal')
  mesh(model.stone,'masonry','Abutments and towers')
  const fine=mesh(model.fine,'steel','Hangers and railings')
  fine.castShadow=false
  const lamps=bridgeMesh(model.amber,0,1,true)
  const navigation=bridgeMesh(model.signals,0,1,true)
  const glow=lamps.material as MeshBasicMaterial
  const warn=navigation.material as MeshBasicMaterial
  lamps.name=b.name+' • Road lighting'
  navigation.name=b.name+' • Navigation lights'
  group.add(lamps,navigation)
  const wind={value:0}
  if(model.flags.p.length){
    const flag=bridgeMesh(model.flags,.025,.84)
    const cloth=flag.material as MeshStandardMaterial
    cloth.onBeforeCompile=shader=>{
      shader.uniforms.uWind=wind
      shader.uniforms.uHoist={value:span}
      shader.vertexShader='uniform float uWind; uniform float uHoist;\n'+shader.vertexShader
        .replace('#include <beginnormal_vertex>',`
          #include <beginnormal_vertex>
          float u=position.x-sign(position.x)*uHoist;
          float phase=u*2.4+position.y*.72-uWind*3.6;
          float along=.073*sin(phase)+.1752*u*cos(phase);
          objectNormal=normalize(vec3(-along,-.052*u*cos(phase),1.));
        `)
        .replace('#include <begin_vertex>',`
          #include <begin_vertex>
          transformed.z+=.073*u*sin(phase)+.13*u*sin(.58*phase);
          transformed.y+=u*(-.068+.032*sin(.82*phase));
        `)
    }
    cloth.customProgramCacheKey=()=> 'bridge-wind-1'
    flag.name=b.name+' • Flags'
    group.add(flag)
  }
  return {group,update:(time:number,p?:Vector3)=>{
    wind.value=time
    const night=lightCycle.night.value
    glow.color.setScalar(.72+5.7*night)
    warn.color.setScalar(.96+3.1*night+.78*Math.max(0,Math.sin(time*2.65))**12)
    if(p){
      const d2=range2(b,p)
      fine.visible=d2<1780**2
      lamps.visible=d2<2300**2
      fine.receiveShadow=d2<500**2
    }
  }}
}


let worker:Worker|undefined
let generation=0
let unsupported=false
const requests=new Map<number,{
  resolve:(data:BridgeAssembly)=>void
  reject:(reason:Error)=>void
}>()

function loadDetail(span:Span):Promise<BridgeAssembly> {
  // Snapshot the two ground datums. A worker has no access to the main
  // world's terrain cache, and colliders and road meshes must match.
  const ends:[number,number]=[spanGrade(span,-span.length*.5),spanGrade(span,span.length*.5)]
  if(unsupported||typeof Worker==='undefined')return Promise.resolve(detailData(span,ends))
  return new Promise<BridgeAssembly>((resolve,reject)=>{
    if(!worker){
      worker=new Worker(new URL('./bridgeWorker.ts',import.meta.url),{type:'module'})
      worker.onmessage=({data}:{data:{id:number,data:BridgeAssembly,error?:string}})=>{
        const request=requests.get(data.id)
        if(!request)return
        requests.delete(data.id)
        if(data.error)request.reject(new Error(data.error))
        else request.resolve(data.data)
      }
      worker.onerror=event=>{
        unsupported=true
        worker?.terminate()
        worker=undefined
        const error=new Error(event.message||'Bridge geometry worker unavailable')
        for(const q of requests.values())q.reject(error)
        requests.clear()
      }
    }
    const id=++generation
    requests.set(id,{resolve,reject})
    worker.postMessage({id,span,ends})
  }).catch(error=>{
    console.warn('Building bridge geometry on the main thread',error)
    return detailData(span,ends)
  })
}

/** Synchronous assembly for offline inspection and environments without
 * active streaming. Both representations use identical collision geometry. */
export function crossing(b:Span):LandmarkModel {
  const {site}=skyline(b)
  const detail=assemble(b,detailData(b))
  site.root.add(detail.group)
  return {site,update:detail.update}
}

/** Show the skyline and register the full sloping collider network at once.
 * Queue railings, cable stays and individual truss members when the player
 * is close enough to resolve them. No collision changes at an LOD boundary. */
export function streamedCrossing(b:Span):LandmarkModel {
  const {site,surface}=skyline(b)
  const far=bridgeMesh(surface,.14,.69)
  far.name=b.name+' • Silhouette'
  far.castShadow=far.receiveShadow=false
  site.root.add(far)
  let live=true,pending=false
  let detail:ReturnType<typeof assemble>|undefined
  let near=false
  return {
    site,
    update(time,p){
      const d2=p?range2(b,p):Infinity
      near=d2<(near?2020:1840)**2
      if(d2<2210**2&&!pending&&!detail){
        pending=true
        loadDetail(b).then(data=>{
          if(!live)return
          detail=assemble(b,data)
          detail.group.visible=near
          far.visible=!near
          site.root.add(detail.group)
        }).catch(error=>console.warn('Bridge detail unavailable',error))
      }
      if(detail) {
        far.visible=!near
        detail.group.visible=near
        if(near)detail.update(time,p)
      }
    },
    dispose(){live=false}
  }
}
