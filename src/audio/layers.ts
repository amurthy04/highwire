import { isContact, texture, textureNames } from './textures'
import type { Texture } from './textures'

interface Clip {data:AudioBuffer;start:number;duration:number}
type Layer={name:Texture}&ReturnType<typeof texture>

/** Keep generator work off the gameplay thread. OfflineAudioContext renders
 * are deterministic and can run faster than the worker, so bake on demand
 * there. A worker failure only removes the asynchronous preload. */
export class Layers {
  private readonly bank=new Map<Texture,Clip>()
  private worker?:Worker
  constructor(private readonly ctx:BaseAudioContext) {
    const offline=typeof OfflineAudioContext!=='undefined'&&ctx instanceof OfflineAudioContext
    if(offline||typeof Worker==='undefined'||!import.meta.url)return
    try {
      const worker=this.worker=new Worker(new URL('./textureWorker.ts',import.meta.url),
        {type:'module',name:'sound layers'})
      worker.onmessage=(e:MessageEvent<Layer>)=>{
        if(!this.bank.has(e.data.name))this.store(e.data)
        if(this.bank.size===textureNames.length)this.stop()
      }
      worker.onerror=(e)=>{e.preventDefault();this.stop()}
      worker.onmessageerror=()=>this.stop()
    }catch{this.stop()}
  }
  get(name:Texture) {
    const clip=this.bank.get(name)
    // A short contact can coincide with the gesture that started the
    // worker. Bake just that transient if it has not arrived yet.
    if(clip||this.worker&&!isContact(name))return clip
    return this.store({name,...texture(name)})
  }
  private store({name,data,hz}:Layer) {
    const buffer=this.ctx.createBuffer(1,data.length,hz)
    buffer.getChannelData(0).set(data)
    const clip={data:buffer,start:0,duration:data.length/hz}
    this.bank.set(name,clip)
    return clip
  }
  private stop() {
    if(!this.worker)return
    this.worker.onmessage=null
    this.worker.terminate()
    this.worker=undefined
  }
  dispose(){this.stop();this.bank.clear()}
}
