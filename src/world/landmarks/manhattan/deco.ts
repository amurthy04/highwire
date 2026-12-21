import type {Details} from '../batch'
import {Face,Works,edges,iron,pale,silver,steel,stone,strut,tau} from './works'
import type {Tier} from './profiles'

/** The widths here follow the actual sash margins in the limestone and
 * faience cells of the city atlas. Reveals stop at the window jambs. */
export function shaft(g:Works,t:Tier,close:boolean){
  const white=t.style===2,colour=white?0xd4d0c8:stone
  for(const {f,w} of edges(t.p)){
    const bays=Math.max(1,Math.round(w/t.bay)),pitch=w/bays
    const lo=t.lo,top=t.hi
    if(w<2.1)continue
    const main=white&&lo>98&&top>190
    for(let i=0;i<=bays;i++){
      const u=(i-bays*.5)*pitch
      const end=i===0||i===bays
      const primary=white?Math.abs(u)<8&&i%2===0:i%2===0||end
      if(close){
        if(end)continue
        for(const s of [-1,1]){
          const j=u+s*pitch*(white?.248:.185)
          f.panel(g.metal,j,lo,.063,top-lo,.094,white?0x9b9fa0:0x887c6b)
          if(primary)f.panel(g.stone,u+s*pitch*.122,lo,.097,top-lo-.12,.331,pale)
        }
        continue
      }
      if(main&&Math.abs(u)>8.5)continue
      const depth=primary?.308:.139
      const width=pitch*(end?.125:primary?.344:.17)
      const x=u+(i===0?.55:i===bays?-.55:0)*width
      const flank=width*.5,bevel=Math.min(.065,width*.14)
      const section=[[-flank,-.011],[-flank,depth-bevel],[-flank+bevel,depth],
        [flank-bevel,depth],[flank,depth-bevel],[flank,-.011]]
      for(let k=1;k<section.length;k++){
        const [a,h0]=section[k-1],[b,h1]=section[k]
        const tone=k===3?colour:k===2||k===4?pale:0x9f968a
        g.stone.face(f.pt(x+a,lo,h0),f.pt(x+a,top-.09,h0),f.pt(x+b,top-.09,h1),tone,f.pt(x+b,lo,h1))
      }
    }
    if(!close)continue
    const count=Math.max(1,Math.round((top-lo)/t.floor)),step=(top-lo)/count
    // A true shelf and shadow below each bank of windows. The upper
    // edges catch raking light when the camera looks down the wall.
    for(let j=0;j<count;j++){
      const y=lo+step*(j+.031)
      const p=f.pt(w*.5,y,.126),q=f.pt(-w*.5,y,.126)
      g.stone.face(q,p,f.pt(w*.5,y+.032,-.005),pale,f.pt(-w*.5,y+.032,-.005))
      f.panel(g.stone,0,y-.066,w,.066,.126,0xa69e92)
    }
  }
}

export function rivet(g:Details,f:Face,u:number,y:number,d:number,r:number,colour:number){
  const tip=f.pt(u,y,d+r*.31)
  const point=(i:number)=>f.pt(u+r*Math.cos(tau*i/8),y+r*Math.sin(tau*i/8),d)
  for(let i=0;i<8;i++)g.face(point(i+1),point(i),tip,colour)
}

