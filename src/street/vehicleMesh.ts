import {registerActor} from '../engine/flow'
import {VehicleHistory} from './vehicleHistory'
import * as THREE from 'three'
import type { Quality } from '../environment'
import { formPanels } from './coachwork'
import { motorcar } from './motorcar'
import { FIRST_FITTED,preloadMotors,separatePanes } from './motorLibrary'
import { carMaterial, TireContacts } from './motorFinish'
import {motorDepth,Steering} from './motorDynamics'
import { clamp, mix, random, TAU } from './math'
import { Sculpt, type V3 } from './sculpt'

export type VehicleKind = 0 | 1 | 2 | 3 | 4
export type TrafficVisual = {
  x:number,y:number,z:number,yaw:number,pitch:number,roll:number,
  wheel:number,brake:number,kind:VehicleKind,paint:number,flash:number,parked?:boolean,id?:number
}
// Compact sedan, city cab, crossover, panel van, local transit bus.
export const VEHICLES=[
  {width:1.84,length:4.78,height:1.48,wheel:.335,axle:1.41},
  {width:1.89,length:4.86,height:1.58,wheel:.344,axle:1.43},
  {width:1.96,length:4.80,height:1.79,wheel:.38,axle:1.42},
  {width:2.07,length:5.60,height:2.28,wheel:.387,axle:1.71},
  {width:2.49,length:11.5,height:3.11,wheel:.48,axle:3.56},
]
const PAINT=1,GLASS=2,METAL=3,HEAD=4,TAIL=5,TURN=7,MIRROR=13
const INK=0x10151a, DARK=0x242930, TYRE=0x1c2024,CHROME=0x959da2, BASE=0xffffff
const UP:V3=[0,1,0]
const COLORS=[0xf2ede4,0xebe9e7,0xbbbaba,0xb4b8bf,0x484e58,0x929498,0x62666a,0x373b40,
  0x28292f,0x15181b,0x142134,0x283e53,0x526977,0x183c4a,0x722329,0x9c3428,
  0xe3dfd8,0x292929,0x22262d,0x232528,0x956451,0x37483e,0x494745,0xbdb5a8]
export function paintColor(kind:VehicleKind,id:number) {
  return kind===1?0xfeb323:kind===4?0xf1efe9:kind===3 && random(id+74)>.2?0xe7e9e7:
    COLORS[Math.floor(random(id+79)*COLORS.length)]
}
function wheels(g:Sculpt,type:VehicleKind,lod:number) {
  const {width,wheel:r,axle}=VEHICLES[type]
  for(const z of [-axle,axle]) for(const s of [-1,1]) {
    const x=s*(width*.5-.018)
    const side:V3=[s,0,0]
    const n=lod===0?16:lod===1?10:7
    if (lod===2) {
      g.disc([x+s*.03,r,z],side,r,TYRE,0,n)
      continue
    }
    g.tube([x-s*.225,r,z],[x,r,z],r,r,TYRE,0,n,false)
    g.disc([x,r,z],side,r,TYRE,0,n)
    g.disc([x+s*.007,r,z],side,r*.693,CHROME,METAL,n)
    if (lod===0) {
      g.disc([x+s*.012,r,z],side,r*.605,0x282b2c,0,n)
      g.disc([x+s*.016,r,z],side,r*.46,0x717577,METAL,n)
      g.hingeY=r
      g.hingeZ=z
      const spokes=type===4?8:5
      const pt=(t:number,dist:number):V3=>[x+s*.022,r+Math.cos(t)*dist,z+Math.sin(t)*dist]
      for(let j=0;j<spokes;j++) {
        const a=j*TAU/spokes
        g.quad(pt(a-.39,r*.10),pt(a+.39,r*.10),pt(a+.25,r*.64),pt(a-.07,r*.64),0xabb5bb,METAL,side)
      }
      g.disc([x+s*.028,r,z],side,.064,0x868888,METAL,10)
      g.disc([x+s*.03,r,z],side,.037,0x424445,METAL,8)
      g.hingeY=g.hingeZ=0
    }
  }
}

interface Profile {
  w:number,l:number,h:number,van:boolean,bus:boolean,hatch:boolean,sedan:boolean,
  front:number,rear:number,hood:number,tail:number
}
function style(type:VehicleKind):Profile {
  const {width,length,height:h}=VEHICLES[type]
  const van=type===3,bus=type===4,hatch=type===2,sedan=type<2
  const front=bus?1.29:van?1.13:hatch?.969:.882
  const rear=bus?1.29:van?1.13:hatch?1.108:1.012
  const hood=bus?1.26:van?.987:hatch?.874:.754
  const tail=bus?1.29:van?1.13:hatch?1.068:.951
  return {w:width*.5,l:length*.5,h,van,bus,hatch,sedan,front,rear,hood,tail}
}

