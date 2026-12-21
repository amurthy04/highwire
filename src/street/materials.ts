import {buildingReflectionMaps} from '../city/material'
import {wetBillboardGLSL} from '../city/display'
import * as THREE from 'three'
import { lightCycle, SUN } from '../environment'
import { groundLight, streetReflection } from './light'
import { parkTurf } from './park'

type Layer = 'asphalt' | 'aggregate' | 'paving' | 'turf' | 'soil' | 'chrome' | 'decals'

export class StreetTextures {
  readonly maps = {} as Record<Layer, {value: THREE.Texture}>
  readonly clock = {value:0}
  readonly ready: Promise<void>
  readonly asphalt: THREE.MeshLambertMaterial
  constructor() {
    const loader = new THREE.TextureLoader()
    const jobs = (['asphalt','aggregate','paving','turf','soil','chrome','decals'] as const).map(name =>
      new Promise<void>(resolve => {
        const tex = loader.load('/street/' + name + '.webp', () => resolve(), undefined, () => resolve())
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping
        tex.anisotropy = 4
        if (name==='chrome'||name==='decals') {
          tex.colorSpace=THREE.SRGBColorSpace
          tex.wrapT=THREE.ClampToEdgeWrapping
          if(name==='decals') {
            tex.flipY=false
            tex.wrapS=THREE.ClampToEdgeWrapping
          }
        }
        this.maps[name] = {value:tex}
      }))
    this.ready = Promise.all(jobs).then(() => undefined)
    const mat = new THREE.MeshLambertMaterial()
    mat.name = 'Carriageways, paving and parkland'
    mat.polygonOffset = true
    mat.polygonOffsetFactor = -.2
    mat.polygonOffsetUnits = -1
    mat.customProgramCacheKey = () => 'street-surfaces-v3'
    mat.onBeforeCompile = shader => {
      groundLight(shader)
      Object.assign(shader.uniforms,this.maps,{
        uWetBillboards:buildingReflectionMaps.uSigns,streetPanorama:this.maps.chrome,streetNight:lightCycle.night,streetStorm:lightCycle.storm,standingWater:lightCycle.wet,
        streetSun:{value:SUN},rainClock:this.clock,
      })
      shader.vertexShader = /* glsl */`
        attribute vec4 route;
        attribute vec4 paint;
        varying vec4 vRoute;
        varying vec4 vPaint;
      ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
        #include <begin_vertex>
        vRoute = route;
        vPaint = paint;
      `)
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', TEXTURES + streetReflection + wetBillboardGLSL + parkTurf + SURFACES + '\nvoid main() {')
        .replace('#include <map_fragment>', /* glsl */`
          vec3 surfaceColor = streetSurface(vStreetWorld.xz);
          diffuseColor.rgb *= surfaceLinear(surfaceColor)*(1.-standingWater*.29);
        `).replace('#include <envmap_fragment>', WET_ROAD)
          .replace('#include <dithering_fragment>', /* glsl */`
            #include <dithering_fragment>
            #ifndef TONE_MAPPING
              if(filmMask>.0)gl_FragColor.a=-filmMask;
            #endif
          `)
    }
    this.asphalt = mat
  }

  ground(photo: {value: THREE.Texture}, region: THREE.Vector4, mapped:{value:boolean}) {
    const mat = new THREE.MeshLambertMaterial()
    mat.name = 'NAIP and mapped land cover'
    mat.customProgramCacheKey = () => 'street-ortho-v5'
    mat.onBeforeCompile = shader => {
      groundLight(shader)
      Object.assign(shader.uniforms,this.maps,{ortho:photo,region:{value:region},mappedCover:mapped,rain:lightCycle.storm})
      shader.vertexShader='varying vec2 vQuay;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vQuay=uv;')
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', TEXTURES + BASE + '\nvoid main() {')
        .replace('#include <map_fragment>','diffuseColor.rgb *= surfaceLinear(vQuay.y>0.?retainingWall(vQuay,vStreetWorld.y):terrainColor())*(1.-rain*.26);')
    }
    return mat
  }

  dispose() {
    this.asphalt.dispose()
    for (const ref of Object.values(this.maps)) ref.value.dispose()
  }
}

