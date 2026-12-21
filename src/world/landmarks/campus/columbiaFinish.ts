import {Mesh,type Object3D} from 'three'
import {lightCycle} from '../../../environment'
import {material} from './fabric'

/** Keep the shared campus normal, roughness and albedo maps. The building
 * has its own courses, rain runoff and nighttime facade floodlights, all
 * evaluated in its local frame. This adds no lights or texture samplers. */
export function libraryStone() {
  const source=material('ashlar')
  const finish=source.clone()
  finish.customProgramCacheKey=()=>'low-limestone-v1'
  finish.onBeforeCompile=shader=>{
    shader.uniforms.lowNight=lightCycle.night
    shader.uniforms.lowRain=lightCycle.wet
    const varying='varying vec3 lowP,lowN;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nlowP=position;lowN=normal;')
    shader.fragmentShader=varying+'uniform float lowNight,lowRain;\n'+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float upStone=clamp(lowN.y,0.,1.);
        float underLip=min(min(abs(lowP.y-3.44),abs(lowP.y-14.26)),
          min(abs(lowP.y-16.65),abs(lowP.y-30.07)));
        float stainZone=exp(-1.22*underLip)*(1.-upStone);
        vec2 limestone=lowP.xz+vec2(.0021,.0027)*lowP.y;
        float runoff=.5+.28*sin(limestone.x*2.123+limestone.y*1.83)
                       +.16*sin(limestone.x*12.48-limestone.y*8.9);
        float patina=stainZone*(.103+.24*runoff)+.127*exp(-.82*abs(lowP.y))*(1.-upStone);
        diffuseColor.rgb*=1.-patina-lowRain*(.10+.22*upStone);
      `)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor*=1.-lowRain*(.16+.37*upStone);
      `)
      .replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        if(lowNight>.001){
          float yLamp=max(lowP.y-3.51,0.);
          float bayGap=abs(mod(lowP.x-.215,2.86)-1.43);
          float colonnade=smoothstep(26.,30.,lowP.z)*(1.-smoothstep(31.9,33.1,lowP.z))*
            (1.-smoothstep(13.85,15.7,abs(lowP.x-.215)))*smoothstep(2.9,3.8,lowP.y);
          float cone=colonnade*exp(-.122*yLamp-bayGap*bayGap/(.64+.078*yLamp));
          float frieze=colonnade*exp(-.21*abs(lowP.y-17.2));
          float crown=smoothstep(20.6,22.,lowP.y)*(.79+.21*cos(4.*atan(lowP.z-.928,lowP.x-.484)));
          float reflected=(1.-upStone)*.091+.026;
          vec3 light=vec3(1.,.638,.343)*(.45*cone+.214*frieze+reflected)+vec3(.242,.198,.124)*crown;
          totalEmissiveRadiance+=lowNight*light*diffuseColor.rgb;
        }
      `)
  }
  const apply=(root:Object3D)=>{
    root.traverse(object=>{
      if(object instanceof Mesh&&object.material===source)object.material=finish
    })
  }
  return {apply,dispose:()=>finish.dispose()}
}
