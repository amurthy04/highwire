import { BLACK, BRASS, CHROME, GAP, HALF, IRON, STEEL, TAU, TUNGSTEN, ZERO, lamp, metal, paint } from './forge'
import type { Forge } from './forge'
import { bolt, jet, optic, piston } from './hardware'
import type { Rig } from './skeleton'
import { clamp } from '../actors'

const COIL = metal(0xb07443,.35)
const TIP = metal(0xdecaaa,.37)
const SAFETY = paint(0xf5a131)
const PRIMER = paint(0x974523)
const PLATE = paint(0x354452)
const SIGNAL = 0xff6419
const LIT = lamp(SIGNAL,3)
const ICE = lamp(0xbde5fd,2.2)

function chassis(b: Forge) {
  b.loft([[-.9,.48,.44],[-.65,.72,.59],[-.06,.91,.67],[.5,1.17,.69],[.78,.93,.57],[.93,.6,.52]],
    IRON,20,.66)
  b.box([0,.12,-.69],[1.49,1.39,.72],PLATE,.14)
  // Locomotive pilot and slatted radiator at the bottom of the core.
  b.plate([[-.73,-.51],[-.42,-.9],[.42,-.9],[.73,-.51],[.48,-.38],[0,-.51],[-.48,-.38]],
    .723,.414,TUNGSTEN,.035)
  for(let i=-3;i<=3;i++) {
    const x=i*.129, y=-.68+.082*Math.abs(i)/3
    b.box([x,y,.755],[.077,.314,.086],i?IRON:SAFETY,.012,[0,0,-i*.1])
  }
  for(const s of [-1,1]) b.at(ZERO,ZERO,()=>{
    b.plate([[.034,.51],[.29,.808],[.95,.78],[1.13,.531],[.793,.042],[.428,-.114]],
      .761,.53,SAFETY,.042)
    b.plate([[.083,.508],[.324,.73],[.934,.711],[1.022,.577],[.81,.554],[.493,.316]],
      .815,.083,PRIMER,.017)
    b.plate([[.36,.693],[.883,.678],[.923,.584],[.436,.523]],.848,.087,GAP,.013)
    for(let i=0;i<5;i++) {
      b.box([.444+i*.096,.612,.87],[.046,.114,.064],i===0?LIT:TUNGSTEN,.009,[0,0,-.19])
    }
    b.plate([[.48,.018],[.991,.262],[.887,-.288],[.675,-.453],[.442,-.388]],.744,.4,PLATE,.023)
    b.plate([[.505,-.255],[.788,-.116],[.753,-.264],[.532,-.366]],.786,.074,STEEL,.011)
    b.rod([.815,.477,-.064],[1.53,.58,-.052],.296,IRON,12,.224)
    piston(b,[.551,.104,.09],[1.411,.341,.257],.102)
    b.cable([[.848,.624,-.174],[1.266,.231,-.452],[1.146,-.318,-.306],[.672,-.632,.015]],.087,BLACK,6,14)
    b.cable([[.914,.714,-.13],[1.196,.33,-.622],[1.012,-.371,-.443],[.59,-.781,.084]],.041,COIL,6,14)
    b.box([.532,.323,-.97],[.309,.963,.196],BLACK,.038)
    for(let j=0;j<6;j++) b.box([.535,.021+.12*j,-1.09],[.273,.057,.057],j===5?LIT:STEEL,.012)
    b.rod([.617,.621,-.832],[.657,1.344,-.801],.081,TUNGSTEN,9,.059)
    b.rod([.657,1.344,-.801],[.662,1.46,-.796],.072,LIT,9)
    for(const [x,y] of [[.392,.417],[.898,.495],[.546,-.104],[.812,-.212]]) bolt(b,[x,y,y>0?.805:.771],.029,STEEL)
  },[s,1,1])
  b.rod([0,.009,.39],[0,.009,.775],.526,IRON,12,.481)
  optic(b,[0,.009,.798],.448,SIGNAL)
  for(let i=0;i<10;i++) {
    b.at([0,.009,.827],[0,0,i*TAU/10],()=>{
      b.rod([0,.432,.0],[0,.498,.058],.027,i%2?COIL:STEEL,7)
    })
  }
}

function cab(b: Forge) {
  b.rod([0,-.3,0],[0,-.069,0],.344,IRON,12)
  b.plate([[-.435,.19],[-.292,.377],[.292,.377],[.435,.19],[.316,-.205],[-.316,-.205]],
    .371,.743,PLATE,.052)
  b.plate([[-.432,.236],[-.268,.391],[.268,.391],[.432,.236],[.355,.1],[-.355,.1]],
    .446,.698,SAFETY,.034)
  b.box([0,.071,.449],[.772,.198,.12],GAP,.04)
  b.box([0,.066,.514],[.639,.077,.048],LIT,.021)
  b.box([0,.07,.525],[.31,.032,.043],ICE,.01)
  b.plate([[-.354,-.058],[-.239,-.194],[.239,-.194],[.354,-.058]],.477,.239,TUNGSTEN,.019)
  for(let i=-2;i<=2;i++) b.rod([i*.078,-.059,.49],[i*.071,-.176,.49],.019,IRON,7)
  for(const s of [-1,1]) {
    b.rod([s*.321,-.011,.01],[s*.486,-.011,.011],.163,IRON,12,.124)
    b.rod([s*.483,-.011,.011],[s*.525,-.011,.011],.078,BRASS,12,.066)
  }
}

