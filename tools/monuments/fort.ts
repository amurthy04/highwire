import type { Point, Stage } from './stage'
import { museum, museumY, pedestal, ramparts, terrace } from '../../src/world/landmarks/harbor/plan'

const ivory=0xd2c7b2, limestone=0xb9b09e, warm=0xb3a68e, edge=0xe1d6c0, gray=0x918977
const rail=0x424338, brass=0x836e4b, dark=0x302e29, deep=0x23292a, black=0x151a19
const lamp=0xffe6b8
const TAU=Math.PI*2
const lips:[number,number,number,number][]=[
  [12.09,12.38,40.38,ivory],[15.42,15.69,26.07,ivory],[16.32,16.59,20.25,warm],
  [18.93,19.17,20.44,ivory],[19.2,19.59,20.87,edge],[19.7,19.82,19.28,gray],
  [22.72,22.98,19.37,ivory],[23.09,23.34,18.94,limestone],[24.05,24.22,18.58,edge],
  [25.64,25.89,18.15,ivory],[37.44,37.66,16.6,edge],[37.75,38.04,17.14,gray],
  [38.14,38.69,17.32,limestone],[38.81,39.13,17.64,edge],[39.27,39.51,17.71,ivory],
  [43.98,44.36,16.52,limestone],[44.61,44.95,17.44,ivory],[45.21,45.74,17.74,edge],
  [45.77,45.87,17.8,ivory],[46.22,46.34,12.91,gray],[46.69,46.945,13.01,ivory],
]
function base(s:Stage) {
  const deck=s.layer('stone'),wall=s.layer('ramparts'),metal=s.layer('alloy'),light=s.layer('light')
  wall.prism(ramparts,-5,terrace,0x989083,0xc6bca5)
  for(let i=0,j=ramparts.length-1;i<ramparts.length;j=i++) {
    const [ax,az]=ramparts[j],[bx,bz]=ramparts[i]
    const len=Math.hypot(bx-ax,bz-az)
    s.at((ax+bx)/2,terrace,(az+bz)/2,-Math.atan2(bz-az,bx-ax),()=>{
      deck.box(0,.26,.07,len+.38,.63,.86,0x978878)
      deck.box(0,.65,.07,len+.61,.18,1.02,0xc3b9a6)
      if(!s.near)return
      deck.box(0,-.35,.25,len+.52,.25,1.09,gray)
      deck.box(0,.72,.43,len+.32,.075,.146,edge)
      metal.box(0,1.16,.227,len+.22,.074,.073,rail)
      const n=Math.ceil(len/2.34)
      for(let k=0;k<n;k++)metal.box(len*(k/n-.5),.936,.227,.065,.474,.074,rail)
      for(const a of [-.33,.33]) {
        const x=a*len
        metal.box(x,.87,.67,.63,.48,.47,rail)
        light.box(x,.965,.93,.43,.236,.078,lamp)
      }
      const vents=Math.max(1,Math.floor(len/8))
      for(let j=0;j<vents;j++) {
        const x=((j+.5)/vents-.5)*len
        deck.box(x,-2.48,-.08,1.46,1.132,.29,gray)
        metal.box(x,-2.48,-.24,1.08,.78,.047,deep)
        for(let k=-2;k<=2;k++)metal.box(x+k*.17,-2.48,-.28,.042,.78,.043,rail)
      }
    })
  }
  // Two masonry walls meet in the rear gate. The upper terrace is a player landing.
  s.at(-1.52,0,-39.43,Math.PI,()=>{
    deck.box(0,2.83,0,8.16,10.68,1.02,limestone)
    deck.box(0,7.73,0,9.09,.53,1.36,ivory)
    metal.box(0,1.28,.585,4.28,5.61,.2,black)
    for(const sign of [-1,1]) {
      deck.box(sign*2.53,1.28,.693,.68,6.32,.61,ivory)
      metal.box(sign*.998,1.26,.715,1.94,5.27,.128,rail)
      light.box(sign*3.21,2.91,.831,.21,.527,.157,lamp)
    }
    deck.box(0,4.41,.608,5.81,.69,.79,ivory)
  })
  deck.box(0,(terrace+12.24)*.5,0,40.12,12.24-terrace,40.12,limestone)
  deck.box(0,13.921,0,25.7,3.379,25.7,warm)
  deck.slope(0,0,15.56,19.3,20.2,20.2,19.7,19.7,limestone)
  deck.slope(0,0,19.36,23.22,18.96,18.96,18.33,18.33,ivory)
  deck.slope(0,0,23.23,25.83,18.26,18.26,17.62,17.62,limestone)
  deck.slope(0,0,25.7,38.22,17.62,17.62,16.01,16.01,0xbfb59f)
  deck.box(0,38.54,0,17.03,2.03,17.03,ivory)
  deck.box(0,41.85,0,13.31,4.76,13.31,deep)
  deck.slope(0,0,44.04,45.77,16.18,16.18,17.41,17.41,limestone)
  deck.box(0,(45.78+pedestal)*.5,0,12.68,pedestal-45.78,12.68,limestone)
  for(const [lo,hi,w,c] of lips)if(s.near||hi-lo>.26)deck.box(0,(lo+hi)*.5,0,w,hi-lo,w,c)

  // Symmetric banks of descending steps match the slopes registered by the site.
  for(const sign of [-1,1])s.at(0,0,0,sign===1?0:Math.PI,()=>{
    function stairs(w:number,front:number,back:number,low:number,high:number,n:number) {
      if(!s.near)n=6
      const tread=(front-back)/n,rise=(high-low)/n
      for(let i=0;i<n;i++) {
        const z=front-(i+.5)*tread
        deck.box(0,low+(i+1)*rise*.5,z,w,(i+1)*rise+.04,tread+.015,i%2?0xc3baa8:0xbdb39f)
      }
      
      for(const x of [-w/2,0,w/2]){
        const side=x!==0
        if(side){
          deck.beam([x,low+.29,front],[x,high+.29,back],.64,ivory)
          deck.box(x,low+.48,front,.91,1.02,.83,limestone)
          deck.box(x,high+.42,back,.91,.94,.8,limestone)
        }
        if(!s.near)continue
        metal.beam([x,low+1.09,front],[x,high+1.09,back],.075,rail)
        for(let j=0;j<=5;j++)metal.box(x,low+.56+(high-low)*j/5,front-j*(front-back)/5,.076,1.1,.076,rail)
      }
    }
    stairs(28.12,28.45,20.06,terrace,12.24,28)
    stairs(17.16,18.78,12.85,12.24,15.62,20)
  })
}

