import { BRASS, IRON, TAU, TUNGSTEN, ZERO, cloth, leather, metal, shade } from './forge'
import type { Forge, Point } from './forge'

const GOLD = metal(0xa68852, .418)
const HIGH = metal(0xcfb67d,.337)
const BRONZE = metal(0x6b4a2f,.466)
const PALE = metal(0x9da5a5,.39)
const CLOAK = cloth(0x163b2d,.8)
const EMERALD = { ...cloth(0x203d2a,.67),grain:4 }
const OXHIDE = leather(0x35251c)
const UNDER = leather(0x161f20)

export function shell(b:Forge) {
  // A dark undergarment and convex brigandine meet the front of the belt.
  b.loft([
    [-.231,.172,.114],[-.082,.19,.132],[.071,.211,.146],[.264,.265,.154],
    [.355,.276,.133],[.402,.23,.117],[.449,.111,.091],
  ],UNDER,22,.88)
  b.loft([
    [-.105,.189,.14],[-.026,.197,.149],[.048,.212,.154],[.157,.234,.169],
    [.241,.259,.178],[.298,.272,.163],[.386,.241,.135],[.424,.162,.124]
  ],shade(CLOAK,.63),28,.87)

  // The front is cut on the bias. Let every row of the padding follow the
  // chest's arch and the small inward break below the ribs.
  const pad=(u:number,v:number):Point=>{
    const x=2*u-1,y=-.039+.392*v
    const rib=Math.exp(-((v-.654)**2)/.049)
    const w=.137+.052*v+.031*rib
    const channel=.003*Math.abs(Math.sin(v*6*Math.PI))+.002*Math.cos(x*5-v)
    return [x*w,y+.016*x*x-.006*Math.sin(x*2)*v,
      .17+.017*v+.026*rib-.043*x*x+.003*Math.cos(x*TAU)+channel]
  }
  b.grid(26,24,pad,(u,v)=>shade(EMERALD,.76+.14*Math.sin(v*Math.PI)+.11*Math.abs(Math.sin(6*Math.PI*v))))
  for(const s of [-1,1]) {
    const edge=Array.from({length:15},(_,i)=>pad(s<0?.05:.95,i/14))
    b.cable(edge,.012,shade(OXHIDE,.69),7,17)
    b.cable(edge.map(([x,y,z]):Point=>[x-s*.009,y,z+.008]),.0028,BRONZE,5,17)
    for(const v of [.17,.41,.613,.773]) {
      const [x,y,z]=pad(s<0?.05:.95,v)
      b.rod([x,y,z+.008],[x,y,z+.014],.0055,BRONZE,7,.0048)
    }
  }

  b.loft([[.359,.135,.119],[.445,.112,.104],[.509,.103,.111],[.555,.093,.108]], IRON)
  // The gorget is gathered toward the clavicles and falls beneath the
  // mask. Keep the hem high at the sides to clear the moving pauldrons.
  function cowl(u:number,v:number):Point {
    const a=-u*TAU
    const x=Math.sin(a),z=Math.cos(a),front=Math.max(z,0),back=Math.max(0,-z)
    const weave=16*v+1.03*Math.cos(4*a)+1.15*Math.sin(3*a)
    const fold=.009*Math.sin(weave)+.004*Math.sin(30*v+2.7*Math.cos(3*a))
    return [x*(.132+.154*Math.sin(1.53*v)+fold),
      .532-.073*v-.062*front**2*(1-v)-(.202+.017*Math.sin(3*a))*front**2*v-.128*back**2*v+fold,
      z*(.145+(.099+.049*back)*v+fold+.008*Math.sin(a*7))]
  }
  b.grid(60,19,cowl,(u,v)=>shade(CLOAK,(.78+.18*Math.sin(16*v+Math.cos(4*u*TAU)-Math.sin(3*u*TAU)))*(.57+.43*Math.min(3*v,1))),true)
  b.cable(Array.from({length:50},(_,i)=>cowl(i/50,1)),.0058,shade(CLOAK,.67),6,57,true)
  const fold=(u:number,v:number):Point=>{
    const a=(.5-u)*4.61
    const s=Math.sin(a),c=Math.cos(a),front=Math.max(0,c)
    const crease=14*v+2.1*Math.sin(3*a-2*v)+.81*Math.cos(7*a)
    const depth=.011*Math.cos(crease)+.006*Math.cos(crease*1.69)
    return [s*(.116+.129*v+depth),
      .548-.071*v-(.084+.016*Math.sin(4*a+v)+.089*v)*front**2+depth*.57,
      c*(.143+.092*v+depth)+.012]
  }
  b.grid(44,14,fold,(u,v)=>shade(CLOAK,.47+.44*v+.12*Math.sin(14*v-3*u)))
  b.cable(Array.from({length:34},(_,i)=>fold(i/33,1)),.0052,shade(CLOAK,.62),5,38)

  // Catenary with alternating link planes. It meets the two pins below
  // their centres, clearing both the padded insert and the hanging folds.
  for(let i=0;i<21;i++){
    const x=(i-10)*.0185
    const y=.216+.102*(Math.cosh(6.48*x)-1)-.016*x
    b.at([x,y,.241-.028*(x/.185)**2],[0,0,Math.atan(.66*Math.sinh(6.48*x))],()=>{
      b.at(ZERO,[i%2?1.23:-.23,0,0],()=>{
        b.ring(ZERO,.0104,.00295,i%3===0?GOLD:TUNGSTEN,10,ZERO,TAU,4)
      },[1.36,.8,1])
    })
  }
}

