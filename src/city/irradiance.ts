import * as T from 'three'
import scatterHashes from "./scatter.json"
import { SUN, lightCycle, type Quality } from '../environment'
import atlas from './atlas.json'

type Entry=typeof atlas[number]
const empty=new T.Data3DTexture(new Uint8Array(4),1,1,1)
empty.needsUpdate=true
export const probeUniforms={
  uTransport:{value:empty},
  uScatter:{value:empty},uScatterDay:lightCycle.night,uScatterRain:lightCycle.storm,
  uGrid:{value:new T.Vector4(0,0,0,0)},
  uLevels:{value:new T.Vector3(1.15,4.15,.21)},
  uGIWeight:{value:0}
}
function fieldHeader(bytes:ArrayBuffer,field:Entry,magic:string,values:number[],size:number){
  if(bytes.byteLength!==96+size||new TextDecoder().decode(new Uint8Array(bytes,0,8))!==magic)
    throw Error('Invalid light volume')
  const u=new Uint32Array(bytes,8,6),f=new Float32Array(bytes,32,9)
  if(values.some((v,i)=>u[i]!==v)||new DataView(bytes).getUint32(68,true)!==field.features)
    throw Error('Unexpected transport parameters')
  const expect=[field.x-1023.5,field.z-1023.5,2048,field.datum+1.15,4.15,.21,SUN.x,SUN.y,SUN.z]
  if(expect.some((v,i)=>!Number.isFinite(f[i])||Math.abs(v-f[i])>.001))throw Error('Mismatched probe coordinates')
  return f
}
export function readTransport(bytes:ArrayBuffer,field:Entry,n:number){
  const f=fieldHeader(bytes,field,'HWGIWEB1',[n,32,field.directions,field.rings,1,3],12*n*n*32)
  return {data:new Uint8Array(bytes,96),grid:new T.Vector4(f[0],f[1],1/f[2],f[2]/n),levels:new T.Vector3(f[3],f[4],f[5])}
}
export function readScatter(bytes:ArrayBuffer,field:Entry){
  fieldHeader(bytes,field,'HWPATH01',[256,24,1024,4,1,1],4*256*256*24)
  return new Uint8Array(bytes,96)
}
export function nearestField(x:number,z:number,previous=''){
  let best=1180,selected:Entry|undefined
  for(const f of atlas){
    // A 12 m margin stops chatter while swinging along a shared edge.
    // The field already fades to the local horizon within 94 m of the edge.
    const dx=Math.abs(x-f.x),dz=Math.abs(z-f.z)
    const d=Math.max(dx,dz)+.002*Math.min(dx,dz)-(f.id===previous?12:0)
    if(d<best){best=d;selected=f}
  }
  return selected
}
async function volume(file:string,expected:string,signal:AbortSignal){
  const response=await fetch('/city/'+file+'?v='+expected.slice(0,12),{signal})
  if(!response.ok)throw Error('Lighting unavailable for '+file)
  const buffer=await response.arrayBuffer()
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),v=>v.toString(16).padStart(2,'0')).join('')
  if(hash!==expected)throw Error('Lighting checksum mismatch for '+file)
  const stream=new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'),{signal})
  const bytes=await new Response(stream).arrayBuffer()
  signal.throwIfAborted()
  return bytes
}
async function paths(f:Entry,signal:AbortSignal){
  const bytes=await volume(f.id+'.scatter',scatterHashes[f.id as keyof typeof scatterHashes],signal)
  const t=new T.Data3DTexture(readScatter(bytes,f),256,256,24)
  t.name='Diffuse paths • '+f.id
  t.minFilter=t.magFilter=T.LinearFilter
  t.generateMipmaps=false;t.unpackAlignment=1;t.needsUpdate=true
  return t
}
async function loadField(f:Entry,full:boolean,signal:AbortSignal){
  const bytes=await volume(f.id+(full?'':'-lite')+'.gi',full?f.full:f.lite,signal)
  const n=full?512:128
  const d=readTransport(bytes,f,n)
  const texture=new T.Data3DTexture(d.data,n,n,96)
  texture.minFilter=texture.magFilter=T.LinearFilter
  texture.generateMipmaps=false
  texture.unpackAlignment=1
  texture.name='Sky and bounce • '+f.id
  texture.needsUpdate=true
  return {...d,texture}
}

