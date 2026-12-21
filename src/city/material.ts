import {plazaField} from './emitter'
import {ProbeStream,probeUniforms,transportGLSL} from './irradiance'
import * as THREE from 'three'
import {lightCycle, skyCycle, HEMI_POWER, SKY_COLOR, GROUND_COLOR, SUN, SUN_COLOR, SUN_POWER, type Quality} from '../environment'
import {districtGLSL, districtUniforms} from './district'
import {SKY_SCATTERING} from '../engine/radiance'
import {groundField,groundShadeGLSL} from '../engine/groundShade'
import {lampField,lampGLSL} from '../street/glow'
import {glassGLSL} from './glass'
import {surfacesGLSL} from './surfaces'
import {displayGLSL,plazaGLSL} from './display'
import {extrusionGLSL} from './casements'
import {panelAverages} from './rooftops/averages'
import {DECK,ROTOR,surveyGLSL} from './rooftops/coating'
import {RoofSurvey} from './rooftops/survey'

const common = /* glsl */ `
#include <common>
varying vec3 vWorld;
varying vec3 vGroundLocal;
varying vec3 vNormal;
varying vec4 vPanel;
varying vec3 vTint;
varying vec2 vUV;
varying vec2 vSpan;
`

const vertexShader = /* glsl */ `
${common}
uniform vec3 uGroundOrigin;
attribute vec4 panel;
attribute vec3 tint;
#ifdef CITY_TRIM
attribute vec4 crop;
${extrusionGLSL}
#else
attribute vec2 span;
uniform float clock;
#endif
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
  #ifdef CITY_TRIM
  vec3 local=trimPosition(position);
  vec4 worldPosition=modelMatrix*instanceMatrix*vec4(local,1.);
  // Orthonormal face axes keep a 45-degree bevel independent of the
  // aspect ratio of the installed beam.
  mat3 axes=mat3(normalize(instanceMatrix[0].xyz),normalize(instanceMatrix[1].xyz),normalize(instanceMatrix[2].xyz));
  vec3 transformedNormal=normalize(normalMatrix*axes*normal);
  bool face=normal.z>.99;
  float shade=face?(frame.w>.93?1.:.92):normal.y<-.1?.56:normal.z>.1?1.:.84;
  vPanel=vec4(face?panel.x:panel.w,panel.y,clamp(worldPosition.y-panel.z,0.,255.),255.*shade);
  vUV=face?mix(crop.xy,crop.zw,local.xy+.5):
    vec2(dot(worldPosition.xyz,vec3(.42,.17,.36)),dot(worldPosition.xyz,vec3(-.21,.41,.18)));
  float spanBits=round((1.-frame.w)*1048576.);
  vSpan=face&&frame.w>.93&&spanBits>0.?vec2(mod(spanBits,256.),floor(spanBits/256.)):vec2(1.);
  #else
  vec3 point=position;
  vec3 axis=normal;
  vPanel = panel;
  vUV = uv;
  vSpan = span;
  #ifndef CITY_SIMPLE
    // Only the stamped fan blades carry a relative xz offset in their UV.
    // Move the true geometry and its highlights with the shared sky clock.
    if(panel.x==${ROTOR}.) {
      float angle=clock*(3.42+.015*panel.y)+panel.y;
      float c=cos(angle),s=sin(angle);
      mat2 turn=mat2(c,s,-s,c);
      point.xz+=turn*uv-uv;
      axis.xz=turn*axis.xz;
      vUV=.37*uv+.5;
      vPanel.x=59.;
    }
  #endif
  vec4 worldPosition = modelMatrix * vec4(point, 1.0);
  vec3 transformedNormal = normalize(normalMatrix * axis);
  #endif
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  vWorld = worldPosition.xyz;
  vGroundLocal = vWorld-uGroundOrigin;
  vNormal = inverseTransformDirection(transformedNormal, viewMatrix);
  vTint = tint * tint;
  #include <fog_vertex>
  #include <shadowmap_vertex>
}
`