function body(g:Sculpt,type:VehicleKind,lod:number) {
  const {wheel,axle}=VEHICLES[type]
  const {w,l,bus,van,hatch,front,rear,hood,tail}=style(type)
  const bottom=bus?.172:hatch?.225:.185,arch=wheel+.052
  const broad=bus||van
  const detailed=lod===0
  function ring(z:number):V3[] {
    const aft=z>0
    const t=Math.abs(z)/l
    const broadEnd=broad?(aft?.939:.911):aft?.895:.836
    const wide=w*mix(1,broadEnd,Math.pow(t,broad?24:12))
    const belt=mix(front,rear,clamp((z/l+.47)*.91))
    const top=mix(belt,aft?tail:hood,Math.pow(t,aft?8:4))
    const a=Math.abs(Math.abs(z)-axle)
    const floor=bottom+(broad?.01:.048)*t**5
    const y=detailed&&a<arch ? wheel+Math.sqrt(Math.max(0,arch*arch-a*a)) : floor
    const room=Math.max(.012,top-y)
    if(lod===2)return [[-wide,y,z],[-wide,top,z],[wide,top,z],[wide,y,z]]
    const side=(s:number):V3[]=>{
      const x=s*wide
      const crease=!bus&&z<0?Math.max(0,Math.min(1,(t-.45)*5,(1-t)*6)):0
      return [
        [x*.916,y,z], [x*.981,y+room*.103,z],
        [x*.989,y+room*.337,z], [x,y+room*.726,z],
        [x*.985,y+room*.91,z], [x*.937,top,z],
        [x*(.682+.048*crease),top+.011+.036*crease,z],
      ]
    }
    return [...side(-1),...side(1).reverse()]
  }
  let cuts=[-l,-.93*l,-.78*l,-.56*l,.49*l,.78*l,.93*l,l]
  if(lod===2)cuts=[-l,0,l]
  if(detailed) {
    cuts=[-l,-.977*l,-.924*l,-.848*l,-.247*l,.08*l,.261*l,.852*l,.945*l,.982*l,l]
    for(const c of [-axle,axle]) {
      cuts.push(c-arch-.002,c+arch+.002)
      for(let i=0;i<=10;i++)cuts.push(c+Math.sin((i/10-.5)*Math.PI)*arch*.9999)
    }
    cuts.sort((a,b)=>a-b)
  }
  let prev=ring(-l)
  const n=prev.length
  for(const z of cuts.slice(1)) {
    const q=ring(z)
    for(let j=0;j<n-1;j++) {
      const midX=(prev[j][0]+prev[j+1][0])*.5
      const lower=lod!==2&&(j===0||j===n-2)
      const guide:V3=[midX,j===n/2-1?1:lower?-.48:.14,0]
      g.quad(prev[j],prev[j+1],q[j+1],q[j],lower?0x343638:BASE,lower?0:PAINT,guide)
    }
    prev=q
  }
  for(const s of [-1,1]) {
    const q=ring(s*l)
    const centre:V3=[0,(bottom+(s>0?tail:hood))*.5,s*l]
    for(let j=0;j<n;j++)g.tri(centre,q[j],q[(j+1)%n],BASE,PAINT,[0,0,s])
  }
  g.quad([-w*.87,bottom,-l],[w*.87,bottom,-l],[w*.87,bottom,l],[-w*.87,bottom,l],INK,0,[0,-1,0])
  if(lod===2)return
  for(const s of [-1,1]) {
    const x=w*s
    g.quad([x*.883,bottom,-l*.87],[x*.883,.75,-l*.87],[x*.883,.75,l*.87],[x*.883,bottom,l*.87],INK,0,[s,0,0])
    if(!detailed||bus)continue
    for(const c of [-axle,axle]) {
      let last:V3|undefined,inner:V3|undefined
      for(let j=0;j<=14;j++) {
        const a=j*Math.PI/14
        const border=(r:number,d:number):V3=>[x*d,wheel+r*Math.sin(a),c+r*Math.cos(a)]
        const o=border(arch+.012,.985),i=border(arch-.028,.989)
        if(last&&inner)g.quad(last,o,i,inner,hatch?0x24272a:0x383b3d,0,[s,0,0])
        last=o;inner=i
      }
    }
    const a=axle-arch-.024
    g.tube([x*.977,bottom+.083,-a],[x*.977,bottom+.083,a],.019,.016,hatch?0x46484a:CHROME,METAL,5,false)
  }
}

