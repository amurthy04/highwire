import * as T from 'three'
import {velocityVertex, velocityFragment, type FlowSource} from '../engine/flow'
import type {SkinPalette} from './skinning'

/** Re-evaluate the same garment function as the lit and shadow passes.
 * Keep the previous dual quaternions in a 2-row nearest texture, leaving
 * the uniform budget under the WebGL 2 minimum on tile-based GPUs. */
export class SuitHistory implements FlowSource {
  readonly object:T.Mesh<T.BufferGeometry,T.ShaderMaterial>
  private materials:Record<string,T.IUniform>={}
  private previous=new T.Matrix4()
  private bones:T.DataTexture
  private saved=false
  constructor(private source:T.SkinnedMesh,skin:SkinPalette) {
    const u=this.materials
    const code={uniforms:u,vertexShader:`
      #include <skinning_pars_vertex>
      // garment
      vec3 shapeAt(bool prior){
        vec3 transformed=position;
        #include <skinbase_vertex>
        #include <skinning_vertex>
        return transformed;
      }
    `}
    skin.setup(code)
    const real=u.hReal.value as Float32Array
    this.bones=new T.DataTexture(new Float32Array(real.length*2),real.length/4,2,T.RGBAFormat,T.FloatType)
    this.bones.name='Previous suit skeleton'
    u.flowSkin={value:this.bones}
    u.flowMatrix={value:this.previous}
    u.flowHip={value:new T.Vector4()}
    u.flowLeftFlex={value:new T.Vector4()}
    u.flowRightFlex={value:new T.Vector4()}
    u.flowLeftTorso={value:new T.Vector4()}
    u.flowRightTorso={value:new T.Vector4()}
    u.flowLift={value:new T.Vector2()}
    u.flowCrouch={value:0}
    const [fields,body]=code.vertexShader.split('// garment')
    const evaluate=body
      .replace(/h(Real|Dual)\[joint\.([xyzw])\]/g,(match,key,axis)=>
        '(prior?texelFetch(flowSkin,ivec2(joint.'+axis+','+(key==='Real'?0:1)+'),0):'+match+')')
      .replace(/\bh(LeftFlex|RightFlex|LeftTorso|RightTorso|Hip|Lift|Crouch)\b/g,(match,key)=>'(prior?flow'+key+':'+match+')')
    const material=new T.ShaderMaterial({
      name:'Garment motion vectors',
      uniforms:u, vertexShader:`
      attribute vec4 skinIndex;
      attribute vec4 skinWeight;
      ${fields}
      uniform highp sampler2D flowSkin;
      uniform mat4 flowMatrix;
      uniform vec4 flowHip,flowLeftFlex,flowRightFlex;
      uniform vec4 flowLeftTorso,flowRightTorso;
      uniform vec2 flowLift;
      uniform float flowCrouch;
      ${velocityVertex}
      ${evaluate}
      void main(){
        nowClip=projectionMatrix*modelViewMatrix*vec4(shapeAt(false),1.);
        pastClip=flowMatrix*vec4(shapeAt(true),1.);
        gl_Position=nowClip;
      }
      `,fragmentShader:velocityFragment
    })
    const view=this.object=new T.Mesh(source.geometry,material)
    view.frustumCulled=false
    view.name='Suit motion'
    view.matrixAutoUpdate=view.matrixWorldAutoUpdate=false
  }
  sample(){
    this.object.matrixWorld.copy(this.source.matrixWorld)
    return this.saved&&this.visible()
  }
  private visible(){
    for(let p:T.Object3D|null=this.source;p;p=p.parent)if(!p.visible)return false
    return true
  }
  save(camera:T.PerspectiveCamera){
    this.saved=this.visible()
    if(!this.saved)return
    this.previous.multiplyMatrices(camera.matrixWorldInverse,this.source.matrixWorld).premultiply(camera.projectionMatrix)
    const u=this.materials
    const data=this.bones.image.data as Float32Array
    data.set(u.hReal.value,0)
    data.set(u.hDual.value,data.length/2)
    this.bones.needsUpdate=true
    u.flowLeftFlex.value.copy(u.hLeftFlex.value)
    u.flowRightFlex.value.copy(u.hRightFlex.value)
    u.flowLeftTorso.value.copy(u.hLeftTorso.value)
    u.flowRightTorso.value.copy(u.hRightTorso.value)
    u.flowHip.value.copy(u.hHip.value)
    u.flowLift.value.copy(u.hLift.value)
    u.flowCrouch.value=u.hCrouch.value
  }
  dispose(){
    this.bones.dispose()
    this.object.material.dispose()
  }
}
