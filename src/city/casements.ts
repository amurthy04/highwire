import * as T from 'three'
import type {Frames,TrimResult} from './profiles'
import type {Relief} from './relief'

/** Shared by the colour and directional shadow passes. The host glass
 * plane is always present. Profiles telescope back into it as they recede.
 * Evaluate once at the centre of each member, so its corners stay planar. */
export const extrusionGLSL=/*glsl*/`
attribute vec4 frame;
uniform vec3 uTrimEye;
uniform vec3 uTrimRadius;
vec3 trimPosition(vec3 local) {
  vec3 outAxis=instanceMatrix[2].xyz;
  float depth=length(outAxis);
  vec3 at=instanceMatrix[3].xyz-outAxis*(.5+frame.x/depth);
  float radius=frame.y<.5?uTrimRadius.x:frame.y<1.5?uTrimRadius.y:uTrimRadius.z;
  float weight=1.-smoothstep(radius*.68,max(radius,.001),distance(uTrimEye,at));
  if(weight<=.0001)return vec3(0.,0.,-.5-(.018+frame.x)/depth);
  if(frame.y>1.5){
    vec2 size=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
    float bevel=min(.008,.17*min(min(size.x,size.y),depth));
    if(local.z>.25)local.xy*=1.-2.*bevel/size;
    else if(local.z>-.25)local.z=.5-bevel/depth;
  }
  if(frame.z>.5){
    if(frame.z<1.5||frame.z>2.5)local.x*=weight;
    if(frame.z>1.5)local.y*=weight;
  }
  local.z=(local.z+.5)*weight-.5-(1.-weight)*(frame.x+.018)/depth;
  return local;
}
`

// A second ring behind the front quad gives the fittings a flat chamfer
// with a distinct normal. Its true width is set in metres in trimPosition.
export function bevelledBox(){
  const geometry=new T.BufferGeometry()
  const pos:number[]=[],normals:number[]=[],indices:number[]=[]
  const corners=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]
  function face(points:number[][],x:number,y:number,z:number){
    const i=pos.length/3,d=Math.hypot(x,y,z)
    for(const p of points){
      pos.push(...p)
      normals.push(x/d,y/d,z/d)
    }
    indices.push(i,i+1,i+2,i+2,i+3,i)
  }
  face(corners.map(p=>[...p,.5]),0,0,1)
  face(corners.map(p=>[...p,-.5]).reverse(),0,0,-1)
  for(let i=0;i<4;i++){
    const a=corners[i],b=corners[(i+1)%4]
    const nx=b[1]-a[1],ny=a[0]-b[0]
    face([[...a,-.5],[...b,-.5],[...b,0],[...a,0]],nx,ny,0)
    face([[...a,0],[...b,0],[...b,.5],[...a,.5]],nx,ny,1)
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geometry.setIndex(indices)
  return geometry
}

interface Sector {
  mesh:T.InstancedMesh
  data:T.InstancedInterleavedBuffer
  tint:T.InstancedBufferAttribute
  capacity:number
}

/** Seven persistent meshes for the entire moving region, not per tower
 * or per style. The worker builds the matrices and groups by bearing.
 * Only changed instance ranges are uploaded. */
export class Casements {
  readonly eye=new T.Vector3()
  private target=new T.Vector3()
  private radius=new T.Vector3()
  private visible=false
  private sectors=new Map<number,Sector>()
  private material:T.ShaderMaterial
  private depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})

  constructor(private scene:T.Scene,reference:T.ShaderMaterial){
    const common={uTrimEye:{value:this.eye},uTrimRadius:{value:this.radius}}
    reference.uniforms.uTrimRadius=common.uTrimRadius
    this.material=new T.ShaderMaterial({
      name:'Window frames and cladding',
      vertexShader:reference.vertexShader,fragmentShader:reference.fragmentShader,
      uniforms:{...reference.uniforms,...common},defines:{...reference.defines,CITY_TRIM:1},lights:true,fog:true,
    })
    this.depth.customProgramCacheKey=()=> 'framed-casements-v1'
    this.depth.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,common)
      shader.vertexShader=extrusionGLSL+'\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed=trimPosition(transformed);')
    }
  }

  private reserve(sector:number,n:number):Sector {
    const old=this.sectors.get(sector)
    if(old&&old.capacity>=n)return old
    if(old)this.release(old)
    const capacity=Math.ceil(n*1.245/128)*128
    const g=sector===6?bevelledBox():new T.BoxGeometry(1,1,1)
    g.clearGroups()
    const data=new T.InstancedInterleavedBuffer(new Float32Array(capacity*12),12)
    data.setUsage(T.DynamicDrawUsage)
    const tint=new T.InstancedBufferAttribute(new Uint8Array(capacity*3),3,true)
    tint.setUsage(T.DynamicDrawUsage)
    g.setAttribute('panel',new T.InterleavedBufferAttribute(data,4,0))
    g.setAttribute('crop',new T.InterleavedBufferAttribute(data,4,4))
    g.setAttribute('frame',new T.InterleavedBufferAttribute(data,4,8))
    g.setAttribute('tint',tint)
    const mesh=new T.InstancedMesh(g,this.material,capacity)
    mesh.name='Window relief '+sector
    mesh.boundingBox=new T.Box3()
    mesh.boundingSphere=new T.Sphere()
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.castShadow=mesh.receiveShadow=true
    mesh.customDepthMaterial=this.depth
    const state={mesh,data,tint,capacity}
    this.sectors.set(sector,state)
    this.scene.add(mesh)
    return state
  }

  private upload(g:Frames){
    const {mesh,data,tint}=this.reserve(g.sector,g.count)
    const copy=(attr:T.BufferAttribute|T.InterleavedBuffer,src:Uint8Array|Float32Array)=>{
      attr.array.set(src)
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,src.length)
      attr.needsUpdate=true
    }
    copy(mesh.instanceMatrix,g.matrix)
    copy(data,g.attributes)
    copy(tint,g.tint)
    mesh.count=g.count
    mesh.boundingBox!.min.fromArray(g.bounds).addScalar(-.56)
    mesh.boundingBox!.max.fromArray(g.bounds,3).addScalar(.56)
    mesh.boundingBox!.getBoundingSphere(mesh.boundingSphere!)
    mesh.visible=true
  }

  apply(result:TrimResult){
    for(const {mesh} of this.sectors.values())mesh.visible=false
    for(const g of result.groups)this.upload(g)
    if(result.groups.length)this.target.fromArray(result.ranges)
    else this.target.setScalar(0)
    if(!this.visible)this.radius.copy(this.target)
    this.visible=result.groups.length>0
  }

  update(dt:number,eye:T.Vector3){
    this.eye.copy(eye)
    this.radius.lerp(this.target,1-Math.exp(-dt*9.4))
  }

  sample(out:Relief){
    if(!this.visible)return
    for(const {mesh,data} of this.sectors.values())if(mesh.visible)
      out.windows(mesh.instanceMatrix.array,data.array,mesh.count,this.eye,this.radius)
  }

  reset(){
    this.visible=false
    this.target.setScalar(0)
    this.radius.setScalar(0)
    for(const {mesh} of this.sectors.values())mesh.visible=false
  }

  private release(s:Sector){
    this.scene.remove(s.mesh)
    s.mesh.dispose()
    s.mesh.geometry.dispose()
  }
  dispose(){
    this.reset()
    for(const s of this.sectors.values())this.release(s)
    this.sectors.clear()
    this.depth.dispose()
    this.material.dispose()
  }
}
