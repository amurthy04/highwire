import { BLACK, CHROME, GAP, IRON, STEEL, TAU, TUNGSTEN, ZERO, lamp, metal, paint } from './forge'
import type { Forge } from './forge'
import { bolt, jet, optic, piston } from './hardware'
import { clamp } from '../actors'
import type { Rig } from './skeleton'

const CERAMIC = paint(0xdfe2ee,.28)
const CARBON = metal(0x2b3046,.37)
const PURPLE = metal(0x714997,.3)
const ARC = 0xbb39ff
const UV = lamp(ARC,2.72)
const HOT = lamp(0xe1aeff,2.4)

function hive(b: Forge) {
  b.oval([0,.07,-.08],[.581,.758,.494],CARBON,24)
  b.rod([0,.091,-.22],[0,.091,.371],.563,IRON,14,.508)
  b.ring([0,.091,.37],.507,.063,TUNGSTEN,24)
  b.ring([0,.091,.436],.489,.02,UV,24)
  optic(b,[0,.091,.433],.422,ARC)
  for(const s of [-1,1]) b.at(ZERO,ZERO,()=>{
    b.plate([[.012,.709],[.142,.816],[.614,.972],[.544,.522],[.381,.435],[.186,.585]],
      .294,.463,PURPLE,.025)
    b.plate([[.061,.713],[.241,.824],[.513,.9],[.379,.588],[.292,.547]],
      .359,.295,CERAMIC,.019)
    b.plate([[.142,.701],[.434,.837],[.325,.644]],.384,.052,CARBON,.008)
    b.rod([.223,.703,.395],[.382,.794,.397],.014,UV,6,.006)
    b.plate([[.351,.411],[.626,.601],[.726,.34],[.697,.034],[.584,-.202],[.487,-.138]],
      .339,.558,CARBON,.026)
    optic(b,[.552,.305,.365],.102,ARC,false)
    optic(b,[.593,.075,.352],.068,ARC,false)
    b.plate([[.414,-.187],[.616,-.246],[.381,-.612],[.179,-.732],[.189,-.397]],
      .31,.456,CERAMIC,.018)
    b.plate([[.39,-.267],[.521,-.284],[.259,-.592]],.333,.042,CARBON,.011)
    b.plate([[.066,-.39],[.211,-.449],[.164,-.825],[.034,-1.063]],
      .204,.238,PURPLE,.015)
    b.rod([.106,-.49,.237],[.058,-.98,.23],.024,HOT,7,.005)
    b.cable([[.251,.17,-.268],[.628,-.402,-.19],[.328,-.8,.02],[.115,-.855,.132]],.042,IRON,7,16)
    b.cable([[.312,.145,-.224],[.612,-.415,-.136],[.353,-.764,.061],[.119,-.804,.131]],.012,UV,6,16)
    b.rod([.323,.265,-.14],[.918,.44,-.14],.26,TUNGSTEN,10,.181)
    b.rod([.014,.068,-.451],[.546,.244,-.511],.214,IRON,12,.117)
    jet(b,[.321,-.38,-.146],.247,ARC)
  },[s,1,1])
  for(let i=0;i<4;i++){
    b.box([0,.393-i*.181,-.471],[.287,.08,.192],TUNGSTEN,.021)
    b.box([0,.393-i*.181,-.569],[.163,.031,.023],UV,.006)
  }
}

function rootWing(b: Forge) {
  b.plate([[-.214,.112],[-.008,.314],[.391,.269],[.761,.038],[.396,-.221],[-.116,-.156]],
    .176,.456,CARBON,.034)
  b.plate([[.114,.142],[.194,.241],[.53,.121],[.316,.017]],.223,.125,STEEL,.017)
  b.rod([0,0,-.184],[0,0,.203],.207,IRON,12,.191)
  b.rod([0,0,.202],[0,0,.232],.148,PURPLE,12,.135)
  b.rod([0,0,.23],[0,0,.243],.092,UV,12)
  piston(b,[.19,.17,-.053],[.91,.22,-.099],.067)
  piston(b,[.112,-.127,-.047],[.594,-.426,-.117],.063,IRON)
}

function quill(b: Forge) {
  // Each flying blade is its own folded ceramic hull on a carbon spine.
  b.plate([[.081,.032],[.597,.128],[1.291,.092],[2.051,-.073],[1.151,-.218],[.473,-.172]],
    .059,.184,CARBON,.017)
  b.plate([[.238,.034],[.639,.164],[1.158,.149],[2.076,-.095],[1.226,-.057],[.603,-.053]],
    .116,.121,CERAMIC,.01)
  b.plate([[.472,.039],[.734,.097],[1.129,.083],[1.686,-.024],[1.042,.018]],
    .138,.039,CHROME,.005)
  b.plate([[.247,-.098],[.589,-.217],[1.203,-.252],[1.964,-.103],[1.04,-.16]],
    .078,.123,PURPLE,.01)
  b.plate([[.517,-.114],[1.026,-.138],[1.814,-.107],[1.092,-.068],[.716,-.076]],
    .095,.042,UV,.005)
  b.rod([.012,0,0],[.479,-.021,0],.093,IRON,9,.067)
  b.rod([.118,0,0],[.197,0,0],.119,TUNGSTEN,10,.115)
  for(let j=0;j<4;j++) b.rod([.557+j*.093,-.039,-.143],[.602+j*.093,.073,-.123],.019,j===0?HOT:STEEL,5)
  bolt(b,[.433,.017,.118],.019)
  bolt(b,[1.204,.048,.117],.014)
  optic(b,[.312,-.028,.117],.083,ARC,false)
}

