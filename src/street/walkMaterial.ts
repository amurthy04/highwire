import * as T from 'three'
import { lightCycle, SUN } from '../environment'
import { streetLight } from './light'

// Distances on each insert are in metres. Analytic anti-aliasing keeps
// close slats and diamond treads from turning into dots as the camera moves.
const detail=/* glsl */`
varying vec2 vLocal;
varying vec2 vPart;
uniform float uPavementWet;
uniform vec3 uPavementSun;
float patina(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1723,.1386,.1083));
  q+=dot(q,q.zyx+18.17);
  return fract((q.x+q.y)*q.z);
}
float score(float dist,float size,float aa){
  return (1.-smoothstep(max(.0,size-aa),size+aa,abs(dist)))*min(1.,size/max(aa,.0001));
}
float repeatLine(float p,float interval,float size,float aa){
  return score(mod(p+.5*interval,interval)-.5*interval,size,aa);
}
vec3 sidewalkDetail(out float steel) {
  float id=vPart.x,style=vPart.y;
  vec2 size=id<.5?vec2(.279,.608):id<1.5?vec2(.49,.689):id<2.5?vec2(.413,.85):
    id<3.5?vec2(.239,.232):id<4.5?vec2(.564,.704):vec2(.213,.582);
  vec2 q=vLocal*size;
  vec2 edge=size-abs(q);
  float d=min(edge.x,edge.y);
  vec2 pix=max(vec2(.0009),.54*fwidth(q));
  float aa=max(pix.x,pix.y);
  vec2 ip=floor(q*96.);
  float grit=(patina(ip+style)-.5)*(1.-smoothstep(.004,.014,aa));
  float bloom=patina(floor(q*24.)+style);
  steel=.0;
  if(id<.5) {
    // A field of truncated domes on a separately bolted warning plate.
    vec2 p=(fract(q/.05715+.5)-.5)*.05715;
    float dist=length(p);
    float rim=1.-smoothstep(.010-aa,.012+aa,dist);
    float crown=1.-smoothstep(.003-aa,.006+aa,dist);
    float direction=dot(p,vec2(-.46,.84))/.012;
    float inset=1.-.65*score(d-.009,.009,aa)-.38*score(abs(q.y)-.303,.003,pix.y);
    float bump=.36*direction*rim-.23*rim+.37*crown;
    float stud=score(length(edge-vec2(.027)),.009,aa);
    vec3 clay=style<.47?vec3(.222,.063,.033):style<.74?vec3(.283,.111,.056):vec3(.571,.312,.047);
    clay*=inset*(1.+bump*(1.-smoothstep(.005,.019,aa))+.23*grit);
    return mix(clay,vec3(.093,.091,.079),stud);
  }
  if(id>4.5) {
    // Windblown leaves gather in small, interrupted pockets at the curb.
    vec2 p=q*vec2(8.1,6.6);
    vec2 cell=floor(p);
    float t=patina(cell+style);
    if(t<.53+.18*style)discard;
    vec2 local=fract(p)-.5;
    local+=vec2(patina(cell+4.32),patina(cell-7.12))*.28-.14;
    vec2 v=mat2(cos(t*18.),-sin(t*18.),sin(t*18.),cos(t*18.))*local;
    v*=1.23-.32*patina(cell+8.7);
    float wing=.134*(1.-pow(abs(v.y)*3.8,2.));
    bool leaf=abs(v.x)<wing*(.83+.17*sin(63.*v.y));
    bool stalk=abs(v.x)<.011&&v.y>-.362&&v.y<.0;
    if(!leaf&&!stalk)discard;
    return mix(vec3(.077,.041,.016),vec3(.298,.167,.057),patina(cell-3.88))*(.7+.45*step(.0,v.x));
  }
  steel=.48;
  float rough=.82+.32*style+.20*grit+.078*(bloom-.5);
  vec3 iron=mix(vec3(.048,.055,.062),vec3(.081,.069,.056),style)*rough;
  vec3 lip=vec3(.117,.12,.122)*rough;
  vec3 cavity=vec3(.005,.007,.009);
  float frame=score(d-.045,.008,aa);
  if(id<1.5){
    float line=score(q.x,.009,pix.x);
    float tread=max(repeatLine(q.x+q.y,.066,.006,aa),repeatLine(q.x-q.y,.066,.006,aa));
    float inset=smoothstep(.04-aa,.052+aa,d);
    vec3 cover=mix(lip,iron*(.92+.39*tread),inset);
    cover*=1.-max(line,frame)*.77;
    float hinge=score(edge.x-.064,.024,pix.x)*score(abs(q.y)-.478,.085,pix.y);
    float eye=score(length(abs(q)-vec2(.081,.075)),.033,aa);
    float hole=score(length(abs(q)-vec2(.081,.075)),.016,aa);
    float latch=score(abs(q.x)-.064,.03,pix.x)*score(q.y,.061,pix.y);
    cover=mix(cover,lip*(1.-.57*repeatLine(q.y,.031,.005,pix.y)),max(hinge,latch));
    cover=mix(cover,lip,eye);
    cover=mix(cover,cavity,hole);
    return cover*(1.-.81*score(d,.016,aa));
  }
  if(id<2.5) {
    float web=repeatLine(q.x,.048,.007,pix.x);
    float slats=repeatLine(q.y,.164,.012,pix.y);
    float plate=score(q.y,.027,pix.y);
    float shine=repeatLine(q.x+.008,.048,.003,pix.x);
    float fade=1.-smoothstep(.012,.046,aa);
    vec3 bars=mix(cavity,iron,max(max(web,slats),plate))+.047*shine;
    bars=mix(iron*.51,bars,fade);
    bars=mix(lip*.86,bars,smoothstep(.049-aa,.05+aa,d));
    return bars*(1.-.75*max(score(d,.013,aa),frame));
  }
  if(id<3.5){
    float r=length(q);
    if(r>.222)discard;
    float ridges=repeatLine(q.x+q.y,.025,.003,aa);
    iron*=.84+.34*ridges;
    float gap=score(r-.181,.009,aa);
    float rim=max(score(r-.202,.012,aa),score(r-.161,.005,aa));
    float holes=score(length(vec2(abs(q.x)-.118,q.y)),.016,aa);
    float lug=score(max(abs(q.x),abs(q.y)),.045,aa);
    iron=mix(iron,lip,max(rim,lug));
    return mix(iron,cavity,max(gap,holes));
  }
  // Radiating iron slots around the soil opening, bounded by a steel frame.
  float r=length(q);
  float groove=repeatLine(r,.096,.012,aa);
  float spoke=repeatLine(atan(q.y,q.x),.098175,.017,aa/max(.08,r));
  float hole=smoothstep(.204-aa,.229+aa,r);
  float bars=max(groove,spoke);
  bars=mix(.48,bars,1.-smoothstep(.013,.043,aa));
  vec3 dirt=vec3(.046,.031,.019)*rough;
  vec3 cover=mix(dirt,mix(cavity,iron,bars),hole);
  cover=mix(lip*.87,cover,smoothstep(.043-aa,.054+aa,d));
  return cover*(1.-.7*max(frame,score(d,.011,aa)));
}
`

