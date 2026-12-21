/**
 * Chrysler Building. White and black brick shaft, hubcap frieze and
 * Nirosta radiator caps based on NYC LPC LP-0992, pp. 3–4.
 * https://s-media.nyc.gov/agencies/lpc/lp/0992.pdf
 */
import type {Details,Site} from '../batch'
import {CHRYSLER,locate} from './profiles'
import {cladding,groinVault} from './chryslerCrown'
import {lobby,rivet,shaft} from './deco'
import {
  Works,Face,assemble,edges,iron,parapets,shadow,silver,steel,
  strut,tau,wallVolume,type P
} from './works'

const waist=CHRYSLER.parts[4],shoulder=CHRYSLER.parts[6]
const granite=0xd3cec4
const rim=0x9ba1a4
const charcoal=0x373840

/** Offset superellipse sections create the folded brow and downturned
 * beak in one skin. Sections are [reach, half-breadth, sill, crown]. */
type Station=[number,number,number,number]
function shell(g:Details,f:Face,y:number,rows:Station[],tone:number){
  const signed=(x:number)=>Math.sign(x)*Math.abs(x)**.689
  const pt=([d,w,l,h]:Station,j:number)=>f.pt(w*signed(Math.sin(j*tau/12)),y+(h+l)*.5+(h-l)*.5*signed(Math.cos(j*tau/12)),d)
  for(let k=1;k<rows.length;k++)for(let i=0;i<12;i++){
    const a=rows[k-1],b=rows[k]
    g.face(pt(a,i),pt(a,i+1),pt(b,i+1),i>=5&&i<=7?0x777b7b:tone,pt(b,i))
  }
  const end=rows[rows.length-1]
  for(let j=0;j<12;j++)g.face(pt(end,j),pt(end,j+1),f.pt(0,y+(end[2]+end[3])*.5,end[0]),tone)
}

function eagle(g:Works,f:Face,site?:Site){
  const y=shoulder.hi
  if(site){
    // The thrust of the support, head and rolled hood is also a perch.
    wallVolume(site,f,0,.61,1.39,2.623,y-1.35,y+.977)
    wallVolume(site,f,0,2.53,.88,1.33,y+.14,y+.822)
    shell(g.silver,f,y,[[-1.15,.976,-3.51,.717],[.19,.918,-1.24,.745],[1.312,.618,-.705,.76],
      [1.52,.771,-.767,1.05],[1.904,.674,-.63,1.06],[2.06,.596,-.21,.891],
      [2.63,.404,.083,.816],[3.13,.218,.213,.746],[3.38,.128,.192,.648]],0xc1c6c9)
    shell(g.silver,f,y,[[3.021,.253,.202,.781],[3.243,.22,.007,.72],[3.395,.185,-.048,.52],
      [3.45,.163,-.011,.206],[3.466,.138,.031,.109]],0xd5d6d5)
  }else{
    for(const s of [-1,1]){
      const pt=(u:number,h:number,d:number):P=>f.pt(s*u,y+h,d)
      g.silver.face(pt(.945,.426,-.33),pt(.704,.395,1.504),pt(.649,-.412,1.488),rim,pt(.948,-.532,-.295))
      g.metal.face(pt(.617,.702,2.08),pt(.412,.597,2.963),pt(.575,.401,2.207),0x151920)
      g.metal.beam(pt(.625,.739,2.076),pt(.395,.655,2.97),.094,silver)
      g.metal.beam(pt(.576,.41,2.141),pt(.398,.53,2.925),.061,silver)
      for(const u of [1.562,1.804]){
        g.metal.beam(pt(.739,.796,u),pt(.746,-.544,u),.059,0x6e7274)
        g.silver.beam(pt(.741,.791,u-.064),pt(.772,-.544,u-.064),.071,silver)
      }
      g.metal.beam(pt(.211,.167,3.061),pt(.221,.219,3.251),.051,iron)
      g.silver.beam(pt(.87,-.74,.162),pt(.756,-.63,1.31),.077,silver)
    }
    g.metal.beam(f.pt(0,y+.65,.69),f.pt(0,y+.997,.826),.537,0x606667,12)
    g.silver.beam(f.pt(0,y+.997,.826),f.pt(0,y+1.05,.851),.577,silver,12)
  }
}
function helmet(g:Works,f:Face,y:number){
  shell(g.silver,f,y,[[-1.17,1.36,-1.82,.027],[.2,1.215,-1.87,.06],[1.15,1.121,-.83,.057],
    [1.595,.76,-.45,.063],[1.84,.161,-.225,.047]],silver)
  const [x,,z]=f.pt(0,0,.386)
  g.metal.cylinder(x,y+.122,z,1.375,.183,iron,20)
  g.silver.cylinder(x,y+.271,z,1.305,.209,silver,20)
  shell(g.silver,f,y,[[.061,.675,.264,1.406],[.823,.626,.446,1.381],[1.275,.441,.854,1.197],
    [1.54,.14,.613,.927]],0xbfc2c2)
  for(const s of [-1,1]){
    const pt=(x:number,h:number,d:number)=>f.pt(s*x,y+h,d)
    for(let j=0;j<4;j++){
      const w=1.271+j*.335,h=.539+j*.218
      const root=pt(.52,h,.533),tip=pt(w,h+.139,-.723)
      g.silver.face(root,pt(.52,h+.225,.533),pt(w,h+.369,-.723),silver,tip)
      g.metal.beam(root,tip,.063,iron)
      g.silver.beam(pt(.52,h+.192,.533),pt(w,h+.34,-.723),.074,silver)
    }
    g.metal.beam(pt(.62,.962,.23),pt(.331,1.144,1.18),.12,rim)
  }
}

