import { BLACK, BRASS, CHROME, GAP, HALF, IRON, STEEL, TAU, TUNGSTEN, ZERO, lamp, metal, paint } from './forge'
import type { Forge } from './forge'
import { bolt, duct, jet, optic, piston, rotor } from './hardware'
import { clamp } from '../actors'
import type { Rig } from './skeleton'

const WHITE = paint(0xb5d1d2,.39)
const NAVY = paint(0x1e3947,.34)
const TURQUOISE = metal(0x3b868a,.49)
const COPPER = metal(0xc77b45,.34)
const DARK = metal(0x332521,.53)
const PLASMA = 0x24e7ff
const HALO = lamp(PLASMA,1.65)
const HOT = lamp(0xbafffa,3.1)

function thorax(b: Forge) {
  // Streamlined nacelle with a spinning weather radar behind the exposed aperture.
  b.at(ZERO,[HALF,0,0],()=>{
    b.loft([[-1.54,.186,.204],[-1.16,.636,.554],[-.44,.873,.766],[.352,.831,.692],[.791,.571,.514],[.84,.418,.377]],
      NAVY,24,.77)
    b.loft([[-.814,.779,.678],[-.66,.879,.73],[-.605,.854,.744]],COPPER,24,.77)
    b.loft([[-.506,.877,.761],[-.237,.91,.782],[-.186,.884,.759]],TURQUOISE,24,.77)
  })
  b.rod([0,.038,.51],[0,.038,.854],.541,COPPER,16,.503)
  optic(b,[0,.038,.846],.453,PLASMA)
  b.plate([[-.56,.371],[-.244,.746],[0,.828],[.244,.746],[.56,.371],[.226,.493],[0,.547],[-.226,.493]],
    .799,.944,WHITE,.042)
  b.plate([[-.112,.687],[0,.806],[.112,.687],[0,.573]],.853,.082,TURQUOISE,.025)
  b.plate([[-.041,.683],[0,.762],[.041,.683],[0,.615]],.871,.031,HOT,.006)
  for(const s of [-1,1]) b.at(ZERO,ZERO,()=>{
    b.plate([[.382,.417],[.687,.387],[1.219,.724],[1.456,.361],[1.334,-.115],[.791,-.326],[.539,-.124]],
      .441,.833,TURQUOISE,.037)
    b.plate([[.601,.203],[.941,.341],[1.262,.506],[1.342,.314],[1.128,.054],[.827,-.029]],
      .484,.164,NAVY,.022)
    for(let i=0;i<5;i++) b.box([.811+i*.095,.188+.043*i,.521],[.056,.157,.046],i%2?HALO:COPPER,.012,[0,0,-.19])
    b.plate([[.39,-.361],[.747,-.149],[.783,-.288],[.546,-.689],[.248,-.92],[.113,-.631]],
      .631,.721,WHITE,.035)
    b.plate([[.394,-.459],[.637,-.317],[.424,-.616],[.283,-.735]],
      .684,.085,NAVY,.018)
    for(let j=0;j<3;j++) b.rod([.301+j*.061,-.688+j*.088,.697],[.381+j*.068,-.578+j*.079,.697],.014,HALO,6)
    b.rod([.93,.159,-.162],[1.786,.327,-.046],.281,TUNGSTEN,14,.224)
    piston(b,[.493,-.39,-.311],[1.53,-.113,-.108],.094,COPPER)
    b.cable([[.51,.314,-.374],[.87,1.063,-.264],[1.157,.941,-.209],[1.337,.35,.018]],.061,COPPER,8,18)
    b.cable([[.44,.287,-.231],[.82,.986,-.092],[1.111,.863,-.033],[1.247,.293,.163]],.029,HALO,7,18)
    b.cable([[.74,-.129,.017],[.945,-.687,-.038],[.406,-.919,-.129],[.181,-.77,-.174]],.064,IRON,7,13)
    bolt(b,[.681,.209,.479],.044)
    bolt(b,[.55,-.362,.658],.029)
    jet(b,[.648,-.379,-.454],.314,PLASMA)
  },[s,1,1])
  b.ring([0,.038,.806],.568,.043,COPPER,32)
  b.rod([0,-.531,.147],[0,-.93,-.082],.327,IRON,14,.24)
  jet(b,[0,-.826,-.025],.232,PLASMA)
}

function vane(b: Forge) {
  duct(b,1.096,WHITE,PLASMA)
  for(let i=0;i<6;i++) b.at(ZERO,[0,0,i*TAU/6+.19],()=>{
    b.rod([0,0,-.139],[0,.944,-.184],.047,IRON,8,.081)
    b.plate([[-.113,.971],[-.204,1.127],[-.155,1.224],[.155,1.224],[.204,1.127],[.113,.971]],
      .344,.571,NAVY,.013)
    b.plate([[-.079,1.039],[-.112,1.194],[.112,1.194],[.079,1.039]],
      .363,.046,TURQUOISE,.008)
    b.box([0,1.116,.381],[.056,.128,.045],i%2?HALO:COPPER,.009)
    b.rod([-.099,1.214,.069],[.099,1.214,.069],.06,COPPER,8)
  })
  for(const z of [-.213,.143]){
    b.ring([0,0,z],1.137,.047,COPPER,32,ZERO,TAU,6)
    b.ring([0,0,z+.065],1.163,.018,HALO,32,ZERO,TAU,4)
  }
  b.plate([[.811,.614],[1.872,.036],[2.05,-.379],[1.317,-.349],[.962,-.183]],
    .169,.273,TURQUOISE,.021)
  b.plate([[1.144,.33],[1.798,.017],[1.937,-.271],[1.218,-.177]],
    .23,.225,NAVY,.019)
  b.rod([1.222,.184,.232],[1.771,-.064,.232],.043,WHITE,8,.008)
  b.rod([1.318,-.15,.206],[1.937,-.264,.206],.041,HALO,6,.009)
  b.plate([[.637,-.867],[1.019,-.555],[1.749,-.711],[1.234,-.849],[.674,-.974]],
    .023,.391,WHITE,.023)
  b.rod([.962,-.753,.066],[1.593,-.721,.066],.033,NAVY,7,.009)
}