type Volume=Awaited<ReturnType<typeof loadField>> & {field:Entry; scatter?:T.Data3DTexture}
function release(v?:Volume){
  v?.scatter?.dispose()
  v?.texture.dispose()
}

/** Three coefficient stacks and the diffuse path field travel as one unit.
 * Keep just one region on the GPU. A neighbour can finish decoding on the
 * CPU while a continuous crossing fades through the local horizon solution. */
export class ProbeStream{
  readonly uniforms=probeUniforms
  private next?:Entry
  private loading:Promise<void>=Promise.resolve()
  private controller?:AbortController
  private active?:Volume
  private incoming?:Volume
  private instant=false
  private disposed=false
  constructor(private quality:Quality){}
  get ready(){return this.loading}
  get region(){return this.active?.field.id}
  get state(){
    if(this.next && this.controller)return 'loading:'+this.next.id
    const v=this.active
    return v?v.field.id+':'+v.texture.image.width+(v.scatter?'+paths':''):'local'
  }
  focus(p:{x:number;z:number},instant=false){
    if(this.disposed)return Promise.resolve()
    const field=nearestField(p.x,p.z,instant?'':this.next?.id)
    if(this.next===field){
      if(instant){
        this.instant=true
        if(this.incoming){this.bind(this.incoming);this.incoming=undefined}
        else if(!field)this.bind(undefined)
        else if(this.active?.field===field)probeUniforms.uGIWeight.value=1
      }
      return this.loading
    }
    this.next=field
    this.instant=instant
    this.controller?.abort()
    this.controller=undefined
    release(this.incoming)
    this.incoming=undefined
    this.loading=Promise.resolve()
    if(instant && this.active?.field!==field)this.bind(undefined)
    if(!field)return this.loading
    if(this.active?.field===field){
      if(instant)probeUniforms.uGIWeight.value=1
      return this.loading
    }
    const {signal}=this.controller=new AbortController()
    return this.loading=this.load(field,signal).finally(()=>{
      if(!signal.aborted)this.controller=undefined
    })
  }
  private async load(field:Entry,signal:AbortSignal){
    const indirect=this.quality!=='low'?paths(field,signal).catch(e=>{
      if(!signal.aborted)console.warn('Indirect light unavailable',e)
      return undefined
    }):Promise.resolve(undefined)
    const full=this.quality==='high'
    try {
      const primary=await loadField(field,full,signal).catch(e=>{
        if(signal.aborted||!full)throw e
        console.warn('Trying compact illumination',e)
        return loadField(field,false,signal)
      })
      const next={...primary,field,scatter:await indirect}
      if(signal.aborted){release(next);return}
      if(this.instant||!this.active)this.bind(next)
      else this.incoming=next
    } catch(e) {
      const scatter=await indirect
      scatter?.dispose()
      if(signal.aborted)return
      this.bind(undefined)
      console.warn('Using local horizon lighting',e)
    }
  }
  update(dt:number,p:{x:number;z:number}){
    void this.focus(p)
    if(!this.active)return
    const weight=probeUniforms.uGIWeight
    if(this.active.field!==this.next){
      weight.value=Math.max(0,weight.value-Math.min(.4,Math.max(0,dt)*3.8))
      if(!weight.value){
        this.bind(this.incoming)
        this.incoming=undefined
      }
    }else weight.value=Math.min(1,weight.value+Math.max(0,dt)*1.8)
  }
  private bind(v?:Volume){
    const u=probeUniforms
    if(this.active?.texture===u.uTransport.value){
      u.uScatter.value=u.uTransport.value=empty
      u.uGIWeight.value=0
    }
    release(this.active)
    this.active=v
    if(!v)return
    u.uScatter.value=v.scatter??empty
    u.uTransport.value=v.texture
    u.uGrid.value.copy(v.grid)
    u.uLevels.value.copy(v.levels)
    u.uGIWeight.value=this.instant?1:0
  }
  dispose(){
    this.disposed=true
    this.controller?.abort()
    this.controller=undefined
    release(this.incoming)
    this.incoming=undefined
    this.bind(undefined)
  }
}

