import * as T from 'three'
import { lightCycle, skyCycle, SUN, type Quality } from '../environment'
import { bayLookupGLSL, buildingReflectionMaps } from '../city/material'
import { displayGLSL, wetBillboardGLSL } from '../city/display'
import { glassGLSL } from '../city/glass'
import { streetLabels, streetLight, streetReflection } from './light'
import {steeringInputs,steeringMotion} from './motorDynamics'

/** The nearby panes reuse the building intersection tree and live signs. The
 * wide photographic fallback remains the one used by the surrounding roads.
 * No separate scene render or additional texture allocation is needed. */
const reflections=/* glsl */`
  uniform float clock;
  uniform sampler2D uBays;
  #define vWorld vStreetWorld
  #define uDirection streetSun
  #define uSun vec3(1.09,.84,.65)
  #define night streetNight
  #define storm streetStorm
  #define dusk uStreetDusk
  // Select only the lightweight sky fallback and the full intersection path.
  #define CITY_LOW
  #define CITY_FULL
  ${bayLookupGLSL}
  ${displayGLSL}
  ${glassGLSL}
  ${wetBillboardGLSL}
  #undef CITY_FULL
  #undef CITY_LOW
  #undef vWorld
  #undef uDirection
  #undef uSun
  #undef night
  #undef storm
  #undef dusk
  #define CAR_REFLECTIONS
`

// A shaded cabin behind the outer laminate. The far window, seat backs,
// mirror and dashboard project at different depths as the observer moves.
const GLAZING=/* glsl */`
float cabinShape(vec2 p,vec2 size) {
  vec2 q=abs(p)/size;
  float d=dot(q*q,q*q);
  return 1.-smoothstep(.78,1.18,d);
}
vec3 cabinLight(vec3 panel,vec3 view,float occupied,float sunlit) {
  vec2 uv=panel.xy;
  float t=uv.y;
  bool side=panel.z>2.5;
  bool front=panel.z<1.5;
  vec2 offset=vec2(side?view.z:view.x,view.y);
  vec2 farPane=uv-offset*vec2(.82,.75);
  float fill=cabinShape(farPane-vec2(0.,.49),vec2(side?1.22:.68,.35));
  vec2 seat=uv-offset*vec2(.48,.42);
  float x=side?abs(seat.x-.36)-.58:abs(seat.x)-.46;
  float cushion=cabinShape(vec2(x,seat.y-.13),vec2(.284,.197));
  float rest=cabinShape(vec2(x,seat.y-.422),vec2(.144,.147));
  float silhouette=max(cushion,rest);
  if(front) {
    vec2 driver=uv-offset*vec2(.36,.34)+vec2(.46,0.);
    float head=cabinShape(driver-vec2(0.,.565),vec2(.142,.19));
    float coat=cabinShape(driver-vec2(0.,.234),vec2(.274,.191));
    silhouette=max(silhouette,occupied*max(head,coat));
  }
  vec3 light=vec3(.032,.043,.057)*(.7+.6*sunlit);
  vec3 cabin=light*(.23+fill*.74)*(1.-.78*silhouette);
  if(front){
    float mirror=cabinShape(uv-offset*.09-vec2(0.,.812),vec2(.158,.048));
    float stalk=cabinShape(uv-vec2(0.,.92),vec2(.018,.102));
    float dash=1.-smoothstep(.118,.143,t+.08*uv.x*uv.x);
    float wheel=1.-smoothstep(.012,.031,abs(length((uv+vec2(.46,-.107)-offset*.23)*vec2(1.,1.14))-.23));
    cabin*=1.-.89*max(max(stalk,mirror),max(wheel,dash));
  }
  return cabin*(1.-.8*streetNight);
}
`

