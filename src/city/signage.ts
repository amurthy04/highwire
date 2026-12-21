import type {Building} from '../geo/types'
import {Batch, edges, groundPanel} from './geometry'
import {beam, STEEL,SILVER,BRONZE} from './metal'
import {hash,type BuildingPlan} from './style'
import {PLACARD} from './marquee'

export interface Facade {
  x:number; z:number; u:number; v:number; w:number; y:number; top:number
}

/** The LED panel closes the front of a large cabinet. A full steel plane
 * just behind it can break through the artwork from a block away. */
function cabinet(t:Batch,x:number,z:number,bottom:number,u:number,v:number,
  width:number,height:number,depth:number) {
  const w=width*.5,a=w+.087,back=-depth*.5,face=depth*.5+.024
  const low=bottom-.077,top=bottom+height,high=top+.077
  const wall=(l:number,d:number,r:number,e:number,y=low,end=high)=>
    t.wall(x+u*l-v*d,z+v*l+u*d,x+u*r-v*e,z+v*r+u*e,y,end,end,1,1,STEEL)
  wall(a,face,a,back)
  wall(a,back,-a,back)
  wall(-a,back,-a,face)
  wall(-a,face,-w,face)
  wall(w,face,a,face)
  wall(-w,face,w,face,low,bottom)
  wall(-w,face,w,face,top,high)
  t.top(x-v*.012,z+u*.012,high,u,v,2*a,face-back,STEEL)
  const k=t.size
  for(const [l,d] of [[-a,back],[a,back],[a,face],[-a,face]])
    t.vertex(x+u*l-v*d,low,z+v*l+u*d,0,-1,0,l>0?1:0,d>0?1:0,STEEL,.7)
  t.quad(k)
}

/** Place a luminous face on an unlit steel case. U goes left to right when
 * facing the screen. A double-sided blade faces traffic in both directions. */
function sign(t:Batch,x:number,z:number,bottom:number,u:number,v:number,
  width:number,height:number,depth:number,advert:number,kind:'shop'|'blade'|'billboard'='shop',mount=0) {
  const y=bottom+height
  const body=t.collider(x,z,bottom-.077,y+.077,u,v,width+.174,depth+.027)
  if(mount && body) {
    // On low, the artwork is the case front. The folded top plate runs
    // back to the wall, replacing the separate awning or blade brackets.
    const [ax,az,bx,bz,cx,cz,dx,dz]=body.points
    const blade=kind==='blade',h=body.height
    t.wall(dx,dz,cx,cz,body.base,h,h,1,1,64+advert)
    t.wall(bx,bz,ax,az,body.base,h,h,1,1,blade?64+advert:STEEL)
    t.wall(ax,az,dx,dz,body.base,h,h,1,1,STEEL)
    t.wall(cx,cz,bx,bz,body.base,h,h,1,1,STEEL)
    const back=mount-(blade?width+.174:depth+.027)*.5
    const a=blade?back:0,b=blade?0:back
    const top=t.size
    t.top(x-(u*a-v*b)*.5,z-(v*a+u*b)*.5,h,u,v,width+.174+a,depth+.027+b,STEEL)
    t.triangle(top+2,top+1,top)
    t.triangle(top+3,top+2,top)
    const cap=t.size
    for(let i=0;i<8;i+=2)
      t.vertex(body.points[i],body.base,body.points[i+1],0,-1,0,i===2||i===4?1:0,i>=4?1:0,STEEL,.7)
    t.quad(cap)
    return
  }
  const ax=u*width*.5,az=v*width*.5,dx=-v*(depth*.5+.024),dz=u*(depth*.5+.024)
  if(kind==='billboard')cabinet(t,x,z,bottom,u,v,width,height,depth)
  else t.box(x,z,bottom-.077,u,v,width+.174,depth,height+.154,STEEL,STEEL,1,1,true)
  t.wall(x+dx-ax,z+dz-az,x+dx+ax,z+dz+az,bottom,y,y,1,1,64+advert)
  if(kind==='blade') t.wall(x-dx+ax,z-dz+az,x-dx-ax,z-dz-az,bottom,y,y,1,1,64+advert)
  if(body && kind==='billboard') t.displays.push({...body,kind:'commercial',style:64+advert,displaySeed:t.seed})
}

/** Projecting canvas awnings, backlit shop signs, hotel blades and
 * suspended bronze-and-steel canopies over selected ground-level doors. */
