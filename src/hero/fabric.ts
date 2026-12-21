import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector2 } from 'three'
import type { MeshStandardMaterial } from 'three'
import type { SkinPalette } from './skinning'
import type { ContactShade } from './occlusion'
import { lightCycle } from '../environment'
import { visorFinish,visorGLSL,visorUniforms } from './visor'

/** A tiled, mipmapped 2-over-2 diagonal technical weave. The alpha channel
 * stores light transmission, blue stores the height of beaded water in rain,
 * and the first two channels hold a micro-normal.
 */
function knit() {
  const n=192, count=12
  const height=new Float32Array(n*n)
  const rgba=new Uint8Array(n*n*4)
  const wrap=(x:number,y:number)=>((x+n)%n)+((y+n)%n)*n
  const TAU=2*Math.PI
  let seed=27211
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=x/n*count,v=y/n*count
    const a=u+v,b=u-v
    const over=(Math.floor(a)+Math.floor(b)+4*count)%4<2
    const a1=.5-.5*Math.cos(TAU*a),b1=.5-.5*Math.cos(TAU*b)
    const top=(over?a1:b1),bottom=(over?b1:a1)
    const strands=.5+.5*Math.sin(TAU*((over?a:b)*4+(over?b:a)/6))
    seed=((seed*1664525+1013904223)>>>0)
    const h=.55*Math.sqrt(top)+.20*bottom+.12*strands+.07*(seed/4294967295)
    height[wrap(x,y)]=h
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const j=4*wrap(x,y)
    const gx=height[wrap(x-1,y)]-height[wrap(x+1,y)]
    const gy=height[wrap(x,y-1)]-height[wrap(x,y+1)]
    rgba[j]=128+112*gx
    rgba[j+1]=128+112*gy
    rgba[j+3]=Math.min(255,Math.round(height[j/4]*255))
  }
  const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
  for(let i=0;i<138;i++){
    const cx=Math.floor(random()*n),cy=Math.floor(random()*n)
    const r=1.61+random()**2*5.1
    for(let u=-7;u<=7;u++)for(let v=-8;v<=8;v++){
      const index=4*wrap(cx+u,cy+v)+2
      const height=Math.sqrt(Math.max(0,1-(u*u+.82*v*v)/(r*r)))
      rgba[index]=Math.max(rgba[index],Math.round(255*height))
    }
  }
  const tex=new DataTexture(rgba,n,n)
  tex.name='Fine diagonal knit'
  tex.minFilter=LinearMipmapLinearFilter
  tex.magFilter=LinearFilter
  tex.wrapS=tex.wrapT=RepeatWrapping
  tex.generateMipmaps=true
  tex.anisotropy=4
  tex.needsUpdate=true
  return tex
}