function glass(g:Sculpt,type:VehicleKind,lod:number) {
  const {w,l,h,bus,van,hatch,sedan,front,rear}=style(type)
  const low=w*(bus?.962:.938),high=w*(bus?.921:van?.833:hatch?.752:.717)
  const a0=-l*(bus?.993:van?.801:hatch?.49:.565)
  const a1=-l*(bus?.97:van?.554:hatch?.235:.172)
  const b0=l*(bus?.993:van?.982:hatch?.879:.723)
  const b1=l*(bus?.973:van?.964:hatch?.715:.312)
  const top=h-(bus?.135:van?.126:.166),cap=top+(bus?.064:.071)
  const glassColor=0x17222a
  const highGlass=lod===0
  const cabin=(s:number)=>{
    const a:V3=[low*s,front,a0],b:V3=[high*s,top,a1]
    const c:V3=[high*s,top,b1],d:V3=[low*s,rear,b0]
    return {a,b,c,d}
  }
  const A=cabin(-1),B=cabin(1)
  if(van)g.quad(A.d,B.d,B.c,A.c,BASE,PAINT,[0,.48,1])
  const lip=sedan?.063:hatch?.054:.02
  const qa:V3=[-high+lip,cap,a1+lip],qb:V3=[high-lip,cap,a1+lip]
  const qc:V3=[high-lip,cap,b1-lip],qd:V3=[-high+lip,cap,b1-lip]
  g.quad(qa,qb,qc,qd,BASE,PAINT,UP)
  g.quad(A.b,B.b,qb,qa,BASE,PAINT,[0,.72,-1])
  g.quad(A.c,B.c,qc,qd,BASE,PAINT,[0,.72,1])
  const wind=(aft:boolean,u:number,t:number,extra=0):V3=>{
    const z=mix(aft?b0:a0,aft?b1:a1,t)
    const crown=(1-u*u)*4*t*(1-t)*(bus?.012:van?.058:.046)
    return [u*mix(low,high,t),mix(aft?rear:front,top,t)+(extra+crown)*.45,z+(aft?1:-1)*(extra+crown)]
  }
  // The compound curve has a common edge with the roof and both pillars.
  // Glass and wipers sample the same surface to keep them in registration.
  for(const aft of [false,true]){
    if(aft&&van)continue
    const n=highGlass?6:lod===1?2:1,rows=highGlass?4:n
    for(let j=0;j<rows;j++)for(let i=0;i<n;i++){
      const u=i*2/n-1,v=(i+1)*2/n-1,p=j/rows,q=(j+1)/rows
      g.quad(wind(aft,u,p),wind(aft,v,p),wind(aft,v,q),wind(aft,u,q),glassColor,GLASS,[0,.4,aft?1:-1])
    }
  }
  if(highGlass) {
    for(const aft of [false,true]){
      if(aft&&van)continue
      const normal:V3=[0,.45,aft?1:-1]
      for(const edge of [false,true]){
        const t=edge?1:0,inner=edge?.941:.062
        for(let j=0;j<5;j++) {
          const a=-1+j*.4,b=a+.4
          g.quad(wind(aft,a,t,.007),wind(aft,b,t,.007),wind(aft,b,inner,.007),wind(aft,a,inner,.007),0x111617,0,normal)
        }
      }
    }
    if(!bus)for(const u of [-.74,.04]) {
      g.tube(wind(false,u+.09,.04,.024),wind(false,u+.37,.114,.024),.013,.008,DARK,0,4,false)
      const blade=(v:number)=>wind(false,u+v*.671,.119+v*.042,.017)
      for(let i=0;i<3;i++)g.tube(blade(i/3),blade((i+1)/3),.009,.008,INK,0,4,false)
    }
  }
  for(const s of [-1,1]){
    const {a,b,c,d}=s<0?A:B
    const east:V3=[s,0,0]
    const pane=(t:number,u:number,extra=.008):V3=>[s*(mix(low,high,t)+extra),
      mix(mix(front,rear,u),top,t),mix(mix(a0,b0,u),mix(a1,b1,u),t)]
    const strip=(u:number,v:number,a:number,b:number,rgb:number,tag:number,extra=.009)=>{
      g.quad(pane(0,u,extra),pane(0,v,extra),pane(1,b,extra),pane(1,a,extra),rgb,tag,east)
    }
    g.quad(a,b,c,d,van?BASE:0x14232c,van?PAINT:GLASS,east)
    g.quad(b,c,s<0?qd:qc,s<0?qa:qb,BASE,PAINT,[s,.63,0])
    if(lod===2)continue
    // The posts are part of the roof shell. Keep the same outer line on the
    // side glass and windscreen to avoid a hollow tube at either end.
    for(const aft of [false,true]) {
      const wide=bus?.063:aft?.126:.074
      const corner=aft?d:a,upper=aft?c:b
      const tip=wind(aft,s*(1-wide),1,.013)
      const foot=wind(aft,s*(1-wide),0,.013)
      const normal:V3=[0,.54,aft?1:-1]
      g.quad(corner,upper,tip,foot,BASE,PAINT,normal)
      const skirt=pillar(aft)
      g.quad(corner,upper,skirt[1],skirt[0],BASE,PAINT,east)
    }
    function pillar(aft:boolean) {
      return [pane(0,aft?(bus?.982:.921):.022,.012),pane(1,aft?(bus?.982:.909):.034,.012)]
    }
    g.quad(a,d,[d[0]*1.038,d[1]-.084,d[2]],[a[0]*1.038,a[1]-.079,a[2]],BASE,PAINT,east)
    if(bus) {
      for(let j=1;j<11;j++)strip(j/11-.006,j/11+.006,j/11-.006,j/11+.006,INK,0)
      g.box(s*w*.962,1.28,0,.145,.168,b0-a0,0x305c91)
      g.box(s*w*.937,2.689,0,.146,.364,b0-a0,0xe8eaf0)
      g.box(s*w*.989,.567,0,.04,.223,b0-a0,0x34689c)
      if(highGlass) {
        for(let k=0;k<5;k++)g.box(s*w*.996,.917+k*.061,4.27,.027,.021,1.087,DARK)
        g.tube([s*w*.812,1.286,-l*.992],[s*w*.862,2.54,-l*.992],.024,.021,INK,0,5,false)
      }
    } else if(van) {
      strip(.012,.309,.014,.253,INK,0,.022)
      strip(.028,.283,.035,.232,glassColor,GLASS,.031)
      const t=.72
      g.quad(pane(t,.304,.014),pane(t,.954,.014),pane(.825,.947,.014),pane(.825,.31,.014),0xe0e4df,PAINT,east)
      for(const t of [.084,.871])g.tube(pane(t,.321,.024),pane(t,.94,.024),.009,.009,0x697175,METAL,4,false)
      for(const u of [.307,.72,.95])g.tube(pane(.02,u,.027),pane(.978,u,.027),.009,.009,0x505559,0,4,false)
      if(highGlass){
        for(const y of [.435,.516])g.box(s*(w-.009),y,.07,.045,.083,2.42,0x292e32)
        g.box(s*(w+.003),.516,1.224,.034,.106,.12,0xf0972b,TURN)
        g.box(s*(w-.126),1.09,.818,.203,.065,2.104,0x5d6165,METAL)
        g.box(.442*s,1.621,l*.982,.792,.759,.051,0x3f464b,METAL)
        g.box(.442*s,1.619,l*.99,.727,.68,.04,BASE,PAINT)
        g.box(.055*s,1.576,l*.997,.083,1.056,.02,BASE,PAINT)
        g.box(.105*s,1.203,l*.999,.127,.048,.037,INK)
      }
    } else {
      strip(.455,.509,.44,.512,INK,0)
      strip(.914,.985,.881,.987,BASE,PAINT)
      strip(.862,.885,.847,.872,INK,0)
      strip(.010,.043,.012,.052,INK,0)
      if(hatch)g.tube([high*s,.035+cap,a1+.196],[high*s,.035+cap,b1-.134],.023,.025,CHROME,METAL,5,false)
    }
    if(!highGlass) continue
    const mirrorZ=bus?a0+.19:van?-1.72:-.951
    g.tube([s*(w-.081),front+.066,mirrorZ],[s*(w+.128),front+.148,mirrorZ],.031,.025,DARK,0,5,false)
    if(van) {
      g.box(s*(w+.112),front+.26,mirrorZ,.19,.31,.118,0x252b30)
      g.box(s*(w+.112),front+.26,mirrorZ+.061,.162,.268,.012,CHROME,MIRROR)
      g.box(s*(w+.112),front+.189,mirrorZ-.06,.168,.025,.01,0xe08116,TURN)
    }else{
      g.box(s*(w+.082),front+.144,mirrorZ,.202,.069,.119,INK)
      g.box(s*(w+.082),front+.186,mirrorZ,.193,.049,.109,BASE,PAINT)
      g.box(s*(w+.082),front+.161,mirrorZ+.061,.173,.067,.012,CHROME,MIRROR)
    }
    if(!bus) {
      for(const [z,y] of van?[[-.99,1.037],[.118,1.037]]:[[-.03,front-.057],[.908,rear-.092]]) {
        g.box(s*(w-.01),y,z,.053,.03,.179,CHROME,METAL)
      }
      for(const z of van?[-1.964,-.756,1.348]:[-1.073,.135,1.101]) {
        g.box(s*w,.576,z,.007,.468,.008,0x373d41)
      }
      for(let j=0;j<5;j++){
        g.tube(pane(0,j*.2,.024),pane(0,j*.2+.2,.024),.011,.011,CHROME,METAL,4,false)
      }
      if(type===1) {
        g.disc([s*(w+.013),.605,-.546],east,.173,0x202528,0,18)
        g.box(s*(w+.017),.671,-.546,.009,.042,.165,0xf8ac17)
        g.box(s*(w+.017),.599,-.546,.009,.159,.049,0xf8ac17)
      }
    }
  }
  if(type===1) {
    g.box(0,h-.074,.036,.671,.054,.244,INK)
    g.box(0,h+.016,.036,.603,.166,.188,INK)
    for(const s of [-1,1]) g.label([0,h+.018,.036+.108*s],[.568*s,0,0],[0,.141,0],8)
  } else if(bus) {
    g.box(0,h+.092,1.26,1.83,.274,l*.855,0xb8b9b8)
    g.box(0,h-.391,-l+.028,1.91,.319,.087,INK)
    g.label([0,h-.391,-l-.024],[-1.58,0,0],[0,.198,0],9)
    g.box(0,1.246,-l-.017,1.966,.134,.042,0x376995)
    g.box(0,1.36,-l-.016,1.78,.068,.037,INK)
    for(const s of [-1,1]) {
      g.box(.728*s,.355,-l-.015,.42,.13,.041,0x242c30)
      g.box(s*.919,h-.332,-l-.021,.128,.041,.021,0xfcb531,TURN)
      if(highGlass) {
        g.tube(wind(false,s*.12,.043,.044),wind(false,s*.58,.38,.043),.019,.016,INK,0,4,false)
        g.tube(wind(false,s*.58,.19,.043),wind(false,s*.58,.58,.043),.021,.018,INK,0,4,false)
      }
    }
  }
}

