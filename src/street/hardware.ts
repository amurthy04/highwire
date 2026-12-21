import { TAU } from './math'
import { Sculpt, type V3 } from './sculpt'
import { SIGNAL,LAMP,PARKING,BIN,HYDRANT,NEWS,BENCH,STOP,CART,BICYCLE,PLANTER,METER,COLLECTION,RACK,SIGNAL_HEAD,LAMP_HEAD } from './sites'
import { bicycle, cycleStand, planter, meter, collection } from './curbside'
export { SIGNAL_HEAD, LAMP_HEAD }

const STEEL=0x818789, DARK=0x2c353d, LIGHT=0xb4b9b5, IRON=0x1c2427, SIGNAL_GOLD=0xd78c21, PAINT=0x155245
const UP:V3=[0,1,0], FRONT:V3=[0,0,1], METAL=1, LIT=2, RED=3, AMBER=4, GREEN=5, STYLE=6

function pedestal(g:Sculpt,h:number,near:boolean) {
  g.tube([0,-.17,0],[0,h,0],.106,.07,STEEL,METAL,near?9:4,false)
  if(!near)return
  g.tube([0,-.13,0],[0,.08,0],.212,.21,DARK,METAL,8)
  g.tube([0,.08,0],[0,.56,0],.175,.155,STEEL,METAL,8,false)
  g.tube([0,.56,0],[0,.65,0],.17,.10,LIGHT,METAL,8)
  g.box(0,.31,.161,.115,.21,.026,DARK)
  g.box(0,.31,.175,.099,.19,.011,STEEL,METAL)
  for(const y of [.119,.53,h-.06]) {
    const r=y>1?.084:.181
    g.tube([0,y,0],[0,y+.029,0],r,r,LIGHT,METAL,10)
  }
}

function lamp(g:Sculpt,near:boolean) {
  pedestal(g,8.01,near)
  const arm:V3[]=near?[[0,7.75,0],[-.17,8.15,0],[-.56,8.54,0],[-1.08,8.83,0],[-1.89,9.02,0],[-3.03,9.13,0]]
    :[[0,7.76,0],[-.74,8.76,0],[-3.03,9.13,0]]
  for(let i=1;i<arm.length;i++)g.tube(arm[i-1],arm[i],.049,.049,STEEL,METAL,near?7:4,false)
  if(near) {
    g.tube([0,7.21,0],[-.86,8.47,0],.036,.028,STEEL,METAL,6,false)
    g.tube([-.86,8.47,0],[-2.34,9.09,0],.026,.025,STEEL,METAL,6,false)
    g.tube([0,7.84,0],[0,8.078,0],.101,.078,LIGHT,METAL,8)
    g.box(-3.06,9.112,0,.411,.114,.301,STEEL,METAL)
  }
  g.box(-3.338,9.126,0,.753,.105,.408,LIGHT,METAL)
  g.box(-3.398,9.05,0,.589,.071,.363,0xf9e1b2,LIT)
  if(near) {
    g.box(-3.333,9.199,0,.586,.059,.276,STEEL,METAL)
    g.box(LAMP_HEAD.x,LAMP_HEAD.y-.016,0,.242,.032,.182,DARK)
  } else {
    // One solid cap replaces both stepped plates at the same elevation.
    g.box(LAMP_HEAD.x,LAMP_HEAD.y-.042,0,.242,.084,.182,DARK)
  }
}

