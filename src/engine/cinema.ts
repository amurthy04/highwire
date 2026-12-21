import {ActorFlow,actorLookup} from './flow'
import {WideDisplay,highlightTransfer} from './display'
import {meterTiles,meterIntegrate} from './optics'
import { AirField, volumeShader, volumeResolve } from './volume'
import { temporalShader,indirectShader,indirectSample } from './temporal'
import { Contact,contactGLSL } from './contact'
import { wetPaving } from './puddles'
import { StillLens,exposureStack,type StillSample } from './still'
import * as THREE from 'three'
import { EXPOSURE, SUN, lightCycle, skyCycle, type Quality } from '../environment'

const vertexShader=/* glsl */`
varying vec2 tc;
void main(){
  tc=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}
`
const luminous=/* glsl */`
varying vec2 tc;
uniform sampler2D picture;
uniform sampler2D depths;
uniform vec2 texel;
uniform vec2 sunUV;
uniform float sunVisible;
uniform float aspect;
vec3 source(vec2 p){
  vec3 c=texture2D(picture,p).rgb;
  float v=dot(c,vec3(.249,.678,.073));
  return min(c,vec3(6.))*smoothstep(.65,1.92,v);
}
void main(){
  vec2 o=texel*.95;
  vec3 light=(source(tc+o)+source(tc-o)+source(tc+vec2(o.x,-o.y))+source(tc+vec2(-o.x,o.y)))*.25;
  float shafts=0.;
  if(sunVisible>0.001) {
    vec2 delta=(sunUV-tc);
    vec2 direction=delta/16.;
    vec2 p=tc;
    for(int i=0;i<16;i++) {
      p+=direction;
      vec2 d=(sunUV-p)*vec2(aspect,1.);
      float sky=smoothstep(.99993,.999997,texture2D(depths,clamp(p,vec2(.001),vec2(.999))).x);
      shafts+=sky*exp(-dot(d,d)*12.);
    }
    shafts*=.0625*sunVisible*exp(-length(delta*vec2(aspect,1.))*2.);
  }
  gl_FragColor=vec4(light,shafts);
}
`
const diffusion=/* glsl */`
uniform sampler2D image;
uniform vec2 stepUV;
varying vec2 tc;
void main(){
  vec4 c=texture2D(image,tc)*.188;
  c+=(texture2D(image,tc+stepUV*1.45)+texture2D(image,tc-stepUV*1.45))*.275;
  c+=(texture2D(image,tc+stepUV*3.37)+texture2D(image,tc-stepUV*3.37))*.107;
  c+=(texture2D(image,tc+stepUV*5.19)+texture2D(image,tc-stepUV*5.19))*.024;
  gl_FragColor=c;
}
`
const finish=/* glsl */`
varying vec2 tc;
uniform sampler2D picture;
uniform sampler2D depths;
uniform sampler2D highlights;
uniform vec2 texel;
uniform vec2 planes;
uniform vec2 sunUV;
uniform float sunVisible;
uniform float aspect;
uniform float damage;
uniform float boost;
uniform float shutter;
uniform vec2 jitter;
uniform bool hasLogDepth;
uniform float night;
uniform float storm;
uniform float wet;
uniform float grain;
uniform float exposure;
uniform float focus;
uniform mat4 reprojection;
${actorLookup}
float distanceAt(vec2 p) {
  float d=texture2D(depths,p).x;
  return planes.x*planes.y / max(.001,planes.y-d*(planes.y-planes.x));
}
${indirectSample}
${volumeResolve}
uniform vec3 lightView;
uniform vec2 frustum;
uniform float dusk;
uniform float aperture;
uniform float sharpness;
#ifdef FILM_METER
uniform sampler2D metering;
uniform float liveLens;
uniform float extendedOutput;
#endif
${contactGLSL}
${wetPaving}
vec3 apertureRead(vec2 p,vec3 base,float rad,float metric,float plane){
  vec3 sum=base;
  float hits=1.;
  #ifdef FULL
    const int blades=12;
  #else
    const int blades=6;
  #endif
  float k=1./float(blades);
  for(int i=0;i<blades;i++){
    float a=2.399963*float(i);
    vec2 loc=p+rad*sqrt(k*(float(i)+.53))*vec2(cos(a)/aspect,sin(a));
    float depth=distanceAt(loc);
    float w=smoothstep(.76,.97,depth/min(plane,metric));
    vec3 sampleColor=texture2D(picture,loc).rgb;
    float gleam=dot(sampleColor,vec3(.247,.682,.071));
    w*=1.+1.6*smoothstep(.74,3.,gleam);
    sum+=w*sampleColor;
    hits+=w;
  }
  return sum/hits;
}
float hash(vec2 p) {
  vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
// Compare the two depths symmetrically. A camera pan should blur the city
// behind a moving sleeve, even when the chase arm extends beyond five metres.
float shutterWeight(float z,float sampleZ,bool tracked){
  float protect=tracked?1.:1.-smoothstep(log2(14.),log2(24.),min(z,sampleZ));
  return 1.-protect*smoothstep(.036,.21,abs(sampleZ-z));
}
vec4 shutterTap(vec2 p,float z,bool tracked){
  // Temporal colour and log Z share a bilinear footprint. When it straddles
  // a silhouette, testing the nearest depth alone still admits some red.
  if(hasLogDepth){
    vec4 c=texture2D(picture,p);
    float nearest=log2(distanceAt(p));
    if(abs(nearest-c.a)<.025)return vec4(c.rgb,1.)*shutterWeight(z,nearest,tracked);
  }
  // Filter the individual texels only at depth edges or on raw frames.
  vec2 ij=p/texel-.5;
  vec2 f=fract(ij);
  ivec2 origin=ivec2(floor(ij)),edge=textureSize(picture,0)-1;
  vec4 total=vec4(0.);
  for(int j=0;j<2;j++)for(int i=0;i<2;i++){
    ivec2 q=clamp(origin+ivec2(i,j),ivec2(0),edge);
    vec4 c=texelFetch(picture,q,0);
    float sampleZ=hasLogDepth?c.a:log2(distanceAt((vec2(q)+.5)*texel));
    vec2 footprint=mix(1.-f,f,vec2(float(i),float(j)));
    total+=vec4(c.rgb,1.)*(footprint.x*footprint.y*shutterWeight(z,sampleZ,tracked));
  }
  return total;
}
void main(){
  vec3 color=texture2D(picture,tc).rgb;
  vec2 radial=(tc-.5);
  float eccentric=dot(radial,radial);
  float metric=distanceAt(tc);
  float d=texture2D(depths,tc).x;
  vec4 historic=reprojection*vec4(tc*2.-1.,d*2.-1.,1.);
  vec2 velocity=(tc-(historic.xy/max(.1,historic.w)*.5+.5)-jitter)
    *shutter*smoothstep(5.,14.,metric);
  #ifdef ACTOR_FLOW
    vec4 animated=actorMotion(tc,metric);
    bool tracked=animated.a>0.;
    if(tracked){
      // The wrist can be moving faster than the camera and in the opposite
      // direction. Restrict its shutter footprint to keep the grip legible.
      velocity=(-animated.xy-jitter)*shutter*.49;
      velocity*=min(1.,.006/max(.00001,length(velocity*vec2(aspect,1.))));
    }
  #else
    const bool tracked=false;
  #endif
  velocity+=radial*boost*eccentric*.21;
  float extent=length(velocity/texel);
  if(extent>.48) {
    // Spread the exposure evenly about the current pose. Bound the sample
    // spacing on a fast turn so thin wires and windows stay continuous.
    #ifdef FULL
      const int pairs=4;
    #else
      const int pairs=3;
    #endif
    velocity*=min(1.,min(.016/texel.y,4.*float(pairs))/extent);
    vec4 sum=vec4(color,1.);
    float z=log2(metric);
    for(int j=1;j<=pairs;j++)for(int side=-1;side<=1;side+=2) {
      float offset=float(j*side)/float(pairs);
      vec2 loc=tc+velocity*(.5*offset);
      sum+=shutterTap(loc,z,tracked)*(1.-.288*offset*offset);
    }
    #ifdef FULL
      // Once adjacent exposures land more than a pixel apart, a moving
      // mullion can show up twice. Fill those gaps continuously without
      // paying for twice as many taps on still or slow-moving pixels.
      vec2 stride=abs(velocity/texel)*(.5/float(pairs));
      float fill=smoothstep(.88,1.26,max(stride.x,stride.y));
      if(fill>0.){
        for(int j=1;j<=pairs;j++)for(int side=-1;side<=1;side+=2) {
          float offset=(float(j)-.5)*float(side)/float(pairs);
          vec2 loc=tc+velocity*(.5*offset);
          sum+=shutterTap(loc,z,tracked)*(fill*(1.-.288*offset*offset));
        }
      }
    #endif
    color=sum.rgb/sum.a;
  }
  // Thin lens aperture in reciprocal metres, bounded in screen space.
  // Avoid washing out the focus plane or smearing an out-of-focus object
  // onto a background a kilometre away.
  float disk=focus>0.?clamp(abs(1./metric-1./focus)*aperture,0.,.014):0.;
  float diameter=disk/texel.y;
  if(diameter>.43)color=apertureRead(tc,color,disk,metric,focus);
  // An unfiltered high-pass of the current instant puts a sharp outline
  // back in the middle of a moving edge. Fall off with the exposure.
  float detail=1.-smoothstep(1.,tracked?5.5:4.,extent);
  if(diameter<1.5 && sharpness*detail>.0) {
    vec3 around=(texture2D(picture,tc+vec2(texel.x,0.)).rgb+texture2D(picture,tc-vec2(texel.x,0.)).rgb
       +texture2D(picture,tc+vec2(0.,texel.y)).rgb+texture2D(picture,tc-vec2(0.,texel.y)).rgb)*.25;
    color+=max(-.17*color,min(.16*color,sharpness*detail*(color-around)))*(1.-smoothstep(.25,1.5,diameter));
  }
  color=diffuseEnvironment(color,metric);
  #ifdef FULL
    if(wet>.01) {
      vec3 groundPoint=vec3((tc*2.-1.)*frustum,-1.)*metric;
      vec3 slope=cross(dFdx(groundPoint),dFdy(groundPoint));
      color=wetReflection(color,groundPoint,slope);
    }
  #endif
  if(metric<50.)color*=suitShadow(d);
  vec3 ray=normalize(vec3((tc*2.-1.)*frustum,-1.));
  float mu=max(0.,dot(ray,lightView));
  // An optically thicker layer in the lower canyon gives the far sides of
  // successive blocks distinct values. Solar forward scatter is local to
  // the apparent direction of the source.
  float depthHaze=1.-exp(-metric*(.000245+.00045*storm));
  depthHaze*=1.-smoothstep(2450.,planes.y,metric);
  vec3 ambientMist=mix(vec3(.42,.51,.63),vec3(.27,.29,.36),dusk);
  vec3 sunHaze=mix(vec3(.63,.47,.32),vec3(.70,.326,.124),dusk);
  ambientMist+=sunHaze*pow(mu,18.)*(1.-storm);
  ambientMist=mix(ambientMist,vec3(.026,.043,.073),night);
  #ifdef VOLUME
    color=airAt(color,metric);
    color=mix(color,ambientMist,depthHaze*(.34+.05*storm)*smoothstep(132.,485.,metric));
  #else
    color=mix(color,ambientMist,depthHaze*(.52+.10*storm));
  #endif
  vec4 glow=texture2D(highlights,tc);
  // Keep fine, backlit silhouette detail. A bright sky can spill on a
  // facade, but should not set the exposure of the nearby shaded masonry.
  float highSky=smoothstep(.997,.99999,d);
  float occ=.38+.62*highSky;
  float response=mix(.071+.037*highSky,.236,night);
  color+=glow.rgb*response;
  #ifdef VOLUME
    color+=vec3(1.,.57,.26)*glow.a*(.035+.021*highSky);
  #else
    color+=vec3(1.,.57,.26)*glow.a*(.18+.061*highSky);
  #endif
  vec2 a=(tc-sunUV)*vec2(aspect,1.);
  float t=dot(a,a);
  color+=sunVisible*vec3(.58,.27,.084)*exp(-27.*t)*.052*occ;
  color+=vec3(.02,.048,.084)*boost*eccentric;
  // Gentle edge falloff and photographic response in linear scene light.
  #ifdef FILM_METER
    float ev=texelFetch(metering,ivec2(0),0).r*liveLens;
    // Metering follows a block crossing over time. Keep the solar disc and
    // graphic light sources on the negative's shoulder as the shadow lifts.
    float lum=dot(max(vec3(0.),color),vec3(.2126,.7152,.0722));
    float adapted=ev*(1.-.74*smoothstep(.61,2.6,lum)*step(0.,ev));
    color*=exp2(adapted);
  #endif
  color*=exposure*(1.-.53*eccentric);
  color=max(vec3(.0),color);
  // Soft highlight rolloff before ACES keeps red and blue from clipping
  // separately on sunlit clouds. Preserve the solar core and colored signs.
  float Y=dot(color,vec3(.2126,.7152,.0722));
  float shoulder=max(0.,Y-.79);
  color*=1.-(.31-.18*night)*shoulder/(1.34+shoulder);
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  vec3 film=gl_FragColor.rgb;
  float luma=dot(film,vec3(.22,.68,.1));
  film=mix(vec3(luma),film,1.008-.055*storm);
  film*=mix(vec3(.96,.98,1.),vec3(1.),smoothstep(.01,.3,luma));
  film*=mix(vec3(.93,1.,1.035),vec3(1.038,1.012,.984),smoothstep(.021,.43,luma));
  film=mix(film,film*vec3(.986,.981,.973)+vec3(.0029,.0033,.0043),1.-night);
  float injury=smoothstep(.025,.51,eccentric)*damage;
  film=mix(film,vec3(.84,.012,.009),injury*.68);
  gl_FragColor.rgb=max(vec3(.0005),film);
  #include <colorspace_fragment>
  float grit=hash(gl_FragCoord.xy+grain)-.5;
  ${highlightTransfer}
  gl_FragColor.rgb+=grit*.0105;
}
`

