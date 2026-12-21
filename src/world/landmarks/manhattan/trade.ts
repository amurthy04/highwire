/**
 * One World Trade Center. Regularized 200-foot base, 150-foot rotated
 * parapet and broadcast mast. Ring radii, parapet depth and platform
 * spacing from DoITT 1114961, with surveyed elevations fitted separately
 * to the 1,368-foot rim and 1,776-foot tip. The structure and fasteners
 * between measured sections are interpretive.
 */
import type {Site} from '../batch'
import {TRADE,locate} from './profiles'
import {letters,rivet} from './deco'
import {
  Works,Face,assemble,beacon,disc,flange,iron,lathe,mast,polar,ringPoints,
  shadow,silver,steel,strut,tau,wallVolume,type P
} from './works'

const foot=TRADE.parts[0].hi,r=30.48
const cap={y:foot-.127,offset:.29,height:.516,depth:.755}
const jamb={at:10.68,low:-.36,top:16.17,offset:.401,width:.356,depth:.65}
const drum={pitch:1.414,offset:.79,radius:1.381,y:4.414,height:.254,sides:20}
// Leave enough pavement outside the fascia for the plaza arrival.
const canopy={rear:.141,front:4.7,width:22.173,bottom:6.5175,top:7.0315}
const lip=1368*.3048,deck=lip-10.2,peak=1776*.3048
const half=150*.3048*.5
const ringR=20.98,bore=15.73
const galleries=[deck+6.76,deck+13.54,deck+20.5]
const levels=Array.from({length:8},(_,i)=>{
  const a=tau*i/8,odd=i%2===1
  const f=new Face(0,0,-Math.sin(a),Math.cos(a))
  const span=(y:number)=>odd?half*(y-foot)/(lip-foot):r*(lip-y)/(lip-foot)
  const depth=(y:number)=>odd?span(y)+Math.SQRT2*r*(lip-y)/(lip-foot):
    r+(half*Math.SQRT2-r)*(y-foot)/(lip-foot)
  const point=(u:number,y:number,out=0)=>f.pt(u,y,depth(y)+out)
  return {f,odd,span,depth,point}
})

function outline(y:number,inset=0){
  const out:number[]=[]
  for(const {point,span,odd} of levels){
    if(odd)continue
    for(const s of [-1,1]){
      const [x,,z]=point(s*Math.max(.004,span(y)-inset*(Math.SQRT2-1)),y,-inset)
      out.push(x,z)
    }
  }
  return out
}

function hole(points:number[]){
  const reversed:number[]=[]
  for(let i=points.length-2;i>=0;i-=2)reversed.push(points[i],points[i+1])
  return reversed
}
function facade(g:Works,site:Site){
  for(const {odd,point,span,depth,f} of levels){
    if(!odd){
      g.curtain.face(point(-r,foot),point(0,lip),point(r,foot),0xbcd1dd)
      for(const s of [-1,1]){
        g.silver.beam(point(s*r,foot),point(0,lip),.32,0xc1ccce)
      }
      f.panel(g.metal,0,-2,r*2,foot+2,r+.024,0x405666)
      f.box(g.silver,0,cap.y,r+cap.offset,2*r+.93,cap.height,cap.depth,0xadbdc5)
    }else{
      g.curtain.face(point(0,foot),point(-half,lip),point(half,lip),0x99b4c1)
      f.box(g.metal,0,lip-.211,half-.417,2*half,.394,1.016,iron)
      f.box(g.silver,0,lip-.094,half-.43,2*half,.188,1.145,silver)
    }
    // The roof slab is lower than the top of the parapet. Leave the
    // entire middle open, including the three communication galleries.
    const x=span(deck)
    const a=point(-x,deck),b=point(x,deck)
    g.deck.face(a,[0,deck,0],b,0x696e73)
    if(odd)g.metal.face(point(-x,deck,-.86),point(-half+.841,lip,-.86),point(half-.841,lip,-.86),0x4c5359,point(x,deck,-.86))
    else g.metal.face(point(-x,deck,-.86),point(0,lip,-.86),point(x,deck,-.86),steel)
    if(odd){
      wallVolume(site,f,0,half-.42,half*2-.8,1.02,lip-.56,lip)
      f.box(g.metal,0,deck+.68,depth(deck)-.93,x*2-.24,1.339,.746,0x383e45)
    }
  }
  // Mid-section samples of the eight planar faces. Maximum horizontal
  // error of a sloped face on the gameplay mesh is under 17 cm.
  const slices=64
  for(let i=0;i<slices;i++){
    const y=foot+(deck-foot)*i/slices,h=foot+(deck-foot)*(i+1)/slices
    site.poly(outline((y+h)/2),y,h)
  }
  const inner=outline((deck+lip)*.5,1.05)
  const wall=site.poly([...outline((deck+lip)*.5),...hole(inner)],deck,lip-.32)
  Object.assign(wall,{holes:[8]})
}

