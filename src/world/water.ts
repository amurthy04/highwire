import * as THREE from 'three'
import type { GeoTile, GeoPolygon } from '../geo/types'
import { clipTerrainTriangle, coastAt, waterDatum } from '../terrain'
import { FOG_COLOR,lightCycle,skyCycle,SUN,type Quality } from '../environment'
import { SKY_SCATTERING } from '../engine/radiance'
import { districtGLSL,districtUniforms } from '../city/district'
import { contains } from './spatial'

const vertexShader=/* glsl */`
#include <common>
#include <fog_pars_vertex>
varying vec3 world;
varying vec4 reflection;
attribute vec2 shelter;
varying float vShelter;
varying float vBankWidth;
uniform mat4 mirror;
void main(){
  world=position;
  vShelter=shelter.x;
  vBankWidth=shelter.y;
  vec4 mvPosition=viewMatrix*vec4(position,1.);
  reflection=mirror*vec4(position,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}
`
const fragmentShader=/* glsl */`
#include <common>
#include <fog_pars_fragment>
varying vec3 world;
varying vec4 reflection;
varying float vShelter;
varying float vBankWidth;
uniform sampler2D waves;
uniform sampler2D planar;
uniform vec3 sun, haze;
uniform float reflectivity;
uniform float waterLine;
uniform float night, storm;
uniform float waveTime, wake;
uniform vec3 hero;
// xz position, seconds since passage, strength
uniform vec4 trail[8];
${SKY_SCATTERING}
${districtGLSL}

// Approximate reflected building silhouettes beyond the planar capture.
// Use the measured roof and local mean to soften gaps between samples.
float shoreline(vec3 ray,float distanceToBank) {
  vec3 p=world+ray*distanceToBank;
  vec2 uv=districtUV(p.xz);
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  vec3 mass=textureLod(uDistrictMap,uv,0.).rgb;
  float height=max(510.*mass.r,190.*mass.b);
  float gap=height-max(0.,p.y-uDistrictFloor);
  return (1.-smoothstep(.39,.49,edge))*smoothstep(1.,6.+distanceToBank*.06,gap);
}

float disturbance(inout vec2 slope,float chop,float footprint) {
  vec2 fromHero=world.xz-hero.xz;
  float ds=length(fromHero);
  if(ds>18. || wake<=0.)return 0.;
  vec2 radial=fromHero/max(.01,ds);
  // Break up the bow wave and foam using independent, advected bands.
  // Explicit footprints avoid derivative seams at the disturbance bounds.
  float mip=clamp(log2(1.+footprint*154.),0.,7.);
  vec3 swirl=textureLod(waves,world.xz*.38+vec2(.058,-.071)*waveTime,mip).rgb-.5;
  vec2 bubbles=textureLod(waves,world.zx*1.36+swirl.rg*.13-vec2(.125,.06)*waveTime,mip+1.55).rg-.5;
  float grains=swirl.g+.81*bubbles.y+.53*chop;
  float flakes=smoothstep(-.18,.28,grains);
  float ripple=sin(ds*12.8-7.35*waveTime+chop*1.65+swirl.b*1.91);
  float packet=.65+.35*sin(ds*5.8-3.3*waveTime);
  slope+=radial*(.095*ripple*packet*exp(-ds*1.19)*wake);
  float foam=.12*flakes*smoothstep(.4,1.,ripple)*exp(-ds*1.76);
  // Find the closest point on the path, keeping the wake tied to the
  // actual turn instead of pivoting old waves around a new heading.
  float best=400.,age=1.,energy=0.;
  vec2 across=vec2(0.);
  vec4 a=trail[0];
  for(int i=1;i<8;i++){
    vec4 b=trail[i];
    vec2 edge=b.xy-a.xy;
    float t=saturate(dot(world.xz-a.xy,edge)/max(.0001,dot(edge,edge)));
    vec4 point=mix(a,b,t);
    vec2 off=world.xz-point.xy;
    float r2=dot(off,off);
    if(r2<best){best=r2;age=point.z;energy=point.w;across=off;}
    a=b;
  }
  float r=sqrt(best);
  float power=energy*(1.-smoothstep(.14,.69,age));
  float crest=r-(.28+age*(.84+2.76*energy))+.38*chop+.42*swirl.r+.17*bubbles.x;
  float ring=exp(-15.*crest*crest);
  float wash=exp(-2.25*r)*(.8+.78*swirl.b);
  slope+=power*(across/max(.05,r)*(.24*ring-.095*wash)+(.38*swirl.rg+.31*bubbles)*(wash+ring));
  foam+=power*(.85*ring+.56*wash)*(.1+.96*flakes)*(.92+chop);
  return wake*saturate(foam);
}

void main(){
  vec3 delta=cameraPosition-world;
  vec3 v=normalize(delta);
  float d=length(delta);
  // Pixel footprint in metres. Resolve close ripples and integrate their
  // missing slope variance into the sun lobe as the camera climbs.
  float footprint=max(length(dFdx(world.xz)),length(dFdy(world.xz)));
  vec2 p=world.xz;
  vec3 fetch=texture2D(waves,p*.00082+vec2(.00052,-.0004)*waveTime).rgb-.5;
  vec3 swell=texture2D(waves,p*.00471+vec2(.0058,.0062)*waveTime).rgb-.5;
  vec2 current=swell.rg*.067+fetch.rg*.13;
  vec3 run=texture2D(waves,p*.02381+vec2(.011,-.032)*waveTime+current).rgb-.5;
  vec3 chop=texture2D(waves,p.yx*.067+vec2(-.054,-.029)*waveTime+current.yx).grb-.5;
  float wind=clamp(.97+fetch.b*.61+fetch.r*.44,.7,1.31);
  vec2 slope=run.rg*.27+chop.rg*.175+swell.rg*.159+fetch.rg*.075;
  #ifndef RIVER_LOW
    vec2 capillary=texture2D(waves,p*.237+vec2(.077,-.062)*waveTime+run.rg*.15).rg-.5;
    slope+=capillary*(.068+.088*storm)*(1.-smoothstep(.11,.45,footprint));
  #endif
  slope*=wind*(1.+.69*storm)*(1.-.54*vShelter);
  float foam=disturbance(slope,run.b+chop.r,footprint);
  vec3 normal=normalize(vec3(slope.x,1.,slope.y));
  vec3 r=reflect(-v,normal);
  float grazing=1.-saturate(dot(normal,v));
  float fresnel=.02037+.97963*pow(grazing,5.);
  float blur=smoothstep(.12,3.8,footprint);
  float spread=max(length(dFdx(r)),length(dFdy(r)));
  float lod=clamp(log2(4.4+spread*230.+footprint*1.9)+.96*storm,2.,6.6);
  vec3 sky=reflectedSky(r,sun,haze,lod);
  vec2 indirect=districtLight(world);
  // Wind and wave facets integrate shadows from the surrounding water.
  // Keep a softer transition in shade and bounce blue light off the sky.
  float penumbra=min(7.,2.+footprint*3.);
  vec2 offset=slope*.4+vec2(.88,.53)*penumbra;
  vec3 a=vec3(offset.x,0.,offset.y),b=vec3(-offset.y,0.,offset.x);
  float pen=1.45*indirect.y+districtLight(world+a).y+districtLight(world-a).y;
  pen+=districtLight(world+b).y+districtLight(world-b).y;
  indirect.y=.43+.57*(pen/5.45);
  float mirrorWeight=0.;
  #ifndef RIVER_LOW
    if(reflectivity>0. && reflection.w>.01){
      vec2 uv=reflection.xy/reflection.w*.5+.5;
      uv+=slope*(.034+.48/max(2.,d));
      float margin=max(abs(uv.x-.5),abs(uv.y-.5));
      mirrorWeight=reflectivity*(1.-smoothstep(.412,.495,margin));
      mirrorWeight*=1.-smoothstep(.48,3.5,abs(world.y-waterLine));
      float mirrorMip=clamp(.35+blur*.72+storm*.56+spread*9.,0.,2.65);
      sky=mix(sky,textureLod(planar,clamp(uv,vec2(.001),vec2(.999)),mirrorMip).rgb,mirrorWeight);
    }
  #endif
  float reach=1.-smoothstep(.3,.64,r.y);
  if(reach>0. && mirrorWeight<1.){
    float skyline=max(shoreline(r,27.),shoreline(r,81.));
    skyline=max(skyline,max(shoreline(r,211.),shoreline(r,496.)));
    vec3 bank=mix(vec3(.052,.074,.082),vec3(.02,.027,.038),night);
    sky=mix(sky,bank,.72*skyline*reach*(1.-mirrorWeight));
  }
  vec3 reeds=vec3(.048,.078,.051)*(.97+1.6*slope.y)*(1.-night*.87);
  sky=mix(sky,reeds,vShelter);
  float streak=saturate(.42+fetch.b*.68+swell.b*.28+run.b*.18);
  vec3 bulk=mix(vec3(.006,.037,.052),vec3(.031,.09,.091),streak);
  bulk=mix(bulk,vec3(.021,.057,.043)*(.96+1.75*slope.x),vShelter);
  bulk*=indirect.x*(.68+.32*indirect.y)*(1.-night*.877)*(1.-storm*.32);
  vec3 surface=mix(bulk,sky,.062+.865*fresnel);
  // Distribution of unresolved normal slopes around the half vector.
  // Broaden the glint at range while conserving the reflected energy.
  vec2 halfSlope=(sun.xz+v.xz)/max(.065,sun.y+v.y)-slope;
  float variance=.0017+.0037*blur+.0048*storm;
  float glint=variance/(variance+dot(halfSlope,halfSlope));
  float shine=glint*glint*(.0056/variance)*(1.-vShelter)*(1.-storm)*indirect.y;
  vec3 tint=mix(vec3(1.3,1.075,.78),vec3(1.65,.76,.33),dusk);
  surface+=shine*mix(tint,vec3(.069,.102,.175),night);
  // Viewed edge-on, a narrow inland reach may only cover a couple of
  // pixels. Blend in the reflected banks as they fill the pixel footprint.
  // Open water, coastal reflections and the close wake retain full detail.
  float unresolved=smoothstep(.045,.31,footprint/max(12.,vBankWidth));
  unresolved*=smoothstep(245.,930.,d)*smoothstep(1.,8.,world.y);
  unresolved*=1.-smoothstep(150.,340.,vBankWidth);
  surface=mix(surface,mix(bulk,sky,.065),unresolved);
  surface=mix(surface,vec3(.52,.69,.73)*(1.-night*.73),foam);
  gl_FragColor=vec4(surface,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`
