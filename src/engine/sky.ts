import { weatherAt, wetRoad } from './weather'
import { SKY_SCATTERING } from './radiance'
import * as THREE from 'three'
import { createLights, SUN, FOG_COLOR, SUN_COLOR, HEMI_POWER, SUN_POWER, FOG_DENSITY, SKY_COLOR, GROUND_COLOR, lightCycle, skyCycle, type Quality } from '../environment'

export type Weather='afternoon'|'sunset'|'night'|'rain'|'thunder'|'fog'|'cycle'
const vertexShader=/* glsl */`
varying vec3 vRay;
void main(){
  vRay=position;
  vec4 pos=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  gl_Position=pos.xyww;
}
`
const fragmentShader=/* glsl */`
#include <common>
varying vec3 vRay;
uniform vec3 sun;
uniform vec3 haze;
uniform float night;
uniform float storm;
uniform float flash;
${SKY_SCATTERING}
float hash(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
void main(){
  vec3 ray=normalize(vRay);
  float up=saturate(ray.y);
  float scatter=saturate(dot(ray,sun));
  float footprint=max(length(dFdx(ray)),length(dFdy(ray)));
  float lod=clamp(log2(max(1.,footprint*825.)),.0,4.);
  vec3 sky=reflectedSky(ray,sun,haze,lod);
  vec2 p=ray.xz*510./max(.12,ray.y);
  float star=step(.997,hash(floor(p)))*(1.-smoothstep(.05,.55,length(fract(p)-.5)));
  sky+=star*.36*night*smoothstep(.08,.35,up);
  sky+=flash*vec3(.52,.65,.8);
  // Apparent solar diameter is 0.53 degrees, broadened by the bloom pass.
  float arc=length(ray-sun);
  float disc=1.-smoothstep(.00463-.55*footprint,.00463+.55*footprint,arc);
  float corona=exp(-1000.*max(0.,1.-scatter));
  sky+=(1.-.999*storm)*(disc*mix(vec3(38.,29.,15.),vec3(2.7,2.95,3.2),night)+corona*mix(vec3(1.15,.86,.54),vec3(.045,.062,.099),night));
  gl_FragColor=vec4(sky,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const neutral=new THREE.Color(0xffffff)
const daySky=new THREE.Color(SKY_COLOR)
const dayGround=new THREE.Color(GROUND_COLOR)
const daySun=new THREE.Color(SUN_COLOR)
const dayFog=new THREE.Color(FOG_COLOR)
const blueSky=new THREE.Color(0x93bcff)
const blueSun=new THREE.Color(0x78b9ff)
const sunsetSun=new THREE.Color(0xffb16b)
const sunsetFog=new THREE.Color(0xaf8c83)
const cloudFog=new THREE.Color(0x748697)
const nightFog=new THREE.Color(0x182942)
const pavement=new THREE.Color(0x6881ab)

async function reflectionProbe(){
  const response=await fetch('/world/canary.ibl')
  if(!response.ok||!response.body)throw new Error('Missing lighting probe')
  const raw=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const tex=new THREE.DataTexture(new Uint16Array(raw),512,256,THREE.RGBAFormat,THREE.HalfFloatType)
  tex.mapping=THREE.EquirectangularReflectionMapping
  tex.colorSpace=THREE.LinearSRGBColorSpace
  tex.flipY=true
  tex.magFilter=tex.minFilter=THREE.LinearFilter
  tex.needsUpdate=true
  return tex
}
const damp=(from:number,to:number,a:number)=>Math.abs(from-to)<1e-4?to:from+(to-from)*a
export class Sky {
  readonly key:THREE.DirectionalLight
  readonly hemi:THREE.HemisphereLight
  private readonly dome:THREE.Mesh<THREE.BoxGeometry,THREE.ShaderMaterial>
  private readonly rain:THREE.LineSegments<THREE.BufferGeometry,THREE.ShaderMaterial>
  private readonly fog:THREE.FogExp2
  private readonly textures:THREE.Texture[]=[]
  private lastFlash=0
  private nextFlash=6
  private time=0
  dayTime=0
  private stormTime=0
  private night=0
  private storm=0
  private dusk=0
  private center=new THREE.Vector3()
  private side=new THREE.Vector3().crossVectors(SUN,new THREE.Vector3(0,1,0)).normalize()
  private up=new THREE.Vector3().crossVectors(this.side,SUN).normalize()
  weather:Weather='afternoon'
  ready:Promise<void>
  thunder?:()=>void
  darken=0
  haze=0
  constructor(private scene:THREE.Scene,private quality:Quality,cinematic=false) {
    const {key,hemi}=createLights(scene)
    this.key=key
    this.hemi=hemi
    this.fog=scene.fog as THREE.FogExp2
    scene.background=null
    if(cinematic){
      key.shadow.mapSize.set(4096,4096)
      key.shadow.normalBias=.092
      key.shadow.bias=-.000092
    }
    if(quality==='medium')key.shadow.mapSize.set(1536,1536)
    if(quality==='low')key.castShadow=false
    const loader=new THREE.TextureLoader()
    const sources=['summer','horizon','storm']
    const promises=sources.map((file)=>loader.loadAsync('/world/'+file+'.webp').then(t=>{
      t.wrapS=THREE.RepeatWrapping
      this.textures.push(t)
      return t
    }))
    const uniforms={
      ...skyCycle,
      sun:{value:SUN}, haze:{value:this.fog.color},...lightCycle,
      flash:{value:0}
    }
    const material=new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader,
      depthWrite:false,depthTest:false,side:THREE.BackSide})
    this.dome=new THREE.Mesh(new THREE.BoxGeometry(2,2,2),material)
    this.dome.frustumCulled=false
    this.dome.renderOrder=-1000
    this.dome.name='High clouds'
    this.rain=buildRain(quality)
    this.rain.name='Rain curtain'
    scene.add(this.dome,this.rain)
    this.ready=Promise.all([
      ...promises,reflectionProbe()
    ]).then(([sky,gold,rain,probe])=>{
      uniforms.uCloud.value=sky
      uniforms.uGold.value=gold
      uniforms.uStorm.value=rain
      scene.environment=probe
      scene.environmentRotation.y=2.28
      this.textures.push(probe)
    })
  }

  set(value:Weather,instant=false){
    this.weather=value
    if(instant)this.applyLight(1)
  }
  private applyLight(a:number,flash=0) {
    const phase=weatherAt(this.weather,this.dayTime)
    this.night=damp(this.night,Math.max(this.darken,phase.night),a)
    this.storm=damp(this.storm,Math.max(this.darken*.82,phase.rain),a)
    this.dusk=damp(this.dusk,phase.gold,a)
    const morning=this.weather==='cycle'?.72*Math.exp(-Math.pow(((this.dayTime%1440)-1215)/96,2)):0
    this.haze=damp(this.haze,this.weather==='fog'?1:morning,a)
    const {night,storm,dusk,hemi,key,fog}=this
    lightCycle.night.value=night
    lightCycle.storm.value=storm
    this.dome.material.uniforms.dusk.value=dusk
    this.dome.material.uniforms.flash.value=flash
    // In the blackout, cold light breaks through the high cloud deck.
    // Preserve the shadowed red and blue suit against the unlit park.
    const moon=night*this.darken
    hemi.intensity=.45*moon+HEMI_POWER*(1-.71*night)*(1-.15*storm)*(1-.18*dusk)+flash*1.25
    hemi.color.copy(daySky).lerp(blueSky,dusk*.38+night*.62)
    hemi.groundColor.copy(dayGround).lerp(pavement,.75*night+.14*storm)
    key.color.copy(daySun).lerp(sunsetSun,dusk).lerp(neutral,storm).lerp(blueSun,night)
    key.intensity=.47*moon+SUN_POWER*(1-.73*night)*(1-.85*storm)*(1+.31*dusk)+flash*2.8
    this.scene.environmentIntensity=.121*moon+.42*(1-.68*night)*(1-.32*storm)
    fog.color.copy(dayFog).lerp(sunsetFog,dusk).lerp(cloudFog,storm).lerp(nightFog,night)
    fog.color.lerp(cloudFog,.48*this.haze)
    key.intensity*=1-.38*this.haze
    fog.color.lerp(neutral,flash*.41)
    fog.density=FOG_DENSITY*(1+.63*storm-.16*night+4.4*this.haze)*(this.quality==='low'?1.35:1)
  }
  update(dt:number,pos:THREE.Vector3,camera:THREE.PerspectiveCamera){
    this.time+=dt
    let flash=0
    if(this.weather==='thunder'||this.weather==='cycle'&&this.night>.8&&this.storm>.65) {
      this.stormTime+=dt
      if(this.stormTime>this.nextFlash){
        this.lastFlash=this.stormTime
        this.nextFlash=this.stormTime+7+Math.random()*15
        this.thunder?.()
      }
      const age=this.stormTime-this.lastFlash
      if(this.lastFlash>0) flash=.46*Math.exp(-age*6)*(.6+.4*Math.cos(age*33))
    }
    this.applyLight(1-Math.exp(-dt*2.1),flash)
    lightCycle.wet.value=this.weather==='cycle'
      ?wetRoad(lightCycle.wet.value,this.storm,this.night,dt):this.storm
    this.dome.material.uniforms.clock.value=this.time%7000
    const c=this.center.copy(pos)
    // Anchor the light to the shadow texel grid to keep fine architecture stable.
    const pitch=376/this.key.shadow.mapSize.x
    const u=c.dot(this.side), v=c.dot(this.up)
    c.addScaledVector(this.side,Math.round(u/pitch)*pitch-u)
    c.addScaledVector(this.up,Math.round(v/pitch)*pitch-v)
    this.key.target.position.copy(c)
    this.key.position.copy(c).addScaledVector(SUN,400)
    this.rain.visible=this.storm>.01
    if(this.rain.visible) {
      this.rain.position.copy(camera.position)
      this.rain.material.uniforms.t.value=this.time%500
    }
  }
  dispose() {
    for(const mesh of [this.dome,this.rain]) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    this.scene.environment=null
    this.key.shadow.dispose()
    this.key.removeFromParent()
    this.key.target.removeFromParent()
    this.hemi.removeFromParent()
    for(const t of this.textures)t.dispose()
  }
}

function buildRain(quality:Quality) {
  const n=quality==='high'?6100:quality==='medium'?3400:1700
  const g=new THREE.BufferGeometry()
  const p=new Float32Array(n*6),f=new Float32Array(n*2)
  for(let i=0;i<n;i++){
    for(let j=0;j<3;j++)p[i*6+j]=p[i*6+3+j]=Math.random()*42
    f[i*2]=0
    f[i*2+1]=.6+Math.random()*.72
  }
  g.setAttribute('position',new THREE.BufferAttribute(p,3))
  g.setAttribute('len',new THREE.BufferAttribute(f,1))
  const mat=new THREE.ShaderMaterial({
    uniforms:{...lightCycle,t:{value:0}},transparent:true,depthWrite:false,
    vertexShader:`
    attribute float len;
    uniform float t;
    varying float weight;
    void main(){
      vec3 local=mod(position-cameraPosition+vec3(4.2,-23.,1.45)*t,42.)-21.;
      vec3 mv=mat3(viewMatrix)*(local-vec3(.14,-.82,.055)*len);
      gl_Position=projectionMatrix*vec4(mv,1.);
      weight=smoothstep(.65,3.,-mv.z)*(1.-smoothstep(7.,20.,-mv.z))*(len+.16);
    }`,
    fragmentShader:`
    uniform float storm,night;
    varying float weight;
    void main(){
      gl_FragColor=vec4(vec3(.55,.72,.94)*(1.-night*.5),.25*weight*storm);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  })
  const rain=new THREE.LineSegments(g,mat)
  rain.frustumCulled=false
  return rain
}