// The measured square is the structural core. Keep contact on the outer
// face of the screen and its cap, even before close metalwork streams in.
function podiumContact(site:Site){
  const outside=r+cap.offset+cap.depth/2
  site.prism(-outside,outside,-outside,outside,TRADE.parts[0].lo,cap.y+cap.height/2)
  const ring=ringPoints(drum.radius,drum.sides)
  const {rear,front,width,bottom,top}=canopy
  for(const {f,odd} of levels){
    if(odd)continue
    const face=f.offset(0,r)
    wallVolume(site,face,0,jamb.offset,2*jamb.at+jamb.width,jamb.depth,jamb.low,jamb.top)
    wallVolume(site,face,0,(rear+front)/2,width,front-rear,bottom,top)
    // The doors sweep a circle under each drum. Preserve the gaps
    // between them, and the open headroom underneath the canopy.
    for(let j=-6;j<=6;j+=3){
      const [x,,z]=face.pt(j*drum.pitch,0,drum.offset)
      site.poly(ring.map((p,k)=>p+(k%2?z:x)),.097,drum.y+drum.height/2)
    }
  }
}

function podium(g:Works,near:boolean){
  for(const {f,odd} of levels){
    if(odd)continue
    const face=f.offset(0,r)
    if(!near){
      for(let j=0;j<70;j++){
        const u=r*((j+.5)/35-1)
        const start=Math.abs(u)<10.66?16.11:.4
        face.panel(g.glass,u,start,.813,foot-start-.4,.071,0x5a6876)
        strut(g.silver,face,u+.378,start,foot-.39,.162,.061,.211,0x8a979d)
      }
      for(let j=0;j<14;j++){
        const y=foot*j/14+.113
        face.box(g.silver,0,y,.204,r*2,.182,.364,steel)
      }
      continue
    }
    for(let j=0;j<70;j++){
      const u=r*((j+.5)/35-1)
      for(let k=Math.abs(u)<10.66?4:0;k<14;k++){
        const y=foot*k/14+.212,h=foot*(k+1)/14-.02
        const d=.411+.096*Math.sin(k*.577+j*.13)
        const a=face.pt(u-.371,y,.116),b=face.pt(u-.371,h,.116)
        const c=face.pt(u+.26,h,d),e=face.pt(u+.26,y,d)
        const cool=(k+j)%3===1?0x7c929c:0x889ba6
        g.glass.face(a,b,c,cool,e)
        g.silver.face(e,c,face.pt(u+.283,h,d+.019),0xc2d3da,face.pt(u+.283,y,d+.019))
      }
    }
    entrance(g,face)
  }
}