export function medallion(b:Forge, silver=false) {
  const light=silver?PALE:HIGH, metal=silver?TUNGSTEN:GOLD, dark=silver?IRON:BRONZE
  b.rod([0,0,-.027],[0,0,.003],.068,dark,32,.064)
  b.rod([0,0,.002],[0,0,.011],.062,metal,32,.059)
  b.ring([0,0,.012],.058,.0036,light,32,ZERO,TAU,5)
  b.ring([0,0,.012],.044,.0028,dark,26,ZERO,TAU,5)
  b.rod([0,0,.01],[0,0,.015],.043,dark,26,.038)
  for(let i=0;i<12;i++)b.at(ZERO,[0,0,i*TAU/12],()=>{
    b.rod([0,.049,.011],[0,.049,.014],.0033,i%3===0?light:dark,6,.0026)
  })
  if(silver){
    // Recessed cruciform lock on the left pin.
    b.plate([[-.036,.001],[-.023,.012],[-.009,.012],[-.004,.037],[.004,.037],[.009,.012],
      [.023,.012],[.036,.001],[.031,-.005],[.008,-.004],[.005,-.036],[-.005,-.036],
      [-.008,-.004],[-.031,-.005]],.021,.005,metal,.002)
    b.rod([0,0,.019],[0,0,.023],.008,light,12,.006)
  } else {
    for(let j=0;j<8;j++) b.at(ZERO,[0,0,j*TAU/8],()=>{
      b.plate([[0,.038],[.006,.014],[0,.007],[-.006,.014]],.022,.006,j%2?metal:light,.0008)
    })
    b.rod([0,0,.017],[0,0,.03],.012,light,14,.006)
  }
}

export function belt(b:Forge) {
  b.loft([[-.149,.197,.148],[-.14,.211,.162],[-.029,.212,.169],[-.013,.196,.152]],OXHIDE,32,.81)
  for(const y of [-.134,-.031]) {
    b.loft([[y-.008,.21,.162],[y,.216,.171],[y+.006,.21,.164]],shade(OXHIDE,.54),32,.8)
  }
  // Raised leather strap and an open, rounded rectangular buckle.
  b.loft([[-.109,.21,.162],[-.102,.218,.173],[-.055,.217,.175],[-.049,.213,.169]],shade(OXHIDE,1.14),32,.8)
  b.at([-.004,-.079,.173],[0,-.025,.026],()=>{
    const corners:Point[]=[[-.063,-.036,0],[-.055,-.044,0],[.057,-.044,0],[.066,-.034,0],
      [.066,.033,0],[.056,.044,0],[-.056,.044,0],[-.066,.034,0]]
    b.cable(corners,.0095,GOLD,8,35,true)
    b.rod([-.039,-.044,.001],[-.039,.045,.001],.008,BRONZE,10)
    b.box([.035,0,.003],[.147,.062,.014],OXHIDE,.005)
    b.rod([-.044,0,.015],[.041,0,.017],.0056,HIGH,8,.004)
    b.rod([.041,0,.005],[.041,0,.019],.006,GOLD,8,.004)
  })
  for(const s of [-1,1]) {
    b.at([s*.121,-.08,.148],[0,s*.41,0],()=>{
      b.box(ZERO,[.025,.138,.024],shade(OXHIDE,.69),.005)
      for(const h of [-.042,.042]) b.rod([0,h,.01],[0,h,.018],.006,GOLD,7)
    })
    b.at([s*.21,-.109,.038],[0,s*1.31,-s*.085],()=>{
      b.box(ZERO,[.116,.157,.067],shade(OXHIDE,.61),.023)
      b.plate([[-.048,.071],[.048,.071],[.052,.018],[.029,-.01],[-.032,-.01],[-.049,.021]],.043,.021,OXHIDE,.007)
      b.cable([[-.042,.062,.047],[-.042,.023,.047],[0,-.005,.047],[.043,.023,.047],[.043,.062,.047]],.0018,shade(OXHIDE,1.4),4,10)
      b.box([0,-.016,.047],[.027,.074,.012],shade(OXHIDE,.78),.003)
      b.rod([0,-.024,.053],[0,-.024,.06],.009,BRASS,9)
    })
  }
}
