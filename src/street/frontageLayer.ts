import * as T from 'three'
import type { Paving } from './paving'
import type { Quality } from '../environment'
import { DETAIL_SIZE, type GeoTile } from '../geo/types'
import { apronMesh, frontageVersion, refreshFrontage } from './frontage'
import { clamp } from './math'

// Keep the road material's weather, district shadow, light probes, reflections
// and wet-film output. Only the stone finish and paving layout change.
const FINISH=/* glsl */`
// Embedded street railway. A recessed elastomer flange, polished head,
// jointed crossing slabs and a scuffed caution stripe replace open sleepers.
vec3 embeddedRail(vec2 p,float across,float along,float halfWidth,float aa,float av,vec3 grit){
  float shift=vPaint.z*(1.-vPaint.z)*vPaint.w;
  float rail=abs(across-shift)-.725;
  float rim=halfWidth-abs(across-.34*shift);
  vec3 precast=texture2D(paving,p/4.35).rgb;
  float wet=texture2D(asphalt,p/14.).r;
  vec3 c=mix(precast*.88,grit,.29)*(.78+.46*wet);
  c*=1.-.32*repeatBand(along,2.42,.014,av)-.32*band(rim-.025,.025,aa);
  c*=1.-.11*band(rail,.38,aa);
  float stripe=band(rim-.182,.043,aa)*clamp((grit.r-.08)*1.66,0.,1.);
  c=mix(c,vec3(.783,.565,.216),stripe);
  if(vRoute.w>.5){
    // Ribbed pavers mark pedestrian crossings. Fade the individual domes
    // once a row becomes smaller than a pixel.
    vec2 stud=(fract(vec2(rim,along)/.061)-.5)*.061;
    float radius=length(stud),foot=max(aa,av);
    float relief=band(radius,.011,foot)*(1.-smoothstep(.002,.017,foot));
    vec3 top=vec3(.548,.429,.271)+(grit-.47)*.29;
    top*=1.+relief*clamp((stud.y-stud.x)*42.,-.57,.46)-.34*repeatBand(along,.61,.009,av);
    c=mix(c,top,band(rim-.302,.155,aa));
  }
  vec3 rubber=vec3(.118,.119,.12)+(grit-.47)*.18;
  rubber*=1.-.4*repeatBand(along,.87,.009,av);
  c=mix(c,rubber,band(rail+.021,.142,aa));
  c*=1.-.66*band(rail+.067,.028,aa);
  vec3 iron=vec3(.579,.535,.51)+(grit-.45)*.22;
  iron*=.73+.56*band(rail,.019,aa);
  return mix(c,iron,band(rail,.035,aa));
}
vec3 entrySurface(vec2 p){
  float depth=vPaint.x, along=vPaint.y, door=vPaint.z;
  float seed=vRoute.y, shop=vRoute.z;
  float aa=max(.001,fwidth(depth)*.58),av=max(.001,fwidth(along)*.58);
  float footprint=max(aa,av);
  vec2 q=vec2(depth,along);
  vec3 grit=texture2D(aggregate,p/4.35).rgb;
  if(seed<0.)return embeddedRail(p,depth,along,shop,aa,av,grit);
  vec3 stone=texture2D(paving,q/4.35).rgb;
  float stains=texture2D(asphalt,p/22.).r;
  float grain=texture2D(aggregate,p/1.31).r-.48;
  // Natural variation across slabs, long expansion cuts, dressed coping.
  vec2 slab=mix(vec2(1.6),vec2(.8,1.6),shop);
  vec2 uv=(q+vec2(.22,0.))/slab;
  float id=blockTint(floor(uv)+seed*31.);
  float seams=max(repeatBand(depth+.22,slab.x,.011,aa),repeatBand(along,slab.y,.013,av));
  float bevel=max(repeatBand(depth+.237,slab.x,.006,aa),repeatBand(along+.016,slab.y,.006,av));
  float tar=repeatBand(along,8.,.019,av);
  vec3 c=stone*(.821+.35*stains+.092*(id-.5))+(grit-.475)*.19+grain*.084;
  c*=mix(vec3(1.),vec3(1.06,1.015,.946),seed*shop);
  c*=1.-seams*.326-tar*.23+bevel*.105;
  float course=band(depth-.252,.213,aa);
  vec3 granite=grit*vec3(.73,.76,.79)+(stone-.46)*.38;
  granite*=1.-repeatBand(along,.80,.012,av)*.52;
  if(shop>.5&&vPaint.w>9.8&&vRoute.w>27.){
    // A continuous contrasting course anchors the bench line and leaves a
    // clear through path across the door. Return the coping at each end.
    float row=min(7.7,vPaint.w*.52);
    float bay=min(along,vRoute.w-along);
    float off=abs(depth-row);
    float atEnd=band(bay-1.6,.127,av)*smoothstep(.21,.66,depth)*step(depth,row);
    float sides=band(off-.706,.102,aa)*step(1.48,bay);
    float entrance=smoothstep(2.11,2.38,abs(along-door));
    vec3 trimStone=granite*(1.-.26*repeatBand(depth,.8,.012,aa));
    c=mix(c,trimStone,max(atEnd,sides)*entrance);
    float seatPaving=band(off,.612,aa)*step(1.6,bay);
    c=mix(c,mix(grit*vec3(.837,.790,.73),c,.58),seatPaving*entrance);
    c*=1.-.3*band(abs(along-door)-1.8,.027,av)*step(depth,row);
  }
  c=mix(c,granite,course);
  c*=1.-band(depth-.464,.012,aa)*.56+band(depth-.485,.009,aa)*.23;
  // Recessed heel-safe linear drain outside the display windows. End caps,
  // brass thresholds and the ribbed mat follow the real lobby panel.
  float clear=1.-smoothstep(.012,.095,footprint);
  float channel=band(depth-.546,.059,aa)*shop;
  float grate=repeatBand(along,.042,.009,av)*band(depth-.546,.042,aa);
  vec3 iron=vec3(.145,.155,.153)+(grit-.48)*.31;
  iron+=.128*grate+.18*band(abs(depth-.546)-.051,.006,aa);
  c=mix(c,iron,channel*clear);
  float width=mix(.97,1.31,shop);
  float entry=band(along-door,width,av)*band(depth-.598,.602,aa);
  float trim=max(band(abs(along-door)-width+.025,.023,av),band(depth-1.169,.024,aa));
  float rib=repeatBand(depth,.029,.006,aa);
  vec3 mat=vec3(.129,.125,.119)+(grit-.45)*.25+(rib-.30)*.083;
  mat=mix(mat,vec3(.50,.419,.31)+(grit-.49)*.65,max(trim,band(depth,.117,aa)));
  c=mix(c,mat,entry);
  float beyondEnd=max(0.,max(-along,along-vRoute.w));
  c*=.56+.44*smoothstep(.02,1.01,length(vec2(depth,beyondEnd)));
  c*=1.-.21*band(depth,.106,aa);
  return max(vec3(.025),c);
}
`

