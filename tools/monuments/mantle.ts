import { TAU, clamp, gauss, mix, patina, pale, section, shade, shadeGreen, signpow, smooth } from './chisel'
import type { Forge, Point } from './chisel'

const { sin, cos }=Math

// The figure is posed in contrapposto, the free leg stepping over the chain.
// The hip and clavicle lines tilt in opposite directions.
const body=[
  [.15,4.62,3.54,-.18,-.91],[.55,5.18,3.94,-.35,-.96],[1.35,5.21,4.34,-.4,-.82],
  [2.82,5.07,4.47,-.3,-.61],[5.64,5.03,4.27,-.21,-.26],
  [8.7,4.85,4.07,-.17,-.14],[11.34,4.8,3.91,-.02,-.21],
  [14.91,4.95,3.82,.33,-.22],[16.82,4.59,3.61,.47,-.27],
  [18.79,3.95,2.93,.58,-.12],[20.5,3.82,2.78,.51,.07],
  [22.11,4.05,2.85,.28,.03],[23.68,4.17,2.83,.11,-.07],
  [25.31,4.36,2.51,.03,-.19],[25.92,4.07,2.23,-.05,-.13],
  [26.53,2.66,1.84,-.04,-.02],[27.04,1.82,1.64,0,.12],
  [27.62,1.22,1.34,.01,.22],
]
const folds=[
  // Hem position, convergence at waist, width at hem, amplitude.
  [-2.75,-2.94,.17,.32],[-2.23,-2.08,.19,.34],[-1.85,-1.53,.15,.48],
  [-1.41,-1.12,.19,.43],[-1.12,-.91,.13,.41],[-.84,-.66,.145,.46],
  [-.61,-.52,.082,.32],[-.34,-.37,.118,.47],[-.135,-.42,.064,.32],
  [.035,-.14,.089,.51],[.19,-.079,.086,.26],[.63,.38,.17,.22],
  [.84,.61,.114,.44],[1.15,.72,.149,.48],[1.56,1.03,.161,.43],
  [1.94,1.48,.134,.27],[2.34,2.11,.18,.38],[2.76,2.49,.139,.43],
  [3.12,2.83,.16,.29],
]

function foldField(a:number,y:number) {
  const t=clamp(y/17.9)
  let value=0
  for(const [hem,waist,w,h] of folds) {
    const mid=mix(hem,waist,Math.pow(t,1.55))+.034*sin(5*hem+.41*y)*(1-t)
    const delta=Math.atan2(sin(a-mid),cos(a-mid))/(w*(1-.25*t))
    if(Math.abs(delta)>3.4)continue
    value+=h*(gauss(delta)-.79*gauss(delta-.91,.51)+.24*gauss(delta+1.16,.66))
  }
  const knot=sin(a*2+.2)
  return value*(1-.5*t)*smooth(17.85,12,y)+
    (.135*sin(14*a-.38*y+sin(y*.7))+ .061*sin(28*a+.14*y))*smooth(18,14,y)+
    (.079*sin(31*a+1.3*knot+.28*y)+.034*sin(52*a+1.46*knot))*smooth(17,22,y)
}

function skirt(a:number,y:number,extra=0):Point {
  const [rx,rz,dx,dz]=section(body,y)
  const s=sin(a),c=cos(a)
  const fold=foldField(a,y)
  const knee=.46*gauss(a+.44,.29)*gauss(y-9.1,3.35)
  const chest=gauss(y-22.96,1.19)*(.51*gauss(a+.38,.43)+.4*gauss(a-.43,.48))
  const waist=smooth(24,22.9,y)*smooth(15,18,y)
  const tuck=sin(3.72*y-.56*signpow(s,.75)*3.84+1.34*c)*waist*.115
  const ripple=fold+knee+chest+tuck+extra
  const x=dx+signpow(s,.89)*(rx+ripple)
  const z=dz+signpow(c,.88)*(rz+ripple)
  return [x,y,z]
}