function forCorners(g:Works,site?:Site){
  for(const s of [-1,1])for(const t of [-1,1]){
    for(const [x,z] of [[8.92*s,16.188*t],[13.477*s,9.47*t]]){
      const h=Math.hypot(x,z)
      eagle(g,new Face(x,z,-z/h,x/h),site)
    }
    const f=new Face(13.47*s,18.97*t,-t*Math.SQRT1_2,s*Math.SQRT1_2)
    if(site)wallVolume(site,f,0,.26,2.372,3.413,waist.hi-1.45,waist.hi+.371)
    else helmet(g,f,waist.hi)
  }
}
function shaftPanels(g:Works,near:boolean){
  const t=CHRYSLER.parts[5]
  for(const {f,w} of edges(t.p)){
    const count=Math.round((t.hi-t.lo)/t.floor),step=(t.hi-t.lo)/count
    const cols=Math.round(w/t.bay),pitch=w/cols
    const central=3*pitch,side=w*.5-central
    if(!near){
      for(const s of [-1,1]){
        for(let i=0;i<count;i++){
          const h=t.lo+i*step
          const mid=s*(central+side/2)
          f.panel(g.metal,mid,h+.078*step,side-.141,step*.6,.032,charcoal)
          // Bring the actual atlas glazing back to the front of the
          // horizontal black masonry in the return bays.
          for(let j=0;j<(cols-6)/2;j++) {
            const u=s*(central+(j+.5)*pitch)
            f.panel(g.glass,u,h+.084*step,pitch*.685,step*.589,.083,0x4d6471)
          }
        }
        strut(g.stone,f,s*(central+.185),t.lo,t.hi,.153,.523,.363,granite)
        strut(g.stone,f,s*(pitch-.068),t.lo,t.hi,.174,.581,.391,0xc6bfb2)
      }
    }else{
      for(let i=0;i<count;i++){
        const h=t.lo+i*step
        for(const s of [-1,1])for(let j=0;j<(cols-6)/2;j++) {
          const u=s*(central+(j+.5)*pitch)
          f.panel(g.metal,u,h+.375*step,pitch*.688,.074,.137,shadow)
        }
      }
    }
  }
  for(const {f,w} of edges(shoulder.p)){
    if(w<10)continue
    for(const s of [-1,1]){
      const u=(w*.5-1.49)*s
      if(near){
        for(let j=0;j<4;j++)strut(g.metal,f,u+(j-1.5)*.374,shoulder.lo+6.17,shoulder.lo+7.066,.117,.085,.194,iron)
      }else{
        f.box(g.stone,u,shoulder.hi-1.148,.118,2.024,2.311,.283,granite)
        f.box(g.metal,u,shoulder.lo+5.97,.19,1.748,.22,.217,steel)
      }
    }
  }
}
function frieze(g:Works){
  for(const {f,w} of edges(waist.p)){
    const y=waist.hi-1.572,n=Math.floor(w/3.83),bay=w/n
    f.panel(g.stone,0,y-1.128,w,2.241,.379,0x9f9c90)
    for(let j=0;j<n;j++){
      const u=(j-(n-1)*.5)*bay
      const p=(r:number,i:number,d:number)=>f.pt(u+r*Math.cos(tau*i/20),y+r*Math.sin(tau*i/20),d)
      for(const [r,s,col] of [[.899,.694,0x686866],[.694,.502,0xb6b1a3],[.502,.19,0x757573]]){
        for(let k=0;k<20;k++)g.stone.face(p(r,k,.405),p(s,k,.405),p(s,k+1,.405),col,p(r,k+1,.405))
      }
      rivet(g.silver,f,u,y,.502,.231,0xdddedd)
      if(j<n-1){
        for(const off of [-.61,-.19,.155]){
          f.panel(g.metal,u+bay*.5,y+off,bay-1.58,.114,.399,0x7a7a76)
        }
      }
    }
  }
  for(const {f,w} of edges(CHRYSLER.parts[3].p)){
    if(w<5.2)continue
    const y=CHRYSLER.parts[3].hi,n=Math.max(2,Math.round(w/2.489)),pitch=w/n
    for(let j=0;j<n;j++){
      const u=(j-(n-1)*.5)*pitch
      for(const s of [-1,1]){
        const a=(x:number,h:number,d:number)=>f.pt(u+s*x,y+h,d)
        for(const v of [-.772,-.273]){
          g.stone.face(a(0,v,.103),a(0,v-.317,.103),a(pitch*.501,v-1.718,.103),0x77756f,a(pitch*.501,v-1.401,.103))
        }
      }
    }
  }
}

export function chrysler(){
  const site=locate(CHRYSLER),base=new Works()
  site.root.name='Chrysler Building'
  const trim=parapets(site,CHRYSLER.parts,7)
  groinVault(base,site)
  forCorners(base,site)
  return assemble(site,2,base,g=>{
    trim.mould(g)
    for(const t of CHRYSLER.parts.slice(0,7))shaft(g,t,false)
    cladding(g,false)
    forCorners(g)
    shaftPanels(g,false)
  },g=>{
    trim.finish(g)
    for(const t of CHRYSLER.parts.slice(0,7))shaft(g,t,true)
    shaftPanels(g,true)
    frieze(g)
  },[
    {name:'Vault seams',above:72,build:g=>cladding(g,true)},
    {name:'Street entrances',below:139,build:g=>{
      lobby(g,new Face(-30.95,0,0,-1),false)
      lobby(g,new Face(0,30.2,-1,0),false)
    }}
  ])
}
