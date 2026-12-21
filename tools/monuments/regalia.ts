import { flameX,flameZ } from '../../src/world/landmarks/harbor/plan'
import { HALF, TAU, ZERO, black, bronze, deep, gauss, gold, highlight, mix, pale, patina, raw, shade, shadeGreen, smooth } from './chisel'
import type { Forge, Point } from './chisel'
const { sin,cos }=Math

function circlet(a:number,v:number,r=.024):Point{
  const envelope=.096*sin(Math.PI*v)
  return [(2.493+envelope+r)*sin(a),31.78+.72*cos(a)+.91*v,
    .17+(2.617+envelope+r)*cos(a)]
}
export function crown(b:Forge,near:boolean) {
  b.grid(near?56:24,near?12:4,(u,v)=>circlet(u*TAU,v,-.047),patina,true)
  // 25 arched apertures with copper jambs in a tilted gallery.
  for(let i=-12;i<=12;i++){
    const a=i*.151
    const width=.052
    b.grid(near?3:1,near?3:1,(u,v)=>{
      const t=u*2-1
      const edge=.84-.121*t*t
      return circlet(a+t*width,mix(.172,edge,v),.015)
    },(u,v)=>shade(black,1+v*.54))
    if(!near)continue
    const frame:Point[]=[circlet(a-width,.16,.033),circlet(a-width,.691,.033)]
    for(let j=0;j<=5;j++){
      const t=j*.4-1
      frame.push(circlet(a+t*width,.846-.119*t*t,.033))
    }
    frame.push(circlet(a+width,.69,.033),circlet(a+width,.16,.033))
    b.cable(frame,.034,pale,4,9)
    const div=a+.074
    b.rod(circlet(div,.129,.079),circlet(div,.868,.079),.047,patina,5,.035)
  }
  for(const v of [.014,.11,.91,1]) {
    const rim:Point[]=[]
    for(let i=0;i<38;i++)rim.push(circlet(TAU*i/38,v,.035))
    b.cable(rim,v===1||v<.05?.087:.047,v===1||v<.05?pale:shadeGreen,near?7:4,near?62:26,true)
  }
  // Flattened copper cap with raised radial seams.
  const cap=(a:number,v:number,offset=0):Point=>{
    const s=cos(v*HALF)
    return [sin(a)*(2.49+offset)*s,32.695+(.72*cos(a))*s+1.329*sin(v*HALF)+offset,
      .17+(2.62+offset)*cos(a)*s-.17*v]
  }
  b.grid(near?39:16,near?11:4,(u,v)=>cap(u*TAU,v),patina,true)
  if(near)for(let i=0;i<18;i++){
    const a=i*TAU/18
    b.cable(Array.from({length:9},(_,j)=>cap(a,j/8,.023)),.033,shadeGreen,4,8)
  }
  // Seven tapered rays. Each has a proud ridge on the front and a separate
  // back facet. Their axes fan around the head in three dimensions.
  for(let i=-3;i<=3;i++){
    const a=i*.509
    const s=sin(a),c=cos(a)
    const start:Point=[2.09*s,32.921+.727*c,.24+2.05*c]
    const end:Point=[5.31*s,32.52+4.46*c,.21+3.96*c]
    const point=(t:number,j:number):Point=>{
      const w=(1-t)**1.12
      const u=[-.42,0,.42,0,-.42][j]*w
      const v=[0,.211,0,-.093,0][j]*w
      return [mix(start[0],end[0],t)+u*c+v*s,mix(start[1],end[1],t)-u*s-v*.44,
        mix(start[2],end[2],t)-u*s*.36+v*c]
    }
    for(let j=0;j<4;j++) {
      b.grid(1,near?5:2,(u,v)=>point(v,j+u),j===0?pale:j===1?patina:shadeGreen)
    }
  }
}

function hand(b:Forge,near:boolean) {
  b.oval([-.51,37.56,-.48],[.85,1.54,1.13],patina,near?16:9,[0,.22,.07])
  b.oval([-.18,36.84,-.46],[1.03,1.02,.99],patina,near?16:9)
  // Curl around the handle with four unequal fingers. The index reaches
  // just over 2.4 m from the proximal knuckle to its tip.
  for(let i=0;i<4;i++){
    const y=38.733-i*.602
    const r=.327-i*.013
    const span=3.03-i*.131
    const a0=-1.47+i*.088
    const trace=(t:number,offset=0):Point=>{
      const a=a0+t*span
      const radius=.931+.052*cos(3*t*TAU)+offset
      return [sin(a)*radius,y-.085*sin(t*Math.PI)-i*.019*t,cos(a)*radius]
    }
    b.grid(near?12:6,near?15:6,(u,v)=>{
      const a=-u*TAU
      const thickness=r*(1+.11*cos(3*v*TAU))*(1-.34*smooth(.86,1,v))
      const p=trace(v,cos(a)*thickness)
      p[1]+=sin(a)*thickness
      return p
    },patina,true)
    b.oval(trace(1),[r*.73,r*.69,r*.83],patina,near?11:5,[0,a0+span,0])
    if(near){
      const angle=a0+span*.92
      b.oval(trace(.914,r*.94),[.197,.159,.036],pale,13,[0,angle,.061])
      for(const t of [.36,.675]){
        const a=a0+t*span
        const p=trace(t,r*.93)
        b.oval(p,[.026,.146,.037],shadeGreen,8,[0,a,.17])
      }
    }
  }
  const thumb:Point[]=[[.47,37.4,-.697],[.853,37.704,-.49],[.979,38.37,-.132],[.812,38.985,.316],[.371,39.184,.726]]
  b.cable(thumb,.378,patina,near?13:6,near?15:6)
  b.oval(thumb[4],[.391,.37,.364],patina,near?14:7)
  if(near)b.oval([.32,39.415,.896],[.227,.091,.215],pale,14,[.411,.11,.167])
}

