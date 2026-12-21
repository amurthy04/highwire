/**
 * Low Memorial Library, Columbia University, Morningside Heights.
 * Plan and heights: NYC OTI 2014 CityGML, DoITT 551695. See
 * tools/campus/columbiaSurvey.ts for the reproducible local conversion.
 * The open porch, rooms, bays and staircase are interpretations informed
 * by the designation reports and floor plan, not surveyed interiors.
 * https://s-media.nyc.gov/agencies/lpc/lp/0304.pdf
 * https://s-media.nyc.gov/agencies/lpc/lp/1118.pdf (floor plan, page 9)
 */
import type {Texture} from 'three'
import {Foundry} from '../harbor/surface'
import {libraryStone} from './columbiaFinish'
import {skyline} from './columbiaDistant'
import {Face,Model,Work} from './fabric'
import {upperLibrary} from './columbiaDome'
import {portico,closePortico} from './columbiaPortico'
import data from './columbiaSurvey.json'
import {plaza,closePlaza} from './columbiaPlaza'

export const lowSurvey=data
const grey=0xa19a90,granite=0xa9a295,limestone=0xcec3b0,sill=0xdecfba
const recess=0x837869,deep=0x655d54,shadow=0x4b443c
const outer=[
  [-29.23,-16.16],[-20.54,-16.16],[-16.77,-20.3],[-16.73,-29.12],
  [18.14,-29.06],[18.10,-20.24],[21.99,-15.88],[30.45,-15.87],
  [30.41,18.42],[21.73,18.42],[17.91,22.47],[17.82,31.2],
  [14.56,31.29],[14.54,31.87],[-14.11,31.92],[-14.09,31.11],
  [-16.6,31.12],[-16.56,22.30],[-20.52,18.44],[-29.2,18.43]
]
// The roof follows the cornice, the occupied shell steps back behind the
// colonnade. This leaves enough clearance for the player and chase camera.
const lower=outer.map(([x,z])=>[x,Math.min(z,26.815)])
const body=lower.filter((_,i)=>i<=11||i>=16)
const abutments=[[-16.6,-14.09],[14.56,17.82]]
const face=(a:number[],b:number[])=>{
  const w=Math.hypot(b[0]-a[0],b[1]-a[1])
  return {w,f:new Face((a[0]+b[0])/2,(a[1]+b[1])/2,(b[0]-a[0])/w,(b[1]-a[1])/w)}
}

function windowBay(g:Work,f:Face,u:number,w:number,detail:boolean,attic=false) {
  const {stone,panes,steel}=g
  const glass=(y:number,h:number,width:number,kind=7)=>{
    if(!detail){
      f.panel(stone,u,y-.09,width+.21,h+.18,.015,deep)
      f.pane(panes,kind,u,y,width,h,0,false,.036)
      f.box(stone,u,y-.066,.15,width+.253,.129,.341,sill)
    }else{
      for(const s of [-1,1]){
        f.box(stone,u+s*(width/2+.068),y+h/2,.123,.127,h+.046,.233,0xb3a794)
      }
      f.box(stone,u,y+h+.074,.172,width+.345,.154,.364,sill)
      f.box(steel,u,y+h*.642,.057,width,.078,.08,shadow)
    }
  }
  if(attic){
    glass(17.59,2.182,w*.774)
    return
  }
  glass(.66,2.132,w*.893,3)
  glass(4.56,4.262,w)
  glass(10.12,3.299,w*.992)
  if(!detail){
    f.box(stone,u,9.418,.113,w+.134,1.134,.208,0xafa18c)
  }else{
    f.panel(stone,u,9.13,w-.245,.579,.221,recess)
    f.panel(stone,u,9.192,w-.376,.453,.228,0xcfc2ad)
    f.box(stone,u,13.753,.146,w+.414,.226,.379,sill)
    for(const s of [-1,1])f.box(stone,u+s*(w/2+.226),8.887,.098,.155,9.622,.238,limestone)
  }
}

function wing(g:Work,f:Face,width:number,n:number,detail:boolean,from:number,step:number,front=false){
  const {stone}=g
  for(let j=0;j<n;j++){
    const u=from+j*step
    if(!front||Math.abs(u)>2.8)windowBay(g,f,u,n>3?1.7:1.6,detail)
    if(!front&&width>6)windowBay(g,f,u,n>3?1.7:1.6,detail,true)
  }
  if(n<2||front)return
  for(let j=0;j<=n;j++){
    const u=from+(j-.5)*step
    if(Math.abs(u)>width/2-.35)continue
    if(detail){
      f.box(stone,u,4.061,.163,1.041,.174,.427,sill)
      f.box(stone,u,13.877,.136,1.146,.269,.499,0xdbcbb2)
      f.box(stone,u,14.096,.172,1.243,.164,.548,sill)
    }else{
      f.box(stone,u,9.031,.081,.875,10.466,.338,0xd2c7b6)
    }
  }
}