function signal(g:Sculpt,near:boolean) {
  const x=SIGNAL_HEAD.x
  pedestal(g,6.87,near)
  g.tube([0,6.38,0],[-4.06,6.69,0],.081,.054,STEEL,METAL,near?8:4,false)
  g.tube([x,6.68,0],[x,6.31,0],.038,.038,DARK,METAL,5,false)
  if(near){
    g.tube([0,5.61,0],[-2.71,6.58,0],.064,.048,STEEL,METAL,7,false)
    g.tube([-1.18,6.02,0],[-1.18,6.47,0],.031,.031,STEEL,METAL,6,false)
    g.tube([0,6.80,0],[0,6.93,0],.135,.053,LIGHT,METAL,9)
    g.box(-.13,2.53,0,.293,.118,.143,DARK)
    g.box(-.384,2.707,0,.521,.563,.33,SIGNAL_GOLD)
    g.box(-.384,2.709,.17,.48,.509,.046,IRON)
    g.box(-.384,2.954,.284,.49,.021,.204,IRON)
    g.label([-.384,2.708,.195],[.442,0,0],[0,.462,0],12)
    g.box(0,3.69,0,.191,.044,.533,STEEL,METAL)
    g.box(0,4.025,0,.191,.044,.533,STEEL,METAL)
    g.box(.006,3.86,0,.208,.426,1.127,STEEL,METAL)
    g.label([.113,3.86,0],[0,0,-1.114],[0,.418,0],0)
    g.label([-.101,3.86,0],[0,0,1.114],[0,.418,0],3)
  }
  g.box(x,5.824,0,.431,1.198,.357,SIGNAL_GOLD)
  g.box(x,5.824,.173,.378,1.153,.034,0x242525)
  for(let j=0;j<3;j++) {
    const y=6.204-.38*j
    const color=[0x7c1f1a,0x654219,0x175643][j]
    if(near){
      g.tube([x,y,.18],[x,y,.203],.169,.168,IRON,0,13,false)
      for(let k=0;k<7;k++) {
        const point=(angle:number,d:number):V3=>{
          const a=(angle/7-.5)*3.82
          return [x+.169*Math.sin(a),y+.169*Math.cos(a),.201+(.122+.105*Math.cos(a))*d]
        }
        const guide:V3=[0,-1,0]
        g.quad(point(k,0),point(k,1),point(k+1,1),point(k+1,0),IRON,0,guide)
        g.quad(point(k,0),point(k,1),point(k+1,1),point(k+1,0),SIGNAL_GOLD,0,UP)
      }
    }
    g.disc([x,y,.204],FRONT,near?.142:.158,color,[RED,AMBER,GREEN][j],near?13:6)
  }
}

function post(g:Sculpt,bus:boolean,near:boolean) {
  const h=bus?3.28:2.71
  g.tube([0,-.17,0],[0,h,0],.034,.033,STEEL,METAL,near?10:5)
  g.tube([0,-.1,0],[0,.104,0],.056,.055,DARK,METAL,near?10:5)
  const w=bus?.491:.403,ht=bus?.734:.695
  g.box(0,h-.23,.056,w,ht,.012,LIGHT,METAL)
  g.label([0,h-.23,.065],[w-.008,0,0],[0,ht-.008,0],bus?15:1)
  if(near){
    // Hat channel, collars, zinc washers and bolted base. Both sides of
    // mounted plates remain visible from an adjoining sidewalk.
    g.box(0,1.211,.031,.049,1.821,.017,0x586064,METAL)
    for(const s of [-1,1]){
      const y=h-.23+ht*.32*s
      g.tube([0,y-.019,0],[0,y+.019,0],.041,.041,0x9c9f96,METAL,9,false)
      g.box(0,y,.042,w*.71,.026,.014,DARK,METAL)
      for(const z of [-.048,.069]){
        const d:V3=[0,0,Math.sign(z)]
        g.disc([0,y,z],d,.014,0x8d918f,METAL,8)
        g.disc([0,y,z+.002*d[2]],d,.008,0x434a4b,METAL,6)
      }
    }
    g.tube([0,-.02,0],[0,.029,0],.099,.091,0x393d3e,METAL,10)
    for(const x of [-.063,.063])g.tube([x,.028,0],[x,.044,0],.012,.011,LIGHT,METAL,6)
    for(let i=0;i<12;i++)g.disc([0,.88+i*.077,.041],FRONT,.008,IRON,0,6)
    g.tube([0,.714,0],[0,.769,0],.042,.042,0xe1dccc,0,8,false)
    g.tube([0,.76,0],[0,.779,0],.043,.043,0x30425d,0,8,false)
  }
  if(bus) {
    g.box(0,1.398,.076,.287,.409,.119,STEEL,METAL)
    g.label([0,1.398,.137],[.269,0,0],[0,.38,0],18)
  }
}