function rod(b: Forge) {
  // Ceramic insulator stack and copper lightning conductor.
  b.rod([0,-.201,0],[0,1.379,0],.115,IRON,14,.047)
  for(let i=0;i<6;i++){
    const r = .208-.014*i
    const y = i*.136
    b.rod([0,y,0],[0,y+.028,0],r,DARK,14,r*.98)
    b.rod([0,y+.028,0],[0,y+.098,0],r,WHITE,14,r*.52)
  }
  b.rod([0,.806,0],[0,1.191,0],.109,COPPER,12,.081)
  b.rod([0,1.191,0],[0,1.601,0],.047,CHROME,10,.009)
  b.oval([0,1.25,0],[.116,.116,.116],BRASS,12)
  b.oval([0,1.53,0],[.046,.046,.046],HOT,9)
  for(const s of [-1,1]){
    b.rod([0,.987,0],[s*.138,1.128,0],.034,TUNGSTEN,7,.025)
    b.rod([s*.138,1.128,0],[s*.212,1.407,0],.023,HALO,7,.011)
  }
}

function vertebra(b: Forge) {
  b.rod([0,.14,0],[0,-.291,.012],.202,IRON,10,.161)
  b.rod([0,-.028,0],[0,-.062,0],.222,HALO,12)
  b.plate([[-.239,-.081],[0,-.039],[.239,-.081],[.207,-.233],[0,-.399],[-.207,-.233]],
    .166,.374,TURQUOISE,.015)
  b.plate([[-.141,-.125],[0,-.088],[.141,-.125],[0,-.327]],.191,.074,COPPER,.012)
  b.rod([0,-.137,.199],[0,-.256,.199],.023,HALO,6,.012)
  for(const sign of [-1,1]) {
    b.plate([[sign*.153,-.141],[sign*.474,-.418],[sign*.184,-.307]],
      .036,.171,NAVY,.014)
    b.rod([sign*.229,-.168,.051],[sign*.44,-.387,.051],.025,STEEL,7,.008)
  }
}

export function buildTempest(rig: Rig) {
  const hull = rig.part(rig.root,'Station',ZERO,thorax)
  rig.emitter(hull,[0,.038,1.012],'core',.438)
  const towers = [-1,1].map(s=>{
    const side = rig.node(hull,ZERO,s<0)
    const fan = rig.part(side,'Thunderhead',[2.312,.362,-.208],vane)
    const blades = rig.part(fan,'Compressor',ZERO,b=>rotor(b,1.096,22,PLASMA))
    const mast = rig.part(side,'Aerial',[.831,.552,-.34],rod)
    const tip = rig.part(fan,'Aerial',[.798,.836,-.09],rod)
    tip.scale.setScalar(.689)
    rig.emitter(mast,[0,1.555,0],'rod',.117)
    rig.emitter(tip,[0,1.555,0],'rod',.083)
    rig.emitter(fan,[0,0,.29],'electric',.256)
    rig.emitter(side,[.647,-.539,-.433],'jet',.26)
    return {s,fan,blades,mast,tip}
  })
  let prev = rig.node(hull,[0,-.774,-.333])
  const tail = Array.from({length:7},(_,i)=>{
    const mount = rig.node(prev,i ? [0,-.336,0] : ZERO)
    const plate = rig.part(mount,'Spine',ZERO,vertebra)
    plate.scale.setScalar(1-i*.052)
    prev = mount
    return mount
  })
  rig.emitter(prev,[0,-.284,0],'rod',.082)
  rig.animate = e=>{
    const t=e.elapsed
    const stunned=clamp(e.stun*2)
    const burst=e.behavior==='attack'?1-clamp(e.age*3):0
    const ram=e.threat==='ram'&&e.behavior==='attack'?Math.sin(Math.PI*clamp(e.age/.51)):0
    hull.position.y=.104*Math.sin(t*1.871)-.158*stunned
    hull.rotation.set(-.42*e.pitch-.075*e.recoil-.11*e.charge+.23*ram,0,e.bank*.67+.04*Math.sin(t*1.56))
    for(const {s,fan,blades,mast,tip} of towers) {
      fan.rotation.set(-.396+.35*e.charge+.18*burst+.067*Math.sin(2.2*t+s),
        -.135+.092*Math.sin(t*1.43+s), .092+.12*Math.sin(1.6*t+s*.13)-.41*stunned+.23*e.charge)
      blades.rotation.z=t*(stunned?1.39:11.94) + e.charge*3
      mast.rotation.set(.18,.03,-.226+.261*e.charge-.036*Math.sin(t+s))
      tip.rotation.set(.39,.061,-.93+.32*e.charge)
    }
    tail.forEach((link,i)=>{
      link.rotation.set(.135+.139*Math.sin(2.45*t-i*.63)+.14*ram-.09*e.charge,
        .226*Math.sin(2.1*t-i*.33),.213*Math.sin(2.5*t-i*.58)-.031*i*e.charge)
    })
  }
}
