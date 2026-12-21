import * as T from 'three'
import type { MotionState } from '../motion'
import { lightCycle,SUN } from '../environment'

const {clamp,smoothstep,lerp}=T.MathUtils
const LIMIT=1024,STRIDE=12
const DROP=0,MIST=1,FROTH=2,CROWN=3
const vertexShader=/* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute vec3 origin,velocity;
attribute vec4 particle;
attribute vec2 size;
varying vec2 local;
varying vec4 state;
varying float facing;
uniform vec3 sun;
uniform vec3 suit;
void main(){
  local=position.xy;
  state=particle;
  float age=particle.x;
  vec4 mvPosition=viewMatrix*vec4(origin,1.);
  vec3 ray=normalize(cameraPosition-origin);
  facing=clamp(dot(-ray,sun),0.,1.);
  vec3 toHead=suit-origin;
  float depth=dot(toHead,ray);
  if(depth<0.){
    vec3 separation=toHead-depth*ray;
    state.w*=smoothstep(.12,.31,length(separation));
  }
  state.w*=smoothstep(.23,.75,-mvPosition.z);
  vec2 quad=local*size;
  if(particle.y>2.5){
    // A strip running from the free surface to a ballistic crest.
    vec2 dir=normalize(velocity.xz);
    float below=.5*(1.-local.y)*size.y;
    vec2 offset=quad.x*vec2(-dir.y,dir.x)-dir*below*.44;
    mvPosition+=viewMatrix*vec4(offset.x,-below,offset.y,0.);
  }else if(particle.y>1.5){
    vec2 dir=normalize(velocity.xz+vec2(.0001,0.));
    vec2 offset=quad.y*dir+quad.x*vec2(-dir.y,dir.x);
    mvPosition+=viewMatrix*vec4(offset.x,0.,offset.y,0.);
  }else if(particle.y<.5){
    vec2 v=(mat3(viewMatrix)*velocity).xy;
    float speed=length(v);
    vec2 axis=speed<.01?vec2(0.,1.):v/speed;
    quad.y+=local.y*min(.046,speed*.0034);
    mvPosition.xy+=quad.y*axis+quad.x*vec2(-axis.y,axis.x);
  }else{
    mvPosition.xy+=quad;
  }
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}
`
const fragmentShader=/* glsl */`
#include <common>
#include <fog_pars_fragment>
varying vec2 local;
varying vec4 state;
varying float facing;
uniform float night,storm;
float noise(vec2 p){
  vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float bubbles(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(noise(i),noise(i+vec2(1.,0.)),f.x),
             mix(noise(i+vec2(0.,1.)),noise(i+vec2(1.)),f.x),f.y);
}
void main(){
  float d=dot(local,local);
  if((state.y<2.5&&d>=1.)||state.w<.004)discard;
  float alpha=state.w*(1.-smoothstep(.44,1.,state.x));
  float glow=pow(facing,8.);
  vec3 light=vec3(.68,.835,.93)+glow*vec3(.71,.52,.32);
  if(state.y<.5){
    float highlight=exp(-7.*dot(local+vec2(.26,.35),local+vec2(.26,.35)));
    light*=.78+1.9*highlight+.6*d;
    alpha*=1.-smoothstep(.29,1.,d);
  }else if(state.y>2.5){
    float jet=bubbles(local*vec2(3.8,1.1)+state.z*143.);
    float rim=local.y+.64*(1.-jet);
    float grain=bubbles(local*vec2(13.,24.)+state.z*71.);
    alpha*=(1.-smoothstep(.76,1.,rim))*(1.-smoothstep(.5,1.,abs(local.x)));
    alpha*=smoothstep(.37,.8,jet*.64+grain*.56)*(.74+.26*local.y);
    light*=.45+.75*smoothstep(.53,.91,rim)+.5*grain;
  }else{
    float grain=bubbles(local*(state.y>1.5?21.:6.)+state.z*113.);
    alpha*=pow(1.-d,1.7)*(.3+1.25*grain);
    if(state.y>1.5)alpha*=smoothstep(.32,.74,grain);
  }
  light*=mix(vec3(1.),vec3(.172,.236,.35),night)*(1.-.31*storm);
  gl_FragColor=vec4(light,alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`