export function textile(mat:MeshStandardMaterial,skin:SkinPalette,shade:ContactShade) {
  for(const texture of [mat.map,mat.normalMap,mat.roughnessMap,mat.metalnessMap]) {
    if(texture)texture.anisotropy=4
  }
  const fabric=knit()
  mat.onBeforeCompile=shader=>{
    skin.setup(shader)
    shade.setup(shader)
    shader.uniforms.hKnit={value:fabric}
    Object.assign(shader.uniforms,visorUniforms)
    shader.uniforms.hRain=lightCycle.storm
    // Enable the Charlie fibre distribution supplied by Three's physical
    // lighting chunks, with a spatially varying colour derived from the dye.
    shader.uniforms.sheenColor={value:new Color(1,1,1)}
    shader.uniforms.sheenRoughness={value:.52}
    shader.uniforms.anisotropyVector={value:new Vector2(.894,.447)}
    // Texture derivatives are discontinuous across UV charts and can turn
    // a highlight into flat wedges. Carry the long axis of each textile
    // panel through the same skin rotations as the surface instead.
    shader.vertexShader='varying vec3 vWarp;\n'+shader.vertexShader.replace(
      '#include <project_vertex>',`
        float sleeve=smoothstep(.18,.28,abs(position.x))*smoothstep(.96,1.12,position.y);
        float distal=smoothstep(.354,.437,abs(position.x));
        vec3 armAxis=mix(vec3(.651*sign(position.x),-.759,0.),vec3(.468*sign(position.x),-.493,-.733),distal);
        vWarp=normalMatrix*hRotate(hR,mix(vec3(.0,-1.,.0),armAxis,sleeve));
        #include <project_vertex>
      `)
    shader.fragmentShader=`
      #define USE_SHEEN
      #define USE_ANISOTROPY
      varying vec3 vWarp;
      uniform highp sampler2D hKnit;
      uniform float hRain;
    `+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader
      .replace('void main() {',visorGLSL+'\nvoid main() {')
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        vec4 hWeave = texture2D(hKnit, vMapUv * vec2(52.0, 42.0));
        vec4 hCord = texture2D(hKnit, vMapUv * vec2(18.4, 14.72));
        vec2 hUV = vMapUv * vec2(2560.0, 2048.0);
        float hLens = step(2070.0,hUV.x)*step(hUV.x,2380.0)*step(1470.0,hUV.y);
        float hFrame = step(1750.0,hUV.x)*step(hUV.x,2070.0)*step(1470.0,hUV.y);
        float hFiber = (1.0-hLens-hFrame)*smoothstep(.014,.09,max(diffuseColor.r,diffuseColor.b));
        float hBlue = hFiber*smoothstep(.026,.135,diffuseColor.b-max(diffuseColor.r,diffuseColor.g));
        float hRed = hFiber*smoothstep(.055,.30,diffuseColor.r-diffuseColor.b);
        vec2 hRainUV=vMapUv*vec2(23.0,18.4);
        float hBead=texture2D(hKnit,hRainUV).b;
        float hWet=hRain*hFiber;
        diffuseColor.rgb *= (1.0-.24*hWet)*(1.0 + hFiber * ((hWeave.a-.54)*.61+(hCord.a-.54)*.26));
        // The eye membrane has a fine, staggered perforation array. Fade it
        // before its spacing becomes smaller than a pixel.
        vec2 holeGrid = hUV*vec2(.296,.29);
        float feather = max(fwidth(holeGrid.x),fwidth(holeGrid.y));
        holeGrid.x += .5*mod(floor(holeGrid.y),2.0);
        float disk = length(fract(holeGrid)-.5);
        float occlude = 1.0-smoothstep(.117-feather*.46,.21+feather*.46,disk);
        float dots = mix(occlude,.079,smoothstep(.21,.68,feather));
        diffuseColor.rgb *= 1.0-hLens*.87*dots;
        diffuseColor.rgb *= 1.0 - .23*hLens*(1.0-smoothstep(1539.0,1630.0,hUV.y));
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec2 fiberSlope=((hWeave.rg-vec2(.5))*.84+(hCord.rg-vec2(.5))*.45)*hFiber;
        if(hRain>.005){
          vec2 du=vec2(.0048,0.0);
          vec2 drops=vec2(
            texture2D(hKnit,hRainUV-du.xy).b-texture2D(hKnit,hRainUV+du.xy).b,
            texture2D(hKnit,hRainUV-du.yx).b-texture2D(hKnit,hRainUV+du.yx).b
          );
          fiberSlope+=drops*hRain*.75;
        }
        normal=normalize(mix(normal,nonPerturbedNormal,hLens*.95+hFrame*.63)+tbn*vec3(fiberSlope,0.0));
        // Broaden the highlights where many yarn directions project into
        // a single pixel. Stray normals should not read as hard white spots.
        vec3 dhx=dFdx(normal),dhy=dFdy(normal);
        float variance=min(.128,.18*(dot(dhx,dhx)+dot(dhy,dhy)));
        float hSatinGloss=clamp(.636+.095*(hCord.a-.5),.54,.71);
        roughnessFactor*=mix(1.,hSatinGloss,hBlue)*(1.-.099*hRed);
        roughnessFactor*=1.0-hWet*(.266+.311*hBead)-.22*hLens;
        roughnessFactor=clamp(roughnessFactor+variance*hFiber,.165,.96);
        // The woven blue panels absorb at normal incidence, with a brighter
        // grazing return from the longer yarns across the shoulders.
        diffuseColor.rgb*=mix(vec3(1.),vec3(.833,1.206,.942),hBlue);
        diffuseColor.rgb*=mix(vec3(1.),vec3(1.055,1.048,.96),hRed);
      `)
      .replace('#include <lights_physical_fragment>',`
        #include <lights_physical_fragment>
        float hDry=hFiber*(1.0-.73*hWet);
        float hTuft=.65*hCord.a+.35*hWeave.a;
        // Follow the diagonal of the woven compression panel. Preserve
        // an isotropic optical surface and the metallic trim.
        vec3 crossWarp=cross(normal,vWarp);
        float confidence=dot(crossWarp,crossWarp);
        material.anisotropy=(hDry*.159+hBlue*.327*(1.-.52*hWet))*smoothstep(.014,.12,confidence);
        material.anisotropyB=crossWarp*inversesqrt(max(.00001,confidence));
        material.anisotropyT=cross(material.anisotropyB,normal);
        material.alphaT=mix(pow2(material.roughness),1.0,pow2(material.anisotropy));
        vec3 hSoft=vec3(.051,.056,.072)+.127*sqrt(diffuseColor.rgb);
        material.sheenColor=hDry*mix(hSoft,vec3(.042,.185,.329),hBlue)*(.68+.59*hTuft);
        material.sheenRoughness=clamp(.36+.38*roughnessFactor+.12*hWeave.a-.096*hBlue,.38,.81);
        material.specularColor*=1.0-.57*hDry*(1.-.93*hBlue);
        material.specularColor*=mix(vec3(1.),vec3(.69,1.15,1.21),hBlue);
        material.specularF90=1.0-.36*hDry*(1.-hBlue);
      `)
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        sheenSpecularDirect*=vBodyShade.x*.93;
        sheenSpecularIndirect*=vBodyShade.y;
      `)
      .replace('#include <opaque_fragment>',`
        // Cool microfibre response at grazing incidence. The black gasket
        // and the gridded optical membrane have separate reflectance.
        float grazing=1.0-clamp(dot(normalize(vViewPosition),normal),0.0,1.0);
        float rim=grazing*grazing*grazing*(.58+.42*normal.y);
        vec3 hGrazing=mix(vec3(.022,.024,.036),vec3(.012,.073,.128),hBlue);
        outgoingLight += hGrazing*rim*(.23+1.17*hTuft)*hFiber*vBodyShade.y;
        // View-dependent transmission through the two-layer perforated
        // mesh. The more oblique the ray, the less of the liner is visible.
        float pathLoss=smoothstep(.04,.86,grazing);
        outgoingLight*=vec3(1.)-vec3(.49,.35,.24)*pathLoss*hLens;
        ${visorFinish}
        #include <opaque_fragment>
      `)
  }
  mat.customProgramCacheKey=()=> 'suit-satin-transport-11'
  return fabric
}
