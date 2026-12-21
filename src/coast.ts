/**
 * Hydrographic cut lines match the same 64 m DEM faces as the ground.
 * Clipping just those faces below the OSM tide line leaves deck, road,
 * pier and building elevations independent of the estuary's water level.
 */
import catalog from './coast-index.json'

const tiles=new Set<string>(catalog)
const ROW=32,SPAN=2048,STEP=16

export class Coast {
  readonly wet=new Uint8Array(ROW*ROW*2)
  private dryBins=new Map<number,number[]>()
  constructor(readonly x:number,readonly z:number,
    cut:Uint16Array,readonly dry:Uint16Array,readonly walls:Uint16Array){
    for(const k of cut){
      if(k>=this.wet.length)throw Error('Invalid tidal face')
      this.wet[k]=1
    }
    // Keep the dry fragments in their parent grid cell. Near a dock
    // only a handful of triangles need testing, even in a busy harbor.
    for(let i=0;i<dry.length;i+=6){
      const dx=(dry[i]+dry[i+2]+dry[i+4])/(STEP*3)
      const dz=(dry[i+1]+dry[i+3]+dry[i+5])/(STEP*3)
      const id=Math.floor(dx/64)+ROW*Math.floor(dz/64)
      const list=this.dryBins.get(id)
      if(list)list.push(i)
      else this.dryBins.set(id,[i])
    }
  }

  sea(x:number,z:number){
    const u=(x-this.x)/64,v=(z-this.z)/64
    if(u<0||u>=ROW||v<0||v>=ROW)return false
    const i=Math.floor(u),j=Math.floor(v),cell=i+ROW*j
    if(!this.wet[cell*2+(u-i+v-j>1?1:0)])return false
    const dry=this.dryBins.get(cell)
    if(!dry)return true
    const px=(x-this.x)*STEP,pz=(z-this.z)*STEP,p=this.dry
    // Stored dry faces wind clockwise on XZ, facing up on Y.
    for(const k of dry){
      const ax=p[k],az=p[k+1],bx=p[k+2],bz=p[k+3],cx=p[k+4],cz=p[k+5]
      if((bx-ax)*(pz-az)>(bz-az)*(px-ax))continue
      if((cx-bx)*(pz-bz)>(cz-bz)*(px-bx))continue
      if((ax-cx)*(pz-cz)<=(az-cz)*(px-cx))return false
    }
    return true
  }
}

export async function loadCoast(tx:number,tz:number) {
  const name=tx+'_'+tz
  // Street workers sample dry grades only. Keep the shoreline on the scene thread.
  if(!tiles.has(name)||'importScripts' in globalThis)return
  const response=await fetch('/elevation/tides/'+name+'.tide')
  // Vite ignores changes under public/elevation. A server started before
  // the tide data was installed can reply with its SPA document instead.
  const html=response.headers.get('content-type')?.startsWith('text/html')
  if(html&&import.meta.env?.DEV){
    console.warn('Using uncut terrain for '+name+'. Restart Vite to discover the tidal shoreline assets.')
    return
  }
  if(!response.ok||!response.body||html)throw Error('Missing tidal shoreline for '+name)
  const payload=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const src=new Uint16Array(payload)
  if(!src.length)throw Error('Empty tidal shoreline for '+name)
  const blocks=new Map<number,Coast>()
  for(let i=0;i<src.length;){
    const id=src[i++],n=src[i++],m=src[i++],w=src[i++]
    const end=i+n+6*m+4*w
    if(id>=64||blocks.has(id)||!n||!(end<=src.length))throw Error('Malformed tidal shoreline')
    const x=(tx*8+id%8)*SPAN,z=(tz*8+Math.floor(id/8))*SPAN
    blocks.set(id,new Coast(x,z,src.subarray(i,i+n),src.subarray(i+n,i+n+6*m),src.subarray(i+n+6*m,end)))
    i=end
  }
  return blocks
}