function walls(g:Work,detail:boolean) {
  const {stone}=g
  for(let i=0;i<outer.length;i++) {
    const j=(i+1)%outer.length
    const {w,f}=face(outer[i],outer[j])
    const front=i===13
    if(!detail){
      // The upper front wall is parallel to the engraving plane. Both
      // faces are held back from the shallow relief and the incised letters.
      const a=front?new Face(.215,31.892,-1):f
      a.panel(stone,0,14.22,w+.028,6.787,0,limestone)
      const line=(y:number,h:number,d:number,tone:number)=>{
        a.box(stone,0,y,(d-.024)*.5,w+Math.min(d,.222),h,d+.045,tone)
      }
      line(14.329,.209,.173,sill)
      line(14.573,.279,.112,0xb7ac99)
      line(14.789,.135,.239,sill)
      if(front)line(15.493,1.24,.05,0xd7cdbb)
      line(16.186,.169,.168,0xd7c9b4)
      line(16.399,.259,.223,recess)
      line(16.664,.271,.395,sill)
      line(16.882,.147,.456,0xede3d2)
      line(17.051,.215,.158,0xb4a896)
      line(20.622,.213,.121,0xb9ab97)
      line(20.865,.284,.349,sill)
    }
    if(i>=11&&i<=15)continue
    const {w:width,f:b}=face(lower[i],lower[j])
    if(!detail){
      b.panel(stone,0,-1.17,width,4.823,0,granite)
      b.panel(stone,0,3.649,width,10.613,0,0xc1b5a3)
      b.box(stone,0,.173,.091,width+.107,.437,.229,grey)
      b.box(stone,0,3.206,.099,width+.121,.442,.241,0x928878)
      b.box(stone,0,3.583,.167,width+.217,.325,.465,sill)
      b.box(stone,0,3.841,.094,width+.136,.181,.195,limestone)
    }
    if(width>22)wing(g,b,width,9,detail,-13.942,3.4855)
    else if(width>7)wing(g,b,width,2,detail,-1.601,3.202)
    else if(width>4)wing(g,b,width,1,detail,0,0)
  }
  const front=new Face(.215,26.815,-1)
  if(!detail){
    front.panel(stone,0,-1.17,28.67,15.39,0,0xb8ac99)
    for(const [left,right] of abutments){
      const x=(left+right)/2,w=right-left
      stone.box(x,6.557,28.96,w,15.34,4.34,limestone)
      stone.box(x,1.18,28.96,w+.045,4.578,4.392,granite)
      stone.box(x,3.556,29.002,w+.34,.321,4.619,sill)
      stone.box(x,4.041,31.168,w-.299,.345,.19,limestone)
      stone.box(x,8.994,31.142,w-.492,9.586,.108,0xc2b8a7)
      stone.box(x,13.922,31.171,w-.243,.294,.184,sill)
    }
  }
  wing(g,front,34.41,9,detail,-11.448,2.862,true)
}

export function lowLibrary(){
  const m=new Model('Low Memorial Library',data,10,limestone)
  m.site.poly(body.flat(),-1.17,14.274)
  for(const [left,right] of abutments)m.site.prism(left,right,26.8,31.13,-1.17,14.274)
  walls(m.main,false)
  upperLibrary(m)
  portico(m)
  const alloy=new Foundry()
  plaza(m,alloy)
  let label:Texture|undefined
  const model=m.complete(g=>{
    walls(g,true)
    label=closePortico(m,g)
    closePlaza(m,g,alloy)
  })
  // Work.attach has copied the numeric arrays into typed buffers.
  // Release the temporary double-precision staging data on this busy tile.
  m.main=new Work()
  const finish=libraryStone()
  finish.apply(m.site.root)
  const lod=skyline(m,body,outer)
  const free=model.dispose,update=model.update
  let detailed=false
  model.update=(t,p)=>{
    update?.(t,p)
    if(p)lod(p.distanceToSquared(m.site.root.position))
    if(m.near.visible&&!detailed){
      finish.apply(m.near)
      detailed=true
    }
  }
  model.dispose=()=>{label?.dispose();alloy.dispose();finish.dispose();free?.()}
  return model
}