export function approachMaterial(source:T.MeshLambertMaterial) {
  const mat=source.clone()
  mat.name='Granite frontages and inset entry grilles'
  mat.customProgramCacheKey=()=>source.customProgramCacheKey()+'-apron-v4'
  mat.onBeforeCompile=(shader,renderer)=>{
    source.onBeforeCompile(shader,renderer)
    shader.fragmentShader=shader.fragmentShader.replace('void main() {',FINISH+'\nvoid main() {')
      .replace('streetSurface(vStreetWorld.xz)','entrySurface(vStreetWorld.xz)')
  }
  return mat
}

const SPAN=128
const key=(x:number,z:number)=>x*1048576+z
type Cached={x:number;z:number;dirty?:boolean;mesh?:T.Mesh<T.BufferGeometry,T.MeshLambertMaterial>}
const distance=(x:number,z:number,px:number,pz:number)=>
  (clamp(px,x,x+SPAN)-px)**2+(clamp(pz,z,z+SPAN)-pz)**2

/** Reconcile independently streamed buildings and road fragments, especially
 * at a tile seam. Small world-grid patches let the nearest doorway update
 * immediately while the rest of a block builds over subsequent frames. */
export class FrontageLayer {
  private readonly tiles=new Map<number,GeoTile>()
  private readonly patches=new Map<number,Cached>()
  private readonly material:T.MeshLambertMaterial
  private readonly radius:number
  private lastX=Infinity
  private lastZ=Infinity
  private unsettled=true
  private version=0
  private nearby=(tx:number,tz:number)=>this.tiles.get(key(tx,tz))
  constructor(private scene:T.Scene,source:T.MeshLambertMaterial,quality:Quality,private paving?:Paving) {
    this.material=approachMaterial(source)
    this.radius=quality==='high'?172:quality==='medium'?124:88
  }
  change(tile:GeoTile,add:boolean) {
    if(tile.lod!=='detail')return
    const k=key(tile.tx,tile.tz)
    const active=this.tiles.get(k)
    if(add?active===tile:active!==tile)return
    if(add)this.tiles.set(k,tile)
    else this.tiles.delete(k)
    const x=tile.tx*tile.size,z=tile.tz*tile.size
    for(const [id,p] of this.patches){
      if(p.x+SPAN<x-128||p.z+SPAN<z-128||p.x>x+tile.size+128||p.z>z+tile.size+128)continue
      // Keep displaying the old mesh while a newly loaded neighbor waits
      // its turn. On unload, release the corresponding GPU buffers at once.
      if(add)p.dirty=true
      else this.drop(id,p)
    }
    this.unsettled=true
  }
  private drop(id:number,p:Cached) {
    p.mesh?.removeFromParent()
    p.mesh?.geometry.dispose()
    this.patches.delete(id)
  }
  update({x:px,z:pz}:T.Vector3) {
    if(!this.unsettled&&this.version===frontageVersion&&Math.abs(px-this.lastX)+Math.abs(pz-this.lastZ)<8)return
    this.version=frontageVersion
    this.lastX=px;this.lastZ=pz
    const r=this.radius
    for(let i=Math.floor((px-r)/DETAIL_SIZE);i<=Math.floor((px+r)/DETAIL_SIZE);i++)
      for(let j=Math.floor((pz-r)/DETAIL_SIZE);j<=Math.floor((pz+r)/DETAIL_SIZE);j++){
        const tile=this.nearby(i,j)
        if(tile)refreshFrontage(tile,this.nearby)
      }
    for(const [id,p] of this.patches)if(distance(p.x,p.z,px,pz)>(r+(p.dirty?0:56))**2)this.drop(id,p)
    const queue:{x:number;z:number;id:number;d:number}[]=[]
    for(let i=Math.floor((px-r)/SPAN);i<=Math.floor((px+r)/SPAN);i++)
      for(let j=Math.floor((pz-r)/SPAN);j<=Math.floor((pz+r)/SPAN);j++){
        const id=key(i,j)
        const current=this.patches.get(id)
        if(current&&!current.dirty)continue
        const x=i*SPAN,z=j*SPAN,d=distance(x,z,px,pz)
        if(d<=r*r&&this.tiles.has(key(Math.floor(x/DETAIL_SIZE),Math.floor(z/DETAIL_SIZE))))queue.push({id,x,z,d})
      }
    queue.sort((a,b)=>a.d-b.d)
    this.unsettled=false
    let made=0
    for(const {id,x,z,d} of queue) {
      if(made>=2&&d>32**2){this.unsettled=true;break}
      const nearby:GeoTile[]=[]
      for(let i=Math.floor((x-128)/DETAIL_SIZE);i<=Math.floor((x+SPAN+128)/DETAIL_SIZE);i++)
        for(let j=Math.floor((z-128)/DETAIL_SIZE);j<=Math.floor((z+SPAN+128)/DETAIL_SIZE);j++){
          const tile=this.tiles.get(key(i,j))
          if(tile)nearby.push(tile)
        }
      made++
      const raw=apronMesh(nearby,x,z,SPAN)
      const prev=this.patches.get(id)
      if(prev)this.drop(id,prev)
      const item:Cached={x,z}
      this.patches.set(id,item)
      if(!raw.length)continue
      const geometry=new T.BufferGeometry()
      const a=new T.InterleavedBuffer(raw,14)
      geometry.setAttribute('position',new T.InterleavedBufferAttribute(a,3,0))
      geometry.setAttribute('normal',new T.InterleavedBufferAttribute(a,3,3))
      geometry.setAttribute('route',new T.InterleavedBufferAttribute(a,4,6))
      geometry.setAttribute('paint',new T.InterleavedBufferAttribute(a,4,10))
      geometry.computeBoundingSphere()
      this.paving?.add(geometry,raw)
      const mesh=item.mesh=new T.Mesh(geometry,this.material)
      mesh.name='Paved entrances and forecourts'
      mesh.renderOrder=-17
      mesh.receiveShadow=true
      this.scene.add(mesh)
    }
  }
  dispose() {
    for(const [id,p] of this.patches)this.drop(id,p)
    this.tiles.clear()
    this.material.dispose()
  }
}
