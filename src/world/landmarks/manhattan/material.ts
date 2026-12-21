import * as T from 'three'
import {SUN,lightCycle,skyCycle} from '../../../environment'
import {SKY_SCATTERING} from '../../../engine/radiance'
import {glassGLSL} from '../../../city/glass'

const vary='varying vec3 towerP,towerN; varying vec2 towerSurface;\n'
const source=/*glsl*/`
uniform sampler2D uTowerStone,uTowerSteel,uTowerRooms,uReflection;
uniform vec3 uDirection;
uniform float night,storm,wet;
${SKY_SCATTERING}
${glassGLSL}
float roomSeed(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
// Same photographic interiors and box projection as the city. Curtain
// panes remain vertical on both upright and inverted triangular elevations.
vec3 towerRoom(vec2 pane,vec3 eye,float room,float level) {
  vec3 ray=vec3(-eye.xy,max(.06,eye.z));
  vec2 o=pane*2.-1.;
  vec2 t=(1.-sign(ray.xy)*o)/max(abs(ray.xy),vec2(.0001));
  vec3 hit=vec3(o,0.)+ray*min(min(t.x,t.y),2.4/ray.z);
  vec2 uv=hit.xy*(.5-(.26/2.4)*hit.z)+.5;
  uv=(vec2(mod(room,4.),1.-floor(room*.25))+clamp(uv,.027,.973))*vec2(.25,.5);
  return textureLod(uTowerRooms,uv,min(level,4.)).rgb;
}
vec3 curtain(vec3 worldN,vec3 eye,vec2 plane,vec3 mirror,float lod,float fresnel) {
  // 40 lites across each 200-foot elevation. Every clip is computed in
  // plane metres so the module does not stretch near the triangle tips.
  vec2 bay=vec2(plane.x/1.524,(plane.y-56.388)/4.098);
  vec2 cell=floor(bay),pane=fract(bay),pixel=max(fwidth(bay),vec2(.0002));
  float resolved=1.-smoothstep(.29,1.3,pixel.x);
  float side=dot(floor(worldN.xz*9.+.5),vec2(7.,41.));
  float paneSeed=roomSeed(cell+side),floorSeed=roomSeed(vec2(cell.y,side));
  float suite=roomSeed(vec2(floor((cell.x+floorSeed*4.)*.193),cell.y+side));
  vec3 across=normalize(vec3(-worldN.z,0.,worldN.x));
  vec3 up=cross(across,worldN);
  vec2 edge=min(pane,1.-pane);
  vec2 frame=1.-smoothstep(vec2(.006,.002),vec2(.023,.014)+pixel*.59,edge);
  float bar=max(frame.x,frame.y)*resolved;
  float seam=1.-smoothstep(.008,.024+pixel.y*.45,abs(pane.y-.173));
  float spandrel=(1.-smoothstep(.158,.193+pixel.y*.24,pane.y))*(1.-smoothstep(.26,1.,pixel.y));
  vec2 warp=(pane-.5)*(.007+.023*paneSeed)*smoothstep(.39,.51,max(abs(pane.x-.5),abs(pane.y-.5)));
  warp+=vec2(paneSeed-.5,floorSeed-.5)*.007;
  vec3 ray=normalize(mirror+resolved*(across*warp.x+up*warp.y));
  vec3 view=reflection(ray,towerP.y,lod);
  vec3 glass=view*mix(vec3(.43,.595,.712),vec3(.84,.907,.955),fresnel);
  glass*=1.-.212*spandrel-.35*seam*resolved;
  glass*=1.+resolved*(.069*(paneSeed-.5)+.101*(floorSeed-.5));
  float plant=max(step(40.,cell.y)*step(cell.y,42.),step(78.,cell.y)*step(cell.y,81.));
  float slot=1.-smoothstep(.05,.16+pixel.y*4.,abs(fract(pane.y*13.)-.5));
  glass*=1.-plant*(.22+.24*slot*(1.-smoothstep(.02,.09,pixel.y)));
  float open=step(.61,cell.y)*step(cell.y,84.)*(1.-plant)*(1.-spandrel);
  float shade=1.-smoothstep(.49,.506+pixel.y,pane.y-.46*suite);
  float on=smoothstep(.49,.70,suite*.71+floorSeed*.24+paneSeed*.13);
  float dim=.47+.39*dusk+.91*night;
  vec3 room=vec3(.36,.293,.242);
  if(resolved>.05&&open>.01){
    vec3 local=vec3(dot(eye,across),dot(eye,up),dot(eye,worldN));
    vec2 uv=vec2(pane.x,clamp((pane.y-.173)/.827,0.,1.));
    room=towerRoom(uv,local,suite<.58?5.:suite<.86?3.:4.,max(.0,log2(max(pixel.x,pixel.y)*256.)));
  }
  vec3 lamps=mix(vec3(1.24,.822,.5),vec3(.723,.91,1.07),step(.61,floorSeed));
  float blinds=1.-shade*smoothstep(.42,.58,paneSeed);
  glass+=open*(1.-fresnel)*mix(.77,.19,blinds)*(.033+.81*on*dim)*
    mix(room*lamps*1.85,vec3(.50,.43,.32),blinds*.68);
  glass+=vec3(.07,.129,.177)*(.36+.64*(1.-night))*(1.-fresnel);
  return mix(glass,vec3(.069,.115,.139)*(1.-night*.85)+view*.087,bar*.92);
}
`
const finish=/*glsl*/`
  vec3 eyeW=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
  vec3 normalW=inverseTransformDirection(normal,viewMatrix);
  vec3 mirrorW=reflect(-eyeW,normalW);
  float rim=pow(1.-saturate(dot(normalW,eyeW)),4.);
  float towerLevel=clamp(log2(max(.01,length(vViewPosition)*.0028)),.24,4.8);
  if(isCurtain) {
    vec3 coat=curtain(normalW,eyeW,towerUV,mirrorW,towerLevel,rim);
    outgoingLight=outgoingLight*.12+coat*(.91+.09*diffuseColor.rgb);
  } else if(isPane) {
    vec3 coat=reflection(mirrorW,towerP.y,towerLevel+.23);
    vec3 glazing=mix(vec3(.139,.205,.251),vec3(.48,.64,.725),rim);
    outgoingLight=outgoingLight*.41+coat*glazing;
    outgoingLight+=night*diffuseColor.rgb*vec3(.89,.712,.56)*(.43+.3*sin(towerP.x+.52*towerP.z));
  } else if(isSilver || isMetal) {
    vec3 coat=reflection(mirrorW,towerP.y,towerLevel+(isSilver?1.24:2.93));
    outgoingLight+=diffuseColor.rgb*(isSilver?.47:.151)*coat;
  } else if(isLamp) {
    float pulse=step(.81,fract(clock*.837));
    float level=(surface>5.5?.32+3.73*pulse:.084+4.13*night);
    outgoingLight=outgoingLight*.33+diffuseColor.rgb*level;
  }
  if(night>.001 && !isLamp) {
    float y=towerP.y;
    if(tower<1.5){
      // Concealed uplights on the observation setback and four
      // intersecting wings, fading out before the broadcast lattice.
      float bands=.21*exp(-.111*abs(y-301.))+.42*exp(-.068*abs(y-324.));
      float mast=smoothstep(331.,338.,y)*(1.-smoothstep(379.,387.,y));
      float wash=bands+mast*(.398+.293*abs(sin(2.*atan(towerP.z,towerP.x))));
      outgoingLight+=night*vec3(1.,.796,.55)*wash*diffuseColor.rgb;
    } else if(tower<2.5 && isSilver) {
      float flutes=.081+.091*abs(sin(3.11*planeUV.x));
      outgoingLight+=night*vec3(.68,.84,1.)*flutes*diffuseColor.rgb;
    } else if(tower>2.5 && y<56.4) {
      outgoingLight+=night*diffuseColor.rgb*vec3(.17,.36,.68)*(.4+.5*sin(planeUV.x*.49)*sin(y*.29));
    } else if(tower>2.5 && y>417.) {
      outgoingLight+=night*diffuseColor.rgb*vec3(.35,.44,.587)*(.11+.24*exp(-.05*abs(y-434.)));
    }
  }
`