function triangles(poly:GeoPolygon) {
  const rings:THREE.Vector2[][]=[[]]
  for(let i=0;i<poly.points.length;i+=2) {
    if(poly.holes?.includes(i/2))rings.push([])
    rings[rings.length-1].push(new THREE.Vector2(poly.points[i],poly.points[i+1]))
  }
  return THREE.ShapeUtils.triangulateShape(rings[0],rings.slice(1))
}
/** Twice the area divided by the perimeter approximates the width of
 * long ribbons of water. Leave open rivers and harbors fully reflective. */
export function streamBanks(poly:GeoPolygon) {
  const p=poly.points, n=(poly.holes?.[0]??p.length/2)*2
  let area=0,length=0
  for(let i=0,j=n-2;i<n;j=i,i+=2) {
    area+=p[j]*p[i+1]-p[i]*p[j+1]
    length+=Math.hypot(p[i]-p[j],p[i+1]-p[j+1])
  }
  const width=Math.abs(area)/Math.max(.01,length)
  return {width,shelter:.97*(1-THREE.MathUtils.smoothstep(width,3,13))}
}
export function streamShelter(poly:GeoPolygon) {return streamBanks(poly).shelter}
export class Water {
  private group=new THREE.Group()
  private cells=new Map<GeoTile,THREE.Mesh>()
  private mirrorCamera=new THREE.PerspectiveCamera()
  private target:THREE.WebGLRenderTarget
  private shader:THREE.ShaderMaterial
  private sampleAge=0
  private inWater=false
  private timer=0
  private frame=0
  private near=false
  private pivot=new THREE.Vector3()
  private aim=new THREE.Vector3()
  readonly ready:Promise<void>
  constructor(private scene:THREE.Scene,private quality:Quality){
    scene.add(this.group)
    this.group.name='Harbors, rivers and lakes'
    const width=quality==='high'?1024:640
    this.target=new THREE.WebGLRenderTarget(width,width*9/16,{
      type:THREE.HalfFloatType,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter
    })
    this.shader=new THREE.ShaderMaterial({
      vertexShader,fragmentShader,fog:true,side:THREE.DoubleSide,
      defines:quality==='low'?{RIVER_LOW:1}:{},
      // From a tower the physical gap above terrain is smaller than a
      // depth step. Separate the two layers without raising the shoreline.
      polygonOffset:true,polygonOffsetFactor:0,polygonOffsetUnits:-2,
      uniforms:{
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),...lightCycle,...skyCycle,...districtUniforms,
        haze:{value:scene.fog?.color??new THREE.Color(FOG_COLOR)},
        trail:{value:Array.from({length:8},()=>new THREE.Vector4())},
        waveTime:{value:0},sun:{value:SUN},waves:{value:null},planar:{value:this.target.texture},
        mirror:{value:new THREE.Matrix4()},reflectivity:{value:0},waterLine:{value:0},
        hero:{value:new THREE.Vector3()},wake:{value:0}
      }
    })
    this.ready=new THREE.TextureLoader().loadAsync('/world/hudson.webp').then(t=>{
      t.wrapS=t.wrapT=THREE.RepeatWrapping
      t.anisotropy=4
      this.shader.uniforms.waves.value=t
    })
  }
  add(tile:GeoTile) {
    if(this.cells.has(tile))return
    const buf:number[]=[]
    const banks:number[]=[]
    const y=tile.lod==='detail'?.22:.188
    const coast=coastAt(tile.tx*tile.size,tile.tz*tile.size)
    const emit=(ax:number,az:number,ay:number,bx:number,bz:number,by:number,cx:number,cz:number,cy:number)=>{
      if(coast&&(ay||by||cy)&&coast.sea((ax+bx+cx)/3,(az+bz+cz)/3))ay=by=cy=0
      buf.push(ax,ay+y,az,cx,cy+y,cz,bx,by+y,bz)
    }
    for(const a of tile.areas) {
      if(a.kind!=='water')continue
      const {shelter,width}=streamBanks(a)
      const pts=a.points
      for(const [i,j,k] of triangles(a)) {
        clipTerrainTriangle(pts[2*i],pts[2*i+1],pts[2*j],pts[2*j+1],pts[2*k],pts[2*k+1],emit)
      }
      while(banks.length*3<buf.length*2)banks.push(shelter,width)
    }
    if(!buf.length)return
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(buf,3))
    g.setAttribute('shelter',new THREE.Float32BufferAttribute(banks,2))
    const mesh=new THREE.Mesh(g,this.shader)
    mesh.renderOrder=tile.lod==='detail'?-16:-17
    this.cells.set(tile,mesh)
    this.group.add(mesh)
  }
  remove(tile:GeoTile){
    const mesh=this.cells.get(tile)
    if(mesh){
      mesh.geometry.dispose()
      mesh.removeFromParent()
      this.cells.delete(tile)
    }
  }

  /** Sample positions at fixed real-time intervals. Sampling by frame number
   * makes the wake four times shorter at 120 Hz than it is at 30 Hz. */
  private track(dt:number,pos:THREE.Vector3) {
    const u=this.shader.uniforms
    const previous:THREE.Vector3=u.hero.value
    const points:THREE.Vector4[]=u.trail.value
    const distance=Math.hypot(pos.x-previous.x,pos.z-previous.z)
    const height=Math.abs(pos.y-waterDatum(pos.x,pos.z)-.22)
    let wet=false
    if(height<1.96) {
      for(const tile of this.cells.keys()){
        if(tile.lod==='detail' && tile.tx===Math.floor(pos.x/tile.size) && tile.tz===Math.floor(pos.z/tile.size)){
          wet=tile.areas.some(a=>a.kind==='water' && contains(a,pos.x,pos.z))
          break
        }
      }
    }
    if(!wet || !this.inWater || dt>.46 || distance>2+dt*36) {
      if(wet)for(const point of points)point.set(pos.x,pos.z,0,0)
      this.sampleAge=0
    } else if(dt>0) {
      const oldStrength=points[0].w
      const target=Math.min(1,distance/(dt*14.5))
      const strength=THREE.MathUtils.lerp(oldStrength,target,1-Math.exp(-dt*14))
      for(let i=1;i<points.length;i++)points[i].z+=dt
      this.sampleAge+=dt
      while(this.sampleAge>=.095){
        this.sampleAge-=.095
        for(let i=points.length-1;i>1;i--)points[i].copy(points[i-1])
        const t=this.sampleAge/dt
        points[1].set(THREE.MathUtils.lerp(pos.x,previous.x,t),THREE.MathUtils.lerp(pos.z,previous.z,t),
          this.sampleAge,THREE.MathUtils.lerp(strength,oldStrength,t))
      }
      points[0].set(pos.x,pos.z,0,strength)
    }
    this.inWater=wet
    u.wake.value=wet ? 1-THREE.MathUtils.smoothstep(height,.29,1.96) : 0
    previous.copy(pos)
  }

  private locate(p:THREE.Vector3,camera:THREE.PerspectiveCamera) {
    this.near=false
    const dir=camera.getWorldDirection(this.aim)
    const x=p.x+dir.x*178,z=p.z+dir.z*178
    let best=310*310
    for(const tile of this.cells.keys()){
      if(tile.lod!=='detail'||Math.abs((tile.tx+.5)*tile.size-x)>710||Math.abs((tile.tz+.5)*tile.size-z)>710)continue
      for(const area of tile.areas){
        if(area.kind!=='water')continue
        if(contains(area,x,z)){
          this.pivot.set(x,waterDatum(x,z)+.22,z)
          this.near=true
          return
        }
        const xy=area.points
        // A straight bulkhead can span an entire tile. Its endpoints
        // might be far away even with the player right at the water.
        for(let ring=0,start=0;ring<=(area.holes?.length??0);ring++){
          const end=(area.holes?.[ring]??xy.length/2)*2
          for(let i=start,j=end-2;i<end;j=i,i+=2){
            const dx=xy[i]-xy[j],dz=xy[i+1]-xy[j+1]
            const t=THREE.MathUtils.clamp(((x-xy[j])*dx+(z-xy[j+1])*dz)/Math.max(.001,dx*dx+dz*dz),0,1)
            const px=xy[j]+dx*t,pz=xy[j+1]+dz*t
            const d=(px-x)**2+(pz-z)**2
            if(d<best) {
              best=d
              // The edge itself belongs to the land triangle. Sample the
              // water side for the mirror plane when looking along a quay.
              let height=waterDatum(px,pz)
              if(height>0&&coastAt(px,pz)){
                const n=.28/Math.max(.01,Math.hypot(dx,dz))
                const a=px-dz*n,b=pz+dx*n,c=px+dz*n,e=pz-dx*n
                if(coastAt(a,b)?.sea(a,b)||coastAt(c,e)?.sea(c,e))height=0
              }
              this.pivot.set(px,height+.22,pz)
              this.near=true
            }
          }
          start=end
        }
      }
    }
  }
  update(dt:number,pos:THREE.Vector3,camera:THREE.PerspectiveCamera,renderer:THREE.WebGLRenderer,software:boolean) {
    const u=this.shader.uniforms
    u.waveTime.value+=dt
    this.track(dt,pos)
    if(software||this.quality==='low'||!this.cells.size){
      u.reflectivity.value=0
      return
    }
    if((this.timer-=dt)<=0){
      this.locate(pos,camera)
      this.timer=.32
    }
    const y=this.pivot.y
    const height=camera.position.y-y
    if(!this.near || height<.1 || height>295) {
      u.reflectivity.value*=Math.exp(-dt*16)
      if(u.reflectivity.value<.006)u.reflectivity.value=0
      return
    }
    if(this.quality==='medium'&&++this.frame%2&&u.reflectivity.value)return
    const mirror=this.mirrorCamera
    mirror.copy(camera,false)
    mirror.position.y=2*y-camera.position.y
    const ray=camera.getWorldDirection(this.aim)
    ray.y*=-1
    mirror.up.set(0,1,0).applyQuaternion(camera.quaternion)
    mirror.up.y*=-1
    mirror.lookAt(ray.add(mirror.position))
    mirror.updateMatrixWorld()
    const matrix=mirror.projectionMatrix
    u.mirror.value.multiplyMatrices(matrix,mirror.matrixWorldInverse)
    // Oblique near plane in camera space, as in Lengyel's reflection method.
    const plane=new THREE.Plane(new THREE.Vector3(0,1,0),-y).applyMatrix4(mirror.matrixWorldInverse)
    const clip=new THREE.Vector4(...plane.normal.toArray(),plane.constant)
    const e=matrix.elements
    const q=new THREE.Vector4((Math.sign(clip.x)+e[8])/e[0],(Math.sign(clip.y)+e[9])/e[5],-1,(1+e[10])/e[14])
    clip.multiplyScalar(2/clip.dot(q))
    e[2]=clip.x;e[6]=clip.y;e[10]=clip.z+1;e[14]=clip.w
    const restore=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate
    mirror.projectionMatrixInverse.copy(matrix).invert()
    const visible=this.group.visible
    try {
      this.group.visible=false
      renderer.shadowMap.autoUpdate=false
      renderer.setRenderTarget(this.target)
      renderer.render(this.scene,mirror)
    } finally {
      renderer.setRenderTarget(restore)
      renderer.shadowMap.autoUpdate=shadows
      this.group.visible=visible
    }
    const strength=.91*(1-THREE.MathUtils.smoothstep(height,145,295))
    const response=this.quality==='medium'?7:13
    u.reflectivity.value=THREE.MathUtils.lerp(u.reflectivity.value,strength,dt>0?1-Math.exp(-response*dt):1)
    u.waterLine.value=y
  }
  dispose(){
    for(const t of this.cells.keys())this.remove(t)
    this.target.dispose()
    this.shader.uniforms.waves.value?.dispose()
    this.shader.dispose()
    this.group.removeFromParent()
  }
}