function hydrant(g:Sculpt) {
  const tube=(from:number,to:number,a:number,b:number,c:number,tag=0)=>{
    g.tube([0,from,0],[0,to,0],a,b,c,tag,10,false)
  }
  tube(-.11,.074,.156,.143,DARK)
  tube(.074,.641,.117,.12,0x273334,STYLE)
  for(const y of [.084,.134,.563,.618])tube(y,y+.027,.143,.143,DARK,METAL)
  tube(.646,.691,.149,.146,LIGHT,METAL)
  tube(.691,.777,.145,.085,LIGHT,METAL)
  tube(.777,.795,.085,0,LIGHT,METAL)
  tube(.775,.834,.04,.038,DARK,METAL)
  g.disc([0,.834,0],UP,.039,STEEL,METAL,6)
  for(const dir of [[0,-1],[0,1],[-1,0]]) {
    const x=dir[0],z=dir[1]
    const point=(s:number):V3=>[x*s,.402,z*s]
    const r=x===0?.069:.092
    g.tube(point(.09),point(.175),r,r,DARK,METAL,8,false)
    g.tube(point(.17),point(.204),r+.009,r+.003,LIGHT,METAL,8)
    g.tube(point(.205),point(.24),.027,.025,STEEL,METAL,5)
  }
}

function bin(g:Sculpt) {
  g.tube([0,-.07,0],[0,.851,0],.27,.318,0x212b2b,0,12,false)
  for(const y of [.055,.369,.53,.83]) {
    const r=.277+y*.067
    g.tube([0,y,0],[0,y+.031,0],r,r,PAINT,METAL,12,false)
  }
  for(let n=0;n<13;n++) {
    const x=Math.sin(n*TAU/13),z=Math.cos(n*TAU/13)
    g.tube([x*.279,.05,z*.279],[x*.329,.851,z*.329],.012,.011,PAINT,0,4,false)
  }
  g.tube([0,.857,0],[0,.911,0],.334,.25,PAINT,0,13,false)
  g.disc([0,.89,0],UP,.289,0x16191a,0,13)
  for(const s of [-1,1]) {
    g.box(.331*s,.56,0,.018,.33,.25,PAINT)
    g.label([.341*s,.56,0],[0,0,-.247*s],[0,.323,0],10)
  }
}

function newspaper(g:Sculpt) {
  for(const side of [-1,1]) {
    const z=side*.319,c=side<0?0x2b6191:0xcf3d2b
    g.box(0,.034,z,.38,.183,.43,DARK)
    g.box(0,.371,z,.306,.584,.319,c)
    g.box(0,.854,z,.429,.641,.57,c)
    g.box(0,1.166,z,.456,.036,.592,DARK)
    g.box(-.224,.856,z,.031,.487,.514,IRON)
    g.box(-.245,1.118,z,.079,.037,.29,LIGHT,METAL)
    g.label([-.242,.852,z],[0,0,.451],[0,.442,0],11)
    g.label([.217,.852,z],[0,0,-.474],[0,.605,0],11)
  }
}

function bench(g:Sculpt) {
  for(const z of [-.708,.708]){
    g.tube([-.239,-.12,z],[-.16,.43,z],.052,.033,PAINT,METAL,6)
    g.tube([.18,-.12,z],[.303,.9,z],.047,.038,PAINT,METAL,6)
    g.tube([-.249,.391,z],[.235,.39,z],.058,.061,PAINT,METAL,6)
    g.tube([-.13,.428,z],[-.13,.62,z],.028,.032,PAINT,METAL,6)
    g.tube([-.147,.62,z],[.27,.62,z],.029,.028,PAINT,METAL,6)
  }
  for(let i=0;i<6;i++) {
    g.box(-.226+i*.086,.465,0,.073,.048,1.86,i%2?0x715037:0x7a583c)
    if(i<5) g.box(.208+.013*i,.543+i*.084,0,.046,.072,1.86,i%2?0x6c4c33:0x755139)
  }
}