export function frontage(t:Batch,f:Facade,b:Building,s:BuildingPlan,from:number,close:boolean,low=false) {
  const {x,z,u,v,w,y}=f
  if(s.floor0<2.9 || w<5.3 || s.style===24 || b.base>s.ground+.1)return
  const side=hash(b.id^Math.imul(from+1,98429))
  const door=groundPanel(s,side,false)
  const retail=door>=34 && door<=37
  const rnd=hash(b.id^Math.imul(from+1,171631))
  const cx=x+u*w*.5,cz=z+v*w*.5
  if(retail) {
    const awning=Math.min(5.63,w-.31)
    const height=Math.min(.91,s.floor0-.246-2.28)
    const depth=.86+rnd*.55
    const mx=cx-v*depth*.5,mz=cz+u*depth*.5
    if(!low)t.box(mx,mz,y-.28,u,v,awning+.12,depth,.17,STEEL,STEEL,1,1,true)
    sign(t,cx-v*depth,cz+u*depth,y-height-.18,u,v,awning,height,.19,16+door-34,'shop',low?depth:0)
    if(close && !low) for(const d of [-1,1]) {
      const a=awning*d*.439
      beam(t,cx+u*a,y+.63,cz+v*a,cx+u*a-v*depth,y-.206,cz+v*a+u*depth,.047,SILVER)
      t.box(mx+u*a,mz+v*a,y-.37,u,v,.46,.12,.13,97,97,1,1,true)
    }
  } else if(close && !low && (door===32 || door===33) && w>9 && s.h>18 && rnd<.48) {
    const span=Math.min(6.36,w*.51)
    const depth=1.72+rnd
    t.box(cx-v*depth*.5,cz+u*depth*.5,y-.65,u,v,span,depth,.236,STEEL,52,3,1,true)
    t.box(cx-v*depth,cz+u*depth,y-.627,u,v,span+.06,.09,.204,BRONZE)
    for(const d of [-1,1]) {
      const a=span*d*.423
      beam(t,cx+u*a,y+.94,cz+v*a,cx+u*a-v*depth,y-.535,cz+v*a+u*depth,.061,SILVER)
      t.box(cx+u*a-v,cz+v*a+u,y-.726,u,v,.12,.96,.077,97,97,1,1,true)
    }
  }
  if(s.h<8.7 || w<6.6 || !retail && s.style!==29 && (s.suburban || s.h<17 || rnd>.108))return
  if(retail && rnd>.53)return
  const blade=door===29?25:retail?([30,27,26,29][door-34]):rnd<.045?24:26+Math.floor(6*hash(b.id^378))
  const tall=blade===24
  const bh=tall?6.8:3.72
  const bw=tall?1.51:.99
  const level=tall?5.03:3.59
  if(s.h<bh+level)return
  const offset=Math.min(w*.37,w*.5-.96)
  const px=cx+u*offset,pz=cz+v*offset
  const reach=.43+bw*.5
  const base=b.base+level
  sign(t,px-v*reach,pz+u*reach,base,-v,u,bw,bh,.23,blade,'blade',low?reach:0)
  if(!low)for(const q of [.09,.91]) t.box(px-v*.365,pz+u*.365,base+bh*q,u,v,.15,.77,.109,STEEL)
}

type Stack = [number,number,number,number,number[][],number?]

// Billboard attachments on specific surveyed block faces along Broadway
// and Seventh Avenue. Each record stores building, edge, sill, cap,
// screen columns from bottom to top, and optional case width in metres.
// Slots 0–7 are portraits and 8–15 are landscape. Assign across the
// avenue and around each corner so nearby sightlines never share a slot.
const square:Stack[]=[
  [2139029509,2,5.16,79.67,[[12,3,PLACARD,1,10,4]],13.28],
  [2139029509,1,6.1,42.4,[[8,0,14],[5,15,2]]],
  [2139029509,3,6.3,45.8,[[5,15,2],[8,0,14]]],
  [2139029508,2,80.3,110.6,[[11,5,13]],14.6],
  [2155807033,0,10.,74.1,[[14,1,11,3]],20.3],
  [2155807033,1,19.9,38.6,[[5],[2],[4]]],
  [2155807189,9,5.7,19.8,[[15],[13]]],
  [2155807191,16,20.3,38.2,[[10],[8]]],
  [2155813050,12,8.,45.,[[0,12],[7,15]]],
  [2155807889,3,11.,39.,[[6,12]]],
  [2155814280,0,5.,13.6,[[8]]],
  [2155813838,0,6.1,18.,[[10]]],
  [2155809035,1,5.2,19.4,[[9]]],
  [2155809033,1,20.2,34.7,[[13]]],
  [2155818962,8,11.2,40.,[[5]]],
  [2155807639,3,5.1,34.2,[[2,11]]],
  [2139029697,3,6.5,39.,[[3,13],[4,14]]],
  [2139029696,3,5.8,33.8,[[8,6]]],
  [2155807070,1,5.,19.3,[[15],[10],[12]]],
  [2155807068,1,21.1,49.,[[1]]],
  [2139029565,17,27.,31.8,[[13],[14],[11],[10]]],
  [2139029568,4,5.2,24.63,[[2],[0],[7]]],
  [2155815891,13,5.,17.8,[[9],[15]]],
  [2155815891,12,5.8,17.7,[[11]]],
  [2139030197,7,7.,45.3,[[10,15],[13,4],[12,7],[6,8]]],
  [2155806993,1,5.1,24.9,[[5],[0],[2],[6]]],
  [2155807702,1,25.6,45.,[[14],[8]]],
  [2139031327,4,7.9,42.6,[[11,6]]],
  [2139031334,11,8.1,39.8,[[7,13]]],
  [2139029579,3,5.1,23.4,[[9],[4]]]
]
const cases=new Map<number,Stack[]>()
for(const lane of square) {
  const list=cases.get(lane[0])
  if(list)list.push(lane)
  else cases.set(lane[0],[lane])
}