/** Commercial nose with a high, stepped grille and thermoplastic wraparound
 * bumper. Split the broad strips at the centre and shoulders so panel forming
 * bends the trim and paint together instead of burying it inside the shell. */
function vanFront(g:Sculpt,w:number,l:number,lod:number) {
  const point=(x:number,y:number,d:number):V3=>[w*x,y,-l-d]
  const normal:V3=[0,0,-1]
  const band=(a:number,b:number,y:number,h:number,d:number,color:number,tag=0)=>{
    for(let i=0;i<4;i++){
      const u=(i-2)*.5,v=u+.5
      g.quad(point(a*u,y,d),point(a*v,y,d),point(b*v,y+h,d),point(b*u,y+h,d),color,tag,normal)
    }
  }
  band(.898,.933,.215,.354,.021,0x353b43)
  band(.381,.496,.525,.38,.036,0x1b2129)
  band(.31,.338,.266,.137,.04,0x11151a)
  if(lod===0){
    band(.872,.9,.203,.052,.031,0x212930)
    band(.916,.933,.487,.064,.034,0x4a5259)
    band(.471,.48,.871,.018,.05,0x9fa8ac,METAL)
    for(let j=0;j<4;j++){
      const span=.389+j*.022
      band(span,span,.586+j*.071,.015,.055,j===2?0x89949c:0x47525a,METAL)
    }
    g.disc(point(0,.726,.062),normal,.073,CHROME,METAL,14)
    g.disc(point(0,.726,.067),normal,.056,0x132434,0,14)
    g.box(0,.418,-l-.069,.368,.186,.023,INK)
    g.label([0,.418,-l-.087],[-.326,0,0],[0,.157,0],4)
  }
  for(const s of [-1,1]) {
    const p=(u:number,y:number,d:number)=>point(s*u,y,d)
    const panel=(a:number,b:number,y:number,h:number,d:number,c:number,tag=0)=>{
      g.quad(p(a,y,d),p(b,y+.014,d),p(b,y+h+.052,d),p(a+.028,y+h,d),c,tag,normal)
    }
    panel(.482,.864,.686,.185,.023,0x212c35)
    panel(.506,.839,.713,.127,.033,0x687983,METAL)
    panel(.536,.805,.721,.014,.055,0xe5eff8,HEAD)
    panel(.461,.742,.298,.119,.047,0x141c22)
    if(lod!==0)continue
    panel(.793,.838,.718,.127,.063,0xfa911e,TURN)
    for(const x of [.587,.708]) {
      g.disc(p(x,.79,.057),normal,.055,0x252c32,0,10)
      g.disc(p(x,.79,.062),normal,.042,0xb7c7d8,METAL,10)
      g.disc(p(x,.79,.067),normal,.03,0x95aeca,HEAD,10)
    }
    g.disc(p(.618,.351,.072),normal,.041,0x7c888d,METAL,9)
    const outside:V3=[s,0,0]
    const side=(x:number,y:number,z:number):V3=>[s*w*x,y,-l+z]
    g.quad(p(.898,.215,.021),side(.964,.212,.046),side(.981,.567,.046),p(.933,.569,.021),0x353b43,0,outside)
    g.quad(side(.964,.212,.046),side(.995,.212,.18),side(1.013,.562,.18),side(.981,.567,.046),0x353b43,0,outside)
    g.quad(side(.995,.212,.18),side(.998,.211,.574),side(1.015,.563,.574),side(1.013,.562,.18),0x353b43,0,outside)
    g.quad(p(.864,.7,.023),p(.919,.707,.015),p(.919,.922,.015),p(.864,.923,.023),0x212c35,0,normal)
    g.quad(p(.919,.707,.015),side(.967,.72,.054),side(.975,.913,.054),p(.919,.922,.015),0x212c35,0,outside)
    g.quad(side(.967,.72,.054),side(1.005,.745,.249),side(1.005,.869,.249),side(.975,.913,.054),0x212c35,0,outside)
    g.quad(side(.978,.736,.084),side(1.008,.763,.219),side(1.008,.862,.219),side(.985,.891,.084),0xf79825,TURN,outside)
  }
}

