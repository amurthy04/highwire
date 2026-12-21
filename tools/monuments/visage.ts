import { TAU, clamp, deep, gauss, mix, pale, patina, raw, section, shade, shadeGreen, signpow, smooth } from './chisel'
import type { Forge, Point } from './chisel'
const {sin,cos,abs,exp,sqrt}=Math
const profile=[
  [28.12,.07,.09,1.887],[28.18,.494,.36,1.71],[28.35,.812,.68,1.49],
  [28.58,1.067,1.11,1.01],[28.85,1.249,1.38,.74],[29.1,1.304,1.488,.664],
  [29.47,1.388,1.652,.555],[29.88,1.455,1.767,.463],[30.19,1.542,1.805,.45],
  [30.61,1.556,1.817,.422],[30.99,1.622,1.896,.409],[31.48,1.665,1.85,.404],
  [32.12,1.716,1.774,.434],[32.74,1.52,1.54,.454],[33.16,1.075,1.125,.469],
  [33.32,.45,.511,.435],[33.37,.11,.09,.426],
]
const eyeX=.725,eyeY=30.546

function anatomy(x:number,y:number){
  const t=abs(x)
  const brow=30.815+.061*sin(2.41*(t-.417))+.047*t
  const browBone=.212*gauss(t-.695,.55)*gauss(y-brow,.214)
  const temple=-.062*gauss(t-1.31,.21)*gauss(y-30.93,.32)
  const eyeSocket=-.192*gauss(t-eyeX,.466)*gauss(y-eyeY,.24)
  const lowerLid=.048*gauss(t-eyeX,.464)*gauss(y-30.281,.12)
  const cheek=.132*gauss(t-1,.45)*gauss(y-30.037,.326)
  const cheekPlane=-.069*gauss(t-1.16,.36)*gauss(y-29.37,.39)
  const bridge=(.244+.274*smooth(30.77,29.66,y))*gauss(t,.213)*gauss(y-30.21,.86)
  const tip=.36*gauss(t,.216)*gauss(y-29.657,.197)
  const nostril=.293*gauss(t-.234,.123)*gauss(y-29.59,.136)
  const columella=.12*gauss(t,.058)*gauss(y-29.48,.096)
  const alarFold=-.038*gauss(t-.351,.052)*gauss(y-29.563,.158)
  const muzzle=.121*gauss(t,.671)*gauss(y-29.053,.32)
  const philtrum=(.044*gauss(t-.091,.041)-.022*gauss(t,.052))*gauss(y-29.301,.166)
  const commissure=-.035*gauss(t-.557,.098)*gauss(y-29.021,.153)
  const sulcus=-.088*gauss(t,.398)*gauss(y-28.731,.112)
  const chin=.081*gauss(t,.53)*gauss(y-28.43,.196)
  return browBone+temple+eyeSocket+lowerLid+cheek+cheekPlane+bridge+tip+nostril+columella+
    alarFold+muzzle+philtrum+commissure+sulcus+chin
}

function skin(x:number,y:number) {
  const [w,d,z]=section(profile,y)
  const c=sqrt(Math.max(0,1-Math.pow(abs(x/w),2/.9)))
  return z+d*Math.pow(c,.87)+anatomy(x,y)*smooth(.1,.42,c)
}

function eye(b:Forge,side:number,near:boolean){
  const cx=eyeX*side
  const n=near?22:8
  const edge=(u:number,v:number)=>{
    const t=2*u-1
    const x=cx+side*t*.384
    const arc=Math.pow(Math.max(0,1-t*t),.63)
    const y=eyeY+.008*t+.009*(1-t*t)+arc*mix(-.103,.108,v)
    return {x,y,arc,t}
  }
  // Recessed almond with an inset iris. The lower lid stays in shade.
  const iris=(u:number,v:number):Point=>{
    const {x,y,arc,t}=edge(u,v)
    const raise=.113*arc*(.69+.31*sin(v*Math.PI))
    return [x,y,skin(x,y)+.013+raise]
  }
  b.grid(n,near?11:3,(u,v)=>iris(side>0?u:1-u,v),(u,v)=>{
    const dark=gauss(u-.48,.135)*gauss(v-.58,.47)
    return shade(patina,.86-.164*dark-.12*v)
  })
  if(near){
    const x0=cx-side*.018,y0=eyeY+.027
    b.grid(19,4,(u,v)=>{
      const a=u*TAU
      const x=x0+cos(a)*.097*v,y=y0+sin(a)*.091*v
      const t=(x-cx)*side/.384
      const f=clamp((y-eyeY-.008*t-.009*(1-t*t))/.211+.5)
      return [x,y,skin(x,y)+.029+.113*Math.pow(1-t*t,.63)*(.69+.31*sin(f*Math.PI))]
    },(u,v)=>shade(v<.5?shadeGreen:patina,.98+.025*cos(TAU*u)),true)
  }
  for(const sign of [-1,1]){
    b.grid(n,near?6:2,(u,v)=>{
      const {x,y,arc,t}=edge(side*sign>0?u:1-u,sign>0?1:0)
      const span=sign>0?.154:.124
      const yy=y+sign*span*v*(.63+.37*arc)
      const roll=(sign>0?.124:.083)*arc
      const z=skin(x,yy)+roll*(cos(v*2.04)+.2*sin(v*4.5))+.022
      return [x,yy,z]
    },(u,v)=>shade(patina,v===0?.69:.91+.14*sin(Math.PI*v)))
    if(near&&sign===1){
      const lash:Point[]=[]
      for(let i=0;i<=15;i++) {
        const {x,y,arc}=edge(i/15,1)
        lash.push([x,y-.005,skin(x,y)+.023+.138*arc])
      }
      b.cable(lash,.013,raw,5,18)
    }
  }
  // Orbital arch and crisp brow break as on the hammered copper face.
  b.grid(n,near?7:2,(u,v)=>{
    const t=side>0?u:1-u
    const x=side*(.251+t*1.012)
    const y=30.789+.112*t+.038*sin(t*3.42)+.153*v
    return [x,y,skin(x,y)+.039*sin(Math.PI*v)*sin(Math.PI*t)]
  },(_,v)=>shade(patina,.79+.2*v))
}

