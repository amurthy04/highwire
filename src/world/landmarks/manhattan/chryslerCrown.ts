import {Site} from '../batch'
import {CHRYSLER_SHIFT,CHRYSLER} from './profiles'
import {Works,Face,iron,steel,silver,shadow,beacon,strut,tau,type P} from './works'

/**
 * Cross-vaults from DoITT 464793, end heights in the source datum. The
 * first is the white attic arch. Its rim and the seven smaller setbacks
 * share the ends of each curved ledge. The glazing pattern and the return
 * of the flutes were checked against Carol Highsmith's photograph,
 * Library of Congress, https://www.loc.gov/pictures/resource/highsm.04444/
 */
const levels=[
  // depth, arch half span, spring, top, fan lights
  [13.72, 6.06,235.5,242.2,0],
  [10.24,10.24,241.6,248.75,8],
  [ 9.43, 9.43,246.2,255.65,5],
  [ 8.17, 8.17,255.8,264.55,5],
  [ 6.52, 6.52,264.9,272.25,5],
  [ 4.1,  4.1,275.2,279.65,3],
  [ 2.8,  2.8,282.4,287.5,3],
  [ 1.56, 1.56,291.9,297.2,1]
].map(([depth,r,low,top,count])=>({depth,r,lo:low-CHRYSLER_SHIFT,hi:top-CHRYSLER_SHIFT,count}))
const attic=levels[0]
const faces=Array.from({length:4},(_,i)=>new Face(0,0,Math.cos(tau*i/4),Math.sin(tau*i/4)))

function arch(k:number,x:number){
  const {r,lo,hi}=levels[k]
  const q=Math.max(0,1-(x/r)**2)
  return lo+(hi-lo)*Math.sqrt(q)
}
function crown(g:Works,site:Site,f:Face,k:number){
  const {r,depth,lo}=levels[k],inside=levels[k+1]?.depth??.913
  const y0=(u:number)=>k?arch(k-1,u):lo
  const pt=(u:number,front:boolean)=>f.pt(u,arch(k,u),front?depth:Math.max(Math.abs(u),inside))
  const n=k<5?22:16
  for(let j=0;j<n;j++){
    const left=-r*Math.cos(Math.PI*j/n),right=-r*Math.cos(Math.PI*(j+1)/n)
    const a=pt(left,true),b=pt(right,true),c=pt(right,false),d=pt(left,false)
    const material=k?g.silver:g.stone
    const color=k?(j%2===0?0xabb3b9:0xc3c9cb):0xcdc8be
    const u=f.pt(left,y0(left),depth),v=f.pt(right,y0(right),depth)
    if(!k&&j===0)material.face(u,b,v,color)
    else if(!k&&j===n-1)material.face(u,a,b,color)
    else material.face(u,a,b,color,v)
    if(k&&j===0)g.silver.face(a,c,b,silver)
    else if(k&&j===n-1)g.silver.face(a,d,b,silver)
    else g.silver.face(a,d,c,0xb1b6bb,b)
  }
  // Clip the X-shaped terrace against the two adjacent elevations. A
  // roof sampled across the entire bounding box would leave invisible
  // platforms floating above the concave corners.
  const slices=k<5?6:4
  for(let j=0;j<slices;j++){
    const left=-r*Math.cos(Math.PI*j/slices),right=-r*Math.cos(Math.PI*(j+1)/slices)
    const v=[pt(left,true),pt(right,true)]
    if(!k||j<slices-1)v.push(pt(right,false))
    if(!k||j>0)v.push(pt(left,false))
    const h=v.map(p=>p[1])
    site.poly(v.flatMap(([x,,z])=>[x,z]),attic.lo-.08,Math.max(...h),h)
  }
}
type Pane={left:P,right:P,tip:P}
function sunburst(f:Face,k:number,j:number):Pane {
  const {r,depth,count}=levels[k]
  const span=k===1?attic.r:r*.98
  const theta=k===1?Math.PI*.486:k===7?.9:1.062
  const axis=(j+.5)*2/count-1
  const x=(s:number)=>span*Math.sin(s*theta)/Math.sin(theta)
  const u=x(axis-.805/count),v=x(axis+.805/count)
  const q=r*.948*Math.sin(axis*(k===1?1.46:1.374))
  const rise=k<5?.22:.12
  const b=depth+.088
  const left=f.pt(u,arch(k-1,u)+rise,b),right=f.pt(v,arch(k-1,v)+rise,b)
  const tip=f.pt(q,arch(k,q)-(k===7?1.72:k===1?.84:1.033),b)
  return {left,right,tip}
}
const between=(a:P,b:P,t:number):P=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
const project=(p:P,d:number,f:Face):P=>[p[0]+d*f.dz,p[1],p[2]-d*f.dx]
function aperture(g:Works,f:Face,k:number,part:'glass'|'trim'|'sash') {
  const {count}=levels[k]
  for(let j=0;j<count;j++){
    const {left,tip,right}=sunburst(f,k,j),cen=between(left,right,.5)
    const q=(a:P,d:number)=>project(a,d,f)
    if(part==='glass'){
      g.glass.face(left,tip,right,0x161b22)
      for(const p of [left,right]){
        // The V-shaped tubes follow the two raking sides, not the sill.
        // Two bright faces remain visible at distance without 12 triangles
        // per fluorescent strip.
        const a=q(p,.041),b=q(tip,.041)
        const ortho=between(cen,tip,.28)
        const c=between(a,q(ortho,.041),.109),d=between(b,q(ortho,.041),.058)
        g.lamps.face(a,b,d,0xfff3da,c)
      }
      continue
    }
    if(part==='trim'){
      for(const p of [left,right]){
        g.silver.beam(q(p,.057),q(tip,.057),k>5?.107:.183,0xe7e9e8)
        g.lamps.beam(q(p,.175),q(tip,.175),k>5?.072:.11,0xfff1d0)
      }
      continue
    }
    g.metal.beam(q(left,.084),q(right,.084),.109,iron)
    g.metal.beam(q(cen,.058),q(tip,.058),.082,steel)
    for(const t of [.238,.47,.69])g.metal.beam(q(between(left,tip,t),.052),q(between(right,tip,t),.052),.071,steel)
  }
}