export const bayLookupGLSL = /* glsl */ `
vec3 roomRand(vec3 p) {
  p = fract(p * vec3(.14389,.09167,.12113));
  p += dot(p, p.yzx + 17.43);
  return fract((p.xxy + p.yzz) * p.zyx);
}

// On a thin projected mullion one texture gradient can become singular.
// Some anisotropic texture units then return NaN even from an 8-bit map.
// Recover the *same texel* at a bounded mip before tracing the next step.
// This prevents even a single invalid channel from entering HDR history.
vec4 baySample(highp sampler2D imageMap,vec2 st,vec2 dx,vec2 dy){
  vec4 sampleColor=textureGrad(imageMap,st,dx,dy);
  if(any(isnan(sampleColor))||any(isinf(sampleColor))){
    vec2 px=vec2(textureSize(imageMap,0));
    float lod=log2(max(max(length(px*dx),length(px*dy)),1.));
    sampleColor=textureLod(imageMap,st,clamp(lod,0.,4.));
  }
  return sampleColor;
}

vec2 bayUV(vec2 base, vec2 uv, float width) {
  // Large guard texels wrap each panel independently. Limit the footprint
  // at oblique angles to protect from adjacent cells in very coarse mips.
  float m = min(.27, max(0.0, width*.83-.02));
  return base + clamp(fract(uv), vec2(m), vec2(1.0-m)) * (11.0/96.0);
}

`

