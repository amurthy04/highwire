import { Euler, Quaternion, SphereGeometry, Vector3 } from 'three'
import { Face, Model, Work, ashlar, dark, edge, ivory, lead, tau, trim, type Course, type P } from './fabric'
import { chimney, clock, dormer, ranges, ribs, weatherVane } from './ornament'
import survey from './survey.json'
import {terrain} from '../../../terrain'

const crown={height:27.24,radius:2.22,seat:.76,offset:1.39}

/** The map pin identifies the centre of the clock tower. Stand on the
 * south side of its copper cap, looking along the hall toward the chapel. */
export function nassauPerch(pin:{x:number,z:number}) {
  const {x,z,angle}=survey.nassau
  if((pin.x-x)**2+(pin.z-z)**2>.35**2)return
  const a=angle*Math.PI/180,dx=Math.cos(a),dz=Math.sin(a)
  return {x:x-dz*crown.offset,z:z+dx*crown.offset,y:terrain(x,z)+crown.height,dx,dz}
}

function center(wall:Course,u:number,y:number) {
  const [x,,z]=wall.f.pt(u,y)
  return !wall.exterior||z>25||(z< -10&&Math.abs(x)<7)||(Math.abs(x)>27.1&&Math.abs(z)<3.6&&y<3.5)
}

function pediment(g:Work) {
  const f=new Face(.41,-10.68), {stone,steel}=g
  const w=6.84, cornice=9.78
  const p=f.pt(0,13.38,.04)
  stone.face(f.pt(-w,cornice,.04),p,f.pt(w,cornice,.04),0xaca08b)
  for(const i of [-1,1]) {
    const x=w*i
    g.roof.quad(f.pt(x,cornice,.36),f.pt(0,13.46,.36),f.pt(0,13.46,-10.65),f.pt(x,cornice,-.25),
      [0,0],[0,1.58],[3.95,1.58],[.28,0])
    f.beam(stone,0,13.38,x,cornice,.31,.32,ivory)
    f.beam(stone,0,13.03,x*.92,cornice,.35,.11,ashlar)
    f.beam(stone,0,13.52,x,cornice+.14,.29,.144,dark)
  }
  f.box(stone,0,cornice,.17,w*2+.4,.4,.61,ivory)
  f.box(stone,0,cornice-.31,.12,w*2+.33,.13,.43,ashlar)
  for(let i=-14;i<=14;i++)f.box(stone,i*.46,cornice-.25,.31,.15,.16,.234,ivory)
  f.circle(steel,0,11.21,.075,.83,0x384858)
  f.ring(stone,0,11.21,.14,.803,.154,ivory)
  for(let i=0;i<4;i++) {
    const s=Math.sin(tau*i/8)*.74,c=Math.cos(tau*i/8)*.74
    f.beam(stone,s,11.21+c,-s,11.21-c,.15,.038,ivory)
  }
  for(let j=0;j<3;j++){
    const h=1.19+j*2.93
    for(const i of [-1,0,1]){
      const x=i*4.55
      if(!i&&j<2)continue
      f.pane(g.panes,0,x,h,1.45,1.87,0,true,.055)
      f.box(stone,x,h-.07,.077,1.76,.158,.31,trim)
      f.box(stone,x,h+1.971,.077,1.79,.204,.24,trim)
      for(const s of [-1,1])f.box(stone,x+s*.786,h+.93,.07,.12,1.88,.23,ivory)
    }
  }
}

