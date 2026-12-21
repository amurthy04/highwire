/**
 * The openings reference the same thousandths-of-a-bay coordinates as
 * tools/city/facades.py (origin at top left). Depth is in millimetres,
 * measured from the existing glazed plane. Fronts can retain the exact
 * texture crop of their parent while returns use the exposed edge finish.
 */
import {PALE,STEEL,STONE,SILVER,BRONZE} from './metal'

export interface Cut {
  l:number;t:number;r:number;b:number
  front:number; back:number
  face:number; side:number
  taper:number; tint:number; angle?:number
}
export type Sections=[Cut[],Cut[],Cut[]]
type Opening=[number,number,number,number]
const BLACK=0xacaeaf, IRON=0xc6c4bf, WHITE=0xffffff
const held=new Map<number,Sections>()

/** Only rectangular wall runs can take the repeating hardware. Solid side
 * walls and service shafts must never acquire invented windows. */
export function articulated(style:number){
  return style>=0&&style<=26 || style>=32&&style<=39
}

export function joinery(style:number):Sections {
  const cached=held.get(style)
  if(cached)return cached
  const groups:Sections=[[],[],[]]
  const cast=style<=7,brick=style>=8&&style<=15
  const stone=cast?PALE:STONE
  const jamb=brick&&style!==10&&style!==14?61:stone
  const plane=cast?157:brick?131:112
  // Taper modes are 1 for a post, 2 for a rail, 3 for a fitting and 0 for
  // a textured panel. Thin members narrow as they meet their baked image.
  function part(tier:number,l:number,t:number,r:number,b:number,front:number,face=style,side=face,
      taper=0,back=0,tint=0,angle?:number) {
    l=Math.max(0,l);r=Math.min(1000,r)
    t=Math.max(0,t);b=Math.min(1000,b)
    if(l>=r||t>=b||front<=back)return
    groups[tier].push({l:l*.001,t:t*.001,r:r*.001,b:b*.001,
      front:front*.001,back:back*.001,face,side,taper,tint,angle})
  }
  function post(tier:number,u:number,w:number,top:number,bottom:number,z:number,metal=STEEL,paint=IRON,back=0){
    part(tier,u-w*.5,top,u+w*.5,bottom,z,metal,metal,1,back,paint)
  }
  function rail(tier:number,v:number,h:number,left:number,right:number,z:number,metal=STEEL,paint=IRON,back=0){
    part(tier,left,v-h*.5,right,v+h*.5,z,metal,metal,2,back,paint)
  }
  // Sweep the masonry around every opening. The exposed side, soffit and
  // sill of a cutout are the actual inner faces of these solid courses.
  function wall(openings:Opening[],depth=plane,finish=jamb) {
    const cuts=[...new Set([0,1000,...openings.flatMap(o=>[o[1],o[3]])])].sort((a,b)=>a-b)
    for(let i=1;i<cuts.length;i++){
      const top=cuts[i-1],bottom=cuts[i]
      let x=0
      for(const [l,t,r,b] of openings){
        if(t>=bottom||b<=top)continue
        if(l>x)part(0,x,top,l,bottom,depth,style,finish)
        x=r
      }
      if(x<1000)part(0,x,top,1000,bottom,depth,style,finish)
    }
  }
  function sash(open:Opening,cols=1,rows=2,metal=STEEL,thick=18) {
    const [l,t,r,b]=open
    const color=metal===STEEL?BLACK:WHITE
    const w=Math.max(9,thick*.68)
    for(const x of [l+.5*thick,r-.5*thick])post(1,x,thick,t,b,66,metal,color)
    for(const y of [t+.5*w,b-.5*w])rail(1,y,w,l+thick,r-thick,66,metal,color)
    for(let i=1;i<cols;i++)post(1,l+(r-l)*i/cols,Math.min(15,w),t+w,b-w,48,metal,color)
    for(let i=1;i<rows;i++)rail(1,t+(b-t)*i/rows,Math.min(14,w),l+thick,r-thick,56,metal,color)
    // A separate stop, sitting proud of the moving sash.
    for(const x of [l+thick*.72,r-thick*.72])post(2,x,5.7,t,b,77,metal,WHITE,64)
  }
  function sill(left:number,right:number,y:number,rich=false) {
    part(0,left-23,y,right+23,y+35,plane+85,style,PALE,2)
    rail(1,y+6,10,left-28,right+28,plane+111,PALE,WHITE,plane+24)
    if(rich)for(const x of [left+8,right-8]){
      part(2,x-19,y+35,x+19,y+63,plane+54,stone,stone,3,plane-1)
      part(2,x-15,y+63,x+15,y+78,plane+31,stone,stone,3,plane-1)
    }
  }
  function lintel(left:number,right:number,y:number){
    part(0,left-16,y-44,right+16,y+2,plane+47,style,STONE,2)
    rail(1,y-50,13,left-29,right+29,plane+84,PALE,WHITE,plane-2)
    const x=(left+right)/2
    part(2,x-33,y-58,x+33,y+7,plane+65,PALE,STONE,3,plane+18)
  }
  function arch(l:number,r:number,apex:number,b:number,depth:number){
    const x=(l+r)*.5,radius=(r-l)*.5,y=apex+depth
    for(const edge of [l-13,r+13])post(0,edge,36,y,b,plane+38,PALE,WHITE)
    rail(0,y,17,l,r,66)
    post(1,x,17,y,b,72)
    rail(1,y+.48*(b-y),11,l,r,53)
    // Inclined voussoirs around the fanlight. A fixed physical depth
    // avoids stretching their keystones on unusually wide window bays.
    const count=depth<95?7:11
    for(let i=0;i<count;i++){
      const a=(i+.5)*Math.PI/count
      const u=x+(radius+13)*Math.cos(a),v=y-(depth+14)*Math.sin(a)
      const w=Math.hypot((radius+13)*Math.sin(a),(depth+14)*Math.cos(a))*Math.PI/count
      part(1,u-w*.49,v-16,u+w*.49,v+16,plane+43,PALE,STONE,2,0,WHITE,
        Math.atan2((depth+14)*Math.cos(a),(radius+13)*Math.sin(a)))
    }
    part(2,x-25,apex-49,x+25,apex+7,plane+55,PALE,STONE,3)
    sill(l,r,b)
  }
  function pull(x:number,y:number,end:number) {
    // The back of the handle stands clear of the glass, on two collars.
    post(1,x,8.2,y,end,115,BRONZE,WHITE,77)
    for(const v of [y+11,end-11]){
      part(1,x-6,v-7,x+6,v+7,92,BRONZE,BRONZE,3)
      part(2,x-8,v-11,x+8,v+11,22,STEEL,BRONZE,3)
    }
  }
  function threshold(l:number,r:number){
    rail(0,991,18,l-10,r+10,237,STONE,WHITE)
    rail(1,978,10,l,r,171,SILVER,IRON)
    rail(2,992,6,l-12,r+12,251,PALE,WHITE,208)
  }

  if(style<=3){
    const w=[220,120,284,130][style],n=style%2?2:1
    const opening:Opening=[w+3,314,997-w,972]
    // Stone piers, recessed fluted spandrel, bronze drip and metal sash.
    for(const x of [0,1000-w+28])part(0,x,0,x+w-28,1000,178,style,STONE)
    part(0,w-28,0,1028-w,312,82,style,STEEL)
    rail(0,306,14,w-26,1026-w,137,BRONZE)
    rail(0,985,25,w-25,1025-w,182,stone,WHITE)
    sash(opening,n,2)
    const count=[11,13,9,7][style]
    for(let i=0;i<count;i++)post(2,w+40+(920-2*w)*i/(count-1),12,54,270,108,style===2?SILVER:BRONZE,IRON,80)
  }else if(style===4||style===7||style===9||style===26){
    const heads=style===4?[[222,778,116,846,198]]:style===7?[[96,457,164,857,149],[543,904,164,857,149]]:
      style===9?[[251,749,122,844,66]]:[180,408,636].map(x=>[x,x+184,162,800,90])
    wall(heads.map(([l,r,t,b])=>[l,t,r,b]))
    for(const [l,r,t,b,d] of heads)arch(l,r,t,b,d)
  }else if(style===5||style===6){
    const holes:Opening[]=style===5?[[139,152,861,828]]:[[119,173,471,828],[530,173,882,828]]
    wall(holes)
    for(const opening of holes)sash(opening,style===5?3:2,style===5?1:3)
    if(style===6)lintel(112,888,142)
    sill(style===5?118:93,style===5?882:907,style===5?840:858,true)
  }else if(style>=8&&style<=15){
    if(style===12||style===13||style===14){
      const holes:Opening[]=style===12?[[98,149,902,881]]:
        style===13?[[112,218,455,801],[545,218,888,801]]:[[99,196,901,869]]
      wall(holes)
      for(const h of holes)sash(h,style===12?5:style===13?1:3,style===12?4:2,style===14?SILVER:STEEL,15)
      if(style===12)part(0,44,115,956,143,174,style,STEEL,2)
      if(style===13)lintel(105,895,205)
      if(style===14)part(0,0,40,1000,110,189,style,PALE,2)
      const [l,r,y]=style===12?[95,905,884]:style===13?[109,891,805]:[102,898,872]
      sill(l,r,y,style===13)
    }else{
      const x=style===8?254:style===10?235:style===11?276:173
      const opening:Opening=[x,179,1000-x,816]
      wall([opening])
      sash(opening,style===10||style===15?2:1,2,style===10||style===15?PALE:STEEL,24)
      const rich=style===8||style===10
      if(rich)lintel(x,1000-x,175)
      else part(0,x-32,126,1032-x,173,plane+44,style,STONE,2)
      sill(x,1000-x,815,rich)
      if(style===11){
        post(1,80.5,27,0,1000,plane+91,STEEL,IRON,plane+9)
        for(const v of [202,797])rail(2,v,15,52,110,plane+105,STEEL,WHITE,plane-1)
      }else if(style===15){
        part(1,174,549,482,800,164,style,STEEL)
        for(let v=567;v<784;v+=20)rail(2,v,9,192,464,180,STEEL,IRON,158)
      }
    }
  }else if(style>=16&&style<24){
    const j=style-16,metal=[STEEL,SILVER,STEEL,SILVER,STEEL,STEEL,BRONZE,SILVER][j]
    const count=[1,2,2,3,1,2,2,2][j]
    const bar=[15,24,14,13,15,14,21,15][j]
    const y=[211,318,247,247,119,253,377,295][j]
    const pier=[13,27,49,10,10,29,19,82][j]
    // Pressure plates, shadow-box panel and horizontal flashings.
    if(j===2||j===3||j===5||j===7)
      part(0,0,0,1000,y-8,j===5?92:123,style,metal,2)
    for(const x of [0,1000-pier])part(0,x,0,x+pier,1000,147,style,metal,1)
    for(let i=1;i<count;i++)post(0,i*1000/count,bar,0,1000,94,metal,WHITE)
    rail(0,y,17,0,1000,137,metal,WHITE)
    rail(1,990,19,0,1000,107,metal,WHITE)
    if(j===2||j===4||j===7)rail(1,j===2?622:j===4?728:717,12,0,1000,75,metal,WHITE)
    for(let i=1;i<count;i++)post(2,i*1000/count,bar*.48,0,1000,110,metal,WHITE,93)
    rail(2,y-5,4,0,1000,149,SILVER,WHITE,134)
    if(j===5)for(let v=11;v<230;v+=25)rail(2,v,10,35,965,115,STEEL,IRON,89)
  }else if(style===24||style===25){
    const win:Opening=[308,185,692,795]
    wall([win],94,PALE)
    sash(win,2,4,PALE,22)
    for(const x of [82,728])part(1,x,190,x+190,780,145,style,STEEL,1)
    // Their thick sills are already part of house() in the roof pass.
    rail(1,489,16,308,692,96,PALE,WHITE)
  }else if(style===32||style===33){
    const win:Opening=[46,90,954,979],metal=style===32?BRONZE:SILVER
    wall([win],181,style===32?STONE:STEEL)
    for(const x of [58,273,500,727,942])post(0,x,x===500?15:20,90,977,78,STEEL,BLACK)
    rail(0,339,17,54,946,92,metal,WHITE)
    rail(0,950,24,56,944,82,metal,WHITE)
    rail(1,365,20,260,740,109,metal,WHITE)
    part(0,0,28,1000,82,232,style,metal,2)
    for(const x of [458,541])pull(x,523,772)
    threshold(278,722)
    for(const x of [270,730])for(const v of [413,868])
      part(2,x-7,v-17,x+7,v+17,87,SILVER,BRONZE,3,68)
  }else if(style>=34&&style<=37){
    const win:Opening=[64,326,658,874],door:Opening=[681,326,925,973]
    wall([win,door],124,STEEL)
    sash(win,2,1)
    sash(door,1,1)
    part(0,36,69,964,282,170,style,STEEL,2)
    rail(0,292,16,42,958,222,BRONZE,WHITE)
    rail(0,887,24,48,672,183,STEEL,WHITE)
    threshold(682,928)
    pull(712,566,795)
    part(1,715,495,885,541,47,style,BRONZE,3)
    for(const u of [76,271,466])part(2,u,905,u+172,960,152,style,STEEL,3,114)
  }else if(style===38||style===39){
    const wood=style===39
    const win:Opening=wood?[116,225,456,782]:[86,195,558,833]
    const door:Opening=wood?[572,174,862,988]:[634,155,917,976]
    wall([win,door],129,wood?PALE:STONE)
    sash(win,2,wood?4:2,wood?PALE:STEEL)
    sill(win[0],win[2],win[3],true)
    for(const x of [door[0]-14,door[2]+14])post(0,x,27,door[1]-12,978,186,PALE,WHITE)
    lintel(door[0]-22,door[2]+22,door[1]-4)
    threshold(door[0],door[2])
    const left=wood?590:669
    for(const x of [left,left+(wood?136:113)]){
      if(wood)sash([x,212,x+116,528],2,3,BRONZE,10)
      for(const [v,h] of wood?[[568,352]]:[[309,324],[658,281]])
        part(1,x,v,x+(wood?116:98),v+h,39,style,BRONZE,3)
    }
    const x=wood?598:676
    part(1,x-9,605,x+9,661,102,BRONZE,BRONZE,3)
    if(!wood)part(1,934,447,974,586,210,style,BRONZE,3,112)
  }
  held.set(style,groups)
  return groups
}