type Particle={
  p:T.Vector3;v:T.Vector3;level:number;kind:number;age:number;life:number;
  width:number;length:number;seed:number;opacity:number
}

/** One pooled draw for ballistic droplets, drifting spray and foam. */
export class Spray {
  private readonly geometry=new T.InstancedBufferGeometry()
  private readonly records=new T.InstancedInterleavedBuffer(new Float32Array(LIMIT*STRIDE),STRIDE)
  private readonly material=new T.ShaderMaterial({
    vertexShader,fragmentShader,fog:true,transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),...lightCycle,sun:{value:SUN},suit:{value:new T.Vector3()}}
  })
  private readonly mesh=new T.Mesh(this.geometry,this.material)
  private readonly pool:Particle[]=[]
  private count=0
  private carry=0
  private seed=1729
  private random(){
    this.seed=Math.imul(this.seed,1664525)+1013904223|0
    return (this.seed>>>0)/4294967296
  }
  constructor(scene:T.Scene){
    this.records.setUsage(T.DynamicDrawUsage)
    this.geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3))
    this.geometry.setIndex([0,1,2,0,2,3])
    for(const [name,offset,n] of [['origin',0,3],['velocity',3,3],['particle',6,4],['size',10,2]] as const)
      this.geometry.setAttribute(name,new T.InterleavedBufferAttribute(this.records,n,offset))
    this.material.forceSinglePass=true
    this.mesh.name='Water impact and bow spray'
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=2
    scene.add(this.mesh)
    this.reset()
  }
  private emit(kind:number,x:number,y:number,z:number,vx:number,vy:number,vz:number,r:number,life:number,opacity:number){
    if(this.count>=LIMIT)return
    const a=this.pool[this.count++]??={p:new T.Vector3(),v:new T.Vector3(),level:0,kind:0,
      age:0,life:0,width:0,length:0,seed:0,opacity:0}
    a.kind=kind
    a.p.set(x,y+.022,z)
    a.v.set(vx,vy,vz)
    a.level=y
    a.age=0
    a.life=life
    a.opacity=opacity
    a.seed=this.random()
    a.width=r
    a.length=kind===FROTH?r*.61:r
  }
  impact(pos:T.Vector3,vel:T.Vector3,strength:number){
    const energy=clamp(strength,0,1)
    if(!energy)return
    const n=Math.ceil(50+272*energy)
    for(let i=0;i<n;i++){
      const angle=6.283185*(i+this.random())/n
      const x=Math.sin(angle),z=Math.cos(angle)
      const offset=.19+.26*this.random()
      const kind=i%5===0?FROTH:i%4===0?MIST:DROP
      const speed=(.9+this.random()*3.6)*(.45+.75*energy)
      const vy=kind===FROTH?0:(1.3+this.random()*5.7)*(.27+.84*energy)
      const radius=kind===DROP?.004+.012*this.random():kind===MIST?.06+.11*this.random():.16+.26*this.random()
      this.emit(kind,pos.x+offset*x,pos.y,pos.z+offset*z,
        speed*x+vel.x*.08,vy,speed*z+vel.z*.08,radius,
        kind===FROTH?.95+this.random()*.63:kind===MIST?.38+.3*this.random():1.5,
        kind===DROP?.76:kind===MIST?.23:.49)
    }
    const segments=36
    for(let i=0;i<segments;i++){
      const angle=Math.PI*2*i/segments,x=Math.sin(angle),z=Math.cos(angle)
      const vy=(2.1+this.random()*2.26)*(.34+.78*energy)
      const speed=(1.8+this.random()*.63)*(.54+.4*energy)
      this.emit(CROWN,pos.x+.24*x,pos.y,pos.z+.24*z,
        speed*x,vy,speed*z,.123,.17+vy*.105,.84*energy)
    }
    this.write()
  }
  private bow(dt:number,m:MotionState){
    const v=m.vel,speed=Math.hypot(v.x,v.z)
    const power=smoothstep(speed,2.25,13)
    if(!(m.onSurface||m.mode==='skim') || power<=0){this.carry=0;return}
    const fx=v.x/speed,fz=v.z/speed
    const expected=this.carry+dt*power*585
    const amount=Math.floor(expected)
    this.carry=expected-amount
    for(let i=0;i<amount&&this.count<LIMIT;i++){
      const side=this.random()<.5?-1:1
      const boot=this.random()<.39
      const along=(boot?-1.15:.32)+.26*(this.random()-.5)-this.random()*speed*dt
      const across=side*((boot?.12:.29)+.11*this.random())
      const kind=this.random()<.56?DROP:this.random()<.62?MIST:FROTH
      const out=side*(1.15+this.random()*2.35)*power
      const drift=lerp(.38,.81,this.random())
      const radius=kind===DROP?.006+.01*this.random():kind===MIST?.058+.087*this.random():.09+.12*this.random()
      this.emit(kind,m.pos.x+fx*along-fz*across,m.pos.y,m.pos.z+fz*along+fx*across,
        v.x*drift-fz*out,kind===FROTH?0:(.8+this.random()*2.05)*power,v.z*drift+fx*out,
        radius,kind===FROTH?.61:.27+.17*this.random(),power*(kind===DROP?.77:kind===MIST?.34:.47))
    }
  }
  update(dt:number,m:MotionState){
    this.material.uniforms.suit.value.copy(m.pos).y+=(m.onSurface||m.mode==='skim') ? .3 : 1.4
    const step=clamp(dt,0,.25)
    for(let i=this.count-1;i>=0;i--){
      const a=this.pool[i]
      a.age+=step
      const ballistic=a.kind===DROP||a.kind===CROWN
      const drag=ballistic?.56:a.kind===MIST?3.6:1.87
      const gravity=ballistic?9.81:a.kind===MIST?4.3:0
      const decay=Math.exp(-drag*step),advance=(1-decay)/drag
      a.p.addScaledVector(a.v,advance)
      a.p.y-=gravity*(step-advance)/drag
      a.v.multiplyScalar(decay)
      a.v.y-=gravity*advance
      if(a.age>=a.life||a.p.y<a.level){
        this.pool[i]=this.pool[--this.count]
        this.pool[this.count]=a
      }
    }
    this.bow(step,m)
    this.write()
  }
  private write(){
    this.geometry.instanceCount=this.count
    this.mesh.visible=this.count>0
    if(!this.count)return
    const data=this.records.array
    for(let i=0;i<this.count;i++){
      const a=this.pool[i],k=i*STRIDE
      a.p.toArray(data,k)
      a.v.toArray(data,k+3)
      const t=a.age/a.life,scale=a.kind===DROP?1:1+t*1.65
      data[k+6]=t;data[k+7]=a.kind;data[k+8]=a.seed;data[k+9]=a.opacity
      if(a.kind===CROWN){
        const radius=.24+Math.hypot(a.v.x,a.v.z)*Math.expm1(a.age*.56)/.56
        data[k+10]=a.width*radius;data[k+11]=a.p.y-a.level
      }else{
        data[k+10]=a.width*scale;data[k+11]=a.length*scale
      }
    }
    this.records.clearUpdateRanges()
    this.records.addUpdateRange(0,this.count*STRIDE)
    this.records.needsUpdate=true
  }
  reset(){
    this.carry=this.count=this.geometry.instanceCount=0
    this.mesh.visible=false
  }
  dispose(){
    this.mesh.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
    this.pool.length=0
  }
}
