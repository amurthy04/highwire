/**
 * Empire State Building. The quarter plans and mast diameters are from
 * DoITT 778052. The strip rhythm, three overlapping wings per corner,
 * landing platform and perforated cone follow LPC LP-2000, pp. 15–17.
 * https://s-media.nyc.gov/agencies/lpc/lp/2000.pdf
 */
import {Site} from '../batch'
import {EMPIRE,locate} from './profiles'
import {lobby} from './deco'
import {facadeContacts,limestone} from './empireFacade'
import {
  Works,Face,assemble,beacon,course,courseVolume,disc,edges,flange,iron,lathe,mast,parapets,
  polar,shadow,silver,steel,strut,tau,wallVolume,type P
} from './works'

const deck=EMPIRE.parts[7]
const guard=edges(deck.p)
const corners=Array.from({length:4},(_,i)=>tau*(i+.5)/4)
const diagonal=(theta:number)=>new Face(0,0,-Math.sin(theta),Math.cos(theta))
const wingEnds=[[9.55,342.7],[8.56,348.68],[7.47,355.9],[6.14,370.12]]

/** Three nested, tapered sheet-metal shoulders and a narrower spine. */
function wings(g:Works,site:Site) {
  for(const a of corners) {
    const f=diagonal(a)
    for(const [i,[r,y]] of wingEnds.entries()){
      const half=1.57-.244*i
      const p=(u:number,d:number,hi:boolean)=>f.pt(u,hi?y:336.02,hi?r-.42+d:r+d)
      const left=p(-half,0,false),right=p(half,0,false)
      g.silver.face(left,p(-half,0,true),p(half,0,true),silver,right)
      for(const s of [-1,1]){
        const u=half*s
        g.metal.face(p(u,0,false),p(u,0,true),f.pt(u,y,4.84),0xa0a6a9,f.pt(u,336.02,4.84))
        g.silver.beam(p(u,.082,false),p(u,.082,true),.167,0xe1e1de)
      }
      g.silver.face(p(-half,0,true),f.pt(-half,y,4.84),f.pt(half,y,4.84),silver,p(half,0,true))
      wallVolume(site,f,0,(r+4.68)*.5,2*half,r-5.04,336.02,y)
    }
  }
}

