import * as T from 'three'
import {lightCycle,type Quality} from '../environment'
import {terrain} from '../terrain'
import {inPolygon,random,key2,TAU,segmentSq} from './math'
import type {RoadCell} from './network'
import type {StreetGraph} from './paths'
import {groundLight} from './light'
import {bryantLawn,parkGrowth} from './park'

/**
 * Near-field planting, independent of streamed trees. Four metre chunks
 * make the area of new work proportional to travel, not to visible area.
 * Absolute X/Z are used to seed placement. Only relative roots go to the
 * GPU so the stalks are stable hundreds of kilometres from the origin.
 */
export const BLOCK=4
type Root=[x:number,y:number,z:number,scale:number,angle:number,variant:number]
export type Cover=0|1|2|3
export function coverAt(cell:RoadCell,x:number,z:number):Cover {
  let cover:Cover=0
  for(const a of cell.tile.areas){
    if(!inPolygon(x,z,a.points,a.holes))continue
    if(a.kind==='water'||a.kind==='parking'||a.kind==='industrial'||a.kind==='sand')return 0
    if(a.kind==='park')cover=cover||1
    if(a.kind==='field')cover=2
    if(a.kind==='woods')cover=3
  }
  if(!cover||cell.barriers.blocked(x,z))return 0
  // Mapped park polygons sometimes encompass a paved fountain or terrace.
  if(Math.abs(x+992)<33&&(x+991.846)**2+(z-1953.042)**2<30**2)return 0
  if(Math.abs(x-2014)<75&&Math.abs(z+6648)<90){
    const u=(x-2014.275)*.8755+(z+6648.325)*.4833
    const v=-(x-2014.275)*.4833+(z+6648.325)*.8755
    if(Math.abs(u)<31&&v>13&&v<61)return 0
  }
  return cover
}

export function meadowPatch(cell:RoadCell,i:number,j:number,divs:number):Root[]{
  const x0=i*BLOCK,z0=j*BLOCK,step=BLOCK/divs
  const roots:Root[]=[]
  if(!cell.tile.areas.some(a=>a.kind==='park'||a.kind==='field'||a.kind==='woods'))return roots
  // The shared obstacle test covers lane and trail widths. Protect raised
  // pavements as well. These segments are prefiltered once per block.
  const edges:number[][]=[]
  for(const r of cell.routes){
    if(r.road.bridge||r.walk<=.49)continue
    const edge=r.curb+r.walk+.19
    for(let k=1;k<r.nodes.length;k++){
      const a=r.nodes[k-1],b=r.nodes[k]
      if(Math.max(a.x,b.x)<x0-edge||Math.min(a.x,b.x)>x0+BLOCK+edge||
      Math.max(a.z,b.z)<z0-edge||Math.min(a.z,b.z)>z0+BLOCK+edge)continue
      edges.push([a.x,a.z,b.x,b.z,edge*edge])
    }
  }
  for(let iz=0;iz<divs;iz++)for(let ix=0;ix<divs;ix++){
    const seed=key2(i*divs+ix,j*divs+iz)
    const x=x0+step*(ix+.04+.92*random(seed)),z=z0+step*(iz+.04+.92*random(seed+1))
    const cover=coverAt(cell,x,z)
    if(!cover)continue
    let overlap=false
    for(const e of edges)if(segmentSq(x,z,e[0],e[1],e[2],e[3])<e[4]){overlap=true;break}
    if(overlap)continue
    // Follow contour lines instead of alternating entire mapped parcels.
    const wave=.48+.25*Math.sin(.57*x-.35*z)+.23*Math.sin(1.73*z+.49*x)
    const bias=random(seed+2)
    if(cover===1&&bias<.31-.22*wave)continue
    if(cover===3&&bias<.29-.23*wave)continue
    const growth=cover===1?parkGrowth(x,z):.5
    const h=cover===1?(bryantLawn(x,z)?.034:.041+.034*growth):cover===2?.163:.134
    const variant=Math.max(0,Math.min(1,.64*random(seed+3)+wave*.36+.22*(.5-growth)))
    roots.push([x,terrain(x,z)-.004,z,h*(.56+.57*wave+.59*bias),TAU*random(seed+4),variant])
  }
  return roots
}