function palla(b:Forge,near:boolean) {
  // The mantle crosses the waist, then gathers at the left shoulder. The
  // lower edge doubles back to form a thick rolled hem rather than a plane.
  const wrap=(u:number,v:number):Point=>{
    const east=smooth(.68,1,u)
    const west=smooth(.28,0,u)
    const a=mix(-1.94,1.58,u)+.23*(v-.5)*west-.051*sin(v*4)*east
    const low=11.16+5.68*u+1.48*cos(4.81*u+.29)+east*.92
    const high=17.58+7.82*u-1.01*sin(u*5.68)+east*1.02
    const band=.45*sin(TAU*u-.42)*v*(1-v)
    const y=mix(low,high,v)+band-.29*sin(4.4*u-1.31)*sin(v*5.1)
    const t=v*TAU*3.84-.54*cos(u*4.42)+.86*sin(7.15*u+v*3.95)+1.17*u
    const sculpt=.196*sin(t)+.097*sin(2*t+.86)+.045*cos(3*t-.21)
    const height=.316+.14*sin(u*9.1-v*.34)+.112*cos(5.62*u)+.176*east
    const hem=.238*gauss(v-.039,.033)+.174*gauss(v-.948,.042)
    const ridge=height+hem+sculpt+.13*sin(TAU*u*7.71+v*3.1)*(east+west)
    return skirt(a,y,Math.max(near?.122:.28,ridge-.11*gauss(u-.22,.14)*gauss(v-.51,.34)))
  }
  b.grid(near?68:23,near?36:14,wrap,(_,v)=>shade(patina,.83+.17*smooth(0,.095,v)))
  for(const v of [0,1]) {
    const rail:Array<Point>=[]
    for(let i=0;i<=24;i++)rail.push(wrap(i/24,v))
    b.cable(rail,v===1?.142:.122,v?pale:patina,near?7:4,near?47:18)
  }

  // Full train with continuous edge returning diagonally up over the chest.
  const train=(u:number,v:number):Point=>{
    const waist=gauss(v-.64,.21)
    const lift=smooth(.66,1,v)
    const a=mix(.95+.3*lift-.09*sin(v*6.1),4.63+.43*waist-.38*lift,u)
    const east=smooth(.37,0,u)
    const west=smooth(.66,1,u)
    const low=.31+.57*east+1.08*west+.17*sin(32*u+1.1)
    const high=26.71+.17*east+.29*west
    const y=mix(low,high,v)
    const phase=48.6*u+4.81*v+1.29*sin(u*8.53+v*5.46)
    const relief=.325*sin(phase)+.168*cos(phase*1.95-.43)+.075*sin(phase*2.98+.17)
    const depth=.39+.39*Math.abs(cos(a))+.26*lift*west
    const bulge=.85*east*gauss(v-.4,.27)+.79*west*gauss(v-.5,.23)
    const point=skirt(a,y,mix(depth+relief*(1-.44*lift)+bulge,.04,smooth(.91,1,v)))
    point[2]-=1.42*gauss(v,.17)*(.79+.21*sin(a*3.44))
    point[0]+=.53*gauss(v-.33,.19)*east
    return point
  }
  b.grid(near?78:25,near?33:12,train,(u,v)=>shade(patina,.91+.074*cos(19*u+v*5.6)))
  for(const u of [0,1]){
    const rail:Point[]=[]
    for(let i=0;i<=32;i++)rail.push(train(u,i/32))
    b.cable(rail,.137,patina,near?6:4,near?55:16)
  }
}

