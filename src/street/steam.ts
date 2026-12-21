import * as T from 'three'
import {lightCycle} from '../environment'
import type {IncidentCar} from './roadside'
import {random} from './math'

/** One draw for a dissipating, turbulent coolant plume. Quads face the eye,
 * and each packet varies in age, size and advection with the weather. */
export class Steam {
  private mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
  private time=0
  private strength=0
  constructor(scene:T.Scene){
    const geometry=new T.InstancedBufferGeometry()
    const quad=new T.PlaneGeometry(1,1)
    geometry.setIndex(quad.index)
    geometry.setAttribute('position',quad.attributes.position)
    geometry.setAttribute('uv',quad.attributes.uv)
    geometry.instanceCount=28
    const seeds=Float32Array.from({length:28*3},(_,i)=>random(9174+17*i))
    geometry.setAttribute('seed',new T.InstancedBufferAttribute(seeds,3))
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,
      uniforms:{time:{value:0},strength:{value:0},...lightCycle},
      vertexShader:/* glsl */`
        attribute vec3 seed;
        varying vec2 coord;
        varying float fade;
        varying float roll;
        uniform float time;
        uniform float storm;
        uniform float strength;
        void main() {
          float age=fract(seed.x+time*(.2+seed.z*.055));
          float size=.67+age*(2.6+seed.y*2.1);
          float radius=(.55+age*1.42)*(seed.y-.5);
          float t=seed.z*35.+age*5.;
          vec3 p=vec3(cos(t)*radius,age*(6.9+seed.z*2.),sin(t)*radius);
          p.x+=age*age*(1.8+storm*4.);
          p.z+=age*.89;
          vec4 view=modelViewMatrix*vec4(p,1.);
          view.xy+=position.xy*size;
          fade=smoothstep(.0,.082,age)*(1.-smoothstep(.1,1.,age))*strength;
          fade*=smoothstep(.22,2.3,-view.z);
          coord=uv*2.-1.;
          roll=t;
          gl_Position=projectionMatrix*view;
        }`,
      fragmentShader:/* glsl */`
        varying vec2 coord;
        varying float fade;
        varying float roll;
        uniform float night;
        float hash(vec2 p) {
          vec3 v=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
          v+=dot(v,v.yzx+33.33);
          return fract((v.x+v.y)*v.z);
        }
        float noise(vec2 p) {
          vec2 i=floor(p),f=fract(p);
          f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
            mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
        }
        void main() {
          float r=dot(coord,coord);
          if(r>1.)discard;
          vec2 p=coord*3.+roll;
          float density=.58*noise(p)+.3*noise(p*2.36)+.12*noise(p*5.4);
          float a=fade*(1.-smoothstep(.04,.98,r))*(.055+.48*density);
          vec3 c=mix(vec3(.36,.38,.42),vec3(.89,.91,.96),density)*(1.-night*.68);
          gl_FragColor=vec4(c,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    this.mesh=new T.Mesh(geometry,material)
    this.mesh.visible=false
    this.mesh.frustumCulled=false
    this.mesh.name='Roadside coolant plume'
    this.mesh.renderOrder=8
    scene.add(this.mesh)
  }
  update(dt:number,car:IncidentCar|null){
    if(!car && this.strength<.004){this.mesh.visible=false;return}
    const u=this.mesh.material.uniforms
    u.time.value=this.time+=dt
    this.strength+=((car?1:0)-this.strength)*(1-Math.exp(-dt*2.8))
    u.strength.value=this.strength
    if(car){
      this.mesh.position.set(car.x-Math.sin(car.yaw)*car.length*.39,
        car.y+.77,car.z-Math.cos(car.yaw)*car.length*.39)
    }
    this.mesh.visible=true
  }
  dispose(){
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