function fan(){
  const g=new T.InstancedBufferGeometry()
  const positions:number[]=[],normals:number[]=[],colors:number[]=[]
  // Tapered leaf strips meet an offset middle joint. Never rotate to face
  // the camera. Blade direction, shading and bend live in the same frame.
  for(let i=0;i<9;i++){
    const theta=i*2.39996323
    const x=Math.cos(theta),z=Math.sin(theta)
    const spread=.135*Math.sqrt(random(i+34))
    const dx=x*spread,dz=z*spread
    const h=.64+.44*random(i+17)
    const w=.006+.005*random(i+23)
    const lean=.29+.4*random(i+8)
    const leaf=(t:number,s:number)=>{
      const bend=lean*t*t
      positions.push(dx-w*s*z+x*bend*.098,t*h,dz+w*s*x+z*bend*.098)
      normals.push(x*.32,.94,z*.32)
      const c=(.36+1.06*t)*(.78+.43*random(i+287))
      colors.push(.125*c,.204*c,.051*c)
    }
    leaf(0,-1);leaf(.55,-.72);leaf(0,1)
    leaf(0,1);leaf(.55,-.72);leaf(.55,.72)
    leaf(.55,-.72);leaf(1,0);leaf(.55,.72)
  }
  for(const [name,values] of [['position',positions],['normal',normals],['color',colors]] as const)
    g.setAttribute(name,new T.Float32BufferAttribute(values,3))
  return g
}

