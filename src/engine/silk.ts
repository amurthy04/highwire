import * as T from 'three'
import {lightCycle,skyCycle} from '../environment'
import {districtGLSL,districtUniforms} from '../city/district'
import {probeUniforms,transportGLSL} from '../city/irradiance'
import {plazaGLSL} from '../city/display'
import {plazaField} from '../city/emitter'
import {lampField,lampGLSL} from '../street/glow'

/**
 * One core, three load-bearing cords, a reverse winding and two uneven
 * filaments. Each row controls phase, turns, distance from centre and radius.
 * All offsets are measured in fractions of the strand bundle's physical radius.
 */
export function fibres(){
  return new T.InstancedBufferAttribute(new Float32Array([
    0,       0,    0,  .43,
    .11,     1,  .59,  .40,
    2.2044,  1,  .60,  .37,
    4.2988,  1,  .57,  .42,
    .75,  -.78, 1.02,  .15,
    3.42,  .67, 1.08,  .10,
    5.52, -.42, 1.11, .082,
  ]),4)
}

export function silkMaterial(){
  return new T.ShaderMaterial({
    // Give the depth-of-field pass the cable surface rather than the skyline
    // behind it. Tiny coverage values are discarded before writing depth.
    transparent:true,depthWrite:true,side:T.DoubleSide,forceSinglePass:true,lights:true,
    uniforms:{
      ...T.UniformsUtils.clone(T.UniformsLib.lights),
      ...lightCycle,...districtUniforms,...probeUniforms,...lampField,...plazaField,dusk:skyCycle.dusk,
      width:{value:1/800},life:{value:1},
      load:{value:0},age:{value:0},impulse:{value:0},seed:{value:0},
      strain:{value:0},turn:{value:0},reeling:{value:0},deployed:{value:0},pitch:{value:1},
      shot:{value:0},contact:{value:0},lip:{value:0},
      pinX:{value:new T.Vector3()},pinY:{value:new T.Vector3()},hook:{value:new T.Vector3()},
    },
    vertexShader:/* glsl */`
      attribute vec3 axis;
      attribute vec3 radial;
      attribute vec4 fibre;
      attribute vec2 travel;
      uniform float width,load,age,impulse,seed,strain,turn,reeling,deployed;
      uniform float contact,shot,lip,pitch;
      #include <shadowmap_pars_vertex>
      uniform vec3 pinX,pinY,hook;
      varying vec4 vSilk;
      varying vec3 vWorld,vLateral,vFace,vEye;
      varying vec4 vLay;
      varying vec2 vFlash;
      vec3 footprint(float a){
        vec2 ray=vec2(cos(a),sin(a));
        ray.y=mix(ray.y,-abs(ray.y),lip);
        return (pinX*ray.x+pinY*ray.y)*(.81+.17*sin(4.*a+seed));
      }
      void main() {
        float metres=travel.x;
        float left=max(deployed-metres,0.);
        float taper=smoothstep(0.,.036,travel.y);
        float slack=1.-load;
        float core=1.-step(.01,fibre.z);
        float trace=step(.85,fibre.z);
        // The pitch, compression and highlights travel in the same direction
        // as material drawn in by the reel. A free spool reverses the motion.
        float feed=.5+.5*cos(pitch*metres+turn+seed);
        float bunch=reeling*feed*feed*feed*exp(-.072*metres);
        float ring=impulse*exp(-.63*metres)*sin(13.*metres-24.*age);
        float bead=shot*(1.-smoothstep(.017,.19,left));
        // The first few centimetres stay packed through the outlet and
        // closed hand. Only let the windings fan out beyond the fingers.
        float freed=smoothstep(.045,.31,metres);
        float radius=mix(.00285,.00675+.0016*exp(-1.36*metres),freed)*
          (1.+freed*(.114*slack-.089*strain+.097*ring+.16*bunch+.74*bead));
        vec3 centre=(modelViewMatrix*vec4(position,1.)).xyz;
        float pixel=2.*max(-centre.z,.1)*width/projectionMatrix[1][1];
        float resolved=smoothstep(.46,1.82,radius/pixel);
        float reveal=resolved*taper*smoothstep(.019,.118,metres);
        // Logarithmic pitch tracks the distribution of the centreline
        // samples. Beyond the hand the lay relaxes into a single fine cable.
        float phase=39.*log(1.+metres)+.42*sin(8.3*metres+seed);
        float angle=fibre.x+seed+fibre.y*(phase+.24*ring)+sign(fibre.y)*2.*turn;
        float split=sin(12.2*metres+fibre.x+seed+2.*turn);
        float stray=trace*freed*(.16+(.43+.37*slack+1.64*shot+.53*bunch)*split*split);
        float show=max(reveal,trace*taper*freed*(.62*shot+.37*bunch));
        float wrap=radius*(fibre.z+stray)*show;
        vec3 around=radial*cos(angle)+cross(axis,radial)*sin(angle);
        vec3 tangent=normalize(axis+cross(axis,around)*(wrap*39.*fibre.y/(1.+metres)));
        vec3 offset=around*wrap;
        float spread=0.,link=0.;
        if(left<.8&&core<.5&&contact>0.&&dot(pinX,pinX)>0.){
          // Each pair forks before landing. The last 24 cm of samples
          // join neighbouring tips, then run back to the impact point.
          // Keep narrow rim grips entirely on the lower half of the fan.
          float group=floor(fibre.x*.477465);
          float fork=.475+.067*sin(4.7*group+seed);
          float toe=.24*(1.-lip);
          float t=clamp(1.-(left-toe)/fork,0.,1.);
          float bind=contact*smoothstep(.32,1.95,length(pinX)/pixel);
          float splitAt=max(0.,(t-.49)/.51);
          float a=2.0943951*group+seed+(trace-.5)*.97*splitAt*splitAt;
          vec3 pad=footprint(a);
          vec3 wall=normalize(cross(pinY,pinX));
          vec3 dest=hook-position+wall*(.009*(1.-lip));
          float glue=bind*t*t*(2.-t);
          vec3 turnDir=tangent*(1.-glue)+(dest+pad)*(bind*t*(4.-3.*t)/fork);
          spread=bind*smoothstep(0.,.38,t);
          if(left<toe){
            float f=min(1.,(toe-left)/.14);
            vec3 next=footprint(a+mix(.97,2.0943951-.97,trace));
            float arc=.21+.085*trace;
            turnDir=mix(turnDir,next-pad-(pad+next)*arc*(1.-2.*f),bind);
            pad=mix(pad,next,f)-(pad+next)*(arc*f*(1.-f));
            link=bind*smoothstep(0.,.17,f);
            if(left<.10){
              float g=left*10.;
              vec3 curl=cross(wall,next)*(.31-.54*trace);
              turnDir=mix(tangent,curl*(2.*g-1.)-next,bind);
              pad=next*g+curl*(g*(1.-g));
            }
          }
          if(dot(turnDir,turnDir)>.000001)tangent=normalize(turnDir);
          offset=mix(offset,dest+pad,glue);
        }
        vec3 view=centre+mat3(modelViewMatrix)*offset;
        vec3 dir=normalize(mat3(modelViewMatrix)*tangent);
        vec3 eye=-view*inversesqrt(max(.0000001,dot(view,view)));
        vec3 lateral=cross(eye,dir);
        if(dot(lateral,lateral)<.0000001) lateral=mat3(modelViewMatrix)*radial;
        lateral=normalize(lateral);
        vec3 face=normalize(cross(dir,lateral));
        float r=radius*fibre.w*(1.+.046*sin(1.44*angle+metres));
        // Keep a soft, subpixel-filtered silhouette against moving facades
        // when the strands are too small to resolve as separate fibres.
        float body=mix(1.227,.72,smoothstep(4.,40.,-view.z));
        float glue=spread*(1.-smoothstep(0.,.043,abs(left-.24*(1.-lip))));
        r=mix(r,max(r,pixel*(.45-.15*trace)),spread)*(1.+glue*.97);
        r=mix(r,max(.23*pixel,.00112),link);
        if(core>.5) r=mix(max(radius*.87,pixel*(body+.15*shot+.17*bunch+.68*bead)),r,reveal);
        float extent=r+.71*pixel;
        float u=(2.*uv.x-1.)*extent;
        // Seat the core behind the resolved windings. This avoids exposing
        // a hard seam where the flat ribbon centres exchange depth order.
        gl_Position=projectionMatrix*vec4(view+lateral*u-eye*(core*radius*.44*reveal),1.);
        float visibility=mix(max(show,spread),1.,core)*(1.-smoothstep(102.,296.,-view.z))*(1.-.28*link);
        // The antialiasing skirt is wider than a thread. Sample incident
        // light on the actual winding, including the tips against the wall.
        vWorld=(modelMatrix*vec4(position+offset,1.)).xyz;
        vLateral=lateral;
        vFace=face;
        vEye=eye;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vDirectionalShadowCoord[0]=directionalShadowMatrix[0]*vec4(vWorld,1.);
        #endif
        vSilk=vec4(u/pixel,r/pixel,visibility,trace);
        vec3 radialView=mat3(modelViewMatrix)*around;
        vLay=vec4(metres,angle+core*(phase*.28+2.*turn),show*(1.-core)*dot(radialView,lateral),
                  show*(1.-core)*dot(radialView,face));
        vFlash=vec2(.59*bunch+.27*shot+.37*ring+.55*bead,spread);
      }`,
    fragmentShader:/* glsl */`
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      ${districtGLSL}
      ${transportGLSL}
      ${lampGLSL}
      ${plazaGLSL}
      varying vec4 vSilk;
      varying vec3 vWorld,vLateral,vFace,vEye;
      varying vec4 vLay;
      varying vec2 vFlash;
      uniform float night,dusk,life,wet;
      void main(){
        float pixel=vSilk.x;
        float r=max(vSilk.y,.0001);
        float coverage=clamp(min(min(r*2.,1.),r+.57-abs(pixel)),0.,1.);
        float opacity=coverage*vSilk.z*life;
        float u=clamp(pixel/max(.59,r),-1.,1.);
        float front=sqrt(max(0.,1.-u*u));
        vec2 n=vec2(u,front);
        float thread=dot(vLay.xy,vec2(205.,-.34))+u*8.;
        float detail=1.-smoothstep(.7,2.8,fwidth(thread));
        if(opacity<.032)discard;
        vec3 normal=normalize(vLateral*u+vFace*front);
        vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
        vec2 visibility=districtLight(vWorld);
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          DirectionalLightShadow shadow=directionalLightShadows[0];
          vec4 coord=vDirectionalShadowCoord[0];
          vec2 edge=abs(coord.xy-.5);
          float local=1.-smoothstep(.441,.498,max(edge.x,edge.y));
          float beam=getShadow(directionalShadowMap[0],shadow.shadowMapSize,
            shadow.shadowIntensity,shadow.shadowBias,shadow.shadowRadius,coord);
          visibility.y=mix(visibility.y,beam,local);
        #endif
        vec3 bounce;
        float sky,trust;
        transportAt(vWorld,worldNormal,bounce,sky,trust);
        float openSky=mix(visibility.x,.43+.57*sqrt(sky),trust);
        vec3 ambient=ambientLightColor*RECIPROCAL_PI;
        vec3 returnLight=vec3(0.);
        #if NUM_HEMI_LIGHTS > 0
          ambient+=getHemisphereLightIrradiance(hemisphereLights[0],normal)*RECIPROCAL_PI*openSky;
          returnLight=mix(hemisphereLights[0].skyColor,hemisphereLights[0].groundColor,.23);
        #endif
        ambient+=indirectAt(vWorld,worldNormal);
        ambient+=plazaIrradiance(vWorld,worldNormal,night,dusk);
        vec4 lamp=lampAt(vWorld);
        ambient+=vec3(1.18,.89,.59)*lamp.w*(.14+.62*max(0.,dot(worldNormal,lamp.xyz)));
        float streak=.5+.5*cos(thread);
        float groove=streak*streak*streak*detail;
        float broken=.79+.21*cos(vLay.y+u*2.8);
        // Fibres screen the inward-facing side of their neighbours from
        // the sky. Fade this occlusion once a cord is narrower than a pixel.
        float cavity=mix(1.,.61+.43*dot(n,vLay.zw),smoothstep(.47,1.7,r));
        vec3 direct=vec3(0.);
        #if NUM_DIR_LIGHTS > 0
          vec3 light=directionalLights[0].direction;
          vec3 key=directionalLights[0].color*RECIPROCAL_PI;
          ambient+=key*bounce*trust*(1.-night);
          vec3 halfWay=light+normalize(vEye);
          halfWay*=inversesqrt(max(.00001,dot(halfWay,halfWay)));
          float sheen=clamp(dot(normal,halfWay)-.14*groove,0.,1.);
          float glint=pow(sheen,25.+19.*wet)*(.94+.25*wet);
          float diffuse=max(0.,dot(normal,light));
          direct=key*visibility.y*(.74*diffuse*cavity+glint*broken);
        #endif
        // Finer filaments and the expanding coil expose more surface to
        // the sky. Modulate that return with local light, even during a cast.
        float scatter=.24+.89*front-.34*groove+.23*vSilk.w+front*(vFlash.x+.16*vFlash.y);
        vec3 silk=ambient*scatter*cavity*(.76+.28*broken)+direct;
        // A pale, densely packed bundle returns light from the whole sky
        // through its core. The much shorter path at a tangent contributes
        // less. Broaden this return under diffuse city light after dark.
        float path=mix(front*front*front,front,night);
        silk+=returnLight*path*(.32+.54*night)*(.39+.61*broken)*cavity;
        // Under a skylight, neighbouring twists occlude one another
        // at a tangent. The centre of the bundle catches light over a
        // longer path. Preserve that difference when the yarn falls
        // below a pixel, especially against a pale sky or moving glass.
        float fine=(1.-smoothstep(.39,.8,length(vLay.zw)))*(1.-vSilk.w);
        float corePath=smoothstep(.23,.96,front);
        float transmission=mix(.32,1.11,corePath);
        silk*=mix(1.,transmission,fine);
        silk+=returnLight*(.175+.14*night)*corePath*front*front*broken*fine;
        gl_FragColor=vec4(max(silk,vec3(0.)),opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