/** A two-wheeled stainless food cart with a ribbed canvas umbrella. */
function foodCart(g:Sculpt) {
  const yellow=0xf4b52f,red=0xbc2923
  g.box(0,.58,0,1.97,.75,.832,0x8a9397,METAL)
  g.box(0,.263,0,2.04,.082,.91,STEEL,METAL)
  g.box(0,.936,0,2.18,.08,.953,LIGHT,METAL)
  g.box(0,.868,.457,2.14,.041,.32,LIGHT,METAL)
  g.box(0,1.003,.593,1.67,.026,.319,STEEL,METAL)
  for(const s of [-1,1]) {
    const x=s*.945
    g.tube([x,.944,-.372],[x,1.806,-.372],.024,.024,DARK,METAL,5,false)
    g.tube([x,.944,.373],[x,1.806,.373],.024,.024,STEEL,METAL,5,false)
    g.tube([x,-.056,-.321],[x,.24,-.321],.039,.04,DARK,METAL,5)
    g.tube([x,-.056,.321],[x,.24,.321],.039,.04,DARK,METAL,5)
    const side:V3=[0,0,s]
    g.tube([-.594,.247,s*.406],[-.594,.247,s*.51],.247,.247,IRON,0,16,false)
    g.disc([-.594,.247,s*.512],side,.246,DARK,0,16)
    g.disc([-.594,.247,s*.52],side,.178,LIGHT,METAL,16)
    g.disc([-.594,.247,s*.527],side,.066,IRON,METAL,10)
    g.box(0,.613,s*.426,1.91,.435,.021,IRON)
    g.label([0,.61,s*.439],[s*1.855,0,0],[0,.404,0],16)
    g.box(s*.996,.564,0,.024,.522,.768,IRON)
    g.label([s*1.011,.57,0],[0,0,-s*.727],[0,.475,0],19)
  }
  g.box(0,1.798,0,2.115,.112,.927,LIGHT,METAL)
  g.box(.522,1.353,-.291,.767,.686,.21,DARK)
  g.label([.522,1.351,-.183],[.735,0,0],[0,.642,0],17)
  g.box(-.452,1.041,-.118,.81,.152,.55,0x50575c,METAL)
  for(let j=0;j<9;j++)g.box(-.774+.082*j,1.127,-.114,.023,.023,.495,IRON)
  for(let i=0;i<3;i++) {
    const x=.304+.117*i
    const c=[red,yellow,0xededce][i]
    g.tube([x,.977,.294],[x,1.161,.294],.044,.043,c,0,7)
    g.tube([x,1.165,.294],[x,1.233,.294],.037,.009,c,0,7,false)
  }
  for(let j=0;j<3;j++)g.box(-.69+j*.66,1.734,.161,.535,.028,.043,0xfff5c7,LIT)
  g.tube([0,1.832,0],[0,2.535,0],.028,.027,LIGHT,METAL,7)
  const pt=(i:number,r:number,y:number):V3=>[r*1.31*Math.sin(i*TAU/12),y,r*.945*Math.cos(i*TAU/12)]
  for(let j=0;j<12;j++) {
    const c=j%2===1?red:yellow
    const a=pt(j,1,2.107),b=pt(j+1,1,2.107),d=pt(j,.58,2.341),e=pt(j+1,.58,2.341)
    g.tri([0,2.458,0],d,e,c,0,UP)
    g.quad(d,a,b,e,c,0,UP)
    g.quad(d,a,b,e,c,0,[0,-1,0])
    g.quad(a,pt(j,1,1.971),pt(j+1,1,1.971),b,c,0,pt(j+.5,1,0))
    g.tube([0,2.413,0],a,.012,.011,STEEL,METAL,4,false)
  }
}

export function hardware(kind:number,near:boolean) {
  const g=new Sculpt()
  switch(kind) {
    case SIGNAL:signal(g,near);break
    case LAMP:lamp(g,near);break
    case PARKING:post(g,false,near);break
    case STOP:post(g,true,near);break
    case HYDRANT:hydrant(g);break
    case BIN:bin(g);break
    case NEWS:newspaper(g);break
    case BENCH:bench(g);break
    case CART:foodCart(g);break
    case BICYCLE:bicycle(g,near);break
    case PLANTER:planter(g,near);break
    case METER:meter(g,near);break
    case COLLECTION:collection(g,near);break
    case RACK:cycleStand(g,near);break
  }
  return g.geometry()
}