const cabin=/* glsl */`
  float oblong(vec3 p,vec3 d,vec3 center,vec3 invR) {
    vec3 x=(p-center)*invR;
    vec3 v=d*invR;
    float t=clamp(-dot(v,x)/max(dot(v,v),.001),0.,3.03);
    vec3 nearest=x+v*t;
    return 1.-smoothstep(.83,1.14,dot(nearest,nearest));
  }
  // First-hit silhouettes through tinted panes keep the headrests, wheel
  // and dashboard in perspective without transparent sorting or extra draws.
  vec3 upholstery(vec3 p,vec3 dir,float kind,float occupied) {
    p.y-=kind<.5?.0:kind<1.5?.066:.18;
    float occlusion=0.;
    float driver=0.;
    for(int i=0;i<2;i++) {
      float side=i==0?-.414:.414;
      for(int j=0;j<2;j++){
        float row=j==0?.018:.981;
        float head=oblong(p,dir,vec3(side,1.166,row),vec3(7.08,9.3,11.8));
        float rest=oblong(p,dir,vec3(side,.814,row-.022),vec3(3.85,3.24,8.4));
        occlusion=max(occlusion,max(head,rest));
      }
    }
    if(occupied>.5){
      driver=oblong(p,dir,vec3(-.414,1.194,-.139),vec3(9.55,7.48,8.83));
      driver=max(driver,oblong(p,dir,vec3(-.416,.901,-.142),vec3(4.62,3.56,6.51)));
    }
    float dashboard=oblong(p,dir,vec3(0.,.852,-1.082),vec3(1.16,7.47,2.67));
    // The hub and rim share a tilted plane in front of the driver. The
    // overhead mirror sits farther back than the inner face of the glass.
    vec3 hub=vec3(-.414,.954,-.556);
    vec3 wheelN=vec3(.0,.38,.925);
    float denom=dot(dir,wheelN);
    float t=dot(hub-p,wheelN)/(abs(denom)<.0001?.0001:denom);
    if(t>.0&&t<3.){
      float radius=length(p+t*dir-hub);
      float rim=1.-smoothstep(.011,.023,abs(radius-.176));
      dashboard=max(dashboard,max(rim,1.-smoothstep(.041,.052,radius)));
    }
    float mirror=oblong(p,dir,vec3(.0,1.327,-.598),vec3(7.16,24.7,36.5));
    mirror=max(mirror,oblong(p,dir,vec3(.0,1.374,-.603),vec3(66.,15.7,68.)));
    occlusion=max(occlusion,mirror);
    float exitT=min(min((.774-sign(dir.x)*p.x)/max(.002,abs(dir.x)),
      (1.31-sign(dir.z)*(p.z-.14))/max(.002,abs(dir.z))),2.7);
    float exitY=p.y+dir.y*max(.13,exitT);
    float transmission=smoothstep(.84,.99,exitY)*(1.-smoothstep(1.288,1.373,exitY));
    vec3 trim=mix(vec3(.014,.017,.021),vec3(.068,.096,.115),transmission);
    trim=mix(trim,vec3(.009,.013,.017),max(occlusion,dashboard));
    return mix(trim,vec3(.006,.007,.009),driver);
  }
`

const coating=/* glsl */`
  #ifdef FITTED_CAR
  vec3 scatterSeed(vec3 cell){
    vec3 p=fract(cell*vec3(.1031,.11369,.13787));
    p+=dot(p,p.yzx+19.19);
    return fract((p.xxy+p.yzz)*p.zyx);
  }
  // A millimetric meniscus changes the reflected ray. Filter each field
  // before it becomes smaller than a screen pixel. The windshield wipers
  // clear a pair of overlapping arcs above the bottom seal.
  vec3 beadNormal(vec3 n,vec3 p,float tag,float wet,float width){
    vec2 uv=abs(n.y)>.69?p.xz:abs(n.z)>.68?p.xy:p.zy;
    if(tag>1.5&&tag<2.5) {
      vec2 a=vec2(p.x+.39,(p.y-.89)*1.54);
      float clear=1.-smoothstep(.478,.492,min(length(a),length(a-vec2(.65,0.))));
      wet*=1.-.93*clear;
    }
    vec2 q=uv*vec2(77.,69.);
    vec3 seed=scatterSeed(vec3(floor(q),24.));
    vec2 r=fract(q)-.5-(seed.xy-.5)*.59;
    float radius=.045+.133*seed.z;
    float blur=min(.23,39.*width);
    float a=1.-smoothstep(max(.0,radius-blur),radius+.011+blur,length(r));
    vec3 tangent=abs(n.y)<.79?normalize(cross(n,vec3(0.,1.,0.))):normalize(cross(n,vec3(0.,0.,1.)));
    return normalize(n+wet*a*(r.x*tangent+r.y*cross(n,tangent))*2.1);
  }
  #endif
`