function make(){
  const tracked:T.Texture[]=[]
  const waiting:Promise<void>[]=[]
  let dead=false
  function load(name:string,color=false,repeat=false){
    let texture!:T.Texture
    if(typeof document==='undefined')texture=new T.Texture()
    else waiting.push(new Promise<void>(resolve=>{
      texture=new T.TextureLoader().load((import.meta.env?.BASE_URL??'/')+name,
        map=>{if(dead)map.dispose();resolve()},undefined,()=>resolve())
    }))
    if(color)texture.colorSpace=T.SRGBColorSpace
    if(repeat)texture.wrapS=texture.wrapT=T.RepeatWrapping
    texture.anisotropy=4
    tracked.push(texture)
    return {value:texture}
  }
  const uReflection=load('city/reflection.webp',true)
  uReflection.value.wrapS=T.RepeatWrapping
  const maps={uReflection,uTowerRooms:load('city/rooms.webp',true),
    uTowerStone:load('world/limestone.jpg',false,true),uTowerSteel:load('world/flashing.jpg',false,true)}
  const material=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,metalness:1,roughness:1})
  material.name='Manhattan | honed stone, nickel silver, steel and glazing'
  material.customProgramCacheKey=()=>'manhattan-architectural-finish'
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,maps,lightCycle,skyCycle,{uDirection:{value:SUN}})
    shader.vertexShader=vary+'attribute vec2 elevation;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\ntowerP=position;towerN=normal;towerSurface=elevation;')
    shader.fragmentShader=vary+shader.fragmentShader
      .replace('#include <fog_pars_fragment>','#include <fog_pars_fragment>\n'+source)
      .replace('#include <color_fragment>',/*glsl*/`
        #include <color_fragment>
        float surface=towerSurface.x,tower=towerSurface.y;
        bool isStone=surface<.5, isMetal=abs(surface-1.)<.5, isSilver=abs(surface-2.)<.5;
        bool isPane=abs(surface-3.)<.5, isCurtain=abs(surface-4.)<.5;
        bool isLamp=surface>4.5&&surface<6.5;
        vec3 an=abs(towerN);
        vec2 planeUV=an.y>max(an.x,an.z)?towerP.xz:vec2(an.x>an.z?towerP.z:towerP.x,towerP.y);
        vec2 towerUV=vec2(dot(towerP.xz,vec2(-towerN.z,towerN.x))/max(.1,length(towerN.xz)),towerP.y);
        float finishHeight=.0,wetness=wet*(.46+.54*max(towerN.y,0.));
        if(isStone||surface>6.5){
          vec2 limestoneUV=planeUV*.326;
          float grain=texture2D(uTowerStone,limestoneUV).g;
          float staining=texture2D(uTowerStone,limestoneUV*vec2(2.72,.232)).r;
          vec2 tile=planeUV/(isStone?vec2(1.758,.858):vec2(1.18));
          vec2 pw=max(fwidth(tile),vec2(.0001));
          vec2 joint=abs(fract(tile+.5)-.5);
          vec2 grout=(1.-smoothstep(vec2(.001),vec2(.005)+pw*.52,joint))*
                     (1.-smoothstep(vec2(.01),vec2(.064),pw));
          float seam=max(grout.x,grout.y);
          finishHeight=grain-.087*seam;
          float salt=(grain-.7)*.75+(staining-.68)*.34-.218*seam;
          diffuseColor.rgb*=clamp(1.+salt-.26*wetness,.37,1.29);
        } else if(isSilver||isMetal) {
          float alloy=texture2D(uTowerSteel,planeUV*.272).g;
          finishHeight=alloy*.134;
          diffuseColor.rgb*=1.+(alloy-.285)*(isSilver?.232:.614)-wetness*.095;
        }
      `)
      .replace('#include <roughnessmap_fragment>',/*glsl*/`
        #include <roughnessmap_fragment>
        roughnessFactor*=(isStone||surface>6.5?.765:isMetal?.449:isSilver?.268:.213)*(1.-.56*wetness);
      `)
      .replace('#include <metalnessmap_fragment>',/*glsl*/`
        #include <metalnessmap_fragment>
        metalnessFactor*=isSilver?.672:isMetal?.527:isPane||isCurtain?.355:.019;
      `)
      .replace('#include <normal_fragment_maps>',/*glsl*/`
        #include <normal_fragment_maps>
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
        vec3 rx=cross(dy,normal),ry=cross(normal,dx);
        float determinantP=dot(rx,dx);
        normal=normalize(max(abs(determinantP),1.e-9)*normal-.036*sign(determinantP)*
          (rx*dFdx(finishHeight)+ry*dFdy(finishHeight)));
      `)
      .replace('#include <opaque_fragment>',finish+'\n#include <opaque_fragment>')
  }
  return {material,ready:Promise.all(waiting).then(()=>{}),dispose:()=>{
    dead=true
    for(const tex of tracked)tex.dispose()
    material.dispose()
  }}
}

let shared:ReturnType<typeof make>|undefined,owners=0
export function towerFinish(){
  const active=shared??=make()
  owners++
  let released=false
  return {material:active.material,ready:active.ready,dispose(){
    if(released)return
    released=true
    if(!--owners){active.dispose();shared=undefined}
  }}
}
