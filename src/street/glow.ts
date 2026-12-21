import * as THREE from 'three'
import { lightCycle } from '../environment'
import { terrain } from '../terrain'
import { LAMP, type Site } from './sites'

const STEP=2, WIDTH=224, SIZE=WIDTH*STEP, R=20
export const lampField={
  uLampMap:{value:null as THREE.Texture|null},
  uLampArea:{value:new THREE.Vector4()},
  uLampNight:lightCycle.night,
  uLampRain:lightCycle.storm,
}

/** A small camera-relative light grid. Each texel owns the strongest nearby
 * bulb, its direction on the ground and its elevation. Dimming and shading are
 * evaluated per fragment, including the moving cars, pedestrians and trees. */
export class LampField {
  private data=new Uint8Array(WIDTH*WIDTH*4)
  private texture=new THREE.DataTexture(this.data,WIDTH,WIDTH)
  private lastX=Infinity
  private lastZ=Infinity
  dirty=true
  constructor() {
    this.texture.magFilter=this.texture.minFilter=THREE.LinearFilter
    this.texture.needsUpdate=true
    lampField.uLampMap.value=this.texture
  }
  update(p:THREE.Vector3,groups:Iterable<Site[]>) {
    if(lightCycle.night.value+.28*lightCycle.storm.value<.004)return
    if(!this.dirty&&Math.abs(this.lastX-p.x)<17&&Math.abs(this.lastZ-p.z)<17)return
    this.dirty=false
    this.lastX=p.x
    this.lastZ=p.z
    const x0=STEP*Math.floor(p.x/STEP)-SIZE/2
    const z0=STEP*Math.floor(p.z/STEP)-SIZE/2
    const y0=terrain(p.x,p.z)
    const data=this.data
    data.fill(0)
    for(const list of groups)for(const site of list) {
      if(site.kind!==LAMP)continue
      const dx=site.x-x0, dz=site.z-z0
      if(dx< -R-4||dz< -R-4||dx>SIZE+R+4||dz>SIZE+R+4)continue
      const x=dx-3.34*Math.cos(site.yaw),z=dz+3.34*Math.sin(site.yaw)
      const y=Math.round(127.5+(site.y+9.08-y0)*255/192)
      if(y<0||y>255)continue
      const i0=Math.max(0,Math.floor((x-R)/STEP))
      const i1=Math.min(WIDTH-1,Math.floor((x+R)/STEP))
      const j0=Math.max(0,Math.floor((z-R)/STEP))
      const j1=Math.min(WIDTH-1,Math.floor((z+R)/STEP))
      for(let j=j0;j<=j1;j++) {
        const vz=z-(j+.5)*STEP
        for(let i=i0;i<=i1;i++) {
          const vx=x-(i+.5)*STEP
          const d2=(vx*vx+vz*vz)/(R*R)
          if(d2>=1)continue
          const inv=1-d2
          const power=Math.round(255*inv*inv/(1+d2*3.04))
          const o=(j*WIDTH+i)*4
          if(power<=data[o])continue
          data[o]=power
          data[o+1]=Math.round(127.5+vx*255/(R*2))
          data[o+2]=Math.round(127.5+vz*255/(R*2))
          data[o+3]=y
        }
      }
    }
    lampField.uLampArea.value.set(x0,z0,y0,1/SIZE)
    this.texture.needsUpdate=true
  }
  dispose() {
    this.texture.dispose()
    if(lampField.uLampMap.value===this.texture) {
      lampField.uLampMap.value=null
      lampField.uLampArea.value.w=0
    }
  }
}

export const lampGLSL=/* glsl */`
  uniform sampler2D uLampMap;
  uniform vec4 uLampArea;
  uniform float uLampNight;
  uniform float uLampRain;
  vec4 lampAt(vec3 p) {
    float power=clamp(uLampNight+uLampRain*.18,0.,1.);
    if (power<.005||uLampArea.w==0.) return vec4(0.);
    vec2 uv=(p.xz-uLampArea.xy)*uLampArea.w;
    float edge=max(abs(uv.x-.5),abs(uv.y-.5));
    if (edge>.50) return vec4(0.);
    vec4 lightField=texture2D(uLampMap,uv);
    vec3 dir=(lightField.gab-.5)*vec3(40.,192.,40.);
    dir.y+=uLampArea.z-p.y;
    float coverage=smoothstep(-.3,2.,dir.y)*(1.-smoothstep(12.,18.,dir.y));
    float energy=lightField.r*coverage*power*(1.-smoothstep(.414,.5,edge));
    return vec4(dir*inversesqrt(max(dot(dir,dir),.01)),energy);
  }
`