function entry(g:Work){
  const {stone,steel}=g
  const f=new Face(.41,-10.73)
  for(let i=0;i<7;i++){
    const h=.17*(i+1)
    f.box(stone,0,h-.285,3.2-i*.376,4.95-i*.09,.26,.42,ashlar)
    f.box(stone,0,h-.176,3.245-i*.376,5.01-i*.09,.067,.45,trim)
  }
  f.box(stone,0,.463,.54,4.51,1.11,1.32,ashlar)
  f.pane(g.panes,4,0,1,2.172,2.31,0,true,.103)
  f.pane(g.panes,3,0,3.26,2.169,1.084,1.079,false,.116)
  f.box(stone,0,3.27,.184,2.36,.114,.361,ivory)
  for(let k=1;k<9;k++){
    const a=k*Math.PI/9
    f.beam(stone,0,3.28,1.087*Math.cos(a),3.28+1.084*Math.sin(a),.198,.051,ivory)
  }
  f.arch(stone,0,3.26,2.33,1.165,.216,.158,ivory,false,17)
  for(let i=0;i<15;i++){
    const point=(n:number,r:number)=>f.pt(r*Math.cos(Math.PI*n/15),3.26+r*Math.sin(Math.PI*n/15),.315)
    const r=i===7?2.114:1.94
    stone.face(point(i+.019,1.262),point(i+.019,r),point(i+.981,r),i%2?trim:ivory,point(i+.981,1.262))
  }
  f.box(stone,0,5.44,.262,3.41,.135,.54,trim)
  for(let i=-5;i<=5;i++)f.box(stone,i*.279,5.742,.27,.117,.583,.246,ashlar)
  f.box(stone,0,6.063,.262,3.39,.147,.524,trim)
  for(const s of [-1,1]){
    const x=s*1.576
    f.box(stone,x,2.11,.144,.668,2.43,.409,trim)
    f.box(stone,x*.746,2.15,.156,.172,2.33,.302,ivory)
    for(let k=0;k<5;k++)f.box(stone,x,1.297+k*.442,.261,.626,.403,.22,ivory)
    f.box(stone,s*2.25,.72,2.11,.42,1.11,2.6,edge)
    const lower=f.pt(s*2.25,.91,3.54),upper=f.pt(s*2.25,1.92,.84)
    stone.beam(lower,upper,.32,trim)
    steel.beam(f.pt(s*1.91,.78,3.55),f.pt(s*1.91,1.83,.79),.071,dark,7)
    for(let i=0;i<7;i++)f.box(steel,s*1.91,.39+i*.17,3.51-i*.433,.047,.79,.047,dark)
    f.box(stone,s*3.31,.47,3.63,1.52,1.08,1.99,ashlar)
    f.box(stone,s*3.31,1.07,3.63,1.71,.18,2.19,trim)
  }
}

/** The pair of patinated cast tigers on plinths at the north stair. */
function statues(g:Work){
  const f=new Face(.41,-10.73)
  const cast=0x486c61,shadow=0x233b35,light=0x658f81
  const part=new SphereGeometry(1,11,7)
  for(const s of [-1,1]) {
    const q=(u:number,y:number,d:number):P=>f.pt(s*(3.31+u),1.17+y,3.63+d)
    const body=(x:number,y:number,z:number,w:number,h:number,d:number,color=cast,rx=0,ry=0)=>{
      const pos=new Vector3(...q(x,y,z))
      const turn=new Quaternion().setFromEuler(new Euler(rx,-s*ry,0))
      g.steel.emit(part,pos,turn,w,h,d,color)
    }
    f.box(g.steel,s*3.31,1.21,3.63,1.19,.116,1.86,shadow)
    body(0,.337,-.086,.337,.303,.668,cast,.101)
    body(-.042,.51,.272,.295,.407,.337,cast,-.32)
    body(.033,.328,-.444,.346,.316,.358,cast)
    body(-.083,.746,.327,.241,.302,.243,cast,-.39)
    body(-.139,.932,.409,.213,.197,.222,light,0,.32)
    body(-.223,.894,.542,.157,.121,.152,cast,.204,.32)
    body(-.237,.916,.651,.065,.039,.043,shadow)
    body(-.196,.818,.525,.135,.061,.142,shadow)
    for(const sign of [-1,1]){
      const a=sign*.117
      body(a-.148,1.076,.351,.077,.091,.045,cast,.24)
      body(a-.148,.998,.558-sign*.059,.061,.027,.042,shadow)
      body(a-.154,1.035,.535-sign*.062,.087,.025,.055,light)
      body(sign*.193-.025,.355,.324,.146,.227,.168,cast,-.193)
      body(sign*.191-.041,.181,.536,.097,.089,.275,light)
      body(sign*.201-.056,.156,.759,.118,.078,.127,cast)
      body(sign*.224,.29,-.393,.155,.209,.312,cast,-.21)
      body(sign*.241,.196,-.19,.119,.098,.256,light)
      for(let k=-1;k<=1;k++)body(sign*.201-.056+k*.059,.149,.842,.036,.056,.049,light)
    }
    let tip=q(.08,.31,-.64)
    for(let j=1;j<=16;j++) {
      const a=j*Math.PI*.078
      const t=q(.1+.415*Math.sin(a),.18+.143*Math.exp(-a*1.2),-.447-.337*Math.cos(a))
      g.steel.beam(tip,t,.1-j*.0027,cast,7)
      tip=t
    }
  }
  part.dispose()
}

