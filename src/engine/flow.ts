import * as T from 'three'

/**
 * Depth reprojection describes a stationary building. A swinging wrist, an
 * ankle or a wheel also moves in world space. A second, small set of draws
 * tracks only the moving meshes without redrawing the rest of the city.
 */
export interface FlowSource {
  readonly object:T.Object3D
  /** Prepare one draw using the state saved at the last *displayed* frame. */
  sample(camera:T.PerspectiveCamera):boolean
  /** Update history only after rendering, including simulation-only ticks. */
  save(camera:T.PerspectiveCamera):void
  dispose():void
}

export const velocityVertex=/* glsl */`
varying vec4 pastClip;
varying vec4 nowClip;
`
export const velocityFragment=/* glsl */`
${velocityVertex}
void main(){
  if(pastClip.w<=.01||nowClip.w<=.01)discard;
  vec2 shift=.5*(pastClip.xy/pastClip.w-nowClip.xy/nowClip.w);
  if(any(greaterThan(abs(shift),vec2(.5))))discard;
  // Perspective camera clip w is view distance along the optical axis.
  // Differences retain subpixel accuracy in half float on a Retina screen.
  gl_FragColor=vec4(shift,nowClip.w,pastClip.w);
}
`
export const actorLookup=/* glsl */`
#ifdef ACTOR_FLOW
uniform sampler2D flowField;
uniform float flowLive;
vec4 actorMotion(vec2 uv,float distanceToCamera){
  if(flowLive<.5)return vec4(0.);
  vec4 movement=texture2D(flowField,uv);
  if(movement.a<.01||abs(movement.z-distanceToCamera)>max(.009,.0035*distanceToCamera))return vec4(0.);
  return movement;
}
#endif
`

const receivers=new WeakMap<T.Scene,ActorFlow>()
export function registerActor(scene:T.Scene,create:()=>FlowSource) {
  const flow=receivers.get(scene)
  if(flow)return flow.attach(create())
}

/** Keep history private to a camera, never a global previous simulation tick. */
export class ActorFlow {
  readonly target=new T.WebGLRenderTarget(1,1,{
    minFilter:T.NearestFilter,magFilter:T.NearestFilter,type:T.HalfFloatType,
    generateMipmaps:false,depthBuffer:true,stencilBuffer:false
  })
  readonly uniforms={flowField:{value:this.target.texture},flowLive:{value:0}}
  private clear=new T.Color()
  private scene=new T.Scene()
  private sources=new Set<FlowSource>()
  private available=false
  private owner?:T.Scene
  constructor(){
    this.target.texture.name='Screen velocity and eye depths'
    this.scene.matrixWorldAutoUpdate=false
  }
  bind(scene:T.Scene) {
    this.owner=scene
    receivers.set(scene,this)
  }
  attach(source:FlowSource) {
    this.scene.add(source.object)
    this.sources.add(source)
    return ()=>{
      if(!this.sources.delete(source))return
      source.object.removeFromParent()
      source.dispose()
    }
  }
  capture(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,width:number,height:number,cut:boolean,active:boolean) {
    this.uniforms.flowLive.value=0
    if(!active||this.sources.size===0){this.available=false;return}
    let visible=false
    if(!cut&&this.available&&width===this.target.width&&height===this.target.height){
      for(const source of this.sources){
        source.object.visible=source.sample(camera)
        visible ||=source.object.visible
      }
      if(visible){
        renderer.getClearColor(this.clear)
        const a=renderer.getClearAlpha()
        const previous=renderer.getRenderTarget()
        try{
          renderer.setClearColor(0,0)
          renderer.setRenderTarget(this.target)
          renderer.render(this.scene,camera)
          this.uniforms.flowLive.value=1
        }finally{
          renderer.setClearColor(this.clear,a)
          renderer.setRenderTarget(previous)
        }
      }
    }
    this.target.setSize(width,height)
    for(const source of this.sources)source.save(camera)
    this.available=true
  }
  dispose() {
    if(this.owner)receivers.delete(this.owner)
    this.target.dispose()
    for(const s of this.sources)s.dispose()
    this.sources.clear();this.scene.clear()
  }
}