const tri=new THREE.BufferGeometry()
tri.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3))
const ortho=new THREE.OrthographicCamera(-1,1,1,-1,0,1)
type Uniforms={ [uniform:string]:THREE.IUniform }
const pass=(fragmentShader:string,uniforms:Uniforms,defines:Record<string,string>={})=>
  new THREE.ShaderMaterial({vertexShader,fragmentShader,defines,uniforms,depthTest:false,depthWrite:false})
// The eight offsets are centred as a group to keep the reticle stable.
const jitter=[[.0546875,-.166667],[-.1953125,.166667],[.3046875,-.388889],[-.3203125,-.055556],[.1796875,.277778],[-.0703125,-.277778],[.4296875,.055556],[-.3828125,.388889]]
const spot=new THREE.Vector3()
const dir=new THREE.Vector3()

export class Cinema {
  readonly renderer:THREE.WebGLRenderer
  readonly display:WideDisplay
  readonly software:boolean
  readonly useHDR:boolean
  private lens=new StillLens()
  private expose:THREE.ShaderMaterial
  private master:THREE.WebGLRenderTarget
  private gi:THREE.WebGLRenderTarget
  private last:THREE.WebGLRenderTarget
  private next:THREE.WebGLRenderTarget
  private integrate:THREE.ShaderMaterial
  private temporal:THREE.ShaderMaterial
  private lastJitter=new THREE.Vector2()
  private count=0
  private bloom:THREE.WebGLRenderTarget
  private horizontal:THREE.WebGLRenderTarget
  private highlights:THREE.ShaderMaterial
  private blur:THREE.ShaderMaterial
  private resolve:THREE.ShaderMaterial
  private screen:THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>
  private rp:THREE.Matrix4=new THREE.Matrix4()
  private previous:THREE.Matrix4=new THREE.Matrix4()
  private vp:THREE.Matrix4=new THREE.Matrix4()
  readonly actors?:ActorFlow
  private contact=new Contact()
  private air?:AirField
  private volume?:THREE.ShaderMaterial
  private field?:THREE.WebGLRenderTarget
  private meter?:THREE.WebGLRenderTarget
  private previousLight?:THREE.WebGLRenderTarget
  private measure?:THREE.ShaderMaterial
  private adapt?:THREE.ShaderMaterial
  liveLens=true
  private column?:THREE.WebGLRenderTarget
  sun?:THREE.DirectionalLight
  haze=0
  private fresh=true
  private w=0
  private h=0
  private seed=0
  damage=0
  boost=0
  focusDistance=0
  aperture=.0041
  sharpness=.53
  antialias=true
  exposure=1
  motionBlur=true
  blurFactor=1
  constructor(readonly canvas:HTMLCanvasElement,readonly quality:Quality,readonly cinematic=false, scene?:THREE.Scene) {
    const renderer=this.renderer=new THREE.WebGLRenderer({
      canvas,antialias:false,powerPreference:'high-performance',alpha:false,stencil:false,
      preserveDrawingBuffer:false
    })
    const gl=renderer.getContext(),extension=gl.getExtension('WEBGL_debug_renderer_info')
    const gpu=extension?gl.getParameter(extension.UNMASKED_RENDERER_WEBGL):''
    this.software=/swiftshader|llvmpipe|software rasterizer/i.test(gpu)
    renderer.shadowMap.enabled=quality!=='low'
    renderer.shadowMap.type=THREE.PCFSoftShadowMap
    renderer.toneMapping=THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure=EXPOSURE
    renderer.info.autoReset=false
    this.useHDR=quality!=='low' && renderer.extensions.has('EXT_color_buffer_float')
    this.display=new WideDisplay(renderer,canvas,this.cinematic&&this.useHDR)
    this.master=new THREE.WebGLRenderTarget(1,1,{
      minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,type:THREE.HalfFloatType,
      depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType),
      samples:0
    })
    this.bloom=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,type:THREE.HalfFloatType})
    this.horizontal=this.bloom.clone()
    this.last=this.bloom.clone()
    this.next=this.bloom.clone()
    this.gi=this.bloom.clone()
    if(this.useHDR&&this.cinematic){
      this.actors=new ActorFlow()
      if(scene)this.actors.bind(scene)
    }
    const props={
      ...this.actors?.uniforms,
      picture:{value:this.master.texture},depths:{value:this.master.depthTexture},
      sunUV:{value:new THREE.Vector2(-2,-2)},sunVisible:{value:0},
      texel:{value:new THREE.Vector2(1,1)},aspect:{value:1}
    }
    const precise=quality==='high'
    const planes={value:new THREE.Vector2(.1,6200)}
    const frustum={value:new THREE.Vector2(1,1)}
    const raw={value:this.master.texture}
    this.expose=pass(exposureStack,{picture:raw,history:{value:this.last.texture},sampleWeight:{value:1}})
    this.integrate=pass(indirectShader,{...props,picture:raw,planes,frustum,phase:{value:0}},precise?{FULL:'1'}:{})
    this.temporal=pass(temporalShader,{
      ...props,picture:raw,planes,reprojection:{value:this.rp},weight:{value:0},
      jitter:{value:new THREE.Vector2()},history:{value:this.last.texture}
    },this.actors?{ACTOR_FLOW:'1'}:{})
    if(this.cinematic&&this.useHDR){
      this.field=new THREE.WebGLRenderTarget(12,8,{depthBuffer:false,type:THREE.HalfFloatType,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter})
      this.meter=this.field.clone()
      this.meter.setSize(1,1)
      this.previousLight=this.meter.clone()
      this.measure=pass(meterTiles,{sourceFrame:raw,depthFrame:props.depths,planes})
      this.adapt=pass(meterIntegrate,{lastMeter:{value:this.previousLight.texture},cells:{value:this.field.texture},night:lightCycle.night,timeStep:{value:0},firstFrame:{value:1}})
      this.air=new AirField()
      this.column=this.bloom.clone()
      this.volume=pass(volumeShader,{...this.air.uniforms,planes,frustum,depths:props.depths})
    }
    this.highlights=pass(luminous,props)
    this.blur=pass(diffusion,{image:{value:this.bloom.texture},stepUV:{value:new THREE.Vector2()}})
    this.resolve=pass(finish,{...props,...lightCycle,...this.contact.uniforms,
      metering:{value:this.meter?.texture},liveLens:{value:1},extendedOutput:{value:0},
      uAir:{value:this.column?.texture},uAirSize:{value:new THREE.Vector2(1,1)},
      surfaceFilm:raw,eyeToWorld:{value:new THREE.Matrix4()},worldUp:{value:new THREE.Vector3()},puddleClock:skyCycle.clock,
      highlights:{value:this.bloom.texture},planes,frustum,indirect:{value:this.gi.texture},
      aperture:{value:.01},lightView:{value:new THREE.Vector3()},sharpness:{value:.3},dusk:skyCycle.dusk,
      damage:{value:0},boost:{value:0},shutter:{value:0},grain:{value:0},
      jitter:this.temporal.uniforms.jitter,hasLogDepth:{value:false},
      exposure:{value:1},focus:{value:0},reprojection:{value:this.rp}
    },this.air?{FULL:'1',VOLUME:'1',FILM_METER:'1',ACTOR_FLOW:'1'}:quality==='high'?{FULL:'1'}:{})
    this.screen=new THREE.Mesh(tri,this.highlights)
    this.screen.frustumCulled=false
  }
  resize(width:number,height:number,dpr=1) {
    const w=Math.max(2,Math.round(width*dpr)),h=Math.max(2,Math.round(height*dpr))
    if(w===this.w&&h===this.h)return
    this.w=w;this.h=h
    this.renderer.setSize(w,h,false)
    if(this.useHDR) {
      this.master.setSize(w,h)
      this.last.setSize(w,h)
      this.next.setSize(w,h)
      this.gi.setSize(Math.ceil(w/2),Math.ceil(h/2))
      if(this.column){
        const x=Math.ceil(w/3),y=Math.ceil(h/3)
        this.column.setSize(x,y)
        this.resolve.uniforms.uAirSize.value.set(x,y)
      }
      const bw=Math.ceil(w/4),bh=Math.ceil(h/4)
      this.bloom.setSize(bw,bh)
      this.horizontal.setSize(bw,bh)
      this.highlights.uniforms.texel.value.set(1/w,1/h)
    }
    this.fresh=true
  }
  // Compile dormant line, wing and combat variants in the same colour
  // space as the first real frame. Compiling against the default framebuffer
  // would create a different shader key for tone mapping on the HDR tiers.
  async prepare(scene:THREE.Scene,camera:THREE.PerspectiveCamera){
    const r=this.renderer,old=r.getRenderTarget()
    r.setRenderTarget(this.useHDR?this.master:null)
    const restore:Array<()=>void>=[]
    try{
      await r.compileAsync(scene,camera)
      // Metal can defer vertex layout and texture initialization until the
      // first draw. Exercise one instance of each dormant material offscreen.
      scene.traverse(obj=>{
        if(!obj.userData.firstFlight||obj.visible)return
        const batch=obj as THREE.InstancedMesh
        const count=batch.count
        if(batch.isInstancedMesh)batch.count=1
        obj.visible=true
        restore.push(()=>{
          obj.visible=false
          if(batch.isInstancedMesh)batch.count=count
        })
      })
      if(!this.useHDR){r.setScissor(0,0,1,1);r.setScissorTest(true)}
      r.render(scene,camera)
    }finally{
      if(!this.useHDR){r.setScissorTest(false);r.setScissor(0,0,this.w,this.h)}
      for(const f of restore)f()
      r.setRenderTarget(old)
    }
  }
  get cut(){return this.fresh}
  reset(){this.fresh=true}
  private blit(mat:THREE.ShaderMaterial,target:THREE.WebGLRenderTarget|null) {
    this.screen.material=mat
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.screen,ortho)
  }
  draw(scene:THREE.Scene,camera:THREE.PerspectiveCamera,dt:number,frame?:StillSample) {
    const r=this.renderer
    r.info.reset()
    const still=this.useHDR?frame:undefined
    const temporal=this.useHDR&&this.antialias&&!still
    if(this.fresh)this.count=0
    const [jx,jy]=temporal?jitter[this.count%8]:[0,0]
    const proj=camera.projectionMatrix
    const ox=proj.elements[8],oy=proj.elements[9]
    if(still){
      this.lens.begin(camera,this.w,this.h,this.focusDistance,this.aperture,still)
    }else if(temporal) {
      proj.elements[8]=ox+2*jx/this.w
      proj.elements[9]=oy+2*jy/this.h
      camera.projectionMatrixInverse.copy(proj).invert()
    }
    this.contact.prepare(scene,camera,this.useHDR&&this.quality==='high')
    r.setRenderTarget(this.useHDR?this.master:null)
    r.toneMappingExposure=EXPOSURE*(this.useHDR?1:this.exposure)
    try { r.render(scene,camera) } finally { if(still)this.lens.end(camera) }
    if(!this.useHDR)return
    this.actors?.capture(r,camera,this.w,this.h,this.fresh,!still&&(temporal||this.motionBlur))
    this.contact.capture(r,camera,this.quality==='high')
    const u=this.resolve.uniforms
    this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    this.rp.copy(this.vp).invert().premultiply(this.previous)
    this.previous.copy(this.vp)
    proj.elements[8]=ox
    proj.elements[9]=oy
    camera.projectionMatrixInverse.copy(proj).invert()
    u.frustum.value.set(1/proj.elements[0],1/proj.elements[5])
    u.sharpness.value=this.sharpness
    u.lightView.value.copy(SUN).transformDirection(camera.matrixWorldInverse)
    u.eyeToWorld.value.copy(camera.matrixWorld)
    u.worldUp.value.set(0,1,0).transformDirection(camera.matrixWorldInverse)
    spot.copy(SUN).multiplyScalar(2500).add(camera.position).project(camera)
    const dot=camera.getWorldDirection(dir).dot(SUN)
    u.sunVisible.value=(1-lightCycle.night.value)*(1-lightCycle.storm.value)*THREE.MathUtils.smoothstep(dot,.6,.88)
    u.sunUV.value.set(.5+spot.x*.5,.5+spot.y*.5)
    u.aspect.value=camera.aspect
    u.planes.value.set(camera.near,camera.far)
    u.damage.value=this.damage
    u.boost.value=this.boost
    u.shutter.value=this.motionBlur&&!this.fresh?Math.min(.6,.0075/Math.max(.001,dt))*this.blurFactor:0
    u.hasLogDepth.value=temporal
    // Reprojection includes the jitter on both frames. Remove it from
    // physical velocities so a static view never opens a moving shutter.
    u.jitter.value.copy(this.lastJitter)
    this.lastJitter.set(jx/this.w,jy/this.h)
    u.jitter.value.sub(this.lastJitter)
    u.grain.value=++this.seed%256
    u.focus.value=this.focusDistance
    u.exposure.value=this.exposure
    u.aperture.value=still?0:this.aperture
    if(this.adapt&&this.measure&&this.field&&this.meter&&this.previousLight){
      u.liveLens.value=this.liveLens?1:0
      if(this.liveLens){
        this.blit(this.measure,this.field)
        this.adapt.uniforms.firstFrame.value=this.fresh?1:0
        this.adapt.uniforms.timeStep.value=THREE.MathUtils.clamp(dt,0,.12)
        this.adapt.uniforms.lastMeter.value=this.previousLight.texture
        this.blit(this.adapt,this.meter)
        u.metering.value=this.meter.texture
        const old=this.previousLight
        this.previousLight=this.meter
        this.meter=old
      }
    }
    this.integrate.uniforms.phase.value=this.count%8
    this.blit(this.integrate,this.gi)
    if(still||temporal) {
      if(still){
        const t=this.expose.uniforms
        t.sampleWeight.value=1/(1+still.index)
        t.history.value=this.last.texture
        this.blit(this.expose,this.next)
      }else{
        const t=this.temporal.uniforms
        t.weight.value=this.fresh?0:Math.min(.896,1-1/(this.count+1))
        t.history.value=this.last.texture
        this.blit(this.temporal,this.next)
      }
      u.picture.value=this.next.texture
      const old=this.last
      this.last=this.next
      this.next=old
    } else u.picture.value=this.master.texture
    if(this.air&&this.volume&&this.column&&this.sun){
      this.air.update(camera,this.sun,this.haze)
      this.blit(this.volume,this.column)
    }
    this.count++
    this.blit(this.highlights,this.bloom)
    this.blur.uniforms.image.value=this.bloom.texture
    this.blur.uniforms.stepUV.value.set(1/this.bloom.width,0)
    this.blit(this.blur,this.horizontal)
    this.blur.uniforms.image.value=this.horizontal.texture
    this.blur.uniforms.stepUV.value.set(0,1/this.bloom.height)
    this.blit(this.blur,this.bloom)
    const encode=this.display.active&&this.liveLens&&!still
    u.extendedOutput.value=encode?1:0
    this.blit(this.resolve,null)
    if(!this.display.present(encode)){
      u.extendedOutput.value=0
      this.blit(this.resolve,null)
    }
    this.fresh=!!still&&still.index===still.count-1
  }
  dispose(){
    this.expose.dispose()
    for(const x of [this.master,this.bloom,this.horizontal,this.gi,this.last,this.next,this.integrate,this.temporal,this.highlights,this.blur,this.resolve])x.dispose()
    this.actors?.dispose()
    this.contact.dispose()
    this.measure?.dispose();this.adapt?.dispose()
    this.field?.dispose();this.meter?.dispose();this.previousLight?.dispose()
    this.column?.dispose();this.air?.dispose();this.volume?.dispose()
    this.display.dispose()
    this.renderer.dispose()
  }
}