export const transportGLSL=/* glsl */`
uniform highp sampler3D uTransport;
uniform vec4 uGrid;
uniform vec3 uLevels;
uniform float uGIWeight;
uniform highp sampler3D uScatter;
uniform float uScatterDay,uScatterRain;
// Average incident radiance from paths with at least one diffuse interaction.
// This separate field excludes both unscattered sky and first-hit sunlight.
vec3 indirectAt(vec3 p,vec3 normal){
  if(uGIWeight<.001||uScatterDay>=.999)return vec3(0.);
  vec2 uv=(p.xz+normal.xz*2.8-uGrid.xy)*uGrid.z;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(edge>.5)return vec3(0.);
  float h=max(0.,p.y+.85-uLevels.x);
  float layer=2.*h/(uLevels.y+sqrt(uLevels.y*uLevels.y+4.*uLevels.z*h));
  if(layer>23.)return vec3(0.);
  vec4 v=textureLod(uScatter,vec3(uv,(layer+.5)/24.),0.);
  vec3 enc=v.rgb/max(.16,v.a);
  float visibility=uGIWeight*smoothstep(.15,.68,v.a)*(1.-smoothstep(.452,.5,edge))*(1.-smoothstep(20.,23.,layer));
  return .26*enc*enc*visibility*(1.-uScatterDay)*(1.-.40*uScatterRain)*(1.-.38*max(0.,normal.y));
}

// Returns irradiance from the sunlit environment, the fraction of
// unoccluded sky and the confidence. Direct light remains fully dynamic.
void transportAt(vec3 point,vec3 normal,out vec3 bounce,out float sky,out float confidence){
  bounce=vec3(0.);sky=1.;confidence=0.;
  if(uGIWeight<=.0001)return;
  vec3 origin=point+normal*min(1.8,.34*uGrid.w);
  vec2 uv=(origin.xz-uGrid.xy)*uGrid.z;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(edge>=.5)return;
  float h=max(.0,origin.y+.62-uLevels.x);
  float layer=2.*h/(uLevels.y+sqrt(uLevels.y*uLevels.y+4.*uLevels.z*h));
  if(layer>=31.)return;
  // Linear interpolation on premultiplied coefficients excludes solid probes.
  // Never interpolate across a stack boundary.
  vec3 uvw=vec3(uv,(clamp(layer,0.,31.)+.5)/96.);
  vec4 a=textureLod(uTransport,uvw,0.);
  if(a.a<.105)return;
  confidence=uGIWeight*smoothstep(.105,.68,a.a)*(1.-smoothstep(.454,.5,edge))*(1.-smoothstep(28.,31.,layer));
  vec4 b=textureLod(uTransport,uvw+vec3(0.,0.,32./96.),0.)/a.a;
  vec4 c=textureLod(uTransport,uvw+vec3(0.,0.,64./96.),0.)/a.a;
  a.rgb/=a.a;
  vec2 q=normal.xz;
  vec2 q2=vec2(q.x*q.x-q.y*q.y,2.*q.x*q.y);
  // Fourier weights of max(0,cos(theta)). bake.cu packs pi/2 and 4/3
  // times the first and second moments, respectively.
  float side=a.r+dot(a.gb-vec2(128./255.),q)+.50*dot(b.rg-vec2(128./255.),q2);
  sky=clamp(mix(side,b.b,max(.0,normal.y)),.0,1.);
  vec2 first=2.*(vec2(b.a,c.a)-vec2(128./255.));
  bounce=.4*c.rgb*c.rgb*clamp(1.+1.35*dot(first,q),.08,2.35);
}
`
