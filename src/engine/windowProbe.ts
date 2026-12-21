import * as T from 'three'
import {lightCycle,skyCycle} from '../environment'
import {districtUniforms} from '../city/district'
import {bayLookupGLSL,buildingReflectionMaps} from '../city/material'
import {districtTraceGLSL} from '../city/trace'
import {radianceUniforms} from '../hero/radiance'

/** Equal areas on a sphere have equal weight in the window integration.
 * Subdivide longitude uniformly and sample sin(elevation), not elevation. */
const directions=/* glsl */ `
  vec3 directionAt(vec2 st) {
    float phi=6.28318530718*(st.x-.5);
    float h=2.*st.y-1.;
    float r=sqrt(max(0.,1.-h*h));
    return vec3(r*cos(phi),h,r*sin(phi));
  }
`

// Trace from shoulder height into the same moving district tree used by
// the visor. Reconstruct the pattern of floors, suites, mullions and lamps
// with the building's parcel seed. An intervening roof ends the ray too.
const collect=/* glsl */ `
  uniform highp sampler2D uDistrictPlanes;
  uniform highp sampler2D uBays;
  uniform vec4 uDistrictOrigin;
  uniform vec3 hCityCenter;
  uniform float night,storm,dusk;
  ${directions}
  ${districtTraceGLSL}
  ${bayLookupGLSL}
  vec3 sampleWindow(vec3 ray) {
    vec3 hit,n;
    vec4 metric;
    float style,parcel;
    float distanceToWall=districtRay(hCityCenter,ray,.135,hit,n,metric,style,parcel);
    vec3 sky=mix(vec3(.041,.046,.061),vec3(.105,.189,.348),smoothstep(-.08,.68,ray.y));
    sky=mix(sky,vec3(.039,.027,.021),smoothstep(0.,.57,-ray.y));
    sky*=1.-.36*storm;
    if(style<0.)return sky;
    // Displays have their own polygonal area integration, independent of
    // the tree. A closed roof receives dim secondary bounce only.
    vec3 base=mix(vec3(.013,.011,.012),vec3(.021,.026,.038),smoothstep(0.,1.,ray.y));
    if(style>=64.||n.y>.5||style>=40.)return base;
    float bays=max(1.,floor(2.*metric.z/max(.05,metric.x)+.5));
    vec2 uv=vec2((hit.x/metric.z*.5+.5)*bays,hit.y/max(.05,metric.y));
    vec2 atlas=(vec2(mod(style,8.),7.-floor(style/8.))+.0416667)*.125;
    float footprint=distanceToWall*.081/max(1.,metric.x)/max(.28,-dot(n,ray));
    float lod=clamp(log2(max(.003,footprint)*144.),.6,5.8);
    float coverage=clamp((1.-textureLod(uBays,bayUV(atlas,uv,.08),lod).a)*2.008,0.,1.);
    bool curtain=style>=16.&&style<24.;
    float floorNum=floor(metric.w/max(metric.y,.05)+.5)-floor(uv.y);
    float facade=parcel+floor(dot(n.xz,vec2(43.,67.))+.5)*.17+bays*.083;
    vec3 floorPlan=roomRand(vec3(parcel+1.5,floorNum,17.));
    float unitWidth=curtain?floor(2.+floorPlan.x*7.):floor(1.+floorPlan.x*2.82);
    float tenancy=floor(floor(uv.x)/unitWidth+floorPlan.y);
    vec3 suite=roomRand(vec3(tenancy,floorNum,facade));
    vec3 r=roomRand(vec3(floor(uv.x)+.43,floorNum,facade+.59));
    float lamps=mix(r.x,suite.x,curtain?.73:.23);
    float schedule=.064*storm+dusk*.156+night*(curtain?.20:.268);
    float occupied=smoothstep(.78,.956,lamps+schedule);
    if(curtain){
      float litFloor=smoothstep(.83,1.,floorPlan.z+schedule*.55);
      occupied=max(occupied,litFloor*(.58+.31*r.z));
      occupied*=mix(.17,1.,smoothstep(.08,.31,floorPlan.z));
    }
    occupied*=1.-.21*night*fract(parcel*.5357);
    float cool=smoothstep(curtain?.44:.71,.89,mix(r.z,suite.z,curtain?.92:.48));
    vec3 lamp=mix(vec3(1.,.48,.195),vec3(.74,.85,1.),cool);
    // At distance a ray subtends several rooms. Use a floor average
    // instead of aliasing a single bright office across the whole suit.
    float far=smoothstep(.33,2.88,footprint);
    vec3 source=mix(occupied*lamp,(.067+.26*night+.13*dusk)*vec3(1.,.67,.42),far);
    float edge=smoothstep(116.,242.,distanceToWall);
    return mix(base+coverage*source*1.48,sky,edge);
  }
  void main(){
    gl_FragColor=vec4(sampleWindow(directionAt(gl_FragCoord.xy/vec2(64.,32.))),1.);
  }
`