const finish=/* glsl */`
  float distanceCar=length(vViewPosition);
  bool isWindow=(tag>1.5&&tag<2.5)||(tag>9.5&&tag<11.5);
  bool isMirror=tag>12.5&&tag<13.5;
  bool satin=tag>16.5&&tag<17.5;
  bool isChrome=(tag>2.5&&tag<3.5)||isMirror||satin;
  bool isSeam=tag>11.5&&tag<12.5;
  bool isBody=(tag>.5&&tag<1.5)||isSeam;
  bool optic=tag>17.5&&tag<18.5;
  bool isLens=(tag>3.5&&tag<9.5)||optic;
  float heaterHeight=vCarSpace.y+.102*vCarSpace.x*vCarSpace.x;
  float footprint=fwidth(heaterHeight);
  #ifdef FITTED_CAR
    float widthCar=length(fwidth(vCarSpace));
    float droplets=streetStorm*(1.-smoothstep(.0019,.0069,widthCar));
    // Integrate the actual width of the stamped door and hood reveals
    // over a pixel. A separate 3 mm ribbon aliases along the distant edge.
    float lineD=abs(vFit.x)<abs(vFit.y)?vFit.x:vFit.y;
    if(abs(vFit.z)<abs(lineD))lineD=vFit.z;
    float lineStep=clamp(fwidth(lineD),.00025,.061);
    float openingWidth=.0046;
    float channel=clamp(min(openingWidth,lineD+.5*lineStep)-
      max(-openingWidth,lineD-.5*lineStep),0.,lineStep)/lineStep;
    float edgeDrop=abs(lineD)-openingWidth;
    float lip=(1.-smoothstep(.001,.004+lineStep,abs(edgeDrop-.002)))*
      (1.-smoothstep(.0015,.0065,lineStep));
    float lower=vLights.w>1.5?.321:.262;
    channel*=smoothstep(lower-.01,lower+.01,vCarSpace.y);
  #endif
  if(isWindow || isChrome || isBody || isLens) {
    vec3 n=inverseTransformDirection(normal,viewMatrix);
    #ifdef FITTED_CAR
      if(droplets>.002&&!satin)n=beadNormal(n,vCarSpace,tag,droplets,widthCar);
    #endif
    vec3 eye=normalize(cameraPosition-vStreetWorld);
    vec3 ray=reflect(-eye,n);
    float facing=clamp(dot(eye,n),0.,1.);
    float grazed=pow(1.-facing,5.);
    float wet=streetStorm*.35;
    float mip=((isWindow||isMirror)?.46:isBody?1.62:satin?2.67:1.12)+smoothstep(12.,54.,distanceCar)*2.1;
    vec3 env=streetReflection(ray,mip-wet);
    float clearSky=smoothstep(.43,.91,ray.y);
    env*=mix(vec3(.71,.85,.94),vec3(1.06,1.08,1.15),clearSky);
    env*=mix(.39,1.,sqrt(max(.0,openness)));
    env*=mix(1.,.48,1.-smoothstep(-.78,.05,ray.y));
    env+=plazaLight*(.47+.85*grazed);
    #ifdef CAR_REFLECTIONS
      bool architectural=isWindow||isMirror;
      #ifdef FITTED_CAR
        architectural=architectural||((isChrome||isBody)&&distanceCar<15.);
      #endif
      if(architectural&&distanceCar<21.&&ray.y>-.15&&uDistrictOrigin.z*uDistrictOrigin.z+uDistrictOrigin.w*uDistrictOrigin.w>0.){
        float local=(1.-smoothstep(12.,21.,distanceCar))*smoothstep(-.15,.01,ray.y);
        float coverage=isMirror?.97:isWindow?.81:(1.-smoothstep(9.,15.,distanceCar))*(isBody?.39:.57);
        env=localReflection(env,n,ray,distanceCar,coverage*local);
      }
      if(isBody&&uBoardCount>0&&distanceCar<26.){
        // Paint picks up the same scrolling graphics as the actual sign
        // and the puddles beneath it, broadened by the clearcoat.
        vec3 display=boardInPuddle(vStreetWorld,ray,.60+.19*streetStorm,streetNight);
        env+=display*(.88+.41*power)*(1.-smoothstep(18.,26.,distanceCar));
      }
    #endif
    if(roadLamp.w>.001){
      float bulb=pow(max(0.,dot(roadLamp.xyz,ray)),isWindow?209.:89.);
      env+=vec3(1.36,.92,.55)*bulb*roadLamp.w*5.45;
    }
    float grazing=isWindow?.136:isMirror?.83:satin?.271:isChrome?.57:isBody?.060:optic?.174:.092;
    float F=mix(grazing,.945,grazed);
    float metal=pow(1.-clamp(dot(vBody.rgb,vec3(.229,.65,.121)),0.,1.),1.6);
    float coat=isBody?.038*metal+.022*streetStorm:0.;
    float heightAO=.58+.42*smoothstep(.093,.592,vCarSpace.y);
    #ifdef FITTED_CAR
      if(isBody){
        // The lacquer sits over a diffuse pigment. Broaden the highlight
        // at oblique angles and keep white paint below the display peak.
        float white=dot(vBody.rgb,vec3(.22,.61,.17));
        outgoingLight*=1.-(.08+.22*white)*(.68+.32*streetNight);
        coat+=.035+.048*streetStorm+.038*(1.-facing);
      }
    #endif
    #ifdef FITTED_GLASS
      // Premultiplied radiance of the outer sheet. The body and cabin have
      // already written depth. Their contribution arrives through blending,
      // allowing true disocclusion between the A-pillar, driver and seats.
      float opticalDepth=tag<2.5?.173:tag<10.5?.502:.357;
      float path=exp(-opticalDepth/max(.122,facing))*(1.-F);
      diffuseColor.a=clamp(1.-path,.22,.996);
      outgoingLight=vec3(.011,.017,.022)*(1.-path)*(.46+.61*openness)*(1.-.62*streetNight);
    #else
    if(isWindow && vLights.w>2.5) {
      // The commercial cabin is authored in the windshield coordinate frame
      // of the van and bus. Retain its wheel, rear-view mirror and dash.
      vec2 uv=vBody.xy;
      float edge=vBody.b>2.5?0.:smoothstep(.86,.965,abs(uv.x));
      float film=(1.-.60*smoothstep(.73,.985,uv.y))*(1.-.8*edge);
      vec3 inside=cabinLight(vBody.rgb,normalize(vLocalEye.xyz),vLocalEye.w,openness);
      outgoingLight=inside*film;
      env*=film*(.44+.62*smoothstep(.06,.8,uv.y));
    }else if(isWindow && distanceCar<44.) {
      vec3 inside=upholstery(vCarSpace,-normalize(vLocalEye.xyz),vLights.w,vLocalEye.w);
      inside*=mix(1.,.21,streetNight)*(.43+.57*openness);
      inside*=tag>9.5?.72:1.;
      outgoingLight=mix(inside,outgoingLight,smoothstep(26.,44.,distanceCar));
    }
    #endif
    vec3 layer=isChrome?vec3(1.,1.03,1.055):isWindow?vec3(.88,1.,1.03):vec3(1.);
    outgoingLight*=1.-(isBody?.42:isWindow?.74:isMirror?1.:isChrome?.68:.13)*F;
    outgoingLight+=env*layer*(F+coat);
    // Twin-lobe finish separates clearcoat reflections from a broader
    // pigmented base. The lamp lens retains a bright, narrow specular peak.
    float spec=max(0.,dot(streetSun,ray));
    float flash=pow(spec,isWindow?512.:338.)*(isWindow?3.7:2.25);
    float scatter=pow(spec,56.)*(isBody?.33:.15);
    outgoingLight+=vec3(1.,.868,.692)*(flash+scatter)*streetShadow.y*(1.-power*.966);
    #ifdef FITTED_CAR
      if(isBody||isChrome||optic){
        // Narrow highlights on the curved die edges. Limit the peak by the
        // angular spread over this pixel rather than letting it sparkle at
        // distance. Neither the texture atlas nor a light probe is needed.
        float slope=dot(fwidth(n),fwidth(n));
        float energy=1./(1.+132.*slope);
        float peak=pow(spec,max(18.,energy*(satin?524.:1840.)));
        outgoingLight+=vec3(1.,.92,.78)*peak*energy*streetShadow.y*
          (isChrome?3.65:optic?6.8:1.83)*(1.-power*.98);
      }
      if(isBody){
        vec3 seed=scatterSeed(floor(vCarSpace*255.));
        float grit=(seed.x-.5)*(1.-smoothstep(.0017,.006,widthCar));
        float sill=1.-smoothstep(.115,.584,vCarSpace.y);
        outgoingLight*=1.+grit*(.028+.082*metal)-sill*(.13+.094*streetStorm);
        outgoingLight+=vec3(.024,.021,.018)*sill*(1.-.82*streetNight);
        outgoingLight*=1.-.82*channel;
        outgoingLight+=lip*(.018+.15*env)*(1.-channel);
      }
    #endif
    if(!isLens)outgoingLight*=heightAO;
    if(isSeam)outgoingLight*=mix(.17,.95,smoothstep(1.73,10.0,distanceCar));
    if(tag>9.5&&tag<10.5&&distanceCar<14.){
      // Sample a strip of conductive ink across the curved rear pane. Cover
      // only its fraction of the pixel as it recedes, avoiding dotted lines.
      vec2 limits=vLights.w<.5?vec2(1.148,.0358):vLights.w<1.5?vec2(1.209,.040):vec2(1.293,.054);
      float wire=(heaterHeight-limits.x)/limits.y;
      float blur=max(.02,footprint/limits.y);
      float width=.0011/limits.y;
      float line=1.-smoothstep(max(.0,width-.5*blur),width+.5*blur,abs(fract(wire+.5)-.5));
      line*=min(1.,2.*width/blur)*(1.-smoothstep(.25,.8,blur));
      line*=1.-smoothstep(3.11,3.43,abs(wire-3.));
      line*=1.-smoothstep(.57,.658,abs(vCarSpace.x));
      line*=1.-smoothstep(9.,14.,distanceCar);
      outgoingLight=mix(outgoingLight,vec3(.069,.038,.022)*(1.-.77*streetNight),.64*line);
    }
    #ifdef FITTED_GLASS
      outgoingLight/=diffuseColor.a;
    #endif
  }else if(tag<.5) {
    outgoingLight*=.35+.65*smoothstep(.03,.51,vCarSpace.y);
  }
  #ifdef FITTED_CAR
    else if(tag<14.5){
      // Sidewall moulding stays in tyre space while the spindle rotates.
      float h=length(vFit.xy);
      float tick=atan(vFit.y,vFit.x)*7.63944;
      float bump=(1.-smoothstep(.109,.18,abs(fract(tick)-.5)))*
                 smoothstep(.755,.777,h)*(1.-smoothstep(.805,.823,h));
      float fade=1.-smoothstep(.003,.011,widthCar);
      float facing=abs(dot(streetNormal,normalize(cameraPosition-vStreetWorld)));
      outgoingLight*=.54+.46*smoothstep(.012,.39,vCarSpace.y);
      outgoingLight+=vec3(.037,.039,.041)*(.52+.48*openness)*
        (pow(1.-facing,3.)*(.48+streetStorm)+.17*bump*fade)*(1.-.85*streetNight);
    }else if(tag<16.5){
      float sky=smoothstep(.71,1.32,vCarSpace.y);
      float side=smoothstep(.23,.86,abs(vCarSpace.x));
      // The roof and rear shelf block most of the overhead hemisphere.
      // Light enters at the windshield and the sides of the cabin.
      float port=smoothstep(.75,1.10,vCarSpace.y)*
        (1.-smoothstep(1.24,1.48,vCarSpace.y));
      outgoingLight*=.112+.153*sky+.158*port*(.35+.65*side);
      outgoingLight+=vec3(.003,.005,.007)*sky*(1.-.88*streetNight);
    }else if(tag<19.5){
      outgoingLight+=vec3(.089,.212,.239)*vLights.z*(.084+.21*streetNight);
    }
  #endif
`

