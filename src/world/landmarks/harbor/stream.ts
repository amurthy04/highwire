import * as T from 'three'
import { Foundry } from './surface'
import { flag } from './flag'
import type { Finish } from './surface'
import type { Site } from '../batch'
import type { Harbor } from './plan'

export type Layout=[kind:Finish,vertices:number,indices:number,x:number,y:number,z:number,step:number]
type Tier='near'|'mid'

export function decodeHarbor(data:ArrayBuffer,tier:Tier,foundry:Foundry) {
  const root=new T.Group()
  root.name=tier
  const bytes=new DataView(data)
  const n=bytes.getUint32(0,true)
  const rows=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n))) as Layout[]
  let p=4+4*Math.ceil(n/4)
  for(const [kind,count,len,x,y,z,step] of rows) {
    const xyz=new Int16Array(data,p,count*3)
    const world=new Float32Array(count*3)
    for(let i=0;i<count*3;i+=3){
      world[i]=x+xyz[i]*step
      world[i+1]=y+xyz[i+1]*step
      world[i+2]=z+xyz[i+2]*step
    }
    p+=xyz.byteLength
    const normal=new Int8Array(data,p,count*3)
    p+=normal.byteLength
    const tint=new Uint8Array(data,p,count*3)
    p+=tint.byteLength
    const index=count>65535?new Uint32Array(data,p,len):new Uint16Array(data,p,len)
    p+=4*Math.ceil(index.byteLength/4)
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.BufferAttribute(world,3))
    g.setAttribute('normal',new T.BufferAttribute(normal,3,true))
    g.setAttribute('color',new T.BufferAttribute(tint,3,true))
    g.setIndex(new T.BufferAttribute(index,1))
    g.computeBoundingSphere()
    const mesh=new T.Mesh(g,foundry.get(kind,tier==='near'))
    mesh.name=kind
    mesh.castShadow=tier==='near'&&kind!=='light'&&kind!=='glass'
    mesh.receiveShadow=tier==='near'&&kind!=='light'
    mesh.userData.shared=true
    root.add(mesh)
  }
  if(p!==data.byteLength)throw new Error('Monument geometry size mismatch')
  return root
}

export function streamHarbor(site:Site,name:Harbor,base:T.Object3D) {
  const library=new Foundry()
  const animateFlag=flag(site,name)
  const pending=new Map<Tier,Promise<void>>()
  const failed=new Map<Tier,number>()
  const slots:Partial<Record<Tier,T.Group>>={}
  const abort=new AbortController()
  let distance=Infinity
  function choose() {
    const high=slots.near, mid=slots.mid
    const chosen=distance<655&&high?high:distance<2210&&(mid||high)?mid||high:base
    base.visible=chosen===base
    if(mid)mid.visible=chosen===mid
    if(high)high.visible=chosen===high
  }
  function warm(tier:Tier):Promise<void>{
    if(slots[tier]||abort.signal.aborted||Date.now()<(failed.get(tier)??0)||typeof document==='undefined')return Promise.resolve()
    const current=pending.get(tier)
    if(current)return current
    const job=Promise.resolve().then(()=>load(tier))
    pending.set(tier,job)
    return job
  }
  async function load(tier:Tier) {
    try {
      const url='/monuments/'+name+'-'+tier+'.coast'
      const resp=await fetch(url,{signal:abort.signal})
      if(!resp.ok||!resp.body)throw new Error(url)
      const raw=await new Response(resp.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      if(abort.signal.aborted)return
      const node=decodeHarbor(raw,tier,library)
      slots[tier]=node
      site.root.add(node)
      choose()
    }catch(e) {
      if(!abort.signal.aborted){
        if(!failed.has(tier))console.warn('Retaining harbor silhouette',e)
        failed.set(tier,Date.now()+15000)
      }
    }finally{
      pending.delete(tier)
    }
  }
  return {
    async prepare(distanceToSite:number){
      if(distanceToSite>=2210)return
      distance=distanceToSite
      await warm(distance<655?'near':'mid')
      choose()
    },
    update(_time:number,p?:T.Vector3){
      if(!p)return
      distance=Math.hypot(p.x-site.x,p.z-site.z)
      animateFlag(_time,distance)
      if(distance<920)void warm('near')
      if(distance<2450&&distance>=655&&!slots.near)void warm('mid')
      choose()
    },
    dispose(){abort.abort();library.dispose()},
  }
}