const fragmentShader = /* glsl */ `
${common}
#include <packing>
#include <fog_pars_fragment>
#include <shadowmap_pars_fragment>
#include <lights_pars_begin>
#include <shadowmask_pars_fragment>
${districtGLSL}
${transportGLSL}
${groundShadeGLSL}
uniform sampler2D uBays;
uniform highp uvec4 uPanelAverages[64];
uniform sampler2D uRelief;
uniform sampler2D uRooms;
uniform sampler2D uReflection;
uniform vec3 uTrimRadius;
uniform vec3 uSun;
uniform vec3 uDirection;
uniform vec3 uSky;
uniform vec3 uGround;
uniform float night;
uniform float storm;
${SKY_SCATTERING}

${bayLookupGLSL}
vec3 interior(vec2 coord, vec3 eye, float index, float lod) {
  // Ray-box intersection inside one room. The five visible faces are
  // projected into a single square preserving correct side-wall parallax.
  vec3 ray = vec3(-eye.xy, max(.06,eye.z));
  vec2 origin = coord*2.0 - 1.0;
  vec2 toEdge = (1.0 - sign(ray.xy)*origin) / max(vec2(.0001),abs(ray.xy));
  float travel = min(min(toEdge.x,toEdge.y), 2.4 / ray.z);
  vec3 hit = vec3(origin,0.0) + ray*travel;
  vec2 uv = hit.xy * (.5 - (.26/2.4)*hit.z) + .5;
  vec2 cell = vec2(mod(index,4.0),1.0-floor(index*.25));
  uv = (cell + clamp(uv,vec2(.027),vec2(.973))) * vec2(.25,.5);
  return textureLod(uRooms, uv, min(lod,4.0)).rgb;
}

${displayGLSL}
${plazaGLSL}
${lampGLSL}
${glassGLSL}
${surfacesGLSL}
${surveyGLSL}

void main() {
  vec3 eye = cameraPosition-vWorld;
  float distanceToEye = max(.005,length(eye));
  eye /= distanceToEye;
  vec3 normal = normalize(vNormal);
  vec3 horizontal = abs(normal.y)>.998 ? vec3(1.0,0.0,0.0) :
    normalize(cross(vec3(0.0,1.0,0.0),normal));
  vec3 vertical = cross(normal,horizontal);
  vec3 v = vec3(dot(eye,horizontal),dot(eye,vertical),dot(eye,normal));
  vec2 uv = vUV;
  vec2 gu=dFdx(uv), gv=dFdy(uv);
  vec2 bayPixel=abs(gu)+abs(gv);
  float fw = max(length(gu),length(gv));
  float narrow = min(length(gu),length(gv));
  float minified = smoothstep(.13,.87,max(narrow,fw*.34));
  gu *= min(1.0,.215/max(fw,.00001))*(11.0/96.0);
  gv *= min(1.0,.215/max(fw,.00001))*(11.0/96.0);
  float style = floor(vPanel.x+.5);
  float parcel = floor(vPanel.y+.5);
  if (style>=64.) {
    vec3 displayColor=signRadiance(style,vUV,parcel,log2(max(.001,fw)*288.));
    gl_FragColor=vec4(displayColor,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    return;
  }
  if (vUV.y<0.0 && style<40.0) style=58.0;
  vec2 cell=(vec2(mod(style,8.0),7.0-floor(style/8.0))+.0416667)*.125;
  vec3 detailNormal = normal;
  float facing=dot(normal,uDirection);
  float revealShadow=1.;
  float aperture=1.;
  #ifdef CITY_TRIM
    // Keep the original mortar, carved stone and paint normals on the
    // stepped cladding. The reveal and its silhouette are already modelled.
    if(style<40.) {
      vec4 data=baySample(uRelief,bayUV(cell,uv,fw),gu,gv);
      vec2 n=(data.xy*2.-1.)*(1.-smoothstep(64.,245.,distanceToEye));
      detailNormal=normalize(normal+.87*(horizontal*n.x+vertical*n.y));
      aperture=saturate((data.a*255.-96.)/159.);
    }
  #elif !defined(CITY_SIMPLE)
    if (distanceToEye<245.0) {
      vec4 data=baySample(uRelief,bayUV(cell,uv,fw),gu,gv);
      #ifdef CITY_FULL
        // A second displacement on the pane behind a real return causes
        // duplicate sashes at grazing angles. Resume the height trace at
        // the edge of the current worker-selected extrusion radius.
        float virtualDepth=style<=26.&&uTrimRadius.x>0.?
          smoothstep(.65,1.,distanceToEye/max(.001,uTrimRadius.x)):1.;
        if (distanceToEye<45.0 && style<32.0 && virtualDepth>.001) {
          // Minified bays fade into the measured relief. Resolve occlusion at
          // grazing angles with a bounded layer search and linear intersection.
          vec2 skew=-v.xy/max(.29,v.z)*.076*(1.-smoothstep(18.,45.,distanceToEye))*virtualDepth;
          vec2 stepUV=skew*.125;
          float depth=0.,lastGap=0.;
          for(int i=0;i<8;i++){
            lastGap=1.-data.b-depth;
            if(lastGap<=0.)break;
            uv+=stepUV;depth+=.125;
            data=baySample(uRelief,bayUV(cell,uv,fw),gu,gv);
            float gap=1.-data.b-depth;
            if(gap<=0.){
              uv-=stepUV*(-gap/max(.0001,lastGap-gap));
              data=baySample(uRelief,bayUV(cell,uv,fw),gu,gv);
              break;
            }
          }
        }
        if(style<40. && facing>.04 && distanceToEye<72. && fw<.055){
          // Trace the incoming ray out of a recess in the height atlas. For
          // low sun the window reveal can shade the panes and lintel long
          // before the lower-resolution district shadow map sees the edge.
          vec2 key=vec2(dot(horizontal,uDirection),dot(vertical,uDirection));
          vec2 rise=key*vec2(.082,.069)/max(.19,facing);
          float one=baySample(uRelief,bayUV(cell,uv+rise*.16,fw),gu,gv).b-.16;
          float two=baySample(uRelief,bayUV(cell,uv+rise*.34,fw),gu,gv).b-.34;
          float weight=(1.-smoothstep(42.,72.,distanceToEye))*(1.-smoothstep(.016,.055,fw));
          revealShadow-=.84*weight*smoothstep(.023,.136,max(one,two)-data.b);
        }
        aperture=mix(1.,saturate((data.a*255.-96.)/159.),1.-smoothstep(76.,245.,distanceToEye));
      #endif
      vec2 n=(data.xy*2.0-1.0)*(1.0-smoothstep(64.0,245.0,distanceToEye));
      detailNormal=normalize(normal+.87*(horizontal*n.x + vertical*n.y));
    }
  #endif
  vec4 sampleBay=baySample(uBays,bayUV(cell,uv,fw),gu,gv);
  vec3 paneTint=sampleBay.rgb;
  if((fw>.02 && style<40.) || minified>.001) {
    // Mip generation mixes the bright glass tint with darker brick. Use
    // the separately integrated material values for partially covered texels
    // before lighting either surface, then fade to their area-weighted mean.
    uvec4 average=uPanelAverages[int(style)];
    vec4 masonry=vec4(unpackUnorm2x16(average.x),unpackUnorm2x16(average.y));
    vec3 glazing=vec3(unpackUnorm2x16(average.z),unpackUnorm2x16(average.w).x);
    float coverage=saturate((1.-sampleBay.a)*2.008);
    float filterLevel=smoothstep(.02,.19,fw);
    float stoneFilter=max(minified,filterLevel*smoothstep(.02,.68,coverage));
    float glassFilter=max(minified,filterLevel*(1.-smoothstep(.22,.92,coverage)));
    sampleBay.rgb=mix(sampleBay.rgb,masonry.rgb,stoneFilter);
    sampleBay.a=mix(sampleBay.a,masonry.a,minified);
    paneTint=mix(paneTint,glazing,glassFilter);
  }
  #ifdef CITY_TRIM
  const float glass=0.;
  #else
  float glass=saturate((1.0-sampleBay.a)*2.008);
  #endif
  vec2 visibility = districtLight(vWorld+normal*1.65);
  float beam=visibility.y;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && !defined(CITY_SIMPLE)
    vec2 bounds=abs(vDirectionalShadowCoord[0].xy-.5);
    float zone=1.0-smoothstep(.441,.498,max(bounds.x,bounds.y));
    if (zone>0.0) beam=mix(beam,getShadowMask(),zone);
  #endif
  float h=vPanel.z;
  vec3 masks=surfaceWear(normal,horizontal,distanceToEye,parcel);
  vec3 transported;
  float skyWeight,trust;
  transportAt(vWorld,normal,transported,skyWeight,trust);
  vec2 surround=vec2(0.);
  if(trust<.995)surround=surroundings(normal,distanceToEye);
  float edge=min(uv.x,vSpan.x-uv.x);
  float upper=vSpan.y-uv.y;
  float dimension=float(style<32. && style!=30. && vSpan.y>1. && vSpan.x>1.);
  float upperShadow=1.-.25*(1.-smoothstep(.0,.34,upper))*dimension;
  beam*=revealShadow;
  float lit=saturate(dot(detailNormal,uDirection));
  #if NUM_HEMI_LIGHTS > 0
    vec3 ambient=mix(hemisphereLights[0].groundColor,hemisphereLights[0].skyColor,
      .62+.38*detailNormal.y)*RECIPROCAL_PI;
  #else
    vec3 ambient=mix(uGround,uSky,.62+.38*detailNormal.y);
  #endif
  float exposure = (.77 + .23*smoothstep(0.0,24.0,h)) * sqrt(visibility.x)*(1.-.55*surround.x);
  // Skylight is not the only component of a narrow street's fill. Retain
  // diffuse interreflection from the ground and overcast environment.
  float fill=.30+.70*sqrt(skyWeight);
  exposure=mix(exposure,fill,trust);
  ambient *= exposure;
  ambient *= mix(vec3(1.0),vec3(.83,.89,.96),night);
  ambient *= mix(vec3(1.0),vec3(.83,.98,1.12),storm);
  #if NUM_DIR_LIGHTS > 0
    vec3 irradiance=directionalLights[0].color*RECIPROCAL_PI;
  #else
    vec3 irradiance=mix(uSun,vec3(.039,.063,.14),night)*(1.0-.88*storm);
  #endif
  vec3 sunlight=irradiance*beam;
  vec3 plaza=plazaIrradiance(vWorld,normal,night,dusk);
  ambient+=plaza;
  #ifndef CITY_SIMPLE
    if(h<21. && distanceToEye<265.) {
      vec4 lamp=lampAt(vWorld);
      ambient+=vec3(1.26,.88,.54)*(.143+.71*saturate(dot(detailNormal,lamp.xyz)))*lamp.w;
    }
  #endif
  vec3 bounce=irradiance*surround.y*vec3(.229,.176,.137);
  bounce=mix(bounce,irradiance*transported*(1.-night),trust);
  ambient+=bounce*(1.-.57*night)+indirectAt(vWorld,normal);
  if(normal.y>.18 && distanceToEye<74.){
    vec2 shade=groundShade(vGroundLocal);
    ambient*=shade.x;
    sunlight*=shade.y;
  }
  ambient*=.51+.49*aperture;
  sunlight*=.65+.35*aperture;
  vec3 viewRay=reflect(-eye,detailNormal);
  float spec=saturate(dot(viewRay,uDirection));
  float foot=1.0-.29*(1.0-smoothstep(0.0,1.3,h));
  float variation=1.0;
  if (style<40.0) {
    float row=floor(uv.y);
    float noise=roomRand(vec3(row,parcel,3.7)).x;
    variation += (noise-.5)*.097*(1.-smoothstep(.18,.64,bayPixel.y));
    float strip=roomRand(vec3(floor(uv.x),parcel,5.3)).y;
    variation += (strip-.5)*.071*(1.-smoothstep(.18,.64,bayPixel.x));
  }
  vec3 albedo=sampleBay.rgb*vTint;
  float neutral=dot(albedo,vec3(.23,.68,.09));
  albedo=mix(albedo,vec3(neutral),.21);
  if (style>=8.0 && style<=15.0 || style==31.0 || style==61.0)
    albedo=mix(albedo,vec3(neutral),.25);
  #if !defined(CITY_SIMPLE) && !defined(CITY_TRIM)
    vec2 roofDx=dFdx(vWorld.xz),roofDy=dFdy(vWorld.xz);
    if(abs(vSpan.x-${DECK}.)<.5 && style>=40. && style<44. && normal.y>.99 && distanceToEye<359.)
      albedo=surveyAlbedo(albedo,distanceToEye,roofDx,roofDy);
  #endif
  albedo=weather(albedo,normal,masks,style,h);
  vec3 result=albedo*(ambient+sunlight*lit)*variation*(1.0-.18*storm);
  float rough=style>=56. && style<=60.?.105:.032;
  result+=sunlight*pow(spec,19.)*rough*(.48+masks.b)*saturate(facing*2.);
  if (storm>.001 && style>=40.0) {
    float wet=pow(1.0-saturate(v.z),3.0)*.16+.044;
    result+=ambient*(wet*storm)*(1.0+normal.y);
  }
  result+=sunlight*(.027*pow(spec,16.0)+.014*pow(spec,47.0))*saturate(facing*3.0);
  if(glass>.018) {
    vec2 pane=fract(uv);
    // Quantise the bearing and span so perpendicular and adjacent wings of a
    // building do not repeat one another's window layouts. Count from the roof
    // so tenants stay put as the street-level lobby streams in and out.
    bool curtain=style>=16. && style<24.;
    float floorNum=floor(vSpan.y+.5)-floor(uv.y);
    float facade=parcel+floor(dot(normal.xz,vec2(43.,67.))+.5)*.17+floor(vSpan.x+.5)*.083;
    vec3 floorPlan=roomRand(vec3(parcel+1.5,floorNum,17.));
    float unitWidth=curtain?floor(2.+floorPlan.x*7.):floor(1.+floorPlan.x*2.82);
    float tenancy=floor(floor(uv.x)/unitWidth+floorPlan.y);
    vec3 suite=roomRand(vec3(tenancy,floorNum,facade));
    vec3 r=roomRand(vec3(floor(uv.x)+.43,floorNum,facade+.59));
    float coherence=1.-smoothstep(.055,.30,fw);
    float windowDetail=1.-smoothstep(.18,.57,fw);
    // A lit suite may still be several pixels wide after the individual
    // windows are unresolved. Filter along both projected axes separately.
    float suitePixel=max(bayPixel.y,bayPixel.x/unitWidth);
    float suiteDetail=max(windowDetail,1.-smoothstep(.18,.72,suitePixel));
    float floorDetail=1.-smoothstep(.19,.61,bayPixel.y);

    // Pressurised insulated glass bows at its centre. Tiny installation tilt
    // survives to the distance where the individual panes can be resolved.
    float stress=curtain?.019:.010;
    vec2 curvature=(pane-.5)*(stress*(.28+1.64*r.z));
    #ifndef CITY_SIMPLE
      if(curtain && coherence>.0) {
        float split=divisions(style);
        vec2 glassPane=vec2(fract(uv.x*split),pane.y);
        vec2 q=glassPane*2.-1.;
        vec3 fitter=roomRand(vec3(floor(uv.x*split),floorNum,facade+.78));
        vec2 sag=q*(1.-q.yx*q.yx);
        // Millimetres of deflection over a full pane. Keep the skyline
        // legible across multiple windows instead of lensing every panel.
        curvature=sag*(.0018+.0058*fitter.y)+(fitter.xy-.5)*.008;
      }
    #endif
    vec2 wobble=(r.xy-.5)*.009+curvature+(masks.xy-.5)*.003;
    vec3 paneNormal=normalize(normal+coherence*(wobble.x*horizontal+wobble.y*vertical));
    vec3 mirror=reflect(-eye,paneNormal);
    float level=clamp(log2(max(.01,fw)*89.),.75,5.6);
    vec3 env=reflection(mirror,h,level);
    #ifdef CITY_FULL
      if(distanceToEye<270. && glass>.25 && abs(normal.y)<.08)
        env=localReflection(env,normal,mirror,distanceToEye,curtain?.905:.715);
    #endif
    float spandrel=curtain?
      (1.-smoothstep(.105,.258,dot(paneTint,vec3(.24,.61,.15))))*(1.-minified):0.;
    // Metal ventilation screens at the intake storeys, aligned to the
    // projecting louvres modelled by detail.ts. Suppress grille aliasing.
    float vent=curtain && vSpan.y>16.5 && floor(uv.y)>=13. && mod(floor(uv.y),13.)<.5?
      floorDetail*(.49+.34*floorPlan.y)*
      (1.-smoothstep(.19-.5*bayPixel.y,.23+.5*bayPixel.y,pane.y)):0.;

    // Occupancy is correlated within a suite, with some entire office floors
    // left dark and occasional replacement panes with a different coating.
    float opening=(1.-spandrel)*(1.-vent);
    float suiteLight=mix(.5,r.x,windowDetail);
    float lamps=mix(suiteLight,suite.x,curtain?.73:.23);
    float schedule=.064*storm+dusk*.156+night*(curtain?.20:.268);
    float occupied=smoothstep(.78,.956,lamps+schedule);
    if(curtain) {
      float litFloor=smoothstep(.83,1.,floorPlan.z+schedule*.55);
      occupied=max(occupied,litFloor*(.58+.31*mix(.5,r.z,windowDetail)));
      occupied*=mix(.17,1.,smoothstep(.08,.31,floorPlan.z));
    }
    occupied*=1.-.21*night*fract(parcel*.5357);
    float groupDetail=mix(windowDetail,suiteDetail,curtain?.78:.16);
    occupied=mix(.067+.26*night+.13*dusk,occupied,groupDetail)*opening;
    float farLamps=style<30.?night*smoothstep(.24,.88,max(narrow,fw*.4)):0.;
    occupied*=1.-farLamps;
    float cool=smoothstep(curtain?.44:.71,.89,mix(r.z,suite.z,curtain?.92:.48));
    vec3 lampColor=mix(vec3(1.,.48,.195),vec3(.74,.85,1.),cool);
    lampColor=mix(vec3(1.,.67,.42),lampColor,groupDetail);
    float illum=1.+(r.z-.5)*(curtain?.138:.22)*windowDetail;
    illum*=mix(1.,.57,spandrel)*(.89+.22*masks.r);
    float finishing=mix(.5,suite.y,suiteDetail);
    vec3 transmission=vec3(.022,.027,.036)*illum*(.52+.89*finishing);
    #ifndef CITY_SIMPLE
      if(distanceToEye<235.) {
        float room=curtain?(suite.z<.36?3.:suite.z<.68?5.:suite.z<.88?4.:1.)
                          :(r.z<.31?0.:r.z<.56?1.:r.z<.78?2.:7.);
        if(style>=34. && style<=37.)room=6.;
        vec2 roomUV=vec2(r.y<.5?pane.x:1.-pane.x,pane.y);
        vec3 roomRay=vec3(r.y<.5?v.x:-v.x,v.yz);
        vec3 photo=interior(roomUV,roomRay,room,clamp(log2(max(.001,fw)*256.),.0,4.));
        vec3 inside=photo*(vec3(.167,.182,.201)*illum+lampColor*(.51+.57*night)*occupied);
        inside+=photo*(sunlight*lit*.19+bounce*.3);
        transmission=mix(transmission,inside,1.-smoothstep(95.,235.,distanceToEye));
      }
    #endif

    // Place blinds a hand's breadth behind the glazing. Integrate the
    // fractional coverage once a slat or fabric fold is below pixel size.
    if(style<26. && opening>.01) {
      vec2 shadeUV=pane-clamp(v.xy/max(.2,v.z),vec2(-2.),vec2(2.))*.044*coherence;
      float draw=mix(suite.y,r.y,curtain?.22:.71);
      float drop=clamp((draw-.39+.098*lit)*1.73,.0,.89);
      float edgeY=max(.006,.55*bayPixel.y);
      float across=shadeUV.y+drop-1.;
      float blind=smoothstep(-edgeY,edgeY,across);
      float folds=.0;
      #ifndef CITY_LOW
        if(!curtain&&r.z<.39) {
          float center=shadeUV.x-.48+.093*(suite.z-.5);
          float edgeX=max(.006,.55*bayPixel.x);
          blind=smoothstep(-edgeX,edgeX,abs(center)-(.58-.62*draw));
          folds=.26*cos(shadeUV.x*89.)*(1.-smoothstep(.011,.046,bayPixel.x));
        }else{
          float slat=1.-smoothstep(.045,.19,abs(fract(shadeUV.y*39.)-.5));
          folds=-.37*slat*(1.-smoothstep(.004,.021,bayPixel.y));
          folds-=.24*(1.-smoothstep(.002,.024,abs(across)))*coherence;
        }
      #endif
      blind=mix(.237,blind,windowDetail)*opening;
      vec3 fabric=mix(vec3(.87,.75,.59),vec3(.71,.83,.97),suite.z);
      fabric=mix(vec3(.85,.81,.75),fabric,windowDetail);
      vec3 shaded=fabric*(.095+sunlight*lit*.136+lampColor*occupied*.184);
      transmission=mix(transmission,shaded*(1.+folds),blind);
    }
    transmission*=mix(1.,.143+occupied*1.01,night);
    transmission+=occupied*lampColor*(.076+night*.154+.049*dusk)*(.69+.31*windowDetail);
    if(style>=34.&&style<=37.)transmission+=vec3(.41,.24,.1)*night;

    float coating=fract(parcel*.31689);
    float strength=curtain?.58+.145*coating:.30+.112*coating;
    strength*=1.-.36*night;
    strength*=.95+.10*masks.y+(.092*(r.y-.5)-.12*step(.963,r.x))*windowDetail;
    strength=mix(strength,.92,spandrel);
    float fresnel=pow(1.-saturate(dot(eye,paneNormal)),5.);
    float reflectance=mix(strength,.98,fresnel);
    vec3 filterColor=mix(vec3(.46,.56,.68),sqrt(paneTint),.65);
    if(curtain)filterColor*=mix(vec3(.86,1.03,1.09),vec3(1.09,.99,.94),coating);
    if(curtain) {
      // Floor-wide batches of coated glass and individual replacements.
      float shift=(suite.y-.5)*suiteDetail*.17+(floorPlan.x-.5)*floorDetail*.084;
      shift+=step(.931,r.y)*windowDetail*(r.z-.5)*.39;
      filterColor*=vec3(1.+shift,1.+.21*shift,1.-.64*shift);
      filterColor*=1.-.094*masks.g-.26*spandrel;
    }
    vec3 window=mix(transmission,env*filterColor*illum*.87,reflectance);
    if(farLamps>.001)window+=cityLights(vec2(vUV.x,upper),bayPixel,facade,parcel,style)
      *(farLamps*opening*(1.-.72*fresnel));
    float grime=max(.0,.5-masks.y)*.16+.017*max(.0,.52-masks.r);
    window+=grime*(ambient+sunlight*lit*.51)+plaza*.21;
    window*=mix(.68,1.,exposure)*(.74+.26*aperture);
    float glint=saturate(dot(mirror,uDirection));
    float spark=.33*pow(glint,67.)+3.8*pow(glint,1260.);
    window+=sunlight*spark*saturate(facing*5.);
    if(vent>.001) {
      float grille=.61+.31*cos(pane.y*103.)*(1.-smoothstep(.015,.046,bayPixel.y));
      window=mix(window,(ambient+sunlight*lit)*vec3(.083,.094,.103)*grille,vent);
    }
    result=mix(result,window*mix(vTint,vec3(1.),.54),glass);
  }
  #if !defined(CITY_SIMPLE) && !defined(CITY_TRIM)
    if(style>=16.&&style<24.&&fw<.55)
      result=curtainJoints(result,style,uv,bayPixel,masks,sunlight*lit,ambient,1.-saturate(v.z));
  #endif
  if(style<26.&&night>.001&&fw>.10&&bayPixel.y<.86){
    // Preserve the unlit slab between storeys as windows cross into the
    // averaged atlas. Filter separately across the floor and the pier.
    float slab=stripArea(fract(upper+.47)-.5,.113,bayPixel.y);
    float post=stripArea(fract(uv.x+.5)-.5,.049,bayPixel.x);
    float slabShade=.68*slab*(1.-smoothstep(.38,.86,bayPixel.y));
    float pierShade=.41*post*(1.-smoothstep(.35,.72,bayPixel.x));
    result*=mix(1.,(1.-slabShade)*(1.-pierShade),night*smoothstep(.10,.21,fw));
  }
  // Recessed equipment floors and piers have a real scale in bays. Filter
  // the reveal across the current pixel footprint before it can alias.
  #ifndef CITY_SIMPLE
  if(dimension>.0 && vSpan.y>8. && fw<1.55) {
    float bay=fract(parcel*.381966);
    float pitch=5.+floor(5.*bay);
    float spread=max(.033,.62*fw);
    float zone=mod(upper+.24,pitch);
    float gap=min(zone,pitch-zone);
    float shadow=1.-smoothstep(.158-spread,.158+spread,gap);
    float lip=1.-smoothstep(.053-spread,.053+spread,abs(gap-.218));
    float corner=1.-smoothstep(.24-spread,.24+spread,edge);
    float reach=1.-smoothstep(.52,1.55,fw);
    float trim=mix(.16,.56,step(.48,bay))*reach;
    result*=1.-trim*(.64*shadow+.22*corner);
    result+=trim*(lip+.28*corner)*(ambient*.135+sunlight*(.11*lit+.027));
  }
  #endif
  if(minified>.0 && style<32.) {
    // At a subpixel bay width, retain the wider architectural rhythm
    // without relying on unresolved individual windows or fine grille lines.
    float verticals=sin(uv.x*1.23+parcel)+.47*sin(uv.x*.43+parcel);
    float bands=sin(uv.y*1.41)+.42*sin(uv.y*.58);
    float attenuation=1.-smoothstep(.76,2.1,fw);
    result*=1.+minified*attenuation*(.037*verticals+.044*bands);
  }
  result*=vPanel.w/255.0 * foot * upperShadow;
  gl_FragColor=vec4(result,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

/** Material and texture ownership is per City, shared by all of its meshes. */
export const buildingReflectionMaps={
  uBays:{value:null as THREE.Texture|null},
  uSigns:{value:null as THREE.Texture|null}
}
export class CityMaterial {
  private textures: THREE.Texture[]=[]
  readonly ready:Promise<void>
  readonly probes:ProbeStream
  readonly roofs:RoofSurvey
  readonly detail:THREE.ShaderMaterial
  readonly distant:THREE.ShaderMaterial

  constructor(quality:Quality) {
    this.probes=new ProbeStream(quality)
    this.roofs=new RoofSurvey(quality)
    const loader = new THREE.TextureLoader()
    const waiting:Promise<void>[]=[]
    const load = (name:string, color=true) => {
      let texture!:THREE.Texture
      waiting.push(new Promise<void>((resolve,reject)=>{
        texture = loader.load('/city/'+name+'.webp',()=>resolve(),undefined,reject)
      }))
      texture.colorSpace = color?THREE.SRGBColorSpace:THREE.NoColorSpace
      texture.anisotropy=quality==='high'?8:quality==='medium'?4:1
      if (name==='reflection') texture.wrapS=THREE.RepeatWrapping
      if (name==='wear') {texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=2}
      this.textures.push(texture)
      return texture
    }
    const simple=quality==='low'
    const bays=load(simple?'facades-low':quality==='high'?'masonry':'facades')
    const signs=load(quality==='high'?'signs':'signs-low')
    buildingReflectionMaps.uBays.value=bays
    buildingReflectionMaps.uSigns.value=signs
    const relief=simple ? null : load(quality==='high'?'stone':'relief',false)
    const rooms=simple ? null : load('rooms')
    const reflection=simple ? null : load('reflection')
    const wear=simple ? null : load('wear',false)
    this.ready=Promise.all(waiting).then(()=>undefined)
    const create=(distant:boolean) => {
      const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights,THREE.UniformsLib.fog])
      Object.assign(uniforms,probeUniforms,districtUniforms,lampField,plazaField,groundField,this.roofs.uniforms,{
        uBays:{value:bays}, uPanelAverages:panelAverages, uRelief:{value:relief},uSigns:{value:signs},
        uRooms:{value:rooms}, uReflection:{value:reflection},uWear:{value:wear},
        uTrimRadius:{value:new THREE.Vector3()},
        uDirection:{value:SUN}, ...lightCycle, ...skyCycle,
        uSun:{value:new THREE.Color(SUN_COLOR).multiplyScalar(SUN_POWER/Math.PI)},
        uSky:{value:new THREE.Color(SKY_COLOR).multiplyScalar(HEMI_POWER/Math.PI)},
        uGround:{value:new THREE.Color(GROUND_COLOR).multiplyScalar(HEMI_POWER/Math.PI)}
      })
      return new THREE.ShaderMaterial({
        name:distant?'Distant architecture':'Architecture',
        defines:simple?{CITY_SIMPLE:1,CITY_LOW:1}:distant?{CITY_SIMPLE:1}:quality==='high'?{CITY_FULL:1}:{},
        vertexShader,fragmentShader,uniforms,lights:true,fog:true,
      })
    }
    this.detail=create(false)
    this.distant=create(true)
  }

  dispose() {
    if(buildingReflectionMaps.uSigns.value===this.detail.uniforms.uSigns.value){
      buildingReflectionMaps.uBays.value=null
      buildingReflectionMaps.uSigns.value=null
    }
    this.probes.dispose()
    this.roofs.dispose()
    this.detail.dispose()
    this.distant.dispose()
    for (const texture of this.textures) texture.dispose()
    this.textures=[]
  }
}