export function carMaterial(panorama:T.Texture,decals:T.Texture,quality:Quality,pass:'road'|'coach'|'glass'='road') {
  const fitted=pass!=='road',sheet=pass==='glass'
  const mat=new T.MeshLambertMaterial({transparent:sheet,depthWrite:!sheet})
  const trace=quality==='high'
  mat.name=sheet?'Laminated automotive glass':fitted?'Coachwork and upholstery':'Automotive clearcoat and solar glass'
  mat.customProgramCacheKey=()=> 'street-motors-v7-'+quality+'-'+pass
  mat.onBeforeCompile=shader=>{
    streetLight(shader,true)
    Object.assign(shader.uniforms,{
      streetPanorama:{value:panorama},streetNight:lightCycle.night,streetStorm:lightCycle.storm,
      streetSun:{value:SUN},trafficSigns:{value:decals}
    })
    if(trace)Object.assign(shader.uniforms,buildingReflectionMaps,{clock:skyCycle.clock,uWetBillboards:buildingReflectionMaps.uSigns})
    const shared=/* glsl */`
      ${fitted?'#define FITTED_CAR\nvarying vec3 vFit;':''}
      ${sheet?'#define FITTED_GLASS':''}
      varying vec4 vBody;
      varying vec4 vLights;
      varying vec2 vLabel;
      varying vec3 vCarSpace;
      varying vec4 vLocalEye;
    `
    shader.vertexShader=streetLabels+shared+/* glsl */`
      attribute vec4 trim;
      attribute vec2 axle;
      attribute vec4 drive;
      ${fitted?steeringInputs:''}
    `+shader.vertexShader.replace('#include <beginnormal_vertex>',/* glsl */`
      #include <beginnormal_vertex>
      mat2 wheelRoll=mat2(1.);
      if(axle.x>0.) {
        float co=cos(drive.x),si=sin(drive.x);
        wheelRoll=mat2(co,-si,si,co);
        objectNormal.yz=wheelRoll*objectNormal.yz;
      }
      #ifdef FITTED_CAR
        if(axle.y<0.)objectNormal.xz=steerWheel()*objectNormal.xz;
      #endif
    `).replace('#include <begin_vertex>',/* glsl */`
      #include <begin_vertex>
      vBody=trim;
      if(trim.w==1.||trim.w==12.)vBody.rgb=instanceColor;
      vLabel=labelUV(trim.w+(floor(trim.w)==24.?mod(drive.w,4.):0.));
      vLights=vec4(drive.yz,1.-step(4.,mod(drive.w,8.)),floor(mod(drive.w,64.)*.125));
      if(axle.x>0.)transformed.yz=axle+wheelRoll*(transformed.yz-axle);
      ${fitted?steeringMotion:''}
      vCarSpace=transformed;
      mat4 carFrame=modelMatrix*instanceMatrix;
      vLocalEye=vec4((cameraPosition-carFrame[3].xyz)*mat3(carFrame)-transformed,max(vLights.z,step(64.,drive.w)));
      #ifdef FITTED_CAR
        vFit=trim.w==1.?trim.rgb:vec3(1.);
        if(axle.x>0.)vFit.xy=(position.yz-axle)/axle.x;
        vec3 eye=vLocalEye.xyz+transformed;
        float height=vLights.w<.5?1.48:vLights.w<1.5?1.58:1.79;
        // A lens directly above a hood is outside the cabin. Preserve the
        // view through the windscreen until it intersects the raked glass.
        float belt=vLights.w<.5?.943:vLights.w<1.5?.999:1.082;
        float q=clamp((eye.y-belt)/(height-belt),0.,1.);
        vec3 outer=abs(eye-vec3(0.,belt*.5,0.))-vec3(rack.y+.075,belt*.46,2.29);
        vec2 sill=vLights.w<.5?vec2(1.48,1.84):vLights.w<1.5?vec2(1.57,1.91):vec2(1.35,2.02);
        vec2 cap=vLights.w<.5?vec2(.472,.874):vLights.w<1.5?vec2(.59,1.07):vec2(.63,1.71);
        vec2 edge=mix(sill,cap,q);
        vec3 cabin=vec3(abs(eye.x)-rack.y-.055+.19*q,eye.y-height,
          max(-eye.z-edge.x,eye.z-edge.y)*.56);
        float gap=min(length(max(vec3(0.),outer)),length(max(vec3(0.),cabin)));
        vLocalEye.w=smoothstep(.006,.245,gap);
      #endif
    `)
    shader.fragmentShader=streetReflection+shared+/* glsl */`
      uniform sampler2D trafficSigns;
    `+shader.fragmentShader.replace('void main() {',(trace?reflections:'')+GLAZING+cabin+coating+'\nvoid main() {')
      .replace('#include <color_fragment>', /* glsl */`
        float tag=vBody.w;
        #ifdef FITTED_CAR
          // Keep the view clear only if the lens itself enters the hull.
          if(vLocalEye.w<.999&&vLocalEye.w<=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))))discard;
        #endif
        bool packedPane=vLights.w>2.5&&tag>1.5&&tag<2.5;
        diffuseColor.rgb*=packedPane?vec3(.004,.008,.011):vBody.rgb;
        float power=clamp(streetNight+.85*streetStorm,0.,1.);
        if(tag>3.5&&tag<4.5)totalEmissiveRadiance+=vec3(.71,.84,1.)*(.207+power*3.47)*vLights.z;
        if(tag>4.5&&tag<5.5)totalEmissiveRadiance+=vec3(1.,.014,.004)*(.082+1.75*vLights.x+.45*power)*vLights.z;
        if(tag>5.5&&tag<6.5)totalEmissiveRadiance+=vec3(1.,.70,.26)*(.14+.98*power)*vLights.z;
        if(tag>6.5&&tag<7.5)totalEmissiveRadiance+=vec3(1.,.36,.022)*vLights.y;
        if(tag>7.5&&tag<8.5)totalEmissiveRadiance+=vec3(1.,.01,.004)*(.04+.47*vLights.x+.102*power)*vLights.z;
        if(tag>19.5) {
          vec3 print=texture2D(trafficSigns,vLabel,tag>27.5&&tag<28.5?.12:-.72).rgb;
          diffuseColor.rgb*=print;
          if(tag>27.5)totalEmissiveRadiance+=print*(tag>28.5?2.2:.38+1.3*power)*vLights.z;
        }
      `).replace('#include <envmap_fragment>',finish)
  }
  return mat
}