function entrance(g:Works,f:Face){
  f.panel(g.glass,0,-1,21.41,17.21,.398,0x426071)
  for(const s of [-1,1]){
    strut(g.silver,f,jamb.at*s,jamb.low,jamb.top,jamb.offset,jamb.width,jamb.depth,silver)
    strut(g.metal,f,10.382*s,.0,16.17,.414,.191,.31,iron)
  }
  for(let j=-7;j<=7;j++){
    const u=j*drum.pitch
    const turn=(j%2?-1:1)*tau/16
    strut(g.silver,f,u,.02,4.42,.508,.088,.224,0xbabcb9)
    strut(g.metal,f,u,4.81,16.11,.522,.041,.126,steel)
    for(let k=3;k<9;k++)rivet(g.silver,f,u,k*1.81,.587,.089,silver)
    if(j%3===0){
      const [x,,z]=f.pt(u,.37,drum.offset)
      g.silver.cylinder(x,2.332,z,.098,4.47,silver,12)
      g.metal.cylinder(x,drum.y,z,drum.radius,drum.height,iron,drum.sides)
      for(let k=0;k<4;k++){
        const wing=f.offset(u,drum.offset,turn+tau*k/4)
        wing.panel(g.glass,.677,.176,1.322,4.04,.01,0x364e5f)
        wing.box(g.metal,.663,.923,.041,1.304,.064,.044,silver)
      }
    }
  }
  for(const y of [4.531,7.316,16.09])f.box(g.silver,0,y,.491,21.256,.209,.23,silver)
  const {rear,front,width,bottom,top}=canopy
  // The joist ends and corner returns form the outer edge. Set the
  // broad fascia back a hand's breadth so a climber can curl over it.
  const mid=(rear+front)/2,span=front-rear,recess=.102
  f.box(g.metal,0,6.826,mid+.012-recess/2,21.88,.214,span-.133-recess,0x77797a)
  f.box(g.silver,0,top-.1405,front-.0685-recess,width,.281,.137,silver)
  for(const s of [-1,1]){
    f.box(g.silver,s*(width/2-.081),top-.1405,front-recess/2,.162,.281,recess,silver)
  }
  for(let j=-8;j<=8;j++) {
    const u=j*1.281
    f.box(g.metal,u,6.636,mid,.127,.193,span,steel)
    f.box(g.lamps,u,bottom+.0155,mid-.011,.072,.031,span-.607,0xffedd6)
    if(j%2===0)g.metal.beam(f.pt(u,9.03,.52),f.pt(u,7.011,front-.154),.035,steel)
  }
  letters(g.silver,f,'ONE WORLD TRADE CENTER',7.77,.61,.724,0xdde1e0)
}

function curtainRails(g:Works,close:boolean){
  for(const {point,span,odd,f,depth} of levels){
    if(!close){
      for(const y of [55.93,218.34,230.61,381.2,393.45,406.9]){
        const w=span(y)
        if(w>1)g.metal.beam(point(-w,y,.028),point(w,y,.028),.149,0x687b83)
      }
      if(odd){
        const h=deck
        for(let j=-14;j<=14;j++){
          const x=j*1.524
          g.metal.beam(point(x,h,-1.125),point(x,lip,-.84),.167,0x868d94)
        }
        for(const u of [-1,1])g.red.box(...point(u*(half-.83),lip+.14,-.47),.238,.271,.228,0xff2c1b)
      }
      continue
    }
    const count=odd?14:19
    for(let j=-count;j<=count;j++){
      const u=j*1.524,t=Math.abs(u)/(odd?half:r)
      const low=odd?foot+(lip-foot)*t:foot,high=odd?lip:lip-(lip-foot)*t
      g.metal.beam(point(u,low,.039),point(u,high,.039),.057,0x5f707a)
    }
    for(let j=1;j<89;j++){
      const y=foot+4.098*j,w=span(y)
      if(w>.35)g.metal.beam(point(-w+.079,y,.026),point(w-.079,y,.026),.053,0x5b6d79)
    }
    if(!odd)continue
    for(let j=-14;j<=14;j++){
      const u=j*1.524
      f.box(g.metal,u,lip-.095,half-.42,.039,.233,1.179,steel)
      f.box(g.metal,u,lip-.172,half-1.116,.14,.124,.18,iron)
      for(const y of [deck+2.93,deck+5.82,deck+8.48]) {
        f.box(g.metal,u,y,depth(y)-1.011,.252,.346,.229,0xb4b9b9)
      }
    }
    for(const y of [deck+2.93,deck+5.82,deck+8.48])
      f.box(g.metal,0,y,depth(y)-1.044,2*span(y)-1.931,.164,.14,steel)
  }
}