function rear(g:Work){
  const f=new Face(-.254,26.168,-1)
  f.pane(g.panes,0,0,2.32,3.79,5.57,0,false,.081)
  f.pane(g.panes,3,0,7.74,3.81,1.951,1.908,false,.112)
  for(const s of [-1,1]){
    f.box(g.stone,s*2.164,5.12,.063,.412,5.51,.47,ivory)
    f.pane(g.panes,0,s*2.853,2.48,.958,5.251,0,true,.078)
    f.box(g.stone,s*3.62,5.034,.146,.476,5.628,.48,ivory)
    f.beam(g.stone,0,13.4,s*7.533,11.055,.224,.415,lead)
    f.beam(g.stone,0,13.16,s*7.24,10.906,.219,.163,trim)
  }
  f.arch(g.stone,0,7.79,4.251,2.142,.172,.45,ivory,false,19)
  f.arch(g.stone,0,7.72,7.168,3.224,.078,.45,trim,false,24)
  f.box(g.stone,0,7.914,.145,7.51,.287,.436,ivory)
  f.box(g.stone,0,2.221,.148,7.852,.431,.563,trim)
  f.box(g.stone,0,1.831,.114,7.597,.263,.416,ashlar)
  f.box(g.stone,0,10.994,.198,15.56,.309,.61,lead)
}

/** A folded copper apron where the bell roof meets the finial. The roll
 * sits below the walking surface and shares its exact 24-sided outline. */
function apron(m:Model){
  const {copper,steel}=m.main
  const {height:y,radius:r,seat}=crown
  const ring:number[]=[]
  const point=(i:number,r:number,h=y):P=>[r*Math.cos(i*tau/24),h,r*Math.sin(i*tau/24)]
  const uv=(p:P):[number,number]=>[p[0]*.44,p[2]*.44]
  for(let i=0;i<24;i++){
    const a=point(i,r),b=point(i,seat),c=point(i+1,seat),d=point(i+1,r)
    ring.push(a[0],a[2])
    copper.quad(a,b,c,d,uv(a),uv(b),uv(c),uv(d),i%3?0xbfc9c4:0xb2bdbb)
    steel.beam(point(i,r,y-.038),point(i+1,r,y-.038),.068,0x658578,8)
    if(i%2)steel.beam(point(i,seat,y-.008),point(i,r,y-.008),.022,0x40594e)
  }
  steel.cylinder(0,y-.103,0,r,.154,0x485b54,24)
  steel.cylinder(0,y-.169,0,r-.058,.076,0x66867b,24)
  m.site.poly(ring,y-.18,y)
}

/** The central octagon is surveyed to the spring of the metal cupola.
 * Timber clock cases, ventilation louvers and metal bell crown are separate. */