function ends(g:Sculpt,type:VehicleKind,lod:number) {
  const {w,l,hood,tail,van,bus,hatch}=style(type)
  const headY=bus?.811:hood-.134
  const tailY=bus?.931:van?.931:tail-.162
  const rearZ=l+.014
  const nose=-l-.013
  if(van&&lod!==2)vanFront(g,w,l,lod)
  const back:V3=[0,0,1],forward:V3=[0,0,-1]
  for(const s of [-1,1]) {
    const front=(x:number,y:number,d=0):V3=>[s*w*x,headY+y,nose-d]
    const rear=(x:number,y:number,d=0):V3=>[s*w*x,tailY+y,rearZ+d]
    if(!van||lod===2){
      g.quad(front(.407,.041),front(.449,-.065),front(.807,-.021),front(.826,.092),0x121a21,0,forward)
      // At distance this face stands in for the individual projector bulbs.
      g.quad(front(.448,.018,.006),front(.479,-.047,.006),front(.772,-.008,.006),front(.802,.067,.006),0x455461,lod===0?METAL:HEAD,forward)
    }
    g.quad(rear(.418,.022),rear(.403,-.059),rear(.89,-.102),rear(.88,.079),0x7a0b13,0,back)
    g.quad(rear(.443,.01,.004),rear(.451,-.033,.004),rear(.849,-.047,.004),rear(.865,.049,.004),0xd3252d,TAIL,back)
    if(lod!==0)continue
    if(van) {
      const marker=(x:number,y:number,d:number)=>rear(x,y,d)
      g.quad(marker(.81,.016,.01),marker(.918,.019,.01),marker(.887,.857,.038),marker(.777,.857,.038),0x811b23,0,back)
      g.quad(marker(.82,.293,.027),marker(.90,.293,.027),marker(.88,.623,.045),marker(.8,.623,.045),0xe12e2c,TAIL,back)
      g.quad(marker(.827,.153,.026),marker(.908,.153,.026),marker(.899,.262,.033),marker(.819,.262,.033),0xee9a32,TURN,back)
      continue
    }
    g.quad(front(.788,-.007,.009),front(.819,.006,.009),front(.827,.089,.009),front(.793,.061,.009),0xf29937,TURN,forward)
    g.quad(rear(.621,.013,.009),rear(.842,.028,.009),rear(.856,.061,.009),rear(.623,.043,.009),0xf6892e,TURN,back)
    for(const tx of [.552,.69]) {
      g.disc(front(tx,.013,.012),forward,.043,0x1a2229,0,11)
      g.disc(front(tx,.013,.017),forward,.036,0x7c8b9c,METAL,10)
      g.disc(front(tx,.013,.02),forward,.024,0x7a8b98,HEAD,10)
    }
    g.quad(front(.404,-.027,.016),front(.449,-.074,.016),front(.821,-.02,.016),front(.819,-.006,.016),0xd8e7f3,HEAD,forward)
    g.quad(rear(.447,-.041,.014),rear(.449,-.066,.014),rear(.889,-.107,.014),rear(.88,-.071,.014),0xfd4b36,TAIL,back)
    g.quad([s*w*.49,.299,nose],[s*w*.73,.299,nose],[s*w*.717,.397,nose],[s*w*.52,.392,nose],DARK,0,forward)
    g.box(s*w*.622,.33,nose-.003,.153,.018,.018,CHROME,METAL)
    g.box(s*w*.688,.329,rearZ,.182,.031,.012,0x872029)
    // The lamps continue around the fenders to make the body read in profile.
    if(!bus&&!van)for(const end of [-1,1]) {
      const patch=(t:number,top:boolean):V3=>{
        const z=1.-.142*t
        const side=mix(1,end>0?.895:.836,z**12)
        const y=end>0?tailY+(top?.054-.035*t:-.081+.069*t):headY+(top?.086-.035*t:-.019+.045*t)
        return [s*w*(side+.009),y,l*end*z]
      }
      for(let j=0;j<4;j++) {
        const a=j*.25,b=a+.25
        g.quad(patch(a,true),patch(a,false),patch(b,false),patch(b,true),end>0?0x8a1b21:j===2?0xdf8b21:0x343d47,end>0?0:j===2?TURN:METAL,[s,0,0])
      }
    }
  }
  if(lod===2)return
  if(van){
    g.box(0,.378,rearZ,.364,.194,.028,INK)
    g.label([0,.378,rearZ+.018],[.322,0,0],[0,.156,0],4)
    g.box(0,.289,rearZ-.024,w*1.63,.156,.117,0x2a3339)
    if(lod===0)g.box(0,2.036,l*.981,.54,.037,.062,0xad1626,TAIL)
    return
  }
  const rad=w*(hatch?.436:.405)
  const grille=(x:number,y:number,deep=0):V3=>[x,headY+y,nose-deep]
  g.quad(grille(-rad,.047),grille(rad,.047),grille(rad*.81,-.12),grille(-rad*.81,-.12),INK,0,forward)
  g.quad([-rad*.92,.25,nose],[rad*.92,.25,nose],[rad*1.1,.394,nose],[-rad*1.1,.394,nose],0x1b2024,0,forward)
  for(const s of [-1,1]) {
    const y=s>0?.561:.421
    g.box(0,y,s*(l+.024),.347,.177,.016,INK)
    g.label([0,y,s*(l+.035)],[.322*s,0,0],[0,.156,0],4)
  }
  if(lod===0) {
    g.box(0,headY+.043,nose-.006,w*.817,.016,.015,CHROME,METAL)
    g.box(0,tailY+.003,rearZ+.006,w*.831,.023,.011,CHROME,METAL)
    for(let j=0;j<4;j++)g.box(0,headY+.017-.036*j,nose-.009,w*(.746-.031*j),.009,.008,0x55626b,METAL)
    g.disc([0,headY-.021,nose-.027],forward,.048,CHROME,METAL,12)
    g.disc([0,headY-.021,nose-.03],forward,.036,0x162d43,0,10)
    g.quad([-.031,headY-.023,nose-.032],[0,headY-.035,nose-.032],[.031,headY-.023,nose-.032],[0,headY-.012,nose-.032],CHROME,METAL,forward)
    g.disc([0,tailY-.074,rearZ+.022],back,.038,CHROME,METAL,12)
    for(let j=0;j<8;j++) {
      const a=w*(-.80+j*.20),b=a+w*.20
      g.quad([a,.208,rearZ],[b,.208,rearZ],[b,.277,rearZ],[a,.277,rearZ],0x282d31,0,back)
    }
    for(const s of [-1,1]) {
      if(hatch||type<2) {
        g.tube([s*w*.576,.224,l-.134],[s*w*.576,.224,rearZ+.011],.047,.049,CHROME,METAL,9,false)
        g.disc([s*w*.576,.224,rearZ+.015],back,.04,INK,0,9)
      }
    }
  }
}