function elevation(s:Stage) {
  const stone=s.layer('stone'),metal=s.layer('alloy'),light=s.layer('light')
  // Lower limestone joints, bronze lintel, scrolled shields and triangular pediment.
  stone.box(0,18.49,10.13,4.98,5.47,.49,ivory)
  metal.box(0,18.39,10.39,3.56,5.23,.153,black)
  metal.box(0,18.33,10.49,3.12,4.67,.116,rail)
  stone.box(0,21.19,10.19,5.59,.58,.87,edge)
  stone.face([-3,21.46,10.52],[3,21.46,10.52],[0,23.16,10.52],ivory)
  for(const sign of [-1,1]){
    stone.beam([sign*3,21.39,10.63],[0,23.17,10.63],.36,edge)
    if(!s.near)continue
    for(let j=0;j<3;j++){
      metal.box(sign*.73,16.71+j*1.51,10.58,1.113,1.281,.083,dark)
      metal.box(sign*.73,16.71+j*1.51,10.628,.96,1.12,.063,rail)
    }
    stone.box(sign*2.09,18.24,10.44,.659,5.272,.56,0xc4b69e)
    stone.box(sign*2.09,20.83,10.5,.826,.231,.73,edge)
    stone.box(sign*2.09,16.09,10.47,.813,.861,.849,limestone)
    for(let k=0;k<3;k++){
      const x=sign*(3.37+1.85*k)
      stone.box(x,21.23,9.406,1.57,2.49,.28,gray)
      stone.box(x,21.27,9.553,1.312,2.204,.11,ivory)
      metal.box(x,21.57,9.631,.721,.89,.12,brass)
      metal.face([x-.36,21.13,9.689],[x,20.67,9.689],[x+.36,21.13,9.689],brass)
      light.box(x,15.89,10.57,.344,.14,.176,lamp)
    }
    // Slightly projecting battered corner piers.
    for(const x of [sign*7.586,sign*6.582]){
      stone.beam([x*1.105,25.89,8.824],[x,37.54,8.112],.31,0xb2a995)
    }
  }
  if(s.near){
    // Horizontal ashlar lines taper with the battered walls.
    for(let j=0;j<15;j++) {
      const f=(j+.56)/15,z=8.81-.805*f
      const y=25.71+12.51*f
      stone.box(0,y,z+.029,2*z,.041,.057,0x988d7d)
      for(let k=0;k<5;k++){
        const x=((k+.24+(j%2)*.5)/5-.5)*z*2
        stone.beam([x,y-.012,z+.032],[x,y+.83,z-.021],.032,0x9e9585)
      }
    }
  }
  // Viewing gallery. Corner blocks bracket six recessed bays.
  for(const x of [-6.72,6.72]){
    stone.box(x,41.764,6.83,2.16,4.77,2.13,limestone)
    stone.box(x,39.77,6.86,2.38,.54,2.32,ivory)
  }
  for(let j=-3;j<=3;j++){
    const x=j*1.774
    stone.box(x,41.82,7.62,.475,4.67,.577,ivory)
    if(!s.near)continue
    stone.box(x,43.764,7.62,.775,.25,.873,edge)
    stone.box(x,39.743,7.62,.653,.524,.748,limestone)
    stone.box(x,41.851,7.929,.108,3.63,.042,0xbab09d)
  }
  if(s.near){
    for(let j=-3;j<3;j++) {
      const x=(j+.5)*1.774
      metal.box(x,40.59,7.568,1.356,.069,.065,rail)
      for(let k=-2;k<=2;k++)metal.box(x+k*.236,40.058,7.569,.041,1.069,.05,rail)
      light.box(x,43.87,7.414,.51,.121,.192,lamp)
    }
    for(let j=-11;j<=11;j++)stone.box(j*.696,38.02,8.54,.381,.487,.424,0xc8c0b0)
    for(let j=-10;j<=10;j++)stone.box(j*.78,44.46,8.19,.51,.42,.56,0xd0c6b1)
    metal.box(0,46.87,8.38,16.89,.086,.065,rail)
    metal.box(0,46.48,8.38,16.89,.068,.06,rail)
    for(let j=-8;j<=8;j++)metal.box(j*1.048,46.365,8.38,.063,1.071,.069,rail)
    for(const sign of [-1,1]){
      for(let j=0;j<4;j++){
        const x=sign*(1.08+j*1.74)
        metal.box(x,46.081,7.184,.536,.353,.396,rail)
        light.box(x,46.283,7.19,.429,.078,.31,lamp)
      }
      // Terrace parapets and a coursed band around the foundation.
      stone.box(sign*17.357,12.615,19.847,5.213,.621,.493,limestone)
      stone.box(sign*17.357,12.976,19.847,5.341,.112,.62,ivory)
    }
  }
}

