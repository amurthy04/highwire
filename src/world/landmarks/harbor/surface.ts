import * as T from 'three'
import { lightCycle } from '../../../environment'

export type Finish='statue'|'stone'|'ramparts'|'brick'|'slate'|'alloy'|'glass'|'window'|'flame'|'light'|'gold'
const grade:Record<Finish,[metal:number,roughness:number]> = {
  statue:[.19,.67],stone:[.045,.83],ramparts:[.024,.91],brick:[.015,.86],slate:[.18,.73],
  alloy:[.44,.47],glass:[.48,.23],window:[.46,.22],flame:[.66,.32],light:[0,.44],gold:[.63,.36],
}
const samples:Partial<Record<Finish,[path:string,meters:number,mean:number,gain:number]>>={
  statue:['/world/flashing.jpg',5.13,.29,.82],
  stone:['/world/limestone.jpg',3.66,.7,.76],
  ramparts:['/monuments/ramparts.jpg',8.15,.62,1.27],
  brick:['/monuments/masonry.jpg',2.45,.303,.81],
}

// Luminance is sampled as raw image values. Vertex colors carry the actual
// albedo and cast occlusion. No spotlights are added to the city scene.
export class Foundry {
  private materials=new Map<string,T.MeshStandardMaterial>()
  private loaded=new Map<string,T.Texture>()
  private disposed=false

  private load(url:string) {
    let texture=this.loaded.get(url)
    if(!texture){
      texture=new T.TextureLoader().load(url, tex=>{if(this.disposed)tex.dispose()})
      texture.wrapS=texture.wrapT=T.RepeatWrapping
      texture.anisotropy=4
      this.loaded.set(url,texture)
    }
    return texture
  }

  get(kind:Finish,high:boolean) {
    const key=kind+(high?'-fine':'')
    let material=this.materials.get(key)
    if(material)return material
    const [metalness,roughness]=grade[kind]
    material=new T.MeshStandardMaterial({metalness,roughness,vertexColors:true,side:T.DoubleSide})
    const sample=high&&typeof document!=='undefined'?samples[kind]:undefined
    const map=sample?this.load(sample[0]):null
    const metal=kind==='statue'
    const light=kind==='light'
    const glass=kind==='glass'||kind==='window'
    material.customProgramCacheKey=()=>sample||metal||light||glass||kind==='flame'?key:'harbor-solid'
    material.onBeforeCompile=shader=>{
      shader.uniforms.harborNight=lightCycle.night
      shader.uniforms.harborWet=lightCycle.storm
      if(map)shader.uniforms.harborFilm={value:map}
      const vary='varying vec3 harborP,harborN;\n'
      shader.vertexShader=vary+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nharborP=position;harborN=normal;')
      shader.fragmentShader=vary+'uniform float harborNight,harborWet;\n'+
        (sample?'uniform sampler2D harborFilm;\n':'')+shader.fragmentShader
      if(sample){
        const [,meters,mean,gain]=sample
        const mix=metal?
          `vec3 blend=pow(max(abs(harborN),vec3(.0001)),vec3(3.));
           blend/=dot(blend,vec3(1.));
           float m=dot(blend,vec3(texture2D(harborFilm,uvLocal.zy).g,texture2D(harborFilm,uvLocal.xz).g,texture2D(harborFilm,uvLocal.xy).g));
           float stains=texture2D(harborFilm,uvLocal.xy*vec2(.82,.19)+.49*uvLocal.z).g;
           float oxide=smoothstep(.23,.37,stains);
           diffuseColor.rgb*=mix(vec3(.88,.94,.93),vec3(1.18,1.14,1.14),oxide);`:
          `vec3 w=abs(harborN);
           vec2 uv=w.y>max(w.x,w.z)?uvLocal.xz:vec2(w.z>=w.x?uvLocal.x:uvLocal.z,uvLocal.y);
           float m=dot(texture2D(harborFilm,uv).rgb,vec3(.26,.62,.12));`
        shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          vec3 uvLocal=harborP/${meters};
          ${mix}
          if(m>.003)diffuseColor.rgb*=clamp(1.+(m-${mean})*${gain/mean},.28,1.73);
        `).replace('#include <normal_fragment_maps>',`
          #include <normal_fragment_maps>
          vec3 gradX=dFdx(-vViewPosition),gradY=dFdy(-vViewPosition);
          vec3 rx=cross(gradY,normal),ry=cross(normal,gradX);
          float det=dot(gradX,rx);
          normal=normalize(max(1e-8,abs(det))*normal-${metal?.018:.036}*sign(det)*(dFdx(m)*rx+dFdy(m)*ry));
        `)
      }
      const illuminate=kind==='flame'?
        'outgoingLight+=diffuseColor.rgb*vec3(1.52,.86,.32)*(.42+4.7*harborNight);':
        light?'outgoingLight+=diffuseColor.rgb*(.13+4.51*harborNight);':
        metal?`vec3 rim=normalize(vec3(harborN.x,-.54,harborN.z));
        float uplight=.6+.72*max(0.,dot(harborN,rim));
        float halo=exp(-.22*distance(harborP,vec3(-7.117,90.,3.47)));
        outgoingLight+=harborNight*diffuseColor.rgb*(vec3(.81,1.,.94)*uplight+vec3(1.6,.71,.15)*halo);`:
        glass?(kind==='window'?
          'outgoingLight+=harborNight*vec3(.67,.407,.188)*(.79+.19*sin(harborP.y*1.427));':
          'outgoingLight+=harborNight*vec3(.038,.027,.019);'):
        `float height=smoothstep(2.,23.,harborP.y);
        float bounce=.45+.42*max(0.,-harborN.y)+.21*cos(harborP.x*.58+harborP.z*.71);
        outgoingLight+=harborNight*diffuseColor.rgb*vec3(1.18,.88,.61)*bounce*(.3+.74*height);`
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor*=1.-.45*harborWet;')
        .replace('#include <opaque_fragment>',illuminate+'\n#include <opaque_fragment>')
    }
    this.materials.set(key,material)
    return material
  }

  dispose(){
    this.disposed=true
    for(const t of this.loaded.values()) t.dispose()
    for(const m of this.materials.values())m.dispose()
    this.loaded.clear()
    this.materials.clear()
  }
}