// Thin, individually cast brass letters on the entrance panels.
const glyphs:Record<string,number[][]>={
  A:[[0,0,.41,1,.82,0],[.16,.39,.66,.39]],
  E:[[.68,0,0,0,0,1,.68,1],[0,.5,.57,.5]],
  M:[[0,0,0,1,.46,.3,.92,1,.92,0]],
  P:[[0,0,0,1,.46,1,.64,.89,.69,.75,.63,.59,.46,.49,0,.49]],
  I:[[.12,0,.12,1]],R:[[0,0,0,1,.45,1,.62,.89,.65,.75,.61,.6,.45,.49,0,.49],[.31,.49,.72,0]],
  S:[[.65,.85,.56,.96,.36,1,.13,.94,.04,.8,.12,.63,.55,.43,.66,.28,.63,.13,.46,.021,.21,.015,.035,.164]],
  D:[[0,0,0,1,.323,1,.58,.914,.734,.646,.734,.354,.58,.086,.323,0,0,0]],
  O:[[.394,0,.135,.104,.026,.277,0,.5,.026,.73,.135,.904,.394,1,.657,.904,.761,.73,.797,.5,.761,.277,.657,.104,.394,0]],
  N:[[0,0,0,1,.72,0,.72,1]],W:[[0,1,.25,0,.501,.83,.757,0,1,1]],
  T:[[.36,0,.36,1],[0,1,.72,1]],
  C:[[.72,.84,.57,.965,.3,.99,.074,.807,.016,.51,.087,.196,.31,.017,.56,.04,.72,.174]],
  H:[[0,0,0,1],[.67,0,.67,1],[0,.49,.67,.49]],
  Y:[[0,1,.36,.51,.72,1],[.36,.51,.36,0]],
  L:[[0,1,0,0,.6,0]],' ':[]
}
export function letters(g:Details,f:Face,text:string,y:number,d:number,h:number,colour:number){
  const widths=Array.from(text,c=>Math.max(.23,...glyphs[c].flatMap(p=>p.filter((_,k)=>k%2===0)))+.252)
  let left=-widths.reduce((a,b)=>a+b)*.5+.126
  Array.from(text).forEach((c,k)=>{
    for(const path of glyphs[c]){
      for(let j=2;j<path.length;j+=2){
        f.beam(g,-(left+path[j-2])*h,y+path[j-1]*h,-(left+path[j])*h,y+path[j+1]*h,d,h*.078,colour)
      }
    }
    left+=widths[k]
  })
}

/** Cut stone portal and stainless glazing, modelled at street scale. */
export function lobby(g:Works,f:Face,esb:boolean){
  const w=esb?13.68:11.8,h=esb?19.15:13.96
  const half=w*.5
  const polished=esb?0xcdbfa6:0xbfc5c8
  for(const s of [-1,1]){
    const x=half*s
    strut(g.stone,f,x,.04,h+.54,.363,1.83,.83,esb?pale:0x72685f)
    strut(g.metal,f,x-s*.921,.04,h-.42,.413,.096,.754,iron)
    strut(g.silver,f,x-s*.861,.04,h-.44,.594,.063,.364,polished)
    for(let j=-2;j<=2;j++){
      strut(g.stone,f,x+j*.177,.91,h-1.1,.808,.117,.151,esb?0xbcb4a5:0x584f4a)
    }
    for(let j=0;j<4;j++)f.box(g.stone,x,h+.17*j,.42,2.03-j*.167,.189,.94-j*.064,pale)
  }
  f.panel(g.glass,0,-.24,w-1.108,h+.34,.342,0x274251)
  f.box(g.metal,0,.164,.438,w-1.735,.271,.36,0x5b5653)
  for(const s of [-1,1]){
    strut(g.metal,f,s*(half-1.077),4.191,h-1.34,.452,.25,.221,steel)
    strut(g.silver,f,s*(half-1.11),4.23,h-1.39,.549,.086,.126,silver)
  }
  f.box(g.metal,0,3.881,.606,w-1.752,.524,.635,iron)
  f.box(g.silver,0,4.114,.843,w-1.61,.147,.221,polished)
  f.box(g.metal,0,h-.603,.41,w-1.05,1.587,.744,esb?0x534c43:0x4b5152)
  const count=esb?7:9,pitch=(w-1.85)/count
  for(let j=1;j<count;j++){
    const u=(j-count/2)*pitch
    strut(g.silver,f,u,4.16,h-1.29,.473,.141,.24,polished)
    strut(g.metal,f,u,-.17,3.787,.488,.148,.237,steel)
    strut(g.silver,f,u+.161,1.011,1.77,.571,.04,.18,polished)
  }
  for(let j=1;j<=6;j++){
    const y=4.13+j*(h-5.55)/7
    f.box(g.metal,0,y,.411,w-1.55,j%2?.062:.202,.127,j%2?steel:iron)
  }
  for(let j=-4;j<=4;j++){
    const u=j*(w-2.3)/9,peak=h-2.23-Math.abs(j)*.605
    f.beam(g.silver,u-.56,peak-.66,u,peak,.485,.086,polished)
    f.beam(g.silver,u,peak,u+.56,peak-.66,.485,.086,polished)
    strut(g.silver,f,u,4.24,peak,.468,.044,.062,polished)
  }
  f.box(g.lamps,0,3.64,.826,w-2.06,.067,.124,0xffdc9e)
  letters(g.silver,f,esb?'EMPIRE STATE':'CHRYSLER',h-.928,.836,esb?.739:.683,silver)
}