function mouth(b:Forge,near:boolean){
  const line=(x:number)=>29.044+.018*gauss(x,.11)-.069*Math.pow(abs(x)*1.89,1.4)
  for(const side of [-1,1]) {
    b.grid(near?34:11,near?9:3,(u,v)=>{
      const x=side*(u-.5)*1.054
      const arc=Math.pow(Math.max(0,1-(x/.53)**2),.75)
      const h=side>0?.093+.069*gauss(abs(x)-.128,.117):.142
      const y=line(x)+side*(.014+h*v*arc)
      const height=side>0?.121*arc*(1-v*v):.128*arc*sin((v*.67+.33)*Math.PI)
      return [x,y,skin(x,y)+height+.005]
    },(u,v)=>shade(side>0?shadeGreen:patina,.76+.24*sin(v*Math.PI)))
  }
  const slit:Point[]=[]
  for(let i=0;i<18;i++){
    const x=(i/17-.5)*1.004,y=line(x)
    slit.push([x,y,skin(x,y)+.104*Math.pow(1-(x/.53)**2,.75)+.011])
  }
  b.cable(slit,.019,raw,near?6:3,near?22:6)
  for(const s of [-1,1]){
    const x=s*.17,y=29.536
    b.oval([x,y,skin(x,y)+.009],[.107,.059,.032],raw,near?11:6,[.17,s*.126,s*.166])
  }
}

const curls=[
  [1.22,30.96,.63,.48,1.12,.595],
  [1.48,30.47,.31,.462,.86,.72],
  [1.63,29.92,.08,.394,.72,.517],
  [1.56,29.41,-.18,.49,.663,.479],
  [1.51,29.67,-.72,.583,.721,.621],
  [1.26,29.71,-1.16,.531,.931,.645],
]
function hair(b:Forge,near:boolean){
  b.oval([0,32.196,.341],[2.16,1.035,2.039],shadeGreen,near?24:9)
  b.oval([0,30.74,-.3],[1.991,2.39,1.61],shadeGreen,near?16:8)
  b.oval([0,29.85,-1.174],[1.525,1.324,1.156],patina,near?17:8)
  if(near)for(let k=-3;k<=3;k++) {
    const v=k/3
    const h=30.003+.888*v
    const path:Point[]=[]
    for(let j=0;j<=13;j++) {
      const t=j/13
      path.push([1.41*sin((t-.5)*2.6),h-.201*sin(t*6.25)+.18*t,-1.1-(1.15-.385*v*v)*sin(t*Math.PI)])
    }
    b.cable(path,.163,shadeGreen,5,17)
  }
  for(const side of [-1,1]){
    for(const [x,y,z,w,h,d]of curls)b.oval([x*side,y,z],[w,h,d],shadeGreen,near?11:6,[0,0,.19*side])
    // Parted hair follows temple and ear to the nape. Carve each lock with
    // a raised ridge and deep separation where it lifts from its neighbor.
    for(let j=0;j<4;j++){
      b.grid(near?11:6,near?20:8,(u,v)=>{
        const a=TAU*u*side
        const s=v*2.47-.066+.092*j
        const radius=1.72+.131*sin(s*5.32+.747*j)+.102*j
        const w=(.21+.12*sin(v*Math.PI))*(1+.146*sin(a*4+v*5.31))
        const x=sin(s)*radius
        const z=.32+cos(s)*(radius+.15)
        const y=31.867+j*.202-.79*v-2.94*smooth(.28,.94,v)+.137*sin(16*v-j)
        const h=sin(a)*w
        return [side*(x+sin(s)*h),y+cos(a)*w,z+cos(s)*h]
      },(u,v)=>shade(patina,.85+.121*sin(u*4*TAU+v*5.31)),true)
    }
    for(let j=0;j<5;j++) {
      const x=side*(1.585+.09*sin(j))
      const y=30.62-j*.322
      const z=.73-j*.365
      const roll:Point[]=[]
      for(let i=0;i<=9;i++){
        const a=-1.21+i*.36
        roll.push([x+.365*side*cos(a),y+.451*sin(a),z+.414*cos(a)])
      }
      b.cable(roll,.093,patina,near?6:3,near?12:6)
    }
  }
}

export function visage(b:Forge,near:boolean) {
  // Face height, nose and eye scale follow the National Park Service dimensions.
  b.grid(near?103:32,near?75:24,(u,v)=>{
    const y=28.13+5.23*v
    const [w,d,z]=section(profile,y)
    // Dedicate more samples to the eyes, nose and mouth.
    const t=2*u-1,a=Math.PI*(.43*t+.57*t*t*t)
    const x=signpow(sin(a),.9)*w,c=cos(a)
    return [x,y,z+d*signpow(c,.87)+anatomy(x,y)*smooth(.1,.42,c)]
  },patina,true)
  for(const s of [-1,1])eye(b,s,near)
  mouth(b,near)
  hair(b,near)
}