/** Four tire footprints ride on each car's own pitch and roll. One extra
 * batch for all close vehicles, covering only the contact patches. */
export class TireContacts {
  private readonly mesh:T.InstancedMesh<T.BufferGeometry,T.ShaderMaterial>
  private readonly color=new T.Color()
  constructor(scene:T.Scene) {
    const positions:number[]=[], corners:number[]=[], triangles:number[]=[]
    for(const x of [-1,1])for(const z of [-1,1]){
      const j=positions.length/3
      for(const [a,b] of [[-1,-1],[-1,1],[1,1],[1,-1]]){
        positions.push(a,0,b)
        corners.push(x,z)
      }
      triangles.push(j,j+1,j+2,j,j+2,j+3)
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geo.setAttribute('corner',new T.Float32BufferAttribute(corners,2))
    geo.setIndex(triangles)
    const mat=new T.ShaderMaterial({
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      vertexShader:/* glsl */`
        attribute vec2 corner;
        varying vec2 patchUV;
        varying float opacity;
        void main(){
          patchUV=position.xz;
          opacity=instanceColor.z;
          vec2 tire=corner*instanceColor.xy+position.xz*vec2(.342,.423);
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(tire.x,.009,tire.y,1.);
        }`,
      fragmentShader:/* glsl */`
        varying vec2 patchUV;
        varying float opacity;
        void main(){
          float r2=dot(patchUV,patchUV);
          float soft=max(0.,1.-r2);
          float a=.46*soft*soft+.42*exp(-9.8*r2);
          gl_FragColor=vec4(.001,.002,.003,opacity*a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    const mesh=this.mesh=new T.InstancedMesh(geo,mat,11)
    mesh.userData.motionIds=new Float64Array(mesh.instanceMatrix.count)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.setColorAt(0,this.color)
    mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
    mesh.count=0
    mesh.visible=false
    mesh.name='Tire contact patches'
    mesh.renderOrder=1
    mesh.frustumCulled=false
    scene.add(mesh)
  }
  begin(){this.mesh.count=0}
  add(matrix:T.Matrix4,width:number,axle:number,distance:number,id:number){
    const m=this.mesh
    if(m.count>=m.instanceMatrix.count||distance>=28)return
    m.setMatrixAt(m.count,matrix)
    m.userData.motionIds[m.count]=id
    m.setColorAt(m.count,this.color.setRGB(.5*width-.118,axle,1.-T.MathUtils.smoothstep(distance,14,28)))
    m.count++
  }
  end(){
    const m=this.mesh
    m.visible=m.count>0
    if(!m.visible)return
    m.instanceMatrix.needsUpdate=true
    m.instanceColor!.needsUpdate=true
  }
  dispose(){
    this.mesh.removeFromParent()
    this.mesh.material.dispose()
    this.mesh.geometry.dispose()
    this.mesh.dispose()
  }
}