function shaftCrown(g:Works,site:Site){
  for(const [i,t] of EMPIRE.parts.entries())if(i>=8){
    for(const e of edges(t.p)){
      course(e,t.hi,g.metal,[[.03,t.lo-t.hi,iron],[.03,-.21,0x818687],[.226,-.21,shadow],[.226,.04,silver],[-.39,.04,silver]])
      const rows=i===8?6:4
      for(let k=1;k<rows;k++)e.f.panel(g.silver,0,t.lo+(t.hi-t.lo)*k/rows,e.w,.124,.061,silver)
    }
  }
  wings(g,site)
  lathe(g.glass,[[5.2,335.8],[5.2,377.16]],0x304655,40)
  disc(site,5.2,336,377.2,24)
  for(let i=0;i<16;i++){
    const a=tau*i/16,f=diagonal(a)
    strut(g.silver,f,0,336,376.93,5.212,i%4===0?.357:.172,.259,0xb6bec1)
    if(i%4===0)strut(g.lamps,f,0,337,369.94,5.36,.129,.034,0xffecd4)
  }
  for(const y of [344.74,356.14,368.75,370.1,376.92]){
    flange(g.metal,y>368?5.51:5.36,y,.376,0x919697,24,5.03)
  }
  // Open gallery above the upper observatory. The centre of the ring
  // remains occupied by the mechanism, with a usable ledge around it.
  flange(g.metal,5.57,377.22,.27,silver,40)
  disc(site,5.57,376.95,377.22,24)
  lathe(g.glass,[[3.64,377.2],[3.64,380.71]],0x43505a,28)
  disc(site,3.64,377.2,380.71)
  lathe(g.metal,[[3.64,380.66],[5.14,381.25],[5.16,381.56],[2.28,383.67],[0,383.67]],0xb5babb,32)
  disc(site,5.16,380.66,381.56,24)
  disc(site,2.28,381.56,383.67)
  for(let i=0;i<16;i++){
    const a=tau*i/16,b=tau*(i+1)/16
    site.poly([polar(2.28,0,a),polar(5.16,0,a),polar(5.16,0,b),polar(2.28,0,b)].flatMap(([x,,z])=>[x,z]),
      381.51,383.67,[383.67,381.56,381.56,383.67])
  }
}
function pitWindows(g:Works){
  for(let i=0;i<8;i++){
    const a=tau*(i+.5)/8,f=diagonal(a)
    const point=(j:number,r:number,d:number)=>f.pt(Math.cos(j*tau/20)*r,382.48+Math.sin(j*tau/20)*r*.59+d,
      3.91-Math.sin(j*tau/20)*r*.808)
    for(let j=0;j<20;j++){
      g.metal.face(point(j,.465,.038),point(j+1,.465,.038),point(j+1,.344,.051),silver,point(j,.344,.051))
      g.glass.face(point(j,.347,.049),point(j+1,.347,.049),f.pt(0,382.522,3.91),0x17232a)
    }
  }
}
function gallery(g:Works){
  for(let j=0;j<32;j++){
    const a=j*tau/32
    const f=diagonal(a)
    strut(g.metal,f,0,336.18,376.88,5.218,.071,.078,0x81898c)
    strut(g.silver,f,0,377.19,380.84,3.622,.137,.17,steel)
    strut(g.metal,f,0,377.19,378.39,5.42,.087,.079,iron)
    if(j%8===0){
      for(const s of [-1,1]){
        strut(g.metal,f,s*1.397,336.34,370.21,5.04,.331,.26,0xa8acad)
        strut(g.lamps,f,s*1.391,336.59,370,5.207,.061,.096,0xfce1bd)
      }
    }
  }
  for(const y of [377.45,377.86,378.32])flange(g.silver,5.475,y,.057,silver,32,5.37)
  for(const y of [337,341.07,344.65,348.31,352.11,356.21,359.77,363.32,366.84,370.49,376.3,376.68,380.6]){
    const r=y>379?3.78:y>369?5.65:5.25
    flange(g.silver,r,y,.137,silver,40,r-.25)
  }
  for(const a of corners){
    const f=diagonal(a)
    for(let i=0;i<4;i++){
      const [r,y]=wingEnds[i],bottom=i===0?336.1:wingEnds[i-1][1]
      const pt=(u:number,h:number,d=0)=>f.pt(u,h,r-.42*(h-336.02)/(y-336.02)+d)
      for(let j=-3;j<=3;j++){
        const u=j*(1.32-.26*i)/3
        g.metal.beam(pt(u,bottom,.027),pt(u,y,.027),.069,0x94989a)
      }
      g.silver.beam(pt(-1.57+i*.244,y,.091),pt(1.57-i*.244,y,.091),.183,silver)
    }
  }
}
function transmission(g:Works,site:Site){
  mast(g,383.42,419,.96,shadow,12)
  for(let i=0;i<6;i++){
    const a=tau*i/6
    g.metal.beam(polar(1.94,383.24,a),polar(1.88,418.92,a),.287,0x898d90)
  }
  for(const y of [385,393.5,402,410.5,419]){
    flange(g.metal,2.36,y,.428,steel,12)
    disc(site,2.36,y-.428,y,12)
  }
  mast(g,419,434.7,.857,0xb5b7b3,12)
  mast(g,434.7,443.49,.417,0xbfc0bc,12)
  disc(site,1.933,383.66,419,10)
  disc(site,.88,419,434.7)
  disc(site,.417,434.7,443.7)
  beacon(g,.42,443.29)
}
function transmissionDetail(g:Works,close:boolean){
  for(let i=0;i<6;i++){
    const a=tau*i/6,b=tau*(i+1)/6
    for(let j=0;j<16;j++){
      const y=385+j*2.125
      if(close){
        const f=diagonal(a)
        strut(g.silver,f,0,y+.116,y+1.972,2.021,.151,.206,0x9aa0a2)
        for(const c of [.344,1.81])f.box(g.metal,0,y+c,1.96,.47,.124,.531,iron)
      }else{
        g.metal.beam(polar(1.92,y,a),polar(1.92,y+2.125,b),.114,steel)
        g.metal.beam(polar(1.92,y,b),polar(1.92,y+2.125,a),.082,steel)
        if(i%2===0&&j%4===0)g.red.box(...polar(2.31,y+.18,a),.22,.39,.22,0xff351a)
      }
    }
    if(!close)g.silver.beam(polar(.88,419,a),polar(.91,434.74,a),.143,silver)
  }
  if(close){
    for(let i=0;i<17;i++)flange(g.metal,i<11?1.06:.54,419.4+i*1.385,.098,iron,12,i<11?.8:.384)
  }
}
/** Shallow outward rake at the observation rail and a returned top. */
function screens(g:Works,near:boolean){
  for(const {f,w} of guard){
    const n=Math.ceil(w/(near?.194:1.92))
    if(!near){
      f.box(g.metal,0,323.99,.141,w,.144,.123,0x776f62)
      f.box(g.metal,0,325.712,.021,w,.121,.147,0x8d8e8c)
      f.box(g.metal,0,324.968,.305,w,.076,.096,0x888780)
    }
    for(let i=0;i<n;i++){
      const u=(i/n-.5)*w
      const pt=(y:number,d:number)=>f.pt(u,y,d)
      const mid=pt(324.967,.305)
      g.metal.beam(pt(323.283,-.015),mid,near?.022:.074,iron)
      g.metal.beam(mid,pt(325.712,.021),near?.022:.074,iron)
    }
  }
}
function telescope(g:Works,f:Face,u:number){
  const p=(x:number,h:number,d=0):P=>f.pt(u+x,322.7+h,-1.24+d)
  const [x,,z]=p(0,0)
  g.metal.cylinder(x,322.782,z,.209,.164,iron,12)
  g.metal.cylinder(x,323.38,z,.091,1.29,steel,12)
  g.silver.cylinder(x,323.82,z,.127,.228,silver,12)
  f.box(g.silver,u,324.091,-1.24,.39,.31,.217,0xb7b7ae)
  for(const s of [-.094,.094]){
    g.metal.beam(p(s,1.421,-.146),p(s,1.421,.201),.128,shadow,8)
    g.glass.beam(p(s,1.421,.197),p(s,1.421,.214),.104,0x2f414e,8)
  }
}
function terrace(g:Works){
  for(const {f,w} of guard){
    if(w<8)continue
    for(const s of [-1,1])telescope(g,f,s*w*.235)
  }
  for(let k=5;k<8;k++)for(const {f,w} of edges(EMPIRE.parts[k].p)) {
    if(w<11)continue
    const y=EMPIRE.parts[k].hi
    for(const s of [-1,1]){
      const u=s*w*.37
      f.box(g.metal,u,y-.06,.39,1.06,.39,.39,iron)
      f.box(g.lamps,u,y+.138,.39,.915,.021,.281,0xffdda8)
      for(const x of [-.332,.332])f.box(g.metal,u+x,y-.298,.32,.074,.264,.46,steel)
    }
  }
}
export function empire(){
  const site=locate(EMPIRE),core=new Works()
  site.root.name='Empire State Building'
  const trim=parapets(site,EMPIRE.parts,8,true)
  for(const e of guard)courseVolume(site,e,-.08,.318,323.19,325.773)
  shaftCrown(core,site)
  transmission(core,site)
  const fifth=new Face(64.16,0,0,1)
  facadeContacts(site,fifth)
  return assemble(site,1,core,g=>{
    trim.mould(g)
    limestone(g,false)
    gallery(g)
    screens(g,false)
    transmissionDetail(g,false)
  },g=>{
    trim.finish(g)
    limestone(g,true)
  },[
    {name:'Fifth Avenue',below:155,build:g=>lobby(g,fifth,true)},
    {name:'Observatory',above:188,build:g=>{
      pitWindows(g)
      screens(g,true)
      terrace(g)
      lobbyDoors(g)
      transmissionDetail(g,true)
    }}
  ])
}