function shoulder(b: Forge) {
  b.oval([0,.005,0],[.435,.447,.381],TUNGSTEN,14)
  b.plate([[-.446,.252],[-.262,.505],[.211,.51],[.559,.263],[.55,-.138],[.292,-.291],[-.272,-.198]],
    .419,.856,PLATE,.068)
  b.plate([[-.41,.256],[-.237,.468],[.205,.467],[.518,.244],[.475,.011],[.356,-.067],[-.282,.015]],
    .498,.881,SAFETY,.044)
  b.plate([[-.208,.386],[.171,.381],[.376,.232],[.347,.113],[-.249,.165]],
    .548,.067,BLACK,.01)
  // Diagonal industrial caution stripes, cut into the shoulder plate.
  for(let i=0;i<4;i++){
    const x=-.237+i*.134
    b.plate([[x,.17],[x+.052,.17],[x+.172,.365],[x+.12,.365]],.566,.03,SAFETY,.005)
  }
  for(const [x,y] of [[-.339,.227],[-.244,.091],[.416,.14],[.313,.021]])bolt(b,[x,y,.539],.031)
  b.rod([.102,.036,0],[.594,.039,0],.312,IRON,14,.292)
  b.rod([.594,.039,0],[.645,.039,0],.224,TUNGSTEN,12,.191)
  b.rod([.645,.039,0],[.664,.039,0],.131,LIT,12)
  b.rod([0,-.08,0],[0,-.93,0],.251,BLACK,10)
  for(let i=0;i<5;i++) b.rod([0,-.355-i*.087,0],[0,-.395-i*.087,0],.289,i%2?COIL:TUNGSTEN,12)
  for(const s of [-1,1]) piston(b,[.196,-.213,s*.201],[.248,-.991,s*.17],.082,PRIMER)
  b.cable([[-.188,-.11,.142],[-.284,-.46,.253],[-.312,-.82,.221],[-.114,-.971,.113]],.049,IRON,6,10)
  b.rod([-.26,-.966,0],[.327,-.966,0],.273,TUNGSTEN,12)
  b.rod([.326,-.966,0],[.373,-.966,0],.199,BLACK,12,.168)
  b.rod([.371,-.966,0],[.406,-.966,0],.109,STEEL,9,.078)
}

function hammer(b: Forge) {
  // The magnetic ram doubles as a linear accelerator when the jaws spread.
  b.loft([[-.954,.303,.337],[-.801,.428,.431],[-.17,.385,.388],[-.06,.315,.318]],
    IRON,12,.72)
  for(let j=0;j<3;j++) b.rod([0,-.238-.16*j,0],[0,-.294-.16*j,0],.439,COIL,14)
  b.plate([[-.285,-.221],[-.088,-.074],[.246,-.115],[.367,-.676],[.229,-.972],[-.278,-.972]],
    .447,.885,SAFETY,.032)
  b.plate([[-.216,-.253],[-.04,-.179],[.139,-.226],[.235,-.721],[.107,-.82],[-.135,-.781]],
    .49,.095,PLATE,.019)
  b.plate([[-.122,-.293],[.042,-.254],[.141,-.728],[-.08,-.681]],.526,.047,BLACK,.011)
  for(let j=0;j<5;j++) b.box([-.043+j*.014,-.33-j*.084,.532],[.126,.032,.026],j<3?LIT:COIL,.007,[0,0,-.12])
  b.rod([0,-.856,0],[0,-1.049,0],.44,TUNGSTEN,12,.418)
  b.rod([0,-1.039,0],[0,-1.092,0],.38,IRON,12,.314)
  b.rod([0,-1.081,0],[0,-1.117,0],.218,LIT,12,.212)
  for(let j=0;j<4;j++) {
    b.at(ZERO,[0,j*HALF,0],()=>{
      b.box([0,-1.152,.321],[.276,.341,.202],TUNGSTEN,.043,[-.083,0,0])
      b.box([0,-1.319,.218],[.272,.141,.303],STEEL,.04)
      b.rod([-.151,-1.109,.33],[.151,-1.109,.33],.076,BLACK,8,.065)
    })
  }
}