function pavilion(s:Stage){
  const stone=s.layer('stone'),alloy=s.layer('alloy'),glass=s.layer('glass'),ground=s.layer('slate')
  for(const [i,outline]of museum.entries()){
    const levels=outline.map(([x,z])=>museumY(x,z))
    const wall=i===3?stone:i===1?ground:glass
    wall.prism(outline,-5,levels,i===3?0x978f82:i===1?0x736e5c:0x466271,0x7d8652)
    for(let k=0,j=outline.length-1;k<outline.length;j=k++){
      const [x,z]=outline[j],[a,b]=outline[k]
      const w=Math.hypot(a-x,b-z)
      const h=levels[j],q=levels[k]
      stone.beam([x,h+.04,z],[a,q+.04,b],.341,0xaca18c)
      if(!s.near)continue
      if(i===3)continue
      const n=Math.ceil(w/1.86)
      for(let l=0;l<n;l++){
        const f=l/n
        const height=h*(1-f)+q*f
        alloy.box(x+(a-x)*f,height*.5-1.68,z+(b-z)*f,.19,height+3.42,.19,0x74796c)
      }
      alloy.beam([x,h-2.11,z],[a,q-2.11,b],.261,0x70716b)
    }
  }
  for(let i=0,n=s.near?46:8;i<n;i++) {
    const f=(i+.5)/n,h=-1.514+8.31*f
    stone.box(-39.39,(h-4)/2,-198.8-17.66*f,10.76,h+4,17.66/n+.012,0xb6b19d)
  }
  for(const k of [-1,0,1])alloy.beam([-39.39+k*5.34,-.48,-198.8],[-39.39+k*5.34,7.83,-216.46],.105,rail)
  // Promenade and mast. The cloth is a single deforming draw in the runtime.
  stone.cylinder(-.63,-1.86,-176.83,3.41,1.988,gray,18)
  stone.cylinder(-.63,-.76,-176.83,1.86,.412,edge,18)
  alloy.pier(-.63,-176.83,-1.29,31.15,.246,.089,0xaaa99e,9)
  s.layer('gold').cylinder(-.63,31.26,-176.83,.169,.266,0xd9ab4d,8)
}

export function fort(stage:Stage) {
  base(stage)
  for(let j=0;j<4;j++)stage.at(0,0,0,j*TAU/4,()=>elevation(stage))
  pavilion(stage)
  landing(stage)
}

function landing(s:Stage){
  const deck=s.layer('stone'),metal=s.layer('alloy'),roof=s.layer('slate')
  const x=-138.74,z=-176.335
  deck.box(x,-3.119,z,41.08,.698,14.55,0x948b74)
  roof.slope(x,z,1.059,1.622,36.8,8.344,36.21,.65,0x647874)
  for(const sign of [-1,1]) {
    metal.box(x,.911,z+3.995*sign,36.681,.345,.328,0x48544e)
    for(let j=0;j<=7;j++){
      const u=x-17.859+j*5.073
      metal.box(u,-.88,z+3.474*sign,.229,3.862,.247,0x52605d)
      if(!s.near)continue
      metal.beam([u,-.095,z+3.474*sign],[u+1.08,.907,z+3.474*sign],.116,0x52605d)
      metal.beam([u,-.095,z+3.474*sign],[u-1.08,.907,z+3.474*sign],.116,0x52605d)
      s.layer('light').box(u,.619,z+3.795*sign,.62,.18,.271,0xffdfa9)
    }
    for(let i=0;i<14;i++){
      const u=x-19.775+3.012*i
      metal.box(u,-3.749,z+sign*7.365,.432,3.71,.471,0x534332)
      if(s.near) {
        metal.box(u,-1.88,z+sign*7.365,.457,.163,.499,0xaaa99a)
        if(i<13&&i!==4&&i!==10)metal.box(u+1.506,-1.993,z+sign*7.365,3.074,.068,.077,0x727773)
      }
    }
  }
}
