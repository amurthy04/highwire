import * as T from 'three'
import {type Details} from '../batch'
import {Face, material, tau, type P, type Work, type Model} from './fabric'
import {lightCycle} from '../../../environment'
import {fixedRelief} from './washingtonRelief'
import {streetLight} from '../../../street/light'

const warm=0xe9e3d8, light=0xf7f2e5, soft=0xddd5c9, shade=0xbeb4a4
const signs=[-1,1]

/** Fit the historical quotation directly to the attic in stone coordinates.
 * Derivatives choose mip levels. There is no separate, floating label. */
function dedication(){
  const blank=()=>{
    const map=new T.DataTexture(new Uint8Array(4),1,1)
    map.needsUpdate=true
    return map
  }
  if(typeof document==='undefined')return blank()
  const canvas=document.createElement('canvas')
  canvas.width=2048; canvas.height=512
  const g=canvas.getContext('2d')
  if(!g)return blank()
  g.fillStyle='#000'
  g.fillRect(0,0,2048,512)
  g.fillStyle='#fff'
  g.textAlign='center';g.textBaseline='middle'
  g.font='61px "Times New Roman", "Liberation Serif", serif'
  g.fillText('LET US RAISE A STANDARD TO WHICH THE WISE',1024,48,1980)
  g.fillText('AND THE HONEST CAN REPAIR. THE EVENT IS IN',1024,128,1980)
  g.fillText('THE HAND OF GOD.     WASHINGTON',1024,208,1980)
  g.font='95px "Times New Roman", "Liberation Serif", serif'
  g.fillText('MDCCLXXXIX                 MDCCCLXXXIX',1024,384,1950)
  const texture=new T.CanvasTexture(canvas)
  texture.anisotropy=5
  return texture
}

/** Use the same Village light volumes as the surrounding paving, with a warm
 * wash from the restored architectural lights. Both levels share one shader. */
