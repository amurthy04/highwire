import type { Stage } from './stage'
import { pedestal } from '../../src/world/landmarks/harbor/plan'
import { HALF, TAU, ZERO, deep, pale, patina, raw, shadeGreen } from './chisel'
import type { Forge, Point } from './chisel'
import { mantle } from './mantle'
import { visage } from './visage'
import { crown, arm, flame } from './regalia'

// Engraved Roman capitals on the tablet, using a small authored stroke alphabet.
const letters:Record<string,number[][]>={
  J:[[.35,1,.86,1],[.73,1,.73,.19,.56,.024,.26,.013,.07,.26]],
  U:[[.11,1,.11,.216,.24,.048,.48,0,.74,.12,.84,.35,.84,1],[0,1,.23,1],[.71,1,.98,1]],
  L:[[.03,1,.42,1],[.19,1,.19,0,.82,0,.89,.17]],
  Y:[[.04,1,.43,.55,.87,1],[.43,.55,.43,0],[.22,0,.66,0]],
  I:[[.17,1,.74,1],[.46,1,.46,0],[.17,0,.74,0]],V:[[.03,1,.41,0,.91,1]],
  M:[[.06,0,.06,1,.48,.18,.88,1,.88,0]],
  D:[[.11,0,.11,1,.54,1,.81,.88,.923,.55,.817,.17,.59,0,.11,0]],
  C:[[.831,.763,.637,.96,.32,.98,.11,.74,.07,.31,.29,.048,.618,.041,.86,.235]],
  X:[[.07,1,.86,0],[.09,0,.86,1]],
}
function book(b:Forge,near:boolean) {
  // The tabula is 7.19 × 4.14 m, with the top edge tipped away from her body.
  b.at([5.08,21.486,3.635],[-.298,-.745,-.346],()=>{
    b.box(ZERO,[4.14,7.19,.606],patina,.094)
    b.box([0,0,.307],[3.922,6.961,.084],shadeGreen,.035)
    b.box([0,0,.358],[3.84,6.889,.048],patina,.023)
    for(const s of [-1,1])b.rod([s*1.95,-3.453,.379],[s*1.95,3.453,.379],.033,pale,6)
    if(near){
      for(const [text,row,h,w]of [['JULY',2.06,.643,.469],['IV',.84,.641,.472],['MDCCLXXVI',-.273,.5,.336]]as const) {
        for(let k=0;k<text.length;k++){
          const x=(k-text.length/2)*w
          for(const line of letters[text[k]])for(let j=0;j<line.length-2;j+=2) {
            b.rod([x+line[j]*w,row+line[j+1]*h,.385],[x+line[j+2]*w,row+line[j+3]*h,.385],.032,raw,5)
          }
        }
      }
    }
    b.oval([1.61,-2.12,-.684],[1.12,1.624,.828],patina,near?20:9,[0,0,-.11])
    // Separate pressure points under each finger, wrapping around the edge.
    for(let i=0;i<4;i++) {
      const y=-1.012-i*.579,x=2.01-i*.08
      const path:Point[]=[
        [1.84,y-.384,-.785],[x+.418,y-.215,-.193],[x+.385,y,.372],
        [x+.012,y+.063,.678],[x-.809+.117*i,y+.036,.671],
      ]
      b.cable(path,.275-.008*i,patina,near?9:5,near?16:6)
      b.oval(path[4],[.283,.244,.231],patina,near?13:6)
      if(near){
        b.oval([path[4][0],y+.025,.879],[.166,.141,.051],pale,11)
        b.oval([x-.166,y+.033,.907],[.042,.166,.033],shadeGreen,8)
      }
    }
    b.cable([[.99,-2.6,-.665],[.555,-1.763,-.788],[.445,-1.011,-.657],[.65,-.616,-.491]],.318,patina,near?9:5)
  })
  b.oval([5.74,16.98,2.34],[1.428,2.22,1.421],patina,near?17:8,[.48,.092,-.17])
  b.oval([6.17,18.535,3.881],[1.25,2.01,1.228],patina,near?14:8,[.64,.03,-.276])
}

function feet(b:Forge,near:boolean) {
  for(const s of [-1,1]) {
    b.at(s===1?[1.83,0,1.69]:[-2.18,1.41,-4.32],s===1?[0,.125,0]:[.58,-.154,.081],()=>{
      // Sandaled foot, separate toes, sole and folded straps.
      b.oval([0,.164,.282],[1.29,.189,2.649],raw,near?16:8)
      b.oval([0,.598,-.598],[1.182,.685,2.002],patina,near?14:7)
      b.oval([0,.589,1.268],[1.186,.451,1.166],patina,near?13:7)
      for(let i=0;i<5;i++){
        const x=-.802+i*.412
        const y=.491-.026*i
        const z=2.349-.023*i*i
        b.oval([x,y,z],[.274-i*.024,.302-i*.032,.531-.052*i],patina,near?9:5,[0,.04*i,0])
        if(near)b.oval([x,y+.251-.028*i,z+.159],[.172-i*.017,.059,.158-.013*i],pale,9,[.23,0,0])
      }
      b.cable([[-1.107,.46,1.391],[-.89,.927,1.504],[-.068,1.087,1.647],[.736,.878,1.628],[1.078,.466,1.542]],.105,shadeGreen,near?7:4)
    })
  }
  if(near)for(let i=0;i<16;i++) {
    const a=i*.209-1.22
    b.at([5.35*Math.sin(a)-.38,.289+i%2*.131,-4.581*Math.cos(a)-1.18],[0,-a,0],()=>{
      b.at(ZERO,[i%2?1.134:.228,0,0],()=>{
        b.ring(ZERO,.385,.093,raw,11,[HALF,0,0],TAU,4)
      },[1.703,1,.79])
    })
  }
}

export function sculpture(s:Stage) {
  s.carve('statue',b=>b.at([0,pedestal,0],ZERO,()=>{
    mantle(b,s.near)
    b.at([.076,-.29,.242],[0,.068,0],()=>{
      visage(b,s.near)
      crown(b,s.near)
    })
    arm(b,s.near)
    book(b,s.near)
    feet(b,s.near)
  }))
  s.carve('flame',b=>b.at([0,pedestal,0],ZERO,()=>flame(b,s.near)))
}