function communicationRings(g:Works,site:Site){
  for(const y of galleries){
    flange(g.metal,ringR,y,.724,0x53585b,48,bore)
    const ring=site.poly([...ringPoints(ringR,40),...hole(ringPoints(bore,40))],y-.724,y)
    Object.assign(ring,{holes:[40]})
  }
  for(let j=0;j<24;j++){
    const a=j*tau/24
    for(const radius of [bore+.237,ringR-.41]){
      g.metal.beam(polar(radius,deck,a),polar(radius,galleries[2],a),.304,0x5c6368)
    }
    if(j%6===0){
      const f=new Face(0,0,-Math.sin(a),Math.cos(a)),y=galleries[1]
      f.box(g.metal,0,y-.168,8.94,1.94,.336,14.27,steel)
      wallVolume(site,f,0,8.94,1.94,14.27,y-.336,y)
    }
  }
  for(let j=0;j<8;j++){
    const a=tau*(j+.5)/8
    const start=polar(19.43,galleries[2]-.198,a),end=polar(2.58,456.16,a)
    g.metal.beam(start,end,.131,iron)
  }
}

function catwalks(g:Works,close:boolean) {
  const n=24
  for(let j=0;j<n;j++){
    const a=tau*j/n,b=tau*(j+1)/n
    const f=new Face(0,0,-Math.sin(a),Math.cos(a))
    for(const [k,y] of galleries.entries()){
      const bottom=k===0?deck:galleries[k-1]
      const d=ringR-.409
      if(!close){
        g.metal.beam(polar(d,bottom,a),polar(d,y-.709,b),.184,0x727780)
        g.metal.beam(polar(d,bottom,b),polar(d,y-.709,a),.157,0x4e535b)
        g.metal.beam(polar(bore+.34,y-.27,a),polar(d,y-.27,a),.523,steel)
        if((j+k)%3===0){
          // Sector antennas alternate between decks, with their feeder
          // boxes recessed from the outside guard.
          for(const side of [-1,1]){
            f.box(g.metal,side*.666,bottom+2.53,d-.615,1.216,3.56,.686,0x474e56)
            f.box(g.metal,side*.666,bottom+2.56,d-.169,.774,3.144,.24,0xb3bab9)
          }
        }
        if(j%5===0)g.red.box(...polar(ringR-.211,y+.344,a),.169,.317,.169,0xfe2811)
      }else{
        for(const s of [bore+.171,ringR-.124]){
          for(const h of [.476,1.054])g.metal.beam(polar(s,y+h,a),polar(s,y+h,b),.058,steel)
          for(let k=0;k<3;k++){
            const t=a+(b-a)*k/3
            g.metal.beam(polar(s,y,t),polar(s,y+1.067,t),.068,steel)
          }
        }
        g.silver.beam(polar(ringR,y-.064,a),polar(ringR,y-.064,b),.12,0xb4b8b6)
        f.box(g.metal,0,y+.013,18.36,.043,.033,4.935,iron)
      }
    }
    if(j%6===0)for(const u of [-.9,.9]){
      for(const h of [.564,1.034])f.box(g.metal,u,galleries[1]+h,8.997,.065,.066,13.918,steel)
      for(let z=2.4;z<15.74;z+=1.85)strut(g.metal,f,u,galleries[1],galleries[1]+1.053,z,.072,.066,iron)
    }
    if(close&&j%3===0){
      const t=a+tau/16,p=(w:number)=>polar(19.43-16.85*w,galleries[2]+(456.16-galleries[2])*w,t)
      for(const w of [0,.894])g.metal.beam(p(w),p(w+.103),.297,0xa0a4a5,8)
    }
  }
}