function carGeometry(kind:VehicleKind,lod:number) {
  if(kind<3&&lod<2)return motorcar(kind,VEHICLES[kind],lod===0)
  const g=new Sculpt()
  body(g,kind,lod)
  glass(g,kind,lod)
  ends(g,kind,lod)
  wheels(g,kind,lod)
  const {width,length,height}=VEHICLES[kind]
  const mesh=g.geometry(true)
  // Only the van and bus use a separate projected commercial cabin. Distant
  // passenger silhouettes keep their own glass trim and dark interior.
  if(kind<3)return mesh
  const {bus,van,hatch,front,rear}=style(kind)
  const top=height-(bus?.135:van?.126:.166)
  const trim=mesh.getAttribute('trim'),p=mesh.getAttribute('position'),n=mesh.getAttribute('normal')
  // Store a cabin coordinate in the unused glass colour, before curving
  // the panels. No new per-instance attributes or translucent sort pass.
  for(let i=0;i<trim.count;i++)if(trim.getW(i)===GLASS){
    const side=Math.abs(n.getX(i))>.73
    const aft=n.getZ(i)>0
    const y=aft&&!side?rear:front
    const t=clamp((p.getY(i)-y)/(top-y))
    const w=mix(bus?.962:.938,bus?.921:van?.833:hatch?.752:.717,t)
    trim.setXYZ(i,side?p.getZ(i):2*p.getX(i)/(w*width),t,side?3:aft?2:1)
  }
  return formPanels(mesh,kind,lod,width/2,length/2,height)
}