export function arm(b:Forge,near:boolean) {
  // The elbow is rotated outward and the forearm supinates under the torch.
  const path=[
    [26.99,1.38,1.51,-4.72,.48],[28.32,1.55,1.53,-4.94,.83],
    [29.64,1.47,1.54,-5.12,1.03],[30.08,1.42,1.45,-5.3,1.17],
    [30.7,1.395,1.392,-5.56,1.46],[31.27,1.33,1.44,-5.76,1.71],
    [31.76,1.37,1.48,-5.94,1.97],[32.44,1.436,1.45,-6.04,2.24],
    [33.16,1.32,1.29,-6.09,2.38],[34.04,1.15,1.19,-6.17,2.57],
    [35.17,.976,1.09,-6.225,2.72],[36.02,.91,.98,-6.244,2.86],
    [36.54,.97,1.02,-6.26,3.03],[37.37,1.12,1.058,-6.36,3.22],
  ]
  b.grid(near?30:13,near?30:11,(u,v)=>{
    const a=TAU*u
    const f=v*(path.length-1)
    const i=Math.min(path.length-2,Math.floor(f)),t=f-i
    const at=(j:number)=>mix(path[i][j],path[i+1][j],t)
    const brachial=.089*gauss(v-.33,.28)*sin(3*a+v*1.16)
    const tendon=.078*gauss(v-.71,.24)*sin(4*a-v*2.3)
    const wrist=.068*gauss(v-.879,.024)
    return [at(3)-.947*smooth(27.9,36.2,at(0))+sin(a)*(at(1)+brachial+tendon+wrist),at(0),at(4)+cos(a)*(at(2)+brachial+tendon+wrist)]
  },patina,true)
  b.at([flameX,0,flameZ],ZERO,()=>{
    b.rod([0,34.47,0],[0,40.17,0],.456,shadeGreen,near?30:12,.739)
    b.rod([0,34.354,0],[0,34.613,0],.485,patina,near?28:11,.572)
    hand(b,near)
    const cup=[
      [39.21,.705,.705],[39.48,.762,.762],[39.59,.94,.94],[39.78,.909,.909],
      [39.98,.741,.741],[40.22,.78,.78],[40.42,1.013,1.013],[40.58,1.219,1.219],
      [40.86,1.28,1.28],[41.14,1.498,1.498],[41.38,1.752,1.752],[41.72,1.822,1.822],
      [41.81,1.897,1.897],[41.87,2.297,2.297],[42.01,2.466,2.466],[42.18,2.464,2.464],
    ] as [number,number,number][]
    b.loft(cup,patina,near?34:15)
    b.rod([0,42.09,0],[0,42.18,0],2.463,shadeGreen,near?43:17)
    for(const [y,r] of [[39.61,.926],[40.32,.937],[41.35,1.746],[41.79,1.914],[42.12,2.457],[43.178,2.379]]) {
      b.ring([0,y,0],r,.056,pale,near?38:16,[HALF,0,0],TAU,near?6:3)
    }
    for(let i=0;i<(near?24:10);i++){
      const a=i*TAU/(near?24:10)
      const point=(y:number,r:number):Point=>[r*sin(a),y,r*cos(a)]
      b.rod(point(42.14,2.37),point(43.186,2.37),.041,raw,near?6:3)
      if(!near)continue
      b.rod(point(40.34,1.02),point(41.64,1.964),.056,patina,6,.134)
      b.rod(point(41.58,1.874),point(41.87,2.3),.114,pale,6,.076)
      b.oval(point(41.15,1.552),[.108,.31,.149],shadeGreen,9,[.556,a,.04])
    }
    b.rod([0,42.17,0],[0,42.53,0],1.23,raw,near?38:16,1.492)
    b.rod([0,42.54,0],[0,42.68,0],1.56,shadeGreen,near?36:16)
  })
}

export function flame(b:Forge,near:boolean){
  b.at([flameX,42.61,flameZ],ZERO,()=>{
    for(let i=0;i<4;i++){
      const h=[3.44,2.68,2.197,1.84][i]
      const dx=[0,-.64,.729,.148][i],dz=[0,-.045,.197,-.74][i]
      b.grid(near?23:9,near?15:6,(u,v)=>{
        const a=TAU*u
        const tongue=sin(a*4+8.1*v+i)+.42*cos(9*a-11.35*v)
        const curl=.45*sin(5*v+i)*v
        const root=i===0?1.36:.798
        const r=root*Math.pow(1-v,.68)*(.81+.26*sin(v*5.4))*(1+.137*tongue)
        return [dx*(1-.22*v)+sin(a)*r+curl+.6*v*v,.027+v*h+.184*sin(3*a+7*v)*sin(v*Math.PI),
          dz*(1-.31*v)+cos(a)*r-.2*v+.15*sin(7*v)]
      },(u,v)=>shade(i===0?gold:i===1?highlight:gold,.83+.13*sin(TAU*u*4+8.1*v+i)),true)
    }
  })
}