function shoulders(b:Forge,near:boolean) {
  // Bare neck and two sterno-mastoid ridges reaching the jaw.
  b.grid(near?36:13,near?16:6,(u,v)=>{
    const a=TAU*u
    const r=1.32+.59*(1-smooth(0,.61,v))+.12*v*v
    const tendon=.087*gauss(Math.abs(a>Math.PI?a-TAU:a)-.34-.72*v,.12)
    return [sin(a)*(r+tendon),25.98+3.92*v,.21+.3*v+cos(a)*(r+.15+tendon)]
  },patina,true)
  // Fabric neckline descends in an asymmetrical V, with a raised welt.
  const collar=(u:number,v:number):Point=>{
    const a=-TAU*u,s=sin(a),c=cos(a)
    const top=27.45+.134*s-.183*c
    const y=top-v*(1.16+.59*Math.abs(s)+2.327*Math.pow(Math.max(0,c),3.72))+.079*sin(4*a+v*1.86)*v
    const corrugation=.107*cos(v*19.81+.94*sin(5*a))+.07*sin(a*16.1+v)
    const overlap=.22+corrugation-.238*smooth(.74,.99,v)+.251*gauss(v-.06,.073)
    return skirt(a,y,overlap)
  }
  b.grid(near?49:18,near?16:6,collar,(u,v)=>shade(patina,.94+.06*cos(v*17.5+cos(u*7.2))),true)
  for(const v of [.061,.75]) {
    const rim:Point[]=[]
    for(let i=0;i<36;i++)rim.push(collar(i/36,v))
    b.cable(rim,.088,v>.5?patina:pale,near?5:3,near?49:21,true)
  }
  // Gather on the viewer's right, where the tablet presses into the drapery.
  b.grid(near?44:17,near?31:9,(u,v)=>{
    const a=TAU*u
    const x=5.65-2.34*Math.pow(v,4.36)-.86*gauss(v,.23)
    const z=.15+.49*Math.cos(v*4.36)
    const wave=sin(7.5*a-2.83*v+2.1*sin(4*a))+.53*sin(14.97*a-v)+.31*sin(20.11*a+v*3.41)
    const radial=1.31+.83*sin(v*2.72)+.17*wave
    const y=7.14+19.16*v+.71*gauss(v-.94,.073)-1.11*gauss(v,.11)
    return [x+sin(a)*radial,y-1.23*sin(a+.87)*gauss(v,.17),z+cos(a)*(radial+.51)]
  },patina,true)
  b.oval([3.58,25.07,0],[2.16,1.72,2.37],patina,near?20:8,[0,0,-.15])
  // Folded-back sleeve around the raised elbow, hanging open underneath.
  const sleeve=(u:number,v:number):Point=>{
    const a=u*TAU
    const pull=sin(a)
    const ripple=.158*sin(25*v+1.21*cos(3*a)+2.55*pull)+.17*cos(5*a+2.41*v)+.076*sin(10*a+4*v)
    const r=2.37-.93*v+.29*sin(Math.PI*v)+ripple
    return [-3.71-1.38*v+pull*r,20.82+8.77*v-1.44*pull-.49*sin(3*a-.9),
      -.14+1.03*v+cos(a)*(r+.05)]
  }
  b.grid(near?42:17,near?24:9,sleeve,(u,v)=>shade(patina,.94+.06*cos(v*25+1.8*sin(TAU*u))),true)
  b.grid(near?42:17,near?6:3,(u,v)=>{
    const p=sleeve(1-u,0)
    return [mix(p[0],-3.16,v),mix(p[1],23.04,v)-.178*sin(Math.PI*v),mix(p[2],-.04,v)]
  },(u,v)=>shade(patina,.9-.48*v),true)
  b.oval([-4.13,25.65,-.13],[2.18,2.81,2.55],shadeGreen,near?18:8)
  b.oval([-5.11,29.56,.92],[1.59,1.92,1.49],patina,near?18:8)
}

export function mantle(b:Forge,near:boolean) {
  b.grid(near?112:39,near?50:20,(u,v)=>{
    const a=u*TAU-Math.PI
    const left=smooth(.07,.36,a)*smooth(.88,.48,a)
    const lift=gauss(v,.1)*(.91*left+.42+.28*cos(a*9.3)+.11*cos(19.57*a))
    return skirt(a,.4+v*27.14+lift)
  },(u,v)=>shade(patina,.91+.079*sin(v*4.73)+.045*sin(TAU*u*7)),true)
  palla(b,near)
  shoulders(b,near)
}