interface Group {
  mesh:THREE.InstancedMesh
  velocity:THREE.InstancedBufferAttribute
  rack?:THREE.InstancedBufferAttribute
  motionIds:Float64Array
}

export class Vehicles {
  private detach:(()=>void)[]=[]
  private material:THREE.MeshLambertMaterial
  private laminated?:THREE.MeshLambertMaterial[]
  private depth?:THREE.MeshDepthMaterial
  private wheelAngles=new Steering()
  private unnumbered=new WeakMap<TrafficVisual,number>()
  private nextId=-4294967296
  private fitted=0
  private contact?:TireContacts
  private batches=new Map<number,Group>()
  private models=new Map<number,THREE.BufferGeometry>()
  private readonly abort=new AbortController()
  readonly ready:Promise<void>
  private matrix=new THREE.Matrix4()
  private rot=new THREE.Euler()
  private color=new THREE.Color()
  private close=0
  private mid=0
  constructor(private scene:THREE.Scene,private quality:Quality,panorama:THREE.Texture,decals:THREE.Texture) {
    this.material=carMaterial(panorama,decals,quality)
    if(quality!=='low'){
      this.laminated=[carMaterial(panorama,decals,quality,'coach'),carMaterial(panorama,decals,quality,'glass')]
      this.depth=motorDepth()
    }
    const load=(fitted:boolean)=>preloadMotors(this.abort.signal,fitted).then(models=>{
      if(!models)return
      for(const [id,geometry] of models){
        if(this.abort.signal.aborted||this.batches.has(id))geometry.dispose()
        else this.models.set(id,geometry)
      }
    }).catch(()=>{ /* An unpacked build generates the same parts on demand. */ })
    this.ready=Promise.all([load(false),this.laminated&&load(true)]).then(()=>undefined)
  }
  private acquire(kind:VehicleKind,lod:number,fitted:boolean) {
    const id=fitted?FIRST_FITTED+kind:kind*3+lod
    const current=this.batches.get(id)
    if (current) return current
    const geo=this.models.get(id)??(fitted?separatePanes(motorcar(kind,VEHICLES[kind],true,true)):carGeometry(kind,lod))
    this.models.delete(id)
    if(!geo.boundingSphere)geo.computeBoundingSphere()
    const count=fitted?4:320
    const velocity=new THREE.InstancedBufferAttribute(new Float32Array(4*count),4).setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('drive',velocity)
    const mesh=new THREE.InstancedMesh(geo,fitted?this.laminated!:this.material,count)
    // Slot order changes every frame as the camera overtakes traffic.
    // Keep IDs in double precision, including the signed pursuit actor ID.
    const motionIds=mesh.userData.motionIds=new Float64Array(count)
    let rack:THREE.InstancedBufferAttribute|undefined
    if(fitted){
      rack=new THREE.InstancedBufferAttribute(new Float32Array(2*count),2).setUsage(THREE.DynamicDrawUsage)
      geo.setAttribute('rack',rack)
      mesh.customDepthMaterial=this.depth!
    }
    const regular=kind<3&&lod===0&&!fitted&&this.quality!=='low'
    mesh.name=['Sedans','City cabs','Crossovers','Delivery vans','Buses'][kind]+' LOD '+lod+(regular?' road':'')
    mesh.setColorAt(0,this.color)
    mesh.count=0
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.castShadow=this.quality!=='low' && lod===0
    mesh.receiveShadow=lod<2
    mesh.frustumCulled=false
    this.scene.add(mesh)
    if(lod<2) {
      const detach=registerActor(this.scene,()=>new VehicleHistory(mesh,motionIds))
      if(detach)this.detach.push(detach)
    }
    const b={mesh,velocity,rack,motionIds}
    this.batches.set(id,b)
    return b
  }
  begin() {
    this.fitted=this.close=this.mid=0
    this.wheelAngles.begin()
    this.contact?.begin()
    for(const b of this.batches.values()) b.mesh.count=0
  }
  draw(car:TrafficVisual,dist:number,incident?:'rescue'|'pursuit') {
    const low=this.quality==='low',high=this.quality==='high'
    // Keep warning lamps and door geometry visible across the rescue range.
    // The van is submitted first and counts against the same close budget.
    const closeRange=incident?(low?46:high?82:65):(low?15:high?41:28)
    const lod=dist<closeRange && this.close<(low?2:high?11:5)?0:
      dist<(low?54:high?130:89) && this.mid<(low?16:high?64:37)?1:2
    if(lod===0) this.close++
    if(lod===1) this.mid++
    // Traffic submits in lens-distance order. Keep the fully fitted shell
    // to the three nearest vehicles on High, and a single car on Medium.
    const spec=VEHICLES[car.kind]
    let fitted=false,angle=0
    if(!low&&car.kind<3&&lod===0){
      angle=this.wheelAngles.angle(car,spec)
      fitted=this.wheelAngles.fit(car,dist,this.fitted<(high?3:1)?high?17:8.5:0)
      if(fitted)this.fitted++
    }
    const {mesh,velocity,rack,motionIds}=this.acquire(car.kind,lod,fitted)
    if(mesh.count>=mesh.instanceMatrix.count) return
    let id=car.id??this.unnumbered.get(car)
    if(id===undefined)this.unnumbered.set(car,id=this.nextId--)
    motionIds[mesh.count]=id
    this.matrix.makeRotationFromEuler(this.rot.set(car.pitch,car.yaw,car.roll,'YXZ'))
    this.matrix.setPosition(car.x,car.y,car.z)
    if(lod===0&&dist<28){
      this.contact??=new TireContacts(this.scene)
      const {width,axle}=VEHICLES[car.kind]
      this.contact.add(this.matrix,width,axle,dist,id)
    }
    mesh.setMatrixAt(mesh.count,this.matrix)
    mesh.setColorAt(mesh.count,this.color.setHex(car.paint))
    const plate=(car.kind===1?1:car.kind===3?0:random(car.paint+37)<.5?1:0) + (car.x < -4700 && car.z > -10900 ? 2:0)
    // Keep the hazard circuit and the occupied seat independent. A trapped
    // driver is still visible in a parked car until the rescue resolves.
    const flags=plate+(car.parked?4:0)+car.kind*8+(incident==='rescue'?64:0)
    velocity.setXYZW(mesh.count,car.wheel,car.brake,car.flash,flags)
    rack?.setXY(mesh.count,angle,.5*spec.width-.118)
    mesh.count++
  }
  end() {
    this.contact?.end()
    for(const {mesh,velocity,rack} of this.batches.values()) {
      const count=mesh.count
      mesh.visible=count>0
      if(!count) continue
      if(rack)rack.needsUpdate=true
      for(const buffer of [mesh.instanceMatrix,mesh.instanceColor!,velocity]) {
        buffer.clearUpdateRanges()
        buffer.addUpdateRange(0,count*buffer.itemSize)
        buffer.needsUpdate=true
      }
    }
  }
  dispose() {
    for(const remove of this.detach)remove()
    this.detach.length=0
    this.abort.abort()
    this.contact?.dispose()
    for(const model of this.models.values())model.dispose()
    this.models.clear()
    for(const {mesh} of this.batches.values()) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.dispose()
    }
    this.batches.clear()
    this.depth?.dispose()
    this.laminated?.forEach(m=>m.dispose())
    this.material.dispose()
  }
}