function ball(t:Batch,cx:number,cz:number,base:number,u:number,v:number) {
  const pole=base+8.57
  t.box(cx,cz,base,u,v,1.94,1.94,1.2,STEEL)
  t.box(cx,cz,base+.64,u,v,.23,.23,10.52,SILVER)
  for(const d of [-1,1]) {
    beam(t,cx+u*d*3,base,cz+v*d*3,cx,pole-2.4,cz,.143,STEEL)
    beam(t,cx-v*d*3,base,cz+u*d*3,cx,pole-2.4,cz,.143,STEEL)
  }
  const point=(i:number,j:number,material:number)=>{
    const a=i*Math.PI/10,e=j*Math.PI/12
    const x=Math.sin(a)*Math.cos(e),z=Math.cos(a)*Math.cos(e),y=Math.sin(e)
    t.vertex(cx+x*1.876,pole+y*1.876,cz+z*1.876,x,y,z,i/20,j/12+.5,material)
  }
  for(let j=-6;j<6;j++)for(let i=0;i<20;i++) {
    const k=t.size,m=(i+j)%3===0?99:(i+j)%2===0?98:101
    point(i,j,m); point(i+1,j,m); point(i+1,j+1,m); point(i,j+1,m)
    t.quad(k)
  }
}

export function billboardCases(t:Batch,b:Building,s:BuildingPlan) {
  const stack=cases.get(b.id)
  if(!stack)return
  t.seed=s.seed
  t.tint=0xffffff
  if(b.id===2139029508)ball(t,s.cx,s.cz,b.height,s.nx,s.nz)
  edges(b,(from,to,inner)=>{
    if(inner)return
    const spec=stack.find(caseInfo=>caseInfo[1]===from)
    if(!spec)return
    const [, ,min,max,columns,width]=spec
    const x=b.points[2*from],z=b.points[2*from+1]
    const dx=b.points[2*to]-x,dz=b.points[2*to+1]-z
    const len=Math.hypot(dx,dz)
    const h0=Math.max(b.base,s.ground+min),h1=Math.min(b.height+.16,s.ground+max)
    if(len<4 || h1-h0<3)return
    const u=dx/len,v=dz/len
    const w=width??(len-.39)
    const cw=w/columns.length
    const px=x+dx*.5,pz=z+dz*.5
    const nx=-v,nz=u
    const depth=width?1.04:.81
    const offset=.096+depth*.5
    for(let i=0;i<columns.length;i++) {
      const stack=columns[i],a=(i+.5)*cw-w*.5
      const cx=px+nx*offset+u*a,cz=pz+nz*offset+v*a
      const units=stack.reduce((n,slot)=>n+(slot<8?1.64:.56),0)
      let bottom=h0
      for(const slot of stack) {
        const height=(h1-h0)*(slot<8?1.64:.56)/units
        // A few surveyed returns are only 3–5 m wide and several storeys
        // tall. Use upright lettering on their entire light boxes.
        const narrow=cw<height*.4
        const ad=narrow?(height<16?26:height<23?24:nz>.65?31:30):slot
        t.seed=Math.floor(256*hash(b.id^Math.imul(from*17+i,17941)^Math.round(bottom*16)))
        sign(t,cx,cz,bottom+.129,u,v,cw-.258,height-.258,depth,ad,'billboard')
        t.seed=s.seed
        if(height>5) {
          t.box(cx+nx*depth*.52,cz+nz*depth*.52,bottom+.051,u,v,cw-.096,.117,.077,
            ad%3===0?98:ad%3===1?97:99)
        }
        bottom+=height
      }
    }
    for(const d of [-.5,.5]) {
      const cx=px+u*w*d,cz=pz+v*w*d
      t.box(cx+nx*.39,cz+nz*.39,h0,u,v,.22,.97,h1-h0,STEEL)
      t.box(cx+nx*(depth+.126),cz+nz*(depth+.126),h0,u,v,.084,.103,h1-h0,d>0?99:98)
    }
  })
}
