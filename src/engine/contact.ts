import * as T from 'three'
import { SUN } from '../environment'
import { GroundShade } from './groundShade'

/**
 * Fast, local shadow frusta for the moving suit. The wide city shadow
 * volume has a 180 mm texel and can't resolve the contact of a hand.
 * Reconstruct in *camera space* so this also works 400 km from the
 * reference meridian where world-space float ULPs exceed a centimetre.
 */
const up=new T.Vector3(.001,1,.008).normalize()
class Footprint {
  readonly matrix={value:new T.Matrix4()}
  readonly texture: T.IUniform<T.DepthTexture>
  private readonly target:T.WebGLRenderTarget
  private camera=new T.OrthographicCamera(-1.55,1.55,1.55,-1.55,.1,18.1)
  private point=new T.Vector3()
  constructor(private direction:T.Vector3,width:number,private fromBelow=false) {
    const depth=new T.DepthTexture(width,width,T.UnsignedIntType)
    depth.minFilter=depth.magFilter=T.NearestFilter
    this.target=new T.WebGLRenderTarget(width,width,{depthTexture:depth,generateMipmaps:false})
    this.texture={value:depth}
  }
  draw(r:T.WebGLRenderer,mesh:T.Mesh,base:T.Vector3,camera:T.Camera) {
    const c=this.camera,center=this.point.copy(base)
    center.y+=.96
    c.position.copy(center).addScaledVector(this.direction,this.fromBelow?-5:5)
    c.lookAt(center)
    c.updateMatrixWorld()
    this.matrix.value.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse)
      .multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse)
    r.setRenderTarget(this.target)
    r.render(mesh,c)
  }
  dispose(){this.target.dispose()}
}
export class Contact {
  readonly key=new Footprint(SUN,512)
  readonly overhead=new Footprint(up,256,true)
  readonly active={value:0}
  readonly uniforms={
    keyMap:this.key.texture,keyTransform:this.key.matrix,
    underMap:this.overhead.texture,underTransform:this.overhead.matrix,
    contactStrength:this.active
  }
  private ground=new GroundShade()
  private body?:T.SkinnedMesh
  private figure?:T.Object3D
  prepare(scene:T.Scene,camera:T.PerspectiveCamera,overhead:boolean) {
    if(!this.figure||this.figure.parent!==scene){
      this.figure=scene.getObjectByName('Hero')
      this.body=undefined
      this.figure?.traverse(o=>{
        if((o as T.SkinnedMesh).isSkinnedMesh && o.customDepthMaterial)this.body=o as T.SkinnedMesh
      })
    }
    const enabled=this.figure?.visible && this.body?.visible &&
      this.figure.position.distanceToSquared(camera.position)<3600
    this.ground.update(camera.position,enabled?this.body:undefined,overhead)
  }
  capture(r:T.WebGLRenderer,camera:T.PerspectiveCamera,high:boolean) {
    const mesh=this.body,hero=this.figure
    this.active.value=0
    if(!mesh||!mesh.customDepthMaterial||!hero||!hero.visible||!mesh.visible)return
    if(hero.position.distanceTo(camera.position)>60)return
    const surface=mesh.material
    mesh.material=mesh.customDepthMaterial
    const side=mesh.material.side
    mesh.material.side=T.DoubleSide
    try {
      this.key.draw(r,mesh,hero.position,camera)
      if(high)this.overhead.draw(r,mesh,hero.position,camera)
      this.active.value=high?1:.5
    } finally {
      mesh.material.side=side
      mesh.material=surface
    }
  }
  dispose(){this.key.dispose();this.overhead.dispose()}
}
export const contactGLSL=/* glsl */`
uniform sampler2D keyMap;
uniform sampler2D underMap;
uniform mat4 keyTransform;
uniform mat4 underTransform;
uniform float contactStrength;
vec3 shadowSpace(mat4 matrix,float depth) {
  vec4 light=matrix*vec4(tc*2.-1.,depth*2.-1.,1.);
  return light.xyz/light.w*.5+.5;
}
// Stable Poisson filter. Increase softness only when an occluder
// is remote from the receiver, preserving sharp contacts at the fingers.
const vec2 POISSON[12]=vec2[](
  vec2(.041,.146),vec2(-.351,.147),vec2(.16,-.437),vec2(.517,.28),
  vec2(-.583,-.238),vec2(.153,.611),vec2(-.123,-.738),vec2(.804,-.195),
  vec2(-.802,.376),vec2(-.412,.801),vec2(.667,-.67),vec2(.619,.75));
vec3 suitShadow(float d) {
  if(contactStrength<.1) return vec3(1.);
  vec3 light=shadowSpace(keyTransform,d);
  vec3 result=vec3(1.);
  if(all(lessThan(abs(light.xy-.5),vec2(.499))) && light.z>0. && light.z<1.) {
    float diff=(light.z-texture2D(keyMap,light.xy).x)*18.;
    float radius=clamp(diff*.0026,.0029,.011);
    float blocked=0.;
    for(int i=0;i<12;i++){
      float gap=(light.z-texture2D(keyMap,light.xy+POISSON[i]*radius).x)*18.;
      blocked+=smoothstep(.007,.023,gap);
    }
    blocked*=(1./12.)*(1.-smoothstep(.72,.98,light.z));
    // Keep ambient colour on backfaces, where there is no direct sun
    // to occlude. A consistently front-facing surface has positive cosine.
    vec3 v=vec3((tc*2.-1.)*frustum,-1.)*distanceAt(tc);
    float direct=clamp(5.5*dot(normalize(cross(dFdx(v),dFdy(v))),lightView),0.,1.);
    result-=vec3(.58,.476,.347)*(.15+.85*direct)*blocked*(1.-.82*storm)*(1.-.52*night);
  }
  if(contactStrength>.75){
    vec3 below=shadowSpace(underTransform,d);
    if(all(lessThan(abs(below.xy-.5),vec2(.499))) && below.z>0. && below.z<.36) {
      float shade=0.;
      for(int i=0;i<12;i++) {
        vec2 point=POISSON[i];
        vec2 offset=point*mix(.009,.064,float(i)*.091);
        float receiver=texture2D(underMap,below.xy+offset).x;
        float gap=18.*(receiver-below.z);
        shade+=smoothstep(-.007,.018,gap)*(1.-smoothstep(.012,.14+.50*length(point),gap));
      }
      result*=1.-shade*.062;
    }
  }
  return result;
}
`