// Communication platforms in survey order. The tower terminates in a
// tapered lantern, so model its last storey separately from the tube.
const platform=[
  [461.5,463.1,3.07,2.21],[473.9,475,2.74,1.417],[486.7,487.5,2.53,1.096],
  [499.2,500.2,2.35,.947],[511.5,512,2.04,.739],[523.4,524.1,1.54,.714],
  [532.8,533.4,1.205,.55]
].map(([low,high,radius,shaft])=>{
  const y=(h:number)=>lip+(h-420.8)*(peak-lip)/(547.7-420.8)
  return {low:y(low),high:y(high),radius,shaft}
})
function broadcast(g:Works,site:Site){
  for(const [i,{low,high,radius,shaft}] of platform.entries()){
    const bottom=i===0?deck:platform[i-1].high
    mast(g,bottom,low,shaft,0x7d858c,16)
    flange(g.metal,radius,high,high-low,0x72777b,12)
    disc(site,shaft,bottom,low)
    disc(site,radius,low,high,12)
  }
  const lo=platform[6].high
  lathe(g.silver,[[1.163,lo],[.466,peak-3.24],[.164,peak-.21],[0,peak]],silver,12)
  for(let i=0;i<5;i++){
    const h=(peak-lo)/5
    disc(site,1.15-.223*i,lo+i*h,lo+(i+1)*h,10)
  }
  beacon(g,.233,peak-.219)
}
function antennaFixtures(g:Works,close:boolean){
  for(const [i,{low,high,radius,shaft}] of platform.entries()){
    const bottom=i===0?deck:platform[i-1].high
    if(!close){
      flange(g.silver,radius+.044,high,.141,silver,16,radius-.19)
      flange(g.metal,radius+.029,low+.121,.121,shadow,16,radius-.184)
      for(let j=0;j<8;j++){
        const a=tau*j/8
        g.metal.beam(polar(shaft+.049,bottom,a),polar(shaft+.049,low,a),.137,0x4e575f)
        g.metal.beam(polar(shaft,low-1.304,a),polar(radius-.148,low,a),.155,0x8d9396)
        if(j%4===0)g.red.box(...polar(radius-.09,high+.122,a),.173,.244,.173,0xff2616)
      }
    }else{
      for(let j=0;j<12;j++){
        const a=tau*j/12,b=tau*(j+1)/12,r=radius-.07
        g.metal.beam(polar(r,high,a),polar(r,high+.872,a),.049,iron)
        g.silver.beam(polar(r,high+.86,a),polar(r,high+.86,b),.059,steel)
        if(j%2===0){
          const f=new Face(0,0,-Math.sin(a),Math.cos(a))
          f.box(g.metal,0,(low+high)/2,radius,.421,high-low+.28,.331,iron)
          f.box(g.metal,0,(low+high)/2,radius+.193,.253,high-low+.066,.072,0xadaca4)
        }
      }
      for(let y=bottom+.32;y<low;y+=3.086)flange(g.metal,shaft+.114,y,.118,iron,12,shaft-.167)
    }
  }
}

export function oneWorldTrade(){
  const site=locate(TRADE),base=new Works()
  site.root.name='One World Trade Center'
  facade(base,site)
  broadcast(base,site)
  communicationRings(base,site)
  podiumContact(site)
  return assemble(site,3,base,g=>{
    podium(g,false)
    curtainRails(g,false)
    catwalks(g,false)
    antennaFixtures(g,false)
  },g=>curtainRails(g,true),[
    {name:'Podium fins',below:201,build:g=>podium(g,true)},
    {name:'Tower access',above:236,build:g=>{
      catwalks(g,true)
      antennaFixtures(g,true)
    }}
  ])
}