export class Understory {
  private cache=new Map<number,{owner:RoadCell;roots:Root[]}>()
  private mesh:T.Mesh<T.InstancedBufferGeometry,T.MeshLambertMaterial>
  private root:T.InstancedBufferAttribute
  private tone:T.InstancedBufferAttribute
  private player={value:new T.Vector3()}
  private x=Infinity
  private z=Infinity
  private count=-1
  private range:number
  private divs:number
  constructor(scene:T.Scene,private graph:StreetGraph,quality:Quality,clock:{value:number}){
    const high=quality==='high'
    this.range=high?4:3
    this.divs=high?11:8
    const capacity=((this.range*2+1)*this.divs)**2
    this.root=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage)
    this.tone=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage)
    const g=fan()
    g.setAttribute('root',this.root)
    g.setAttribute('variant',this.tone)
    g.instanceCount=0
    const m=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
    m.name='Understory'
    m.customProgramCacheKey=()=>'meadow-v1'
    m.onBeforeCompile=s=>{
      groundLight(s)
      Object.assign(s.uniforms,{uBreeze:clock,uDownpour:lightCycle.storm,uPlayer:this.player,uLimit:{value:this.range*BLOCK}})
      s.vertexShader=/* glsl */`
        attribute vec4 root;
        attribute vec3 variant;
        uniform vec3 uPlayer;
        uniform float uBreeze,uDownpour,uLimit;
      `+s.vertexShader
        .replace('#include <beginnormal_vertex>',/* glsl */`
          #include <beginnormal_vertex>
          mat2 basis=mat2(variant.x,variant.y,-variant.y,variant.x);
          // Average a fan's normals and stem contrast as individual
          // blades become narrower than a pixel in the main view.
          float narrow=smoothstep(3.2,8.,length((modelViewMatrix*vec4(root.xyz,1.)).xyz));
          objectNormal.xz=basis*objectNormal.xz*(1.-.55*narrow);
        `)
        .replace('#include <begin_vertex>',/* glsl */`
          #include <begin_vertex>
          vec3 diff=root.xyz-uPlayer;
          float fade=1.-smoothstep(uLimit*.56,uLimit,length(diff));
          float trample=1.-smoothstep(.17,.70,length(diff));
          vec2 rotate=basis*position.xz;
          float k=position.y;
          float a=dot(root.xz+modelMatrix[3].xz,vec2(.41,.74));
          float drift=sin(2.18*uBreeze+a)+.48*cos(3.21*uBreeze-.57*a+variant.z);
          vec2 wind=vec2(.82,-.41)*drift*(.12+.36*uDownpour);
          transformed=root.xyz+vec3(rotate.x,k*root.w*fade*(1.-trample*.7),rotate.y);
          transformed.xz+=k*k*root.w*fade*(wind+trample*normalize(diff.xz+.001));
          vColor.rgb*=mix(vec3(.54,.78,.59),vec3(1.25,1.04,.75),variant.z);
          // A short cut leaves little shaded stem. Match its base to the
          // surrounding grass so subpixel blades don't read as dark grit.
          float shortCut=1.-smoothstep(.071,.131,root.w);
          vec3 cut=mix(vec3(.132,.209,.069),vec3(.214,.242,.058),variant.z);
          float stem=mix(.73+.58*k,.94+.17*k,narrow);
          vColor.rgb=mix(vColor.rgb,cut*stem,max(shortCut*.84,narrow*.78))*(1.-.27*uDownpour);
        `)
      // Thin leaves transmit skylight on their reverse faces.
      s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_begin>',`
        #include <normal_fragment_begin>
        if(!gl_FrontFacing)normal=-normal;
      `)
    }
    this.mesh=new T.Mesh(g,m)
    this.mesh.name='Ground cover'
    this.mesh.frustumCulled=false;this.mesh.receiveShadow=true;this.mesh.visible=false
    scene.add(this.mesh)
  }
  update(p:T.Vector3){
    if(Math.abs(p.y-terrain(p.x,p.z))>this.range*BLOCK+.18){
      this.mesh.visible=false
      return
    }
    const sx=Math.floor(p.x/BLOCK),sz=Math.floor(p.z/BLOCK)
    const x0=sx*BLOCK,z0=sz*BLOCK
    this.player.value.set(p.x-x0,p.y,p.z-z0)
    if(sx===this.x&&sz===this.z&&this.count===this.graph.cells.size){
      this.mesh.visible=this.mesh.geometry.instanceCount>0
      return
    }
    this.mesh.position.set(x0,0,z0)
    this.x=sx;this.z=sz;this.count=this.graph.cells.size
    const active=new Set<number>()
    let n=0
    for(let i=sx-this.range;i<=sx+this.range;i++)for(let j=sz-this.range;j<=sz+this.range;j++){
      const cell=this.graph.cells.get(Math.floor(i/128)+65536*Math.floor(j/128))
      if(!cell)continue
      const id=i+j*524288
      active.add(id)
      let patch=this.cache.get(id)
      if(!patch||patch.owner!==cell){
        patch={owner:cell,roots:meadowPatch(cell,i,j,this.divs)}
        this.cache.set(id,patch)
      }
      for(const [x,y,z,h,turn,tone] of patch.roots){
        this.root.setXYZW(n,x-x0,y,z-z0,h)
        this.tone.setXYZ(n,Math.cos(turn),Math.sin(turn),tone)
        n++
      }
    }
    for(const id of this.cache.keys())if(!active.has(id))this.cache.delete(id)
    this.mesh.geometry.instanceCount=n
    this.mesh.visible=n>0
    if(n>0){
      this.root.clearUpdateRanges();this.tone.clearUpdateRanges()
      this.root.addUpdateRange(0,n*4);this.tone.addUpdateRange(0,n*3)
      this.root.needsUpdate=this.tone.needsUpdate=true
    }
  }
  dispose(){
    this.cache.clear()
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose();this.mesh.material.dispose()
  }
}