// These pregraded textures are sampled in sRGB for the perceptual colour mix.
// Light transport uses linear RGB, with a single conversion after the paint pass.
const TEXTURES = /* glsl */`
uniform sampler2D asphalt;
uniform sampler2D aggregate;
uniform sampler2D paving;
uniform sampler2D turf;
uniform sampler2D soil;

vec3 surfaceLinear(vec3 c) {
  return max(vec3(0.),c*(c*(c*.305306011+.682171111)+.012522878));
}
// Repeat in local coordinates. Reduce the origin in multiples of four
// repeats so its centimetre periods fit in a float's exact integer range
// throughout the map. The texture stays pinned across origin changes.
vec2 surfaceUV(float period){
  vec2 phase=mod(uGroundOrigin.xz*25.,round(period*100.))*.04;
  return (phase+vGroundLocal.xz)/period;
}
vec3 groundTurf() {
  vec3 grass = texture2D(turf,surfaceUV(3.6)).rgb;
  vec2 uv=surfaceUV(31.);
  vec3 broad = texture2D(turf,vec2(-uv.y,uv.x)).rgb;
  vec3 dry = texture2D(aggregate,surfaceUV(12.3)).rgb;
  return grass * (.54 + broad.g*.87 + dry*.23) + vec3(.052,.033,.008)*smoothstep(.38,.56,dry.g);
}
`

const BASE = /* glsl */`
uniform vec4 region; // origin X,Z, reciprocal extent, city density
varying vec2 vQuay;
vec3 retainingWall(vec2 uv,float y){
  // Courses of cut stone, pale coping, water stains and darker damp
  // mortar at the tide line. UV.x is distance along the quay, y its grade.
  vec2 p=vec2(uv.x,y);
  vec2 tile=p/vec2(1.63,.64);
  float row=floor(tile.y);
  tile.x+=.5*mod(row,2.);
  vec2 id=floor(tile);
  vec3 hash=fract(id.xyx*vec3(.11369,.13787,.09123));
  hash+=dot(hash,hash.yzx+17.27);
  float variation=fract((hash.x+hash.y)*hash.z);
  vec3 grain=texture2D(aggregate,p*.49).rgb;
  vec3 wear=texture2D(paving,p*.122).rgb;
  vec3 stain=texture2D(asphalt,p*vec2(.305,.047)).rgb;
  float runoff=clamp(.27+(stain.b-.315)*3.2,.03,.84);
  vec3 stone=mix(vec3(.46,.439,.401),vec3(.34,.359,.379),variation);
  stone*=.45+.62*grain+.55*wear;
  stone*=1.-.24*runoff;
  vec2 edge=(.5-abs(fract(tile)-.5))*vec2(1.63,.64);
  float joint=min(edge.x,edge.y)+.042*(grain.x-.4);
  float aa=clamp(.64*fwidth(y)+.22*fwidth(p.x),.002,.32);
  float mortar=1.-smoothstep(.014-aa,.017+aa,joint);
  float ridge=1.-smoothstep(.026-aa,.046+aa,joint);
  stone*=1.+(.17*ridge-.58*mortar)*min(1.,.025/aa);
  float cap=1.-smoothstep(.276-aa,.313+aa,uv.y);
  stone=mix(stone,grain*.51+.261,cap*.63);
  stone*=1.-.35*min(1.,.045/aa)*(1.-smoothstep(.009,.018+aa,abs(.291-uv.y)));
  float waterline=.496+.22*runoff+.096*wear.y+.15*grain.x;
  float tide=1.-smoothstep(waterline-.14,waterline+.24,y);
  stone=mix(stone,stone*vec3(.51,.63,.48),tide);
  stone+=.061*vec3(.82,.85,.68)*(1.-smoothstep(.015,.18,abs(y-waterline)));
  vec3 rock=(grain*.39+wear*.46+.043)*vec3(.94,.87,.72);
  rock*=.77+.44*runoff-.26*tide;
  return mix(rock,stone,smoothstep(.025,.148,region.w));
}
uniform sampler2D ortho;
uniform bool mappedCover;
uniform float rain;
vec3 terrainColor() {
  vec2 tile=vGroundLocal.xz+(uGroundOrigin.xz-region.xy);
  vec3 photo = texture2D(ortho,clamp(tile*region.z,vec2(.0001),vec2(.9999))).rgb;
  float len = length(vViewPosition);
  float green = smoothstep(.004,.069,photo.g-max(photo.r*.93,photo.b*.98));
  float bright = dot(photo,vec3(.25,.60,.15));
  // Density varies at 2 km tile boundaries. Use the aerial colour for cover
  // transitions and let density influence only the low-contrast middle tones.
  float lush = green + (.50-region.w)*green*(1.-green)*.44;
  vec3 aerial = clamp(photo*vec3(1.06,1.08,1.01),.08,.77);
  aerial *= mix(vec3(1.0),vec3(.94,1.10,.78),green);
  aerial = mix(aerial,vec3(.28,.32,.19),.065);
  if(mappedCover) {
    // Survey cover already distinguishes tree canopy and open ground.
    // Match its foliage to adjacent aerial tiles without adding another
    // green boost or tinting the surveyed roads, roofs and water.
    float foliage=smoothstep(.018,.12,photo.g-photo.b)*smoothstep(-.035,.044,photo.g-photo.r);
    vec3 leaves=photo*vec3(.86,.89,.96)+vec3(.004,.012,.029);
    leaves*=1.+(texture2D(turf,surfaceUV(467.)).g-.43)*.49;
    aerial=mix(aerial,leaves,foliage);
  }
  if (len > 1120.) return aerial;
  vec3 base=groundTurf();
  if (lush < .72) {
    vec3 cement = texture2D(paving, surfaceUV(5.1)).rgb;
    vec3 worn = texture2D(asphalt, surfaceUV(33.2)).rgb;
    vec3 stone = mix(worn,cement,clamp(bright*1.4+.13,.32,.80));
    float dapple=texture2D(aggregate,surfaceUV(6.6)).r-.48;
    base = mix(stone, base, smoothstep(.11,.72,lush+.85*dapple));
  }
  base *= .76 + clamp(bright,.15,.65)*.55;
  return mix(base,aerial,.03+.97*smoothstep(90.,1120.,len));
}
`