function ribs(g:Works,f:Face,k:number,close:boolean){
  const {r,depth,count}=levels[k]
  const next=levels[k+1]?.depth??.913
  const n=k<5?22:16
  const pt=(i:number,d:number,y=0)=>{
    const u=-r*Math.cos(Math.PI*i/n)
    return f.pt(u,arch(k,u)+y,d===1?depth:Math.max(Math.abs(u),next))
  }
  if(!close) {
    for(let i=0;i<n;i++) {
      const a=pt(i,1,.063),b=pt(i+1,1,.063)
      const d=pt(i,1,-.132),c=pt(i+1,1,-.132)
      g.metal.face(project(a,.043,f),project(b,.043,f),project(c,.043,f),iron,project(d,.043,f))
    }
    if(!k)return
    const segments=count*5+4
    for(let j=1;j<segments;j++){
      const w=j*2/segments-1
      const u=(k===1?attic.r:r)*Math.sin(w*1.12)/Math.sin(1.12)
      const v=r*Math.sin(w*1.41)/Math.sin(1.41)
      const a=f.pt(u,arch(k-1,u),depth+.016)
      const b=f.pt(v,arch(k,v),depth+.016)
      // Raised, folded Nirosta ribs surrounding recessed triangular glass.
      const peakA=project(a,.056,f),peakB=project(b,.056,f)
      g.silver.face(f.pt(u-.045,a[1],depth+.011),peakA,peakB,0xe4eaed,f.pt(v-.073,b[1],depth+.011))
      g.metal.face(peakA,f.pt(u+.045,a[1],depth+.011),f.pt(v+.074,b[1],depth+.011),0x7d888f,peakB)
    }
    return
  }
  for(let j=0;j<n;j++){
    const left=pt(j,1,.031),right=pt(j+1,1,.031)
    const a=pt(j,0,.031),b=pt(j+1,0,.031)
    if(k===0){
      for(const t of [.25,.5,.75]){
        g.metal.beam(between(left,a,t),between(right,b,t),.068,steel)
      }
    }else if(j>0)g.silver.beam(left,a,.037,0xdee1de)
    g.silver.beam(left,right,.076,silver)
  }
}
function archFace(g:Works,f:Face){
  const bottom=CHRYSLER.parts[7].lo,h=attic.lo
  const front=attic.depth+.081
  f.panel(g.stone,0,bottom,12.11,h-bottom,front,0xcdc8be)
  for(const s of [-1,1]){
    strut(g.stone,f,1.673*s,bottom-1,h+1.12,front+.112,.25,.257,0xd9d5c9)
    strut(g.stone,f,5.826*s,bottom,h-.011,front+.018,.23,.127,0xbaaea1)
    f.panel(g.glass,1.74*s,h+3.606,1.306,1.342,front+.046,0x313537)
  }
  for(let j=0;j<7;j++){
    const y=bottom+j*3.173+.37
    for(const u of [-4.131,-.825,.825,4.131]){
      const w=Math.abs(u)>2?1.314:1.351
      f.panel(g.metal,u,y,w+.148,2.382,front+.029,shadow)
      f.panel(g.glass,u,y+.066,w,2.231,front+.043,0x425261)
      f.box(g.metal,u,y+1.121,front+.076,w,.084,.084,0x8b8780)
    }
  }
  // Twin-strip opening with a single semicircular head.
  const spring=h+.634
  f.panel(g.glass,0,h-.717,2.842,1.389,front+.058,0x364153)
  for(let i=0;i<16;i++){
    const p=(j:number,r:number,d:number)=>f.pt(Math.cos(j*Math.PI/16)*r,spring+Math.sin(j*Math.PI/16)*r,front+d)
    g.glass.face(p(i,1.47,.066),p(i+1,1.47,.066),f.pt(0,spring,front+.066),0x27364a)
    g.stone.face(p(i,1.47,.181),p(i,1.791,.226),p(i+1,1.791,.226),0xe0dace,p(i+1,1.47,.181))
  }
  strut(g.stone,f,0,h-.78,h+2.13,front+.131,.205,.184,0xd7d0bf)
}