// First-order camera motion never enters this filter. World normals sample
// two spherical lobes, even when a building goes off the edge of the screen.
const integrate=/* glsl */ `
  uniform highp sampler2D rays;
  uniform highp sampler2D previous;
  uniform float blendIn;
  ${directions}
  void main(){
    bool spec=gl_FragCoord.y>=16.;
    vec3 normal=directionAt(vec2(gl_FragCoord.x,mod(gl_FragCoord.y,16.))/vec2(32.,16.));
    vec3 c=vec3(0.);
    float area=0.;
    for(int y=0;y<8;y++)for(int x=0;x<16;x++){
      vec3 axis=directionAt((vec2(x,y)+.5)/vec2(16.,8.));
      float w=max(0.,dot(normal,axis));
      if(spec){w*=w;w*=w;w*=w;w*=w;}
      c+=texelFetch(rays,ivec2(x,y),2).rgb*w;
      area+=w;
    }
    c/=max(.001,area);
    if(blendIn<1.)c=mix(texelFetch(previous,ivec2(gl_FragCoord.xy),0).rgb,c,blendIn);
    gl_FragColor=vec4(c,1.);
  }
`

const output=(width:number,rays=false)=>new T.WebGLRenderTarget(width,32,{
  type:T.HalfFloatType,depthBuffer:false,generateMipmaps:rays,
  minFilter:rays?T.LinearMipmapLinearFilter:T.LinearFilter,
  wrapS:T.RepeatWrapping
})
const pass=(fragmentShader:string,uniforms:Record<string,T.IUniform>)=>new T.ShaderMaterial({
  uniforms,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader,depthTest:false,depthWrite:false,toneMapped:false
})

export class WindowProbe {
  readonly rays=output(64,true)
  private field=output(32)
  private spare=output(32)
  private readonly gather=pass(collect,{
    ...districtUniforms,uBays:buildingReflectionMaps.uBays,hCityCenter:radianceUniforms.hCityCenter,
    night:lightCycle.night,storm:lightCycle.storm,dusk:skyCycle.dusk
  })
  private readonly filter=pass(integrate,{
    rays:{value:this.rays.texture},previous:{value:this.field.texture},blendIn:{value:1}
  })
  private readonly camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
  private readonly quad=new T.Mesh(new T.PlaneGeometry(2,2),this.gather)
  private last=new T.Vector3()
  private age=0
  private live=false
  private phase=-1

  constructor(){this.quad.frustumCulled=false}

  draw(r:T.WebGLRenderer,p:T.Vector3,dt:number){
    const u=radianceUniforms,night=lightCycle.night.value
    const gain=night+.135*skyCycle.dusk.value+.12*lightCycle.storm.value
    if(gain<.003||!buildingReflectionMaps.uBays.value||districtUniforms.uDistrictPlanes.value.image.width<4){
      u.hCityWeight.value=0
      this.live=false
      return
    }
    const d=this.last.distanceTo(p)
    const cut=!this.live||d>25||Math.abs(gain-this.phase)>.19
    this.age+=dt
    if(!cut&&this.age<.18&&(this.age<1/32||d<.17))return
    this.phase=gain
    this.last.copy(p)
    u.hCityCenter.value.copy(p).y+=1.21
    const saved=r.getRenderTarget()
    try{
      this.quad.material=this.gather
      r.setRenderTarget(this.rays)
      r.render(this.quad,this.camera)
      this.filter.uniforms.blendIn.value=cut?1:1-Math.exp(-this.age*21)
      this.filter.uniforms.previous.value=this.field.texture
      this.quad.material=this.filter
      r.setRenderTarget(this.spare)
      r.render(this.quad,this.camera)
    }finally{
      r.setRenderTarget(saved)
    }
    const prev=this.field
    this.field=this.spare
    this.spare=prev
    u.hCityField.value=this.field.texture
    u.hCityWeight.value=gain*1.12
    this.live=true
    this.age=0
  }

  dispose(){
    if(radianceUniforms.hCityField.value===this.field.texture){
      radianceUniforms.hCityField.value=null
      radianceUniforms.hCityWeight.value=0
    }
    this.rays.dispose();this.field.dispose();this.spare.dispose()
    this.gather.dispose();this.filter.dispose();this.quad.geometry.dispose()
  }
}