// Observation lobby. The lower part of the metal base has outward-facing
// door banks, a continuous kick plate and ventilation grilles above.
function lobbyDoors(g:Works){
  for(const {f,w} of edges(EMPIRE.parts[8].p)){
    if(w<8)continue
    const n=Math.floor(w/1.46)-1,t=w/(n+1)
    f.box(g.metal,0,322.923,.094,w,.477,.168,0x565450)
    f.box(g.silver,0,323.131,.181,w,.064,.052,steel)
    f.panel(g.glass,0,323.14,n*t,2.732,.098,0x283641)
    f.box(g.metal,0,325.971,.18,n*t+.232,.241,.34,iron)
    f.box(g.silver,0,326.062,.342,n*t+.265,.081,.043,silver)
    f.box(g.lamps,0,325.861,.274,n*t,.061,.072,0xffcf97)
    f.panel(g.metal,0,326.137,n*t,.673,.11,shadow)
    for(let i=0;i<7;i++)f.box(g.metal,0,326.15+i*.101,.177,n*t,.042,.149,steel)
    for(let j=0;j<=n;j++){
      const u=(j-.5*n)*t
      strut(g.silver,f,u,323.14,325.861,.13,.094,.139,steel)
      strut(g.metal,f,u,326.11,326.856,.172,.067,.189,iron)
      if(j===n)continue
      if(Math.abs(u+t/2)<t*1.1){
        strut(g.metal,f,u+t*.842,323.604,324.47,.235,.041,.052,silver)
        for(const y of [323.631,324.41])f.box(g.metal,u+t*.842,y,.149,.053,.057,.226,steel)
      }else f.box(g.metal,u+t/2,324.07,.126,t,.064,.059,steel)
    }
  }
  for(const e of guard){
    const {f,w}=e
    const pt=(u:number,d:number)=>f.pt(u+(u>0?e.b:e.a)*d,322.715,d)
    g.deck.face(pt(-w/2,-.34),pt(-w/2,-2.04),pt(w/2,-2.04),0x9d978e,pt(w/2,-.34))
    for(const [offset,width] of [[-.603,.047],[-.716,.014],[-1.98,.067]]){
      f.box(g.metal,0,322.717,offset,w*.966,.014,width,0x62615d)
    }
  }
}
