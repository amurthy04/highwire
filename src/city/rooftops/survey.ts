import {DataArrayTexture,LinearFilter,LinearMipMapLinearFilter,SRGBColorSpace} from 'three'
import type {Quality} from '../../environment'
import photos from './photos.json'

// North is -Z. Source rasters have north at row 0, hence no vertical flip.
// A page spans 256 m plus a 32/1024 gutter at each side. The 4×4 ring uses
// the same integer floor and signed modulo in TypeScript and GLSL.
const available=new Set<string>(photos)
const key=(x:number,z:number)=>x+'_'+z
const slot=(x:number,z:number)=>(x&3)+4*(z&3)
type Location={x:number;z:number}
type Page=Location&{
  controller:AbortController
  done:Promise<void>
  instant:boolean
  loaded:boolean
  fade:number
}
export type DecodeRoof=(url:string,width:number,signal:AbortSignal)=>Promise<Uint8ClampedArray>

/** Read one local WebP page. A browser without an image decoder or 2D
 * canvas keeps the ordinary roof material. No external map requests. */
async function decode(url:string,width:number,signal:AbortSignal) {
  const response=await fetch(url,{signal})
  if(response.status!==200)throw new Error('Roof image unavailable')
  const blob=await response.blob()
  const header=new DataView(await blob.slice(0,12).arrayBuffer())
  if(header.byteLength!==12||header.getUint32(0)!==0x52494646||
      header.getUint32(8)!==0x57454250||header.getUint32(4,true)+8!==blob.size)
    throw new Error('Incomplete WebP roof page')
  const bitmap=await createImageBitmap(blob)
  try{
    if(bitmap.width!==bitmap.height||bitmap.width!==1024&&bitmap.width!==512)
      throw new Error('Invalid roof image size')
    signal.throwIfAborted()
    const canvas=typeof OffscreenCanvas==='undefined'?document.createElement('canvas'):new OffscreenCanvas(width,width)
    canvas.width=canvas.height=width
    const ctx=canvas.getContext('2d',{willReadFrequently:true}) as CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D|null
    if(!ctx)throw new Error('2D canvas unavailable')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(bitmap,0,0,width,width)
    return ctx.getImageData(0,0,width,width).data
  }finally{bitmap.close()}
}

/** The shadowed high-quality path has room for one texture unit. Update
 * only incoming layers, keep shared neighbours alive and release the array
 * on long-distance travel. Empty or stale slots have zero blend weight. */
export class RoofSurvey{
  private readonly index=new Float32Array(16*4)
  private readonly empty=new DataArrayTexture(new Uint8Array(4),1,1,1)
  readonly uniforms={
    uRoofPages:{value:this.empty},uRoofIndex:{value:this.index}
  }
  private readonly width:number
  private data?:Uint8Array<ArrayBuffer>
  private pages:Array<Page|undefined>=Array(16)
  private cx=Infinity
  private cz=Infinity
  private disposed=false
  private loading:Promise<void>=Promise.resolve()
  constructor(quality:Quality,private readonly read:DecodeRoof=decode){
    this.width=quality==='high'?1024:quality==='medium'?512:0
    this.empty.needsUpdate=true
  }
  get ready(){return this.loading}

  private upload(layer:number,pixels:Uint8ClampedArray) {
    const n=this.width
    if(pixels.length!==4*n*n)throw new Error('Incomplete roof image')
    if(!this.data){
      this.data=new Uint8Array(16*4*n*n)
      const texture=new DataArrayTexture(this.data,n,n,16)
      texture.name='NYC OTI 2024 • roof reflectance'
      texture.colorSpace=SRGBColorSpace
      texture.magFilter=LinearFilter
      texture.minFilter=LinearMipMapLinearFilter
      texture.generateMipmaps=true
      texture.anisotropy=n===1024?4:2
      this.uniforms.uRoofPages.value=texture
    }
    this.data.set(pixels,layer*4*n*n)
    const texture=this.uniforms.uRoofPages.value
    texture.addLayerUpdate(layer)
    texture.needsUpdate=true
  }

  private release(){
    if(this.data)this.uniforms.uRoofPages.value.dispose()
    this.uniforms.uRoofPages.value=this.empty
    this.data=undefined
  }

  private sync(){
    const active=(x:number,z:number)=>{
      const p=this.pages[slot(x,z)]
      return p?.loaded&&p.x===x&&p.z===z?p.fade:0
    }
    // Four neighbour fades pack exactly into a float at 6 bits
    // per side. Limit the blend near a seam to the weaker of both pages.
    this.index.fill(0)
    for(const p of this.pages)if(p?.loaded){
      const {x,z}=p,i=4*slot(x,z)
      this.index[i]=x
      this.index[i+1]=z
      this.index[i+2]=p.fade
      this.index[i+3]=Math.round(63*active(x-1,z))+
        64*Math.round(63*active(x+1,z))+
        4096*Math.round(63*active(x,z-1))+
        262144*Math.round(63*active(x,z+1))
    }
  }

  private async load(page:Page,i:number){
    const {x,z,controller}=page
    try{
      const pixels=await this.read('/city/orthos/'+key(x,z)+'.webp',this.width,controller.signal)
      if(this.pages[i]!==page||this.disposed||controller.signal.aborted)return
      this.upload(i,pixels)
      page.loaded=true
      page.fade=page.instant?1:0
      this.sync()
    }catch{
      // Optional imagery must never prevent startup. A failed cell remains
      // on the atlas until the player travels away and returns.
      page.loaded=false
    }
  }

  focus(p:Location,instant=false){
    if(!this.width||this.disposed||!available.size)return this.loading
    const cx=Math.round(p.x/256),cz=Math.round(p.z/256)
    if(this.cx===cx&&this.cz===cz){
      if(instant){
        for(const page of this.pages)if(page){page.instant=true;page.fade=1}
        this.sync()
      }
      return this.loading
    }
    this.cx=cx;this.cz=cz
    const pending:Promise<void>[]=[]
    for(let z=cz-2;z<=cz+1;z++)for(let x=cx-2;x<=cx+1;x++){
      const i=slot(x,z),prior=this.pages[i]
      if(prior&&prior.x===x&&prior.z===z){
        if(instant){prior.instant=true;prior.fade=1}
        pending.push(prior.done)
        continue
      }
      prior?.controller.abort()
      this.pages[i]=undefined
      if(!available.has(key(x,z)))continue
      const page:Page={x,z,instant,controller:new AbortController(),loaded:false,done:Promise.resolve(),fade:0}
      this.pages[i]=page
      page.done=this.load(page,i)
      pending.push(page.done)
    }
    if(!pending.length)this.release()
    this.sync()
    this.loading=Promise.all(pending).then(()=>undefined)
    return this.loading
  }

  update(dt:number,p:Location){
    if(!this.width||this.disposed)return
    // The outer 360 m falloff hides retired pages. Keep a little hysteresis
    // so swinging back and forth over half-cell lines does not restart I/O.
    if(Math.abs(p.x-this.cx*256)>143||Math.abs(p.z-this.cz*256)>143)void this.focus(p)
    let dirty=false
    for(const page of this.pages)if(page?.loaded&&page.fade<1){
      page.fade=Math.min(1,page.fade+dt*1.77)
      dirty=true
    }
    if(dirty)this.sync()
  }

  dispose(){
    this.disposed=true
    for(const page of this.pages)page?.controller.abort()
    this.pages=[]
    this.index.fill(0)
    this.release()
    this.empty.dispose()
  }
}