function fragment(b: Forge) {
  // Independent lens drones orbit the hive and open a scanning fan during summon.
  b.plate([[-.144,.028],[0,.24],[.144,.028],[0,-.274]],.04,.129,IRON,.012)
  b.plate([[-.151,.078],[-.031,.314],[-.082,.019],[-.018,-.223]],.079,.122,CERAMIC,.006)
  b.plate([[.151,.078],[.031,.314],[.082,.019],[.018,-.223]],.079,.122,CERAMIC,.006)
  optic(b,[0,.016,.073],.105,ARC,false)
  b.rod([0,-.219,0],[0,-.407,0],.029,UV,6,.006)
}

function coronet(b: Forge) {
  for(let i=0;i<12;i++) b.at([0,.091,.436],[0,0,i*TAU/12],()=>{
    b.plate([[-.071,.479],[-.092,.62],[0,.69],[.092,.62],[.071,.479]],.011,.114,CARBON,.012)
    b.plate([[-.037,.497],[0,.617],[.037,.497]],.034,.039,i%3===0?HOT:PURPLE,.003)
    b.rod([0,.446,.026],[0,.493,.026],.011,UV,6)
  })
}

export function buildMurmuration(rig: Rig) {
  const root = rig.part(rig.root,'Hive',ZERO,hive)
  const crown = rig.part(root,'Iris',ZERO,coronet)
  rig.emitter(root,[0,.091,.596],'core',.317)
  const arms = [-1,1].map(s=>{
    const mirror = rig.node(root,ZERO,s<0)
    const socket = rig.part(mirror,'Pinion',[.787,.377,-.253],rootWing)
    const blades = Array.from({length:5},(_,i)=>{
      const blade = rig.part(socket,'Blade',[.287-i*.006,.226-i*.105,-.044+i*.037],quill)
      const k = [1.01,1.18,1.14,.98,.81][i]
      blade.scale.set(k,1,1)
      rig.emitter(blade,[.313,-.027,.138],'eye',.044)
      return blade
    })
    rig.emitter(mirror,[.32,-.531,-.144],'jet',.201)
    return {s,socket,blades}
  })
  const flock = Array.from({length:6},()=>{
    const f = rig.part(root,'Satellite',ZERO,fragment)
    rig.emitter(f,[0,.011,.103],'eye',.081)
    return f
  })
  rig.animate = e=>{
    const t=e.elapsed
    const burst=e.behavior==='attack'?1-clamp(e.age*2.1):0
    const summon=e.threat==='summon'?e.charge:0
    const stun=clamp(e.stun*2)
    root.rotation.set(-.52*e.pitch-.19*e.recoil+.27*stun,.075*Math.sin(1.6*t),e.bank*.87+.076*Math.sin(2.3*t))
    root.position.y=.095*Math.sin(2.81*t)-.15*stun
    crown.rotation.z=t*.36+e.charge*1.2
    crown.position.set(.091*Math.sin(crown.rotation.z),.091*(1-Math.cos(crown.rotation.z)),.013*e.charge)
    for(const {s,socket,blades} of arms){
      socket.rotation.set(.083*s*Math.cos(t*2),.19-.12*e.charge,.13+.132*Math.sin(2.6*t+s*.05)-.67*stun)
      blades.forEach((blade,i)=>{
        const pair=s*(i+1)
        blade.rotation.set(.18*Math.sin(2.4*t+pair), .165+.068*i+.115*Math.sin(3*t+i)-.47*burst,
          .593-i*.364+.074*Math.sin(2.9*t+.47*i)+e.charge*(.17-i*.13)+.27*summon)
      })
    }
    flock.forEach((f,i)=>{
      const angle = TAU*i/flock.length + .579*t
      const width = 2.4 + .65*Math.cos(angle*3+t) - .56*stun
      const y = 1.86 + .25*Math.sin(angle*2+t)
      f.position.set(Math.cos(angle)*width,Math.sin(angle)*y-.12,.48*Math.sin(2*angle)+.46+.95*summon)
      f.rotation.set(.16*Math.cos(t*3+i)-.52*e.pitch,-.28*Math.cos(angle),.37*Math.cos(angle*2+t)+.13*Math.sin(3*t))
    })
  }
}