export function walkMaterial(){
  const mat=new T.MeshLambertMaterial({polygonOffset:true,polygonOffsetFactor:-.35,polygonOffsetUnits:-2})
  mat.name='Iron utility covers, leaves and detectable warnings'
  mat.customProgramCacheKey=()=> 'sidewalk-inserts-v1'
  mat.onBeforeCompile=shader=>{
    streetLight(shader)
    Object.assign(shader.uniforms,{uPavementWet:lightCycle.wet,uPavementSun:{value:SUN}})
    shader.vertexShader='varying vec2 vLocal;\nvarying vec2 vPart;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vLocal=position.xz;
      vPart=instanceColor.rg;
    `)
    shader.fragmentShader=shader.fragmentShader.replace('void main() {',detail+'\nvoid main() {')
      .replace('#include <color_fragment>',`
        float steel;
        diffuseColor.rgb*=sidewalkDetail(steel)*(1.-.26*uPavementWet);
      `).replace('#include <envmap_fragment>',`
        if(steel>.01) {
          vec3 eye=normalize(cameraPosition-vStreetWorld);
          vec3 ray=reflect(-eye,inverseTransformDirection(normal,viewMatrix));
          float gloss=pow(max(.0,dot(ray,uPavementSun)),48.);
          float lamp=pow(max(.0,dot(ray,roadLamp.xyz)),26.)*roadLamp.w;
          outgoingLight+=steel*diffuseColor.rgb*(.84+uPavementWet)*
            (gloss*streetShadow.y*(1.-uLampNight)*3.8+lamp*vec3(2.,1.55,1.07)+.48*plazaLight);
        }
      `)
  }
  return mat
}