const SURFACES = /* glsl */`
uniform float rainClock;
uniform float standingWater;
varying vec4 vRoute; // surface type, half drivable width, curb, signed lane count
varying vec4 vPaint; // lateral offset, distance along road, previous and next junction edge
float band(float d, float halfSize, float aa) {
  return (1.-smoothstep(max(0.,halfSize-aa),halfSize+aa,abs(d))) * min(1.,halfSize/max(aa,.0001));
}
float repeatBand(float d, float every, float halfSize, float aa) {
  return band((fract(d/every+.5)-.5)*every,halfSize,aa);
}
float blockTint(vec2 id) {
  vec3 k=fract(vec3(id.xyx)*vec3(.11369,.13787,.09123));
  k+=dot(k,k.yzx+17.27);
  return fract((k.x+k.y)*k.z);
}
// Staggered clay pavers and a soldier course in dressed stone. Course joints
// are measured in metres, with a small bright bevel along each mortar seam.
vec3 promenade(float u,float v,float edge,float aa,float av,vec3 grit) {
  float row=floor(v/.162);
  float x=u+.166*mod(row,2.);
  float tone=blockTint(vec2(floor(x/.332),row));
  float joint=max(repeatBand(v,.162,.006,av),repeatBand(x,.332,.0055,aa));
  float bevel=max(repeatBand(v-.01,.162,.004,av),repeatBand(x-.01,.332,.004,aa));
  vec3 clay=mix(vec3(.41,.25,.197),vec3(.68,.47,.347),tone);
  clay=mix(clay,vec3(.52,.355,.277),smoothstep(.04,.16,max(aa,av)));
  vec3 path=clay*(1.+.19*bevel-.53*joint)+(grit-.475)*.78;
  float seam=repeatBand(v,.435,.009,av);
  vec3 border=grit*vec3(1.27,1.19,1.07)*(1.-.37*seam);
  path=mix(path,border,1.-smoothstep(.169-aa,.169+aa,edge));
  path*=1.-.54*band(edge-.17,.014,aa)-.45*band(edge,.024,aa);
  return path;
}
vec3 streetSurface(vec2 p) {
  float kind = vRoute.x;
  float u = vPaint.x, v = vPaint.y;
  float w = vRoute.y, curb = vRoute.z;
  // A zero curb marks the open side of a merge. It has no shoulder
  // stripe, gutter or edge darkening across the continuing lanes.
  float edge = curb>0. ? curb - abs(u) : 1.;
  if (kind < 3.5) {
    vec3 grass = groundTurf();
    if (kind < .5) return parkGrass(p,grass);
    if (kind < 1.5) return mix(grass*.91,texture2D(soil,surfaceUV(4.)).rgb*.78,.24);
    if (kind < 2.5) return grass*vec3(1.23,1.11,.96) * (.95+.05*sin(p.x*.9+p.y*.16));
    return texture2D(aggregate,surfaceUV(4.)).rgb*vec3(1.53,1.39,1.13);
  }
  float aa = max(.003,fwidth(u)*.55);
  float av = max(.003,fwidth(v)*.55);
  vec3 grit = texture2D(aggregate,surfaceUV(4.35)).rgb;
  if (kind < 5.5) {
    vec3 hard = texture2D(asphalt,surfaceUV(26.)).rgb;
    hard += (grit-.5)*.66;
    if (kind < 4.5) return mix(hard,texture2D(paving,surfaceUV(16.)).rgb,.24);
    // Pairs of parking rows share a back line, leaving a 6 m driving aisle.
    float bank=abs(mod(v+8.3,16.6)-8.3);
    float stalls=repeatBand(u,2.68,.048,aa)*band(bank,5.24,av);
    float paint=max(stalls,band(bank,.054,av));
    return mix(hard*vec3(1.08,1.055,1.04),vec3(.76,.73,.65),paint*clamp(.56+(grit.g-.5)*1.4,.19,.72));
  }
  if (kind < 6.5) {
    float ends=max(0.,-min(vPaint.z,vPaint.w));
    edge=curb-length(vec2(u,ends));
    vec3 litter=texture2D(soil,surfaceUV(3.25)).rgb;
    if(vRoute.w<.20) {
      vec3 track=mix(grit*vec3(.92,.81,.65),litter,.48);
      return mix(groundTurf()*.85,track,smoothstep(-.02,.32,edge+grit.g-.49));
    }
    vec3 path=promenade(u,v,edge,aa,av,grit);
    float leaves=smoothstep(.083,.245,litter.r-litter.b)*(1.-smoothstep(.05,.42,edge));
    return mix(path,litter,leaves*.83);
  }
  if (kind < 7.5) {
    vec3 c = grit*vec3(.75,.72,.71);
    c *= 1.-.47*repeatBand(v,.69,.125,av)*band(u,1.24,aa);
    float rail = band(abs(u)-.725,.067,aa);
    return mix(c,vec3(.60,.55,.50),rail);
  }
  if (kind > 12.5) {
    vec2 q=p-vec2(-991.5,1953.);
    float ring=length(q);
    vec2 uv=mat2(.841,-.541,.541,.841)*q;
    vec3 granite=texture2D(paving,uv/4.2).rgb*.96+(grit-.49)*.33;
    granite*=1.-.2*max(repeatBand(uv.x,1.4,.013,.5*fwidth(uv.x)),repeatBand(uv.y,.7,.01,.5*fwidth(uv.y)));
    return granite*(1.-.42*repeatBand(ring,4.2,.121,.5*fwidth(ring))*(1.-smoothstep(21.,30.,ring)));
  }
  if (kind > 11.5) {
    vec3 path=texture2D(paving,vec2(u,v)/4.15).rgb;
    path*=1.-.23*repeatBand(v,1.47,.014,av);
    return path*vec3(1.12,1.08,1.02)*(.74+.26*smoothstep(.04,2.6,v));
  }
  if (kind > 10.5) {
    vec3 grass=groundTurf();
    float cut=sin(u*2.27)*.036*(1.-smoothstep(.15,1.,aa));
    return grass*vec3(1.04+cut,1.05+cut,.96+cut);
  }
  if (kind > 9.5) {
    return grit*vec3(.95,.88,.79)*(1.-.34*repeatBand(v,1.6,.016,av));
  }
  if (kind > 8.5) {
    vec3 c = texture2D(paving,vec2(u,v)/4.35).rgb;
    c *= .83 + .38*texture2D(asphalt,surfaceUV(22.)).r;
    c *= 1.-.32*max(repeatBand(v,1.6,.014,av),repeatBand(edge+.22,1.6,.012,aa));
    float lip = band(edge+.10,.106,aa);
    c = mix(c,grit*1.27*(1.-.33*repeatBand(v,1.6,.015,av)),lip);
    c *= 1.-.45*band(edge+.22,.017,aa)+.15*band(edge+.022,.019,aa);
    c *= .97 + .03*smoothstep(-.055,-.012,edge);
    return c;
  }

  // Keep road wear aligned to the traffic flow; the photographed coarse surface
  // is oriented in world space so adjacent pieces meet at intersections.
  vec3 c = texture2D(asphalt,surfaceUV(17.4)).rgb;
  vec3 stain=texture2D(asphalt,surfaceUV(31.5).yx*vec2(-1.,1.)).rgb;
  c = mix(c,stain,.25);
  c = mix(c,vec3(.52,.514,.49),.17) + (grit-.48)*.48;
  float chips=texture2D(aggregate,surfaceUV(1.24)).r-.48;
  c+=chips*.44;
  float lanes = max(1.,abs(vRoute.w));
  float width = 2.*w/lanes;
  float laneU = u+w;
  float junction = min(vPaint.z,vPaint.w);
  float through = smoothstep(.07,.45,junction);
  bool rural=kind>8.1;
  float edgeFade = smoothstep(.03,.45,edge);
  c *= mix(1.,.53+.47*edgeFade,rural?0.:through);
  float tracks = repeatBand(laneU+.86+width*.5,width,.245,aa)+
                 repeatBand(laneU-.86+width*.5,width,.245,aa);
  float wheel=abs(abs(mod(laneU,width)-width*.5)-.83);
  c *= 1. - (.08*tracks+.09*(1.-smoothstep(.15,.64,wheel)))*through;
  // Crack sealant follows old patches. Stain and aggregate displace the
  // centre of the joint so the repair does not read as another lane stripe.
  float crack=(stain.g-.31)*1.65+(grit.r-.49)*.38+chips*.16;
  float seal=repeatBand(v+crack+u*.085,13.45,.028,av);
  c*=1.-seal*(.16+.42*smoothstep(.23,.37,stain.g));
  if (rural) {
    vec3 shoulder=mix(grit*vec3(1.08,.94,.80),texture2D(soil,surfaceUV(4.)).rgb,.65);
    float drift=edge+.8*(grit.g-.49)+chips*.58;
    shoulder=mix(groundTurf()*.86,shoulder,smoothstep(-.73,-.18,drift));
    c=mix(shoulder,c,smoothstep(-.16,.095,drift));
  } else if (through>.01 && edge<.64 && curb-w>.58) {
    // Concrete drainage channel and recessed cast iron slots.
    float apron=1.-smoothstep(.42-aa,.42+aa,edge+chips*.045);
    vec3 channel=grit*vec3(1.09,1.04,.95)*(.48+.50*edgeFade);
    channel*=1.-.40*repeatBand(v,1.6,.012,av);
    float bay=mod(v+sign(u)*7.6,31.2)-15.6;
    float grate=band(bay,.40,av)*band(edge-.22,.184,aa);
    float bars=repeatBand(bay,.079,.021,av)*band(edge-.22,.145,aa)*band(bay,.35,av);
    channel=mix(channel,vec3(.22,.203,.177)*(1.-.87*bars),grate);
    c=mix(c,channel,through*apron);
    c*=1.-.39*band(edge-.433+chips*.042,.017,aa)*through;
  }
  float regular = step(4.4,junction);
  float dashed = repeatBand(v,10.4,1.57,av);
  float paint = 0.;
  float yellow = 0.;
  if (lanes > 1.5) {
    float inner = repeatBand(laneU,width,.076,aa) * (1.-step(w-.27,abs(u)));
    paint = inner*dashed*regular*(vRoute.w>1.5?step(abs(u),w)*step(.32,abs(u)):1.);
    if (vRoute.w > 1.5) yellow = band(abs(u)-.144,.058,aa)*regular;
  }
  if (curb-w > .58) paint = max(paint,band(abs(u)-w,.07,aa)*regular*.87);
  float approaches = vRoute.w < 0. ? vPaint.w : (u > 0. ? vPaint.w : vPaint.z);
  float stop = band(approaches-4.19,.205,av)*step(abs(u),w);
  float cross = band(junction-1.87,1.45,av) * repeatBand(u,1.09,.265,aa) * step(abs(u),curb-.26);
  paint = max(paint,max(stop,cross));
  float wear = clamp(.91 + (grit.g-.5)*2.25 + (c.g-.34)*1.1+chips*2.55,.08,1.);
  wear*=1.-.52*seal;
  if(rural)wear*=.76;
  c = mix(c,vec3(.83,.815,.76),paint*wear);
  c = mix(c,vec3(.87,.68,.23),yellow*wear);
  if(!rural && through>.5 && abs(u)<1.61) {
    vec2 d=vec2(u-.92,mod(v+8.9,34.6)-17.3);
    float r=length(d);
    if(r<.52) {
      float fa=max(aa,av);
      float tread=max(repeatBand(d.x+d.y,.077,.011,fa),repeatBand(d.x-d.y,.077,.011,fa));
      vec3 iron=vec3(.24,.218,.198)*(.88+.4*tread)+(grit-.48)*.46;
      iron*=1.-.71*band(r-.325,.015,fa)+.42*band(r-.298,.008,fa);
      c=mix(c,iron,band(r,.368,fa));
      c*=1.-.42*band(r-.388+chips*.04,.019,fa);
    }
  }
  return c;
}
`