export function marbleFinish(){
  const source=material('ashlar')
  const stone=source.clone()
  const words=dedication()
  stone.name='Washington Square marble and granite'
  stone.normalScale.setScalar(.49)
  stone.customProgramCacheKey=()=>'washington-arch-marble-1'
  stone.onBeforeCompile=shader=>{
    streetLight(shader)
    Object.assign(shader.uniforms,{archLetters:{value:words},archWet:lightCycle.wet})
    const vary='varying vec3 archLocal,archN;\n'
    shader.vertexShader=vary+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\narchLocal=position;archN=normal;')
    shader.fragmentShader=vary+'uniform sampler2D archLetters; uniform float archWet;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor*=1.-.39*archWet;')
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec3 ap=archLocal;
        bool monument=ap.z<5.;
        float crest=abs(archN.y);
        if(monument){
          float axis=abs(archN.z)>.69?ap.x:ap.z;
          // Fine iron staining below drip edges, warmer accumulated dust at grade.
          float wash=texture2D(roughnessMap,vec2(axis*.83,ap.y*.086)).g;
          float drips=max(0.,.94-wash)*(.26+.63*exp(-abs(ap.y-18.72)));
          float foot=1.-smoothstep(.02,1.86,ap.y);

          float hood=1.-smoothstep(0.,.44,abs(ap.y-9.51));
          float darkening=foot*.25+drips+.137*hood;
          diffuseColor.rgb*=1.-vec3(.84,.93,1.)*darkening;
          if(abs(ap.z)>2.78 && abs(ap.x)<6.85 && abs(ap.y-21.465)<.85 && abs(archN.z)>.96){
            vec2 st=vec2(sign(ap.z)*ap.x/13.7+.5,(ap.y-21.465)/3.40+(ap.z<0.?.25:.75));
            float stroke=texture2D(archLetters,st).r;
            float lip=texture2D(archLetters,st+vec2(.0004,-.004)).r;
            diffuseColor.rgb*=1.-.57*stroke+.32*(lip-stroke);
          }
        }
        diffuseColor.rgb*=1.-(.09+.077*crest)*archWet;
      `)
      .replace('#include <opaque_fragment>',`
        if(monument && uLampNight>.001){
          float pier=abs(abs(ap.x)-6.88);
          float lamp=exp(-pier*pier*.24)*exp(-abs(ap.y-3.1)*.126);
          float ledge=exp(-abs(ap.y-19.83)*.441);
          float soffit=(1.-smoothstep(.27,2.78,abs(ap.z)))*smoothstep(7.1,13.4,ap.y);
          float wash=(.089+.73*lamp+.36*ledge+.34*soffit)*(.93-.57*archN.y);
          outgoingLight+=uLampNight*diffuseColor.rgb*vec3(1.02,.732,.481)*wash;
        }
        #include <opaque_fragment>
      `)
  }
  return {
    install(group:T.Group){
      for(const obj of group.children){
        if(!(obj instanceof T.Mesh)||obj.material!==source)continue
        obj.material=stone
        // Larger stone courses than collegiate fieldstone. UVs belong to
        // this geometry, never change transforms on the shared textures.
        const uv=obj.geometry.getAttribute('uv')
        const pos=obj.geometry.getAttribute('position')
        for(let i=0;i<uv.count;i++){
          const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)
          // No courses across a carved head or cloak. Their smaller UVs
          // occupy one cut stone within the same physically based material.
          if(z< -2.9 && y>3.2&&y<8.41 && Math.abs(x)>5.1)uv.setXY(i,.127+(Math.abs(x)-6.8)*.052,(y-5.7)*.018+.5)
          else uv.setXY(i,uv.getX(i)*.429,uv.getY(i)*.429)
        }
      }
    },
    dispose(){words.dispose();stone.dispose()}
  }
}

function star(g:Details,f:Face,x:number,y:number,d:number,r:number){
  const c=f.pt(x,y,d+r*.345)
  const point=(i:number)=>{
    const a=tau*i/10,l=i%2?r*.433:r
    return f.pt(x+l*Math.sin(a),y+l*Math.cos(a),d)
  }
  for(let j=0;j<10;j++)g.face(c,point(j),point(j+1),j%2?light:soft)
}

export function archSculpture(m:Model,depth:number){
  const g=m.main.stone
  const f=new Face(0,-depth),back=new Face(0,depth,-1)
  for(const sign of signs){
    const x=sign*6.856
    for(const [h,w,t,p,c] of [
      [1.553,2.729,2.54,1.306,warm],[.308,2.984,.52,1.52,shade],
      [.619,2.846,.16,1.398,soft],[2.755,2.81,.21,1.414,shade],
      [2.921,3.09,.17,1.58,light],[3.068,2.88,.164,1.511,soft],
      [3.189,2.744,.117,1.407,warm],
    ])f.box(g,x,h,p*.5-.032,w,t,p,c)
    f.box(g,x,1.64,1.291,2.18,1.49,.139,0xc4b9a9)
    f.box(g,x,1.64,1.373,2.04,1.35,.072,warm)
    f.box(g,x,5.87,.049,3.05,5.31,.135,shade)
    m.site.prism(x-1.48,x+1.48,-depth-1.44,-depth+.071,-.42,3.22)
    m.site.prism(x-1.29,x+1.29,-depth-1.097,-depth+.063,3.21,8.15)
    // Large, shallow panels on the park side.
    for(const [w,h,d,color] of [[3.178,5.74,.052,light],[2.95,5.526,.077,shade],[2.828,5.393,.106,warm]]){
      back.box(g,x,5.976,d,w,h,.068,color)
    }
  }
}

function wreath(g:Details,f:Face,x:number,y:number,d:number,r:number){
  const p=(i:number,s:number,h:number)=>{
    const a=tau*i/28
    return f.pt(x+Math.sin(a)*r*s,y-Math.cos(a)*r*s,d+h*r)
  }
  for(let i=0;i<28;i++){
    const dir=i<14?1:-1
    const bottom=p(i,1,.053),stem=p(i+.5*dir,1,.168),top=p(i+1.26*dir,1,.167)
    for(const sign of signs){
      const leaf=p(i+.99*dir,1+.179*sign,.058)
      g.face(bottom,stem,leaf,sign>0?light:warm)
      g.face(leaf,stem,top,sign>0?soft:light)
    }
  }
  f.box(g,x,y-r,d+r*.062,r*.249,r*.186,r*.173,soft)
  for(const side of signs){
    f.beam(g,x,y-r,x+side*r*.254,y-1.281*r,d+.078*r,r*.148,warm)
  }
}

function spandrel(g:Details,f:Face,s:number,ball:T.SphereGeometry){
  const pt=(x:number,y:number,d=.105)=>f.pt(s*x,y,d)
  const q=new T.Quaternion(),axis=new T.Vector3(0,0,1),position=new T.Vector3()
  const form=(x:number,y:number,d:number,w:number,h:number,z:number,a:number,c=warm)=>{
    q.setFromAxisAngle(axis,s*f.dx*a)
    g.emit(ball,position.set(...pt(x,y,d)),q,w,h,z,c)
  }
  // The relief in each spandrel follows the curved field of marble between
  // the crown and outer pilaster. Each pinion has its own bent central ridge.
  for(let i=0;i<17;i++){
    const t=i/16
    const x=7.301+1.25*Math.sin(t*2.36),y=16.093-2.806*t*t
    const root=pt(5.426,14.02-.51*t,.067)
    const tip=pt(x,y,.055)
    const mid=pt((x+5.615)/2,(y+14.777-.91*t)/2,.209)
    const top=pt((x+5.615)/2+.136,(y+14.777-.91*t)/2+.159,.083)
    const bottom=pt((x+5.615)/2-.166,(y+14.777-.91*t)/2-.102,.059)
    g.face(root,top,mid,soft)
    g.face(mid,top,tip,light)
    g.face(root,mid,bottom,warm)
    g.face(bottom,mid,tip,shade)
  }
  // The lifted arm extends a wreath towards the keystone. Drapery falls
  // diagonally to the spring course with individually fluted folds.
  const shoulder=pt(5.237,14.138,.219)
  g.beam(shoulder,pt(4.329,14.594,.237),.18,light,6)
  g.beam(pt(4.329,14.594,.237),pt(3.536,15.247,.146),.142,soft,6)
  g.beam(pt(5.371,14.428,.23),pt(4.938,15.37,.167),.201,light,6)
  g.beam(pt(4.938,15.37,.167),pt(3.529,15.426,.118),.134,soft,6)
  wreath(g,f,s*3.001,15.433,.082,.484)
  const folds=[
    [5.315,14.27,.273,.153],[5.426,13.78,.447,.214],[5.884,13.391,.373,.192],
    [6.202,12.879,.577,.234],[6.694,12.105,.541,.181],[7.229,11.435,.807,.149],
    [7.827,10.705,.864,.135],[8.171,10.52,.716,.037]
  ]
  const hem=(index:number,j:number)=>{
    const [x,y,w,d]=folds[index]
    const u=j/9-1, wave=Math.sin(u*16-index*.52)
    return pt(x+.863*u*w,y+.482*u*w+.058*wave,d*(1.-.64*u*u)+.069+.044*wave)
  }
  for(let i=1;i<folds.length;i++)for(let j=0;j<18;j++){
    g.face(hem(i-1,j),hem(i-1,j+1),hem(i,j+1),j%2?warm:soft,hem(i,j))
  }
  form(5.193,14.472,.142,.227,.321,.169,.24)
  form(5.212,14.636,.164,.262,.237,.154,.281,soft)
  form(5.028,14.479,.263,.117,.151,.093,.189,light)
  form(5.394,14.591,.21,.207,.121,.109,-.442,soft)
  form(5.523,14.244,.182,.241,.238,.117,-.381,light)
  form(6.903,11.823,.175,.162,.423,.109,.675,light)
  form(6.261,11.382,.132,.125,.401,.101,.697,soft)
  g.beam(pt(6.453,11.679,.177),pt(6.789,12.272,.176),.142,light,6)
  g.beam(pt(6.917,11.59,.221),pt(6.511,11.277,.219),.129,warm,6)
  // A small rosette fills the raised vertical cartouche.
  wreath(g,f,s*8.214,21.481,.199,.359)
}

export function* archCarvings(w:Work,depth:number,half:number,r:number,spring:number){
  const g=w.stone
  yield* fixedRelief(g,depth)
  // The coffered soffit follows the barrel. Each panel recedes into the
  // crown rather than projecting a flat textured ceiling across the opening.
  const vault=(a:number,z:number,d:number):P=>[-(r-d)*Math.cos(a),spring+(r-d)*Math.sin(a),z]
  for(let i=0;i<17;i++)for(let j=0;j<6;j++){
    const coffer=(u:number,v:number,d:number,color:number)=>{
      const a=(i+u)*Math.PI/17,b=(i+1-u)*Math.PI/17
      const z=-depth+(j+v)*depth/3,z1=-depth+(j+1-v)*depth/3
      g.face(vault(a,z,d),vault(b,z,d),vault(b,z1,d),color,vault(a,z1,d))
    }
    coffer(.012,.012,.125,soft)
    coffer(.098,.098,.136,0x847c6f)
    coffer(.161,.161,.145,shade)
    coffer(.287,.287,.154,warm)
  }
  yield
  for(const s of signs) {
    const f=new Face(0,depth*s,-s)
    const ball=new T.SphereGeometry(1,8,6)
    for(const sign of signs)spandrel(g,f,sign,ball)
    ball.dispose()
    yield
    if(s<0){
      wreath(g,f,0,21.467,.096,.707)
      star(g,f,0,21.467,.117,.441)
    }
    for(let i=-6;i<=6;i++)star(g,f,i*1.33,17.504,.033,.437)
    for(let i=-7;i<=6;i++){
      const x=(i+.5)*1.33
      for(const dx of [-.135,.135])star(g,f,x+dx,17.964,.033,.091)
      star(g,f,x,16.99,.033,.091)
      for(const k of signs){
        f.beam(g,x+.213*k,17.711,x+.097*k,17.282,.081,.069,light)
        f.beam(g,x+.097*k,17.282,x,17.636,.081,.066,warm)
      }
    }
    // Alternate voussoirs and pinpoint chisel lines around the archivolt.
    for(let i=0;i<=39;i++){
      const a=i*Math.PI/39,b=a+.005
      const p=(theta:number,z:number)=>f.pt(-z*Math.cos(theta),spring+z*Math.sin(theta),.076)
      g.face(p(a,r+.209),p(a,r+.572),p(b,r+.572),shade,p(b,r+.209))
    }
    const returns=new Face(s*half,0,0,s)
    for(let i=-2;i<=2;i++)star(g,returns,i*.976,17.54,.033,.371)
    for(const [plane,width] of [[f,half],[returns,depth]] as const){
      const n=Math.floor((width-.04)/.447)
      for(let i=-n;i<=n;i++)plane.box(g,i*.447,18.643,.302,.206,.219,.285,light)
      // A recessed inscription surround on each long face.
      if(plane===f){
        for(const sign of signs){
          plane.box(g,0,21.465+sign*1.087,.076,14.6,.109,.141,light)
          plane.box(g,sign*7.233,21.465,.076,.125,2.174,.143,light)
        }
      }
    }
    yield
  }
}