function cupola(m:Model) {
  const {main:g}=m
  const {stone,steel}=g
  const cream=0xe2d4b8
  const apothem=2.664
  const span=2*Math.tan(Math.PI/8)*apothem
  for(let i=0;i<8;i++){
    const a=tau*i/8,c=Math.cos(a),s=Math.sin(a)
    const f=new Face(s*apothem,-c*apothem,c,s)
    f.box(stone,0,18.79,.025,span+.045,12.55,.121,cream)
    f.box(stone,0,21.57,.097,span-.19,5.08,.122,0xc6bba6)
    for(const h of [13.07,13.45,18.15,18.61,19.18,24.46,24.91]){
      f.box(stone,0,h,.125,span+.26,.201,.36,ivory)
      f.box(steel,0,h+.099,.151,span+.31,.079,.42,0x4e5b54)
    }
    f.pane(g.panes,5,0,19.43,1.35,4.68,.71,false,.187)
    f.arch(stone,0,23.4,1.49,.748,.24,.111,ivory,false,12)
    for(const sign of [-1,1]){
      const x=sign*(span*.5-.168)
      f.box(stone,x,21.69,.232,.173,4.94,.205,ivory)
      f.box(stone,x,15.85,.123,.178,4.37,.222,ivory)
      for(const h of [19.51,24.14])f.box(stone,x,h,.24,.241,.19,.281,trim)
    }
    if(!(i%2))clock(g,f,15.91,1.015,.166)
    else {
      f.box(stone,0,15.85,.108,1.38,3.42,.075,0xb9ad99)
      f.box(stone,0,15.85,.16,1.13,3.14,.061,cream)
    }
  }
  ribs(g,0,0,[[24.96,3.16],[25.25,3.17],[25.93,3.01],[26.58,2.68],[27.07,2.08]],24)
  apron(m)
  ribs(g,0,0,[[crown.height,crown.seat],[27.47,.69],[27.73,.55],[28.08,.42],[28.42,.24]],24)
  steel.cylinder(0,28.34,0,.257,.42,0x78653c,12)
  weatherVane(g,0,0,28.55,1.17)
  for(const [r,lo,hi] of [[2.98,24.98,26.53],[2.27,26.53,27.07],
    [crown.seat,crown.height,27.73],[.51,27.73,28.08],[.29,28.08,28.55],[.05,28.55,30.51]]){
    const points=[]
    for(let i=0;i<12;i++)points.push(r*Math.cos(i*tau/12),r*Math.sin(i*tau/12))
    m.site.poly(points,lo,hi)
  }
}

function closeDetail(m:Model,g:Work){
  ranges(m,g,'georgian',true,center)
  statues(g)
  const {stone,steel}=g
  for(const s of [-1,1]){
    const side=new Face(s>0?31.81:-32,s>0?-1.37:0,0,s)
    side.pane(g.panes,4,0,.3,1.61,2.79,.43,false,.12)
    side.arch(stone,0,2.62,1.82,.62,.166,.192,ivory,false)
    for(const k of [-1,1])side.box(stone,k*.886,1.39,.123,.17,2.5,.29,trim)
    const eave=new Face(0,s>0?8.74:-9.58,-s,0)
    for(let j=-27;j<=27;j++){
      if(Math.abs(j)<8)continue
      eave.box(stone,j,10.16,.102,.19,.21,.282,ivory)
    }
    for(let j=0;j<8;j++){
      const x=7.6+j*2.48
      for(const k of [-1,1]){
        eave.box(steel,k*x,.44,.066,.76,.29,.154,edge)
      }
    }
  }
}

export function nassau() {
  const m=new Model('Nassau Hall',survey.nassau,1,0xd4caba).shell()
  const g=m.main
  ranges(m,g,'georgian',false,center)
  pediment(g)
  entry(g)
  // Match the stone plinth, reclining bronze and head independently.
  // The collision forms must exist before the close mesh streams in.
  for(const s of [-1,1]) {
    const x=.41+s*3.31
    m.site.prism(x-.855,x+.855,-15.455,-13.265,-.12,1.16)
    m.site.prism(x-.40,x+.40,-15.15,-13.55,1.16,1.82)
    m.site.prism(x-.13*s-.255,x-.13*s+.255,-15.08,-14.48,1.76,2.34)
  }
  rear(g)
  cupola(m)
  for(const sign of [-1,1]){
    const f=new Face(0,sign*6.93,-sign,0)
    for(const side of [-1,1]){
      for(const x of [10,14.1,18.2,22.3,26.4])dormer(g,f,x*side,10.97,1.44,1.19,3.53,ivory)
      for(const x of [8.73,25.8])chimney(g,x*side,sign*2.62,11.75,x>15?4.25:3.92,1.26,1.07,0x8b725b)
    }
  }
  return m.complete(work=>closeDetail(m,work))
}