function needle(g:Works,site:Site) {
  const top=327.2-CHRYSLER_SHIFT
  const shoulder=levels[7].hi
  for(const f of faces){
    const low=shoulder-1.81
    const point=(s:number,r:number,y:number)=>f.pt(s*r,y,r)
    g.silver.face(point(-1,.94,low),point(-1,.061,top),point(1,.061,top),0xa7afba,point(1,.94,low))
    g.metal.face(point(.867,.94,low),point(.867,.061,top),point(1,.061,top),steel,point(1,.94,low))
  }
  for(let j=0;j<6;j++) {
    const w=.9-(j+.5)*.133
    site.prism(-w,w,-w,w,shoulder-1.81+(top-shoulder+1.81)*j/6,shoulder-1.81+(top-shoulder+1.81)*(j+1)/6)
  }
  beacon(g,.165,top-.139)
}

/** The radio brackets under the terminal arch carry short paired whips. */
function aerials(g:Works,f:Face){
  for(const k of [5,6]){
    const {lo,depth}=levels[k]
    const d=depth+(k===5?2.24:1.33)
    g.metal.beam(f.pt(0,lo,depth),f.pt(0,lo,d),.073,iron)
    g.metal.beam(f.pt(0,lo-.48,depth),f.pt(0,lo,d-.2),.054,steel)
    for(const j of [-1,0,1])strut(g.metal,f,0,lo,lo+2.155-.52*Math.abs(j),d+j*.314,.044,.044,iron)
  }
}
export function groinVault(g:Works,site:Site){
  for(const f of faces){
    for(let i=0;i<levels.length;i++){
      crown(g,site,f,i)
      if(i)aperture(g,f,i,'glass')
    }
  }
  needle(g,site)
}
export function cladding(g:Works,close:boolean){
  for(const f of faces){
    if(!close){
      archFace(g,f)
      aerials(g,f)
    }
    for(let i=0;i<levels.length;i++){
      ribs(g,f,i,close)
      if(i)aperture(g,f,i,close?'sash':'trim')
    }
  }
}