const WET_ROAD = /* glsl */`
float filmMask=0.;
if (vRoute.x>5.55 && vRoute.x<9.5) {
  vec3 streetN=inverseTransformDirection(normal,viewMatrix);
  vec3 toEye=normalize(cameraPosition-vStreetWorld);
  float fres=pow(1.-clamp(dot(streetN,toEye),0.,1.),4.);
  outgoingLight+=vec3(.010,.015,.024)*fres*(1.-streetNight*.83)*streetShadow.x;
  if (standingWater>.001) {
    float stain=texture2D(asphalt,surfaceUV(18.7)).r;
    float hollow=texture2D(aggregate,surfaceUV(9.7),2.2).r;
    float rut=stain+.72*(hollow-.48);
    float pool=smoothstep(.258,.403,rut);
    // Concrete paving is more porous and set higher than the wheel ruts.
    // Its pitches carry water toward curb and slab joints.
    float curb=step(8.5,vRoute.x);
    float sidewalk=max(curb,1.-step(6.5,vRoute.x));
    vec2 seams=abs(fract((vPaint.xy+vec2(.22,0.))/1.6+.5)-.5);
    float joint=1.-smoothstep(.008,.040,min(seams.x,seams.y));
    float collect=clamp(.44*pool+.26*smoothstep(.35,.52,rut)+.18*joint,0.,1.);
    pool=mix(pool,collect,sidewalk);
    filmMask=(.095+.875*pool)*(vRoute.x>8.5?.76:vRoute.x<6.5?.45:1.);
    outgoingLight*=1.-standingWater*(.081+.23*pool);
    vec2 wind=vec2(.014,.023)*rainClock;
    vec2 bump=vec2(texture2D(aggregate,surfaceUV(2.07)+wind).g,texture2D(aggregate,surfaceUV(2.57).yx-wind).g)-.5;
    vec3 wetN=normalize(streetN+vec3(bump.x,0.,bump.y)*mix(.57,.032+.091*streetStorm,pool));
    vec3 spec=streetReflection(reflect(-toEye,wetN),4.15-3.31*pool);
    float wetness=standingWater*(.052+.32*pool+.51*fres)*sqrt(streetShadow.x);
    if (vRoute.x>8.5||vRoute.x<6.5) wetness*=.38;
    if (vRoute.x>8.1 && vRoute.x<8.5)wetness*=smoothstep(-.16,.10,vRoute.z-abs(vPaint.x));
    outgoingLight=mix(outgoingLight,spec*vec3(.83,.87,.96),wetness);
    float streak=max(0.,dot(reflect(-toEye,wetN),roadLamp.xyz));
    outgoingLight+=vec3(1.,.67,.31)*pow(streak,7.)*roadLamp.w*(.15+1.06*pool)*standingWater;
    outgoingLight+=plazaLight*(.012+.044*pool+.062*fres)*standingWater;
    if(uBoardCount>0){
      vec3 boardN=normalize(streetN+vec3(bump.x,0.,bump.y)*(.32-.27*pool));
      vec3 led=boardInPuddle(vStreetWorld,reflect(-toEye,boardN),pool,streetNight);
      float amount=(.033+.28*fres+.20*pool*pool)*standingWater;
      outgoingLight+=led*amount*mix(1.,.64,sidewalk);
    }
  }
}
`