function foot(b: Forge) {
  b.rod([0,0,0],[0,-.593,0],.235,TUNGSTEN,12,.19)
  for(const s of [-1,1]) piston(b,[s*.229,-.103,.056],[s*.237,-.676,.102],.074,COIL)
  b.rod([-.366,-.611,0],[.353,-.611,0],.246,IRON,12)
  b.rod([.336,-.611,0],[.397,-.611,0],.157,STEEL,10,.119)
  b.plate([[-.263,-.519],[0,-.348],[.29,-.526],[.365,-.961],[.183,-1.108],[-.254,-1.108]],
    .316,.666,PLATE,.045)
  b.plate([[-.214,-.563],[0,-.413],[.232,-.563],[.273,-.912],[0,-1.017],[-.204,-.937]],
    .39,.235,SAFETY,.031)
  bolt(b,[0,-.581,.397],.051)
  for(let j=0;j<3;j++) b.box([0,-.718-j*.064,.415],[.316-j*.026,.034,.034],j===2?LIT:IRON,.007)
  jet(b,[0,-1.117,0],.337,SIGNAL)
}

function accelerator(b: Forge) {
  // Split electromagnetic yoke, wound around a structural steel spine.
  const arc=2.56
  b.at(ZERO,[0,0,-1.06],()=>{
    b.ring(ZERO,1.96,.133,IRON,31,ZERO,arc,8)
    b.ring([0,0,.108],1.796,.041,LIT,30,ZERO,arc,5)
    b.ring([0,0,-.064],2.17,.039,CHROME,30,ZERO,arc,5)
    for(let j=0;j<12;j++){
      b.at(ZERO,[0,0,.084+j*.215],()=>{
        b.box([1.961,0,0],[.334,.243,.35],j%3===0?SAFETY:COIL,.042)
        b.box([1.963,0,.191],[.227,.152,.056],PLATE,.017)
        b.rod([1.966,0,.214],[1.966,0,.239],.046,j%3?CHROME:LIT,7)
        b.rod([1.783,.061,.142],[1.783,.182,.142],.021,BRASS,7)
      })
    }
  })
  piston(b,[.333,-.258,0],[1.811,-.475,-.016],.128,PLATE)
  piston(b,[.337,.292,.09],[1.36,1.317,.001],.109,PLATE)
  b.box([1.18,.488,-.039],[.219,1.89,.199],IRON,.029,[0,0,.137])
}

export function buildSwitchback(rig: Rig) {
  const core = rig.part(rig.root,'Frame',ZERO,chassis)
  const head = rig.part(core,'Cab',[0,.941,.085],cab)
  rig.emitter(head,[0,.071,.542],'eye',.22)
  rig.emitter(core,[0,.009,.948],'core',.314)
  const limbs = [-1,1].map(s=>{
    const side = rig.node(core,ZERO,s<0)
    const arm = rig.part(side,'Shoulder',[1.315,.552,0],shoulder)
    const fist = rig.part(arm,'Hammer',[0,-.966,0],hammer)
    const leg = rig.part(side,'Drive',[.483,-.74,0],foot)
    const coil = rig.part(side,'Coils',[0,.171,-.931],accelerator)
    rig.emitter(coil,[.147,1.938,.148],'electric',.093)
    rig.emitter(leg,[0,-1.262,0],'jet',.286)
    rig.emitter(fist,[0,-1.229,0],'palm',.159)
    return {s,arm,fist,leg,coil}
  })
  rig.animate = e=>{
    const t=e.elapsed, cast=e.charge
    const fired=e.behavior==='attack'
    const ram=e.threat==='ram'&&fired?Math.sin(Math.PI*clamp(e.age/.51)):0
    const wave=e.threat==='wave'?cast:0
    const stagger=clamp(e.stun*2)
    core.rotation.set(-.2*e.pitch-.16*e.recoil+.136*stagger+.35*ram,
      .031*Math.sin(t*1.25),e.bank*.68+e.recoil*.09)
    core.position.y=.053*Math.sin(2.23*t)-.198*stagger
    head.rotation.set(-.77*e.pitch+.17*stagger-.12*cast,.12*Math.sin(1.26*t+1),-.3*core.rotation.z)
    for(const {s,arm,fist,leg,coil} of limbs) {
      const firing=cast*(e.threat==='volley'||e.threat==='ram'||s===1||wave?1:.28)
      arm.rotation.set(-.154-.098*Math.sin(1.84*t+s)-.723*firing-.41*ram-.29*wave,
        .107*s+.16*firing,.187+.032*Math.sin(2*t+s)+.107*firing+.64*wave)
      fist.rotation.set(-.53-.071*Math.cos(t+s)-.236*firing+.286*stagger,0,-.14)
      leg.rotation.set(.092+.17*s+.055*Math.sin(t+s)+.17*ram,0,.11+.091*wave)
      coil.rotation.set(.07*Math.sin(t*1.55),-.15*cast,-.17-.083*Math.sin(.81*t)+.37*cast)
    }
  }
}
