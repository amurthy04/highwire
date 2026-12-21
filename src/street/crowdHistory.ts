import * as T from 'three'
import {type FlowSource,velocityFragment,velocityVertex} from '../engine/flow'
import {prepareView,previousInstance,PriorInstances,velocityView} from './previous'

/**
 * Let the depth pass expand the same vertex program it uses for the hands,
 * jaw, eyelids and clothing. Both evaluations share one texture, with the
 * previous pose occupying the upper half. The old row, like the camera,
 * follows the person through reordering and changes of level of detail.
 */
function commuterMotion(depth:T.MeshDepthMaterial,poses:T.DataTexture,oldPlacement:T.DataTexture,count:number){
  const program={vertexShader:'void main() {\n#include <begin_vertex>\nreturn transformed;\n}',fragmentShader:'',uniforms:{}}
  depth.onBeforeCompile(program as T.WebGLProgramParametersWithUniforms,undefined as unknown as T.WebGLRenderer)
  const vertex=program.vertexShader.replace(/void main\(\)\s*\{\s*int row\s*=\s*int\(puppetSlot\);/,'vec3 pedestrianAt(int row){')
  if(!vertex.includes('vec3 pedestrianAt(int row)'))throw Error('Missing commuter deformation function')
  return new T.ShaderMaterial({
    name:'Pedestrian motion vectors',
    uniforms:{puppetData:{value:poses},oldPlacement:{value:oldPlacement}},
    vertexShader:`
      ${vertex}
      ${previousInstance}
      ${velocityVertex}
      void main(){
        int k=int(puppetSlot);
        float last=texelFetch(oldPlacement,ivec2(4,k),0).x;
        if(last<0.){
          nowClip=pastClip=gl_Position=vec4(3.,3.,3.,1.);
          return;
        }
        nowClip=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(pedestrianAt(k),1.);
        pastClip=oldProjection(k)*vec4(pedestrianAt(int(last)+${count}),1.);
        gl_Position=nowClip;
      }
    `,fragmentShader:velocityFragment
  })
}

export class CrowdHistory implements FlowSource {
  readonly object=new T.Group()
  private previous:PriorInstances
  private pairs:{source:T.InstancedMesh,proxy:T.InstancedMesh}[]=[]
  private coords:Float32Array
  private poses:T.DataTexture
  private placement:T.DataTexture
  private transform:Float32Array
  private material:T.ShaderMaterial
  constructor(sources:T.InstancedMesh[],depth:T.MeshDepthMaterial,private palette:T.DataTexture,private ids:Float64Array){
    const {width,height}=palette.image
    this.previous=new PriorInstances(5,height)
    this.transform=new Float32Array(height*20)
    this.placement=new T.DataTexture(this.transform,5,height,T.RGBAFormat,T.FloatType)
    this.coords=new Float32Array(width*height*8)
    this.poses=new T.DataTexture(this.coords,width,height*2,T.RGBAFormat,T.FloatType)
    this.material=commuterMotion(depth,this.poses,this.placement,height)
    this.object.name='Pedestrian motion'
    for(const source of sources) {
      const proxy=velocityView(source,this.material)
      this.pairs.push({source,proxy});this.object.add(proxy)
    }
  }
  sample(){
    let live=false
    const history=this.previous
    for(const {source,proxy} of this.pairs){
      if(!prepareView(source,proxy))continue
      const rows=source.geometry.getAttribute('puppetSlot')
      let count=0
      for(let i=0;i<source.count;i++){
        const slot=rows.getX(i),key=this.ids[slot],before=history.index(key)
        const now=slot*20
        if(before<0){this.transform[now+16]=-1;continue}
        this.transform.set(history.rowData.subarray(before*20,before*20+20),now)
        count++
      }
      if(!count)proxy.visible=false
      else live=true
    }
    if(live){
      this.coords.set(this.palette.image.data as Float32Array)
      this.placement.needsUpdate=this.poses.needsUpdate=true
    }
    return live
  }
  save(camera:T.PerspectiveCamera){
    this.previous.reset(camera)
    let live=false
    for(const {source} of this.pairs){
      if(!source.visible||!source.count)continue
      const rows=source.geometry.getAttribute('puppetSlot')
      for(let i=0;i<source.count;i++){
        const slot=rows.getX(i)
        const at=this.previous.add(camera,source,i,this.ids[slot])
        if(at>=0){this.previous.rowData[at+16]=slot;live=true}
      }
    }
    if(live)this.coords.set(this.palette.image.data as Float32Array,this.coords.length/2)
  }
  dispose(){
    for(const {proxy} of this.pairs)proxy.dispose()
    this.material.dispose()
    this.poses.dispose();this.placement.dispose()
  }
}
