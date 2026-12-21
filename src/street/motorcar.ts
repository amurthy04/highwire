import * as T from 'three'
import { TAU, clamp, mix, smooth } from './math'
import { Sculpt, cross, dot, minus, norm, times, type V3 } from './sculpt'
import {castWheel,projector,lightBar,brightwork,beltTrim} from './motorDetail'
import {fitCabin} from './motorCabin'

/** Close and mid-road passenger vehicles. Each surface is built once per
 * class, with a shared tangent through the paint, rubber and glass boundaries.
 * All three families use the same axes as traffic (front points down -Z). */
export interface Dimensions {width:number; length:number; height:number; wheel:number; axle:number}
export type Finish = readonly [rgb:number,tag:number]
type Surface = (u:number,v:number)=>V3
type Coating = (u:number,v:number)=>Finish
type Form = {
  // Paint receives its colour per instance, freeing three channels for
  // signed distances to the narrow shut lines on the stamped panel.
  channels?:(u:number,v:number,p:V3)=>V3
  edge?:(u:number,v:number,n:V3)=>V3
}
const panel:Finish=[0xffffff,1], glass:Finish=[0x182933,2], chrome:Finish=[0x9ba9b2,3]
const polished:Finish=[0xb7bfc5,3],rubber:Finish=[0x12161a,0],dark:Finish=[0x25292b,0]
const beam:Finish=[0xc1cece,4],brake:Finish=[0xfb2f1f,5],turn:Finish=[0xf89c3a,7]
const lens:Finish=[0x8b151e,8],obsidian:Finish=[0x171e23,9],optic:Finish=[0x455369,9]
const rearGlass:Finish=[0x13242b,10],sideGlass:Finish=[0x121e24,11]
const panelSeam:Finish=[0xffffff,12],silvered:Finish=[0x909ea7,13]
const tread:Finish=[0x171a1d,0],tire:Finish=[0x272a2c,0],shoe:Finish=[0x3d4347,0]
const upper:V3=[0,1,0],lower:V3=[0,-1,0],back:V3=[0,0,1],nose:V3=[0,0,-1]
const steps=(n:number)=>Array.from({length:n+1},(_,i)=>i/n)
const flat=[0,1]

/** Indexed patches avoid six independent vertices per quad and keep curved
 * reflections continuous. Only a change of material splits a shared edge. */
export class Shell {
  private pos:number[]=[]
  private normal:number[]=[]
  private trim:number[]=[]
  private axle:number[]=[]
  private indices:number[]=[]
  private colors=new Map<number,T.Color>()
  readonly fittings=new Sculpt()
  private hingeY=0
  private hingeZ=0
  hinge(y=0,z=0) {
    this.hingeY=this.fittings.hingeY=y
    this.hingeZ=this.fittings.hingeZ=z
  }

  private add(p:V3,n:V3,finish:Finish) {
    let c=this.colors.get(finish[0])
    if(!c) {c=new T.Color(finish[0]);this.colors.set(finish[0],c)}
    const j=this.pos.length/3
    this.pos.push(...p)
    this.normal.push(...n)
    this.trim.push(c.r,c.g,c.b,finish[1])
    this.axle.push(this.hingeY,this.hingeZ)
    return j
  }

  patch(us:number[],vs:number[],sample:Surface,coat:Finish|Coating,out:V3|Surface,wrap=false,form?:Form){
    const m=us.length,n=vs.length
    const verts=vs.flatMap(v=>us.map(u=>sample(u,v)))
    const normals=verts.map((p,k)=>{
      const i=k%m,j=Math.floor(k/m)
      const guide=typeof out==='function'?out(us[i],vs[j]):out
      const x=minus(i<m-1?verts[k+1]:wrap?verts[k-m+2]:p,i?verts[k-1]:wrap?verts[k+m-2]:p)
      const y=minus(j<n-1?verts[k+m]:p,j?verts[k-m]:p)
      const axis=cross(x,y)
      if(dot(axis,axis)<1e-19)return norm(guide)
      const normal=norm(dot(axis,guide)<0?times(axis,-1):axis)
      return form?.edge?form.edge(us[i],vs[j],normal):normal
    })
    const ids=new Int32Array(verts.length)
    const kinds:Finish[]=[]
    const index=(k:number,f:Finish)=>{
      if(kinds[k]!==f) {
        kinds[k]=f
        ids[k]=this.add(verts[k],normals[k],f)
        if(form?.channels){
          const d=form.channels(us[k%m],vs[Math.floor(k/m)],verts[k])
          const base=ids[k]*4
          this.trim[base]=d[0];this.trim[base+1]=d[1];this.trim[base+2]=d[2]
        }
      }
      return ids[k]
    }
    for(let j=0;j<n-1;j++)for(let i=0;i<m-1;i++) {
      const u=(us[i]+us[i+1])*.5,v=(vs[j]+vs[j+1])*.5
      const f=typeof coat==='function'?coat(u,v):coat
      const k=i+j*m
      const a=index(k,f),b=index(k+1,f),c=index(k+m+1,f),d=index(k+m,f)
      const face=cross(minus(verts[k+1],verts[k]),minus(verts[k+m],verts[k]))
      if(dot(face,normals[k])<0)this.indices.push(a,c,b,a,d,c)
      else this.indices.push(a,b,c,a,c,d)
    }
  }
  /** Narrow formed channel, on an already curved panel. */
  strip(count:number,inner:(t:number)=>V3,outer:(t:number)=>V3,coat:Finish,guide:V3) {
    this.patch(steps(count),flat,(u,v)=>v?outer(u):inner(u),coat,guide)
  }
  build() {
    const extra=this.fittings.geometry(true)
    const base=this.pos.length/3
    const geom=new T.BufferGeometry()
    for(const [name,data] of [['position',this.pos],['normal',this.normal],['trim',this.trim],['axle',this.axle]] as const) {
      const attr=extra.getAttribute(name)
      const combined=new Float32Array(data.length+attr.array.length)
      combined.set(data);combined.set(attr.array,data.length)
      geom.setAttribute(name,new T.BufferAttribute(combined,attr.itemSize))
    }
    for(const j of extra.index!.array)this.indices.push(j+base)
    extra.dispose()
    geom.setIndex(this.indices)
    geom.computeBoundingSphere()
    return geom
  }
}

// One manufactured belt runs from bumper to bumper. The cowl, roof and
// glazing meet at precisely the same stations, even on the lower mesh.
export function motorcar(type:number,details:Dimensions,close:boolean,fitted=false) {
  const g=new Shell(),f=g.fittings
  const {wheel:r,axle, height:h}=details,w=details.width*.5,l=details.length*.5
  const utility=type===2,cab=type===1
  // Sample additional stations on the original curves. Retaining every
  // existing knot keeps belt creases and glass edges in register at LOD.
  const refine=(a:number[],width:number)=>!fitted?a:
    a.flatMap((x,i)=>i>0&&x-a[i-1]>width?[(x+a[i-1])*.5,x]:[x])
  const sill=utility?.208:.157
  const arch=r+(utility?.058:.044)
  const doorFront=-(utility?.508:cab?.598:.567)*l,doorRear=l*(utility?.812:cab?.755:.725)
  const canopyFront=-(utility?.231:cab?.216:.168)*l,canopyRear=l*(utility?.686:cab?.414:.337)
  const belt=(z:number)=>{
    const t=clamp((z+l)/(2*l))
    const y=utility?1.026:cab?.958:.928
    const front=utility?.827:cab?.787:.733,rear=utility?1.08:cab?.998:.935
    return y+.123*(t-.24) +.029*Math.sin(Math.PI*t)-
      (y-front-.030)*smooth(.53,1.,-z/l)**1.72-
      (y-rear+.093)*smooth(.655,1.,z/l)**1.45
  }
  // Quarter panels tighten only beyond the wheel centreline. Do not deform
  // the spinning tire with a generic corner or roof warp.
  const tip=(z:number)=>{
    const start=utility&&z>0?.813:.768
    return clamp((Math.abs(z)/l-start)/(1-start))
  }
  const gauge=(z:number)=>w*(1-(z<0?.152:.111)*tip(z)**3)
  const stem=(z:number)=>gauge(z)*.924
  const edge=(z:number,v:number)=>{
    const base=mix(.905,.983,smooth(0,.16,v))+.015*Math.sin(Math.PI*v)
    const cove=.011*smooth(.28,.61,v)*(1.-smooth(.62,.739,v))
    const crown=.018*smooth(.674,.79,v)-.078*smooth(.82,1,v)
    const rise=Math.abs(Math.abs(z)-axle)
    const flare=.014*(1.-smooth(.31,.78,rise))*smooth(.22,.65,v)*(1.-smooth(.77,1,v))
    return v===1?stem(z):gauge(z)*(base-cove+crown+flare)
  }
  const cap=(z:number,x:number,v:number)=>{
    const curl=.073*x*x+.062*x**6
    const rake=.052*smooth(.76,1,v)+.086*(1.-smooth(0,.22,v))+.019*(1.-smooth(.22,.36,v))
    return z-Math.sign(z)*(tip(z)**2*(1.58-.58*tip(z)))*(curl+rake)
  }
  const baseAt=(z:number)=>sill+.034*tip(z)
  const flank=(side:number,z:number,y:number,proud=0):V3=>{
    const v=clamp((y-baseAt(z))/(belt(z)-baseAt(z)))
    return [side*(edge(z,v)+proud),y,cap(z,1,v)]
  }
  const deckCrown=(x:number)=>1-x*x
  const face=(end:number,x:number,v:number,lead=0):V3=>{
    const z=end*l
    return [edge(z,v)*x, mix(baseAt(z),belt(z),v)+deckCrown(x)*.046*smooth(.58,1,v),
      cap(z,x,v)+end*lead]
  }
  const lateral=close?refine([0,.106,.177,.32,.632,.731,.814,.904,.97,1],.078):
    [0,.214,.814,1]
  const frontTracks=close?refine([-1,-.959,-.916,-.868,-.691,-.413,-.211,0,.211,.413,.691,.868,.916,.959,1],.097):
    [-1,-.893,0,.893,1]
  if(fitted) {
    frontTracks.push(-.987,.987,-.977,.977)
    frontTracks.sort((a,b)=>a-b)
  }
  const winRows=close?refine([0,.063,.28,.554,.792,.907,.956,1],.094):[0,.105,.87,1]
  const sideCols=close?refine([0,.032,.069,.135,.27,.45,.466,.524,.692,.735,.757,.869,.907,.944,1],.063):
    [0,.068,.452,.521,.793,.875,1]
  const cabinEnd=(end:number,t:number)=>end<0?mix(doorFront,canopyFront,t):mix(doorRear,canopyRear,t)
  const railZ=(u:number,t:number)=>mix(cabinEnd(-1,t),cabinEnd(1,t),u)
  const canopyBase=(u:number)=>railZ(u,0)
  const transom=(u:number,t:number)=>{
    const wide=mix(utility?.767:.725,utility?.777:.732,u)+.029*Math.sin(Math.PI*u)
    return mix(stem(canopyBase(u)),w*wide,.66*t+.34*t*t)
  }
  const roofline=(u:number)=>h-.075+.038*Math.sin(Math.PI*u)-.017*(1-u)**4
  const railY=(u:number,t:number)=>{
    const y=mix(belt(canopyBase(u)),roofline(u),t)
    // Turn the glass into the roof with eased reflected tangents.
    return y+(.061-.013*u)*t*(1.-t)+.167*(t**5)*(1.-t)
  }
  const sideWindow=(s:number,u:number,t:number,proud=0):V3=>
    [s*(transom(u,t)+proud),railY(u,t),railZ(u,t)]
  const wind=(end:number,x:number,t:number,lead=0):V3=>{
    const u=end<0?0:1
    const strength=deckCrown(x)
    const d=mix(end<0?.166:utility?.063:.140,.071,t)
    const crown=mix(.057,.069,t)
    return [x*transom(u,t),railY(u,t)+strength*crown+.68*lead,
      cabinEnd(end,t)+end*(strength*d+lead)]
  }
  const lid=(end:number,x:number,t:number,lift=0):V3=>{
    const edgeZ=end<0?doorFront:doorRear
    const z=mix(edgeZ,end*l,t)
    const crown=deckCrown(x)
    const start=end<0?.166:utility?.063:.140
    const crease=.010*(smooth(.56,.707,Math.abs(x))-smooth(.711,.858,Math.abs(x)))
    return [x*stem(z),belt(z)+crown*mix(.057,.046,t)+Math.sin(Math.PI*t)*crease+lift,
      cap(z,x,1)+end*start*crown*(1-t)]
  }

  // Resolve both patches at a rounded bumper corner with the same normal.
  // The rolled edge only covers the last two centimetres of each panel.
  const rolled=(side:number,end:number,n:V3)=>norm([side*.70,n[1],end*.714])
  for(const end of [-1,1]) {
    const outward:V3=[0,0,end]
    const hatch=utility&&end===1
    const hoodRows=close?(hatch?[0,.31,.612,.83,1]:[0,.163,.35,.56,.718,.83,.919,.966,1]):[0,.56,.858,1]
    g.patch(frontTracks,lateral,(x,v)=>face(end,x,v),
      (x,v)=>v<.108||utility&&v<.164?dark:panel,outward,false,
      fitted?{edge:(x,v,n)=>Math.abs(x)===1?rolled(x,end,n):n}:undefined)
    g.patch(frontTracks,refine(hoodRows,.094),(x,t)=>lid(end,x,t),panel,upper,false,
      fitted?{channels:(x,t)=>[(x+.781)*w,(x-.781)*w,1]}:undefined)
    g.patch(frontTracks,winRows,(x,t)=>wind(end,x,t),(x,t)=>{
      if(Math.abs(x)>.929 || t>.95)return panel
      if(Math.abs(x)>.888||t<.077||t>.916)return rubber
      return end<0?glass:rearGlass
    },[0,.62,end])
    if(!close)continue
    for(const s of [-1,1]) {
      // A tight shadow line at the two panel breaks.
      if(!fitted)g.strip(8,t=>lid(end,s*.777,t,.0034),t=>lid(end,s*.785,t,.0034),panelSeam,upper)
      g.strip(7,t=>wind(end,s*.924,t,.0024),t=>wind(end,s*.938,t,.0024),chrome,[0,.58,end])
    }
    if(end<0) {
      for(const u of [-.708,-.053]) {
        const pivot=wind(end,u+.33,.07,.014)
        f.tube(pivot,wind(end,u+.244,.138,.016),.009,.007,0x161a1e,0,5,false)
        for(let j=0;j<4;j++){
          const p=(x:number)=>wind(end,u+.587*x,.123+.049*x,.015)
          f.tube(p(j/4),p((j+1)/4),.007,.007,0x15181a,0,4,false)
        }
      }
    }else{
      // The rear heating traces are filtered on the glass in motorFinish.
      const y=h-.087
      if(hatch){
        f.tube([-.583,y+.027,canopyRear-.034],[.583,y+.027,canopyRear-.034],.044,.044,0xffffff,1,8)
        f.box(0,y+.026,canopyRear+.016,.46,.019,.038,0xca261d,5)
      }else{
        g.strip(5,x=>wind(end,.43*x-.215,.819,.009),x=>wind(end,.43*x-.215,.86,.009),brake,[0,.8,1])
      }
    }
  }

  const roof=(x:number,u:number,raise=0):V3=>{
    const crown=deckCrown(x)
    const d=Math.cos(Math.PI*u)
    return [x*transom(u,1),roofline(u)+crown*(.069-.032*Math.sin(Math.PI*u))+
      .019*Math.sin(Math.abs(x)*Math.PI)*Math.sin(Math.PI*u)+raise,
      railZ(u,1)-d*crown*.071]
  }
  g.patch(frontTracks,sideCols,(x,u)=>roof(x,u),panel,upper)
  if(cab) {
    f.box(0,h+.009,.017,.647,.066,.184,0x2a3033)
    f.box(0,h+.07,.017,.607,.129,.151,0x353738)
    for(const s of [-1,1]) f.label([0,h+.07,.017+.078*s],[.588*s,0,0],[0,.108,0],8)
  }
  const guard=axle-arch-.019
  const frontZ=canopyBase(.073),rearZ=canopyBase(.809)
  const doorLine=(k:number,v:number)=>k===0?mix(-guard+.024,frontZ,smooth(.5,.98,v)):
    k===1?canopyBase(.492)-.032*(1.-v):
      mix(guard-.088,rearZ,smooth(.35,.84,v))
  for(const s of [-1,1]){
    const guide:V3=[s,.06,0]
    const flankAt=(z:number,v:number,proud=0)=>flank(s,z,mix(baseAt(z),belt(z),v),proud)
    const floorAt=(z:number)=>{
      const a=Math.abs(Math.abs(z)-axle)
      return a>arch+.00001?baseAt(z):r+Math.sqrt(Math.max(0,arch*arch-a*a))
    }
    const cuts=close?[-l,-.976*l,-.928*l,-.865*l,-.78*l,0,.77*l,.875*l,.935*l,.979*l,l]:[-l,-.916*l,0,.916*l,l]
    if(close)cuts.push(-.589,.157,.523,doorRear,doorFront)
    if(fitted)cuts.push(-.994*l,.994*l)
    for(const z of [-axle,axle]){
      const n=fitted?24:close?12:4
      cuts.push(z-arch-.010,z+arch+.010)
      for(let i=0;i<=n;i++)cuts.push(z+arch*Math.sin((i/n-.5)*Math.PI))
    }
    cuts.sort((a,b)=>a-b)
    const skin=(z:number,v:number):V3=>{
      const floor=floorAt(z),height=belt(z),shoulder=.814
      // A stamped crease follows the belt rather than the wheel cutout.
      const crease=mix(baseAt(z),height,shoulder)
      const y=v>=shoulder?mix(baseAt(z),height,v):mix(floor,crease,v/shoulder)
      return flank(s,z,y)
    }
    g.patch(refine(cuts,.121),lateral,skin,panel,guide,false,fitted?{
      channels:(z,u,p)=>{
        const v=clamp((p[1]-baseAt(z))/(belt(z)-baseAt(z)))
        return [z-doorLine(0,v),z-doorLine(1,v),z-doorLine(2,v)]
      },
      edge:(z,v,n)=>Math.abs(z)===l?rolled(s,Math.sign(z),n):n
    }:undefined)
    if(close){
      // Fold the lower valance inwards rather than leaving a flat cut edge.
      for(const end of [-1,1]){
        const part=cuts.filter(z=>z*end>axle+arch)
        g.patch(part,flat,(z,t)=>{
          const p=skin(z,0)
          return [p[0]*(1.-.40*t),p[1]-.009*t,p[2]]
        },shoe,lower)
      }
    }
    for(const c of [-axle,axle]){
      // Sweep the flange around a true opening, leaving a dark return inside
      // the wheelhouse so the tire never appears painted onto a solid door.
      const outline=(t:number,d:number,proud:number):V3=>{
        const angle=t*Math.PI
        return flank(s,c+Math.cos(angle)*(arch+d),r+Math.sin(angle)*(arch+d),proud)
      }
      const flange=utility?shoe:panel
      const skirt=utility?.044:.022
      const turns=steps(fitted?36:close?17:6)
      g.patch(turns,close?[0,.21,.58,.89,1]:flat,(t,v)=>outline(t,
        mix(-.008,skirt,v),.022+.010*Math.sin(Math.PI*v)),flange,guide)
      const recess=close?.249:.161
      g.patch(turns,[.003,1.033],(t,d):V3=>[s*(w-recess),r+Math.sin(t*Math.PI)*arch*d,
        c+Math.cos(t*Math.PI)*arch*d],rubber,guide)
      g.patch(turns,flat,(t,v)=>outline(t,-.008,.022-v*(recess+.056)),rubber,
        t=>[0,-Math.sin(t*Math.PI),-Math.cos(t*Math.PI)])
      if(close){
        g.strip(16,t=>outline(t,skirt,.013),t=>outline(t,skirt+.009,.023),utility?dark:panel,guide)
        f.quad([s*(w-.265),sill,c-arch],[s*(w-.265),sill,c+arch],
          [s*(w-.265),r+.008,c+arch],[s*(w-.265),r+.008,c-arch],0x0f1316,0,guide)
        for(const sign of [-1,1]){
          const z=c+sign*arch
          g.patch(flat,flat,(t,v):V3=>[s*(w-.011-.254*t),mix(sill,r,v),z],rubber,[0,0,-sign])
        }
      }
    }
    const rocker=(t:number,v:number)=>flankAt(mix(-guard,guard,t),v,.009)
    g.patch(steps(close?5:1),close?[0,.088,.108,.129,.16]:[0,.129],rocker,
      (t,v)=>v>.084&&v<.112?chrome:utility?shoe:dark,guide)
    // C-pillars have a longer trailing edge on the sedan. The outermost
    // column is painted metal. The weather seals and fixed quarterlight are
    // separate, so passing buildings reflect continuously in the centre.
    const sideCoat=(u:number,t:number):Finish=>{
      if(t>.957||u<.037||u>(utility?.932:.896)||t<.035)return panel
      if(t<.077||t>.91||u<.064||u>(utility?.912:.864))return rubber
      if(u>.45&&u<.515 || u>.736&&u<.755)return obsidian
      if(u>.84&&t<.14 || t>.84&&u<.092)return rubber
      return sideGlass
    }
    const beltWindow=(u:number,t:number)=>{
      const corner=smooth(.796,.944,u)*(1.-smooth(.944,1,u))
      const v=clamp(t+corner*(.16*t*(1-t)))
      return sideWindow(s,u,v)
    }
    g.patch(sideCols,winRows,beltWindow,sideCoat,[s,.38,0])
    if(!close)continue
    const dress=(u:number,t:number,d=0)=>{
      const p=beltWindow(u,t)
      p[0]+=d*s
      return p
    }
    if(fitted)beltTrim(g,s,utility,dress,flankAt,axle)
    g.strip(14,t=>dress(.04+.86*t,.062,.006),t=>dress(.04+.86*t,.084,.007),chrome,guide)
    g.strip(13,t=>dress(.051+.844*t,.923,.006),t=>dress(.051+.844*t,.944,.007),polished,[s,.45,0])
    g.strip(8,t=>roof(s*.924,t,.004),t=>roof(s*.935,t,.004),panelSeam,upper)
    if(utility) {
      for(const k of [.071,.895])f.tube(roof(s*.90,k),roof(s*.90,k,.044),.028,.022,0x222628,0,6)
      for(let j=0;j<6;j++)f.tube(roof(s*.90,.071+j*.14,.045),roof(s*.90,.071+(j+1)*.14,.045),.019,.018,0x9ba6ad,3,6,false)
    }
    if(!fitted)for(let k=0;k<3;k++){
      const reveal=(t:number,wid:number)=>{
        const v=mix(.145,1,t),z=doorLine(k,v)+wid
        return flankAt(z,v,.009)
      }
      g.strip(16,t=>reveal(t,-.0048),t=>reveal(t,.0048),panelSeam,guide)
    }
    // A shoulder crease carries the skylight across each door.
    const shoulder=(u:number,v:number)=>flankAt(mix(-1.17,1.167,u),v,.005)
    if(!fitted)g.strip(10,t=>shoulder(t,.824),t=>shoulder(t,.834),panel,guide)
    for(const z of [canopyBase(.386),canopyBase(.721)]) {
      const ctr=flankAt(z,.768,.007)
      const x=ctr[0]
      // A recessed pocket and raised bridge use distinct finishes.
      const pocket=(u:number,t:number):V3=>{
        const a=TAU*u
        return [x+s*.002,ctr[1]+t*.036*Math.cos(a),z+t*.107*Math.sin(a)]
      }
      g.patch(steps(fitted?24:10),[.03,1],pocket,dark,guide)
      if(fitted){
        g.patch(steps(24),[0,.27,.71,1],(u,v)=>{
          const p=pocket(u,.92+.194*v)
          p[0]+=s*(.004*Math.sin(Math.PI*v)-.0024)
          return p
        },(u,v)=>v<.67?panelSeam:panel,guide,true)
        g.patch(steps(12),[0,.114,.259,.73,.952,1],(u,v)=>{
          const width=Math.sin(Math.PI*v)**.4
          return [x+s*(.019+.015*Math.cos(u*TAU)*(.43+.57*width)),
            ctr[1]+.009+.017*Math.sin(u*TAU)*(.47+.53*width),z-.095+v*.195]
        },(u,v)=>v>.88||v<.075?dark:u>.47?polished:panel,
          (u,v)=>[s*Math.cos(u*TAU),Math.sin(u*TAU),v-.5],true)
        f.disc([x+s*.036,ctr[1]+.007,z+.069],guide,.0048,0x292d2e,9,8)
        continue
      }
      f.tube([x+s*.017,ctr[1]+.009,z-.095],[x+s*.019,ctr[1]+.009,z+.084],.013,.017,0x939a9d,3,6)
      f.tube([x+s*.019,ctr[1]+.009,z+.087],[x+s*.015,ctr[1]+.009,z+.111],.017,.009,0xffffff,1,5)
    }
    const mirrorZ=canopyBase(.089),mirrorY=belt(mirrorZ)+.131
    f.tube([s*(w*.91),mirrorY-.052,mirrorZ],[s*(w+.053),mirrorY-.016,mirrorZ-.019],.034,.024,0x24282b,0,6)
    const mirror=(t:number,a:number):V3=>{
      const k=a*TAU
      const wide=.115*Math.sqrt(1.-.91*(1.-t)**2)
      return [s*(w+.097+wide*Math.cos(k)),mirrorY+.054*Math.sin(k)*wide/.115+.009*Math.cos(k),mirrorZ-.109+.146*t]
    }
    const contour=steps(fitted?30:16)
    g.patch([0,.25,.69,.834,1],contour,mirror,(t,a)=>t>.84||a>.5?dark:panel,
      (t,a)=>[s*Math.cos(a*TAU),Math.sin(a*TAU),-.66*(1-t)])
    g.patch([.01,1],contour,(t,a)=>{
      const [x,y,z]=mirror(0,a)
      return [mix(s*(w+.097),x,t),mix(mirrorY,y,t),z-.005*(1-t)]
    },panel,nose)
    g.patch([.01,.49,.889,1],contour,(t,a)=>{
      const [x,y,z]=mirror(1,a)
      return [mix(s*(w+.097),x,t),mix(mirrorY,y,t),z+.005*(1-t*t)]
    },(t,a)=>t>.914?rubber:silvered,back)
    f.tube([s*(w+.056),mirrorY-.007,mirrorZ-.109],[s*(w+.177),mirrorY+.002,mirrorZ-.048],.006,.004,0xf6bf73,7,5,false)
    if(cab){
      f.disc([s*(w+.008),.605,-.546],[s,0,0],.173,0x202528,0,22)
      f.box(s*(w+.014),.676,-.546,.01,.041,.166,0xf8ac17)
      f.box(s*(w+.014),.596,-.546,.01,.16,.049,0xf8ac17)
    }
  }
  f.quad([-w*.81,sill,-l+.16],[w*.81,sill,-l+.16],[w*.81,sill,l-.16],[-w*.81,sill,l-.16],0x12171c,0,lower)
  // Lamp bowls, lenses and folded light guides wrap over the corner. Their
  // longitudinal position is evaluated with the same bumper roll as the skin.
  for(const end of [-1,1]) {
    const rear=end>0
    const guide:V3=[0,0,end]
    for(const s of [-1,1]){
      const edge0=rear?utility?.294:.327:.412
      const flare=(t:number)=>rear?utility?.097-.117*t:cab?.016+.013*t:.048-.036*t:-.039+.094*t
      const base=(t:number)=>rear?.654+flare(t):.685+flare(t)
      const size=(t:number)=>rear?utility?.073+.171*t:cab?.146+.046*t:.104+.076*t:.129+.073*t
      const assembly=(t:number,y:number,d=0):V3=>face(end,s*mix(edge0,1,t),
        base(t)+size(t)*y,.011+d)
      const housing:Finish=rear?lens:optic
      g.patch(steps(fitted?16:close?8:3),close?[-.079,.005,.184,.328,.668,.756,.905,1.049]:[-.05,.232,.689,1.],
        (t,v)=>assembly(t,v),(u,v)=>{
          if(v<.02||v>.969)return rubber
          if(v<.22 || (rear&&v>.695))return rear?brake:beam
          if(v>.671&&u>.79)return turn
          if(v>.61&&!rear)return polished
          return housing
        },guide)
      if(!close)continue
      const returnPoint=(t:number,v:number):V3=>{
        const z=end*(l-t*(rear?.301:.285))
        const y0=base(1)+.069*t
        return flank(s,z,mix(baseAt(z),belt(z),y0+v*size(1)*(1-.68*t)),.012)
      }
      g.patch(flat,[0,.207,.671,1],(t,v)=>t?returnPoint(0,v):assembly(1,v),
        (t,v)=>v<.216?rear?brake:beam:housing,[s,0,end])
      g.patch(steps(7),[0,.207,.671,.876,1],returnPoint,
        (t,v)=>v<.213?rear?brake:beam:v>.715&&t>.39?turn:housing,[s,0,0])
      if(fitted)lightBar(g,assembly,rear,s)
      if(!rear){
        for(const t of [.32,.645]){
          const c=assembly(t,.428,.015)
          const out=norm([s*(.22+.39*t),.068,-1])
          const offset=(d:number):V3=>[c[0]+out[0]*d,c[1],c[2]+out[2]*d]
          if(fitted){projector(g,c,out);continue}
          f.disc(c,out,.049,0x12191e,0,12)
          f.disc(offset(.003),out,.041,0xb3bfc5,3,12)
          f.disc(offset(.006),out,.035,0x354957,9,12)
          f.disc(offset(.007),out,.023,0xd8ebe9,4,10)
        }
      }else{
        for(let i=0;i<5;i++) {
          const a=.274+.115*i
          g.patch([a,a+.053],[.33,.603],(t,v)=>assembly(t,v,.012),i<2?optic:brake,guide)
        }
        g.patch([.02,.181],[.32,.628],(t,v)=>assembly(t,v,.009),chrome,guide)
      }
      const inset=(t:number,v:number):V3=>face(end,s*mix(rear?.557:.549,.88,t),
        rear?.172+.028*t+.048*v:.163+.087*t+v*(.217-.059*t),.018)
      g.patch(steps(4),[0,.114,.317,.656,.851,1],inset,(t,v)=>{
        if(v<.107||v>.864)return dark
        if(rear)return lens
        return v<.374?chrome:rubber
      },guide)
      if(rear){
        const tip=face(1,s*.588,.096,.006)
        f.tube([tip[0],tip[1],tip[2]-.115],[tip[0],tip[1],tip[2]+.046],.048,.052,0x949e9f,3,12,false)
        f.disc([tip[0],tip[1],tip[2]+.047],back,.044,0x121617,0,12)
      }
    }
    if(close) {
      g.patch(frontTracks,[.029,.099,.134],(x,t)=>face(end,x,t,.012),(x,t)=>t>.109?shoe:rubber,guide)
      if(!rear){
        const grille=(t:number,v:number):V3=>face(-1,(2*t-1)*(.376+.037*v),.493+.296*v,.019)
        g.patch(steps(8),[0,.079,.911,1],grille,(t,v)=>v<.083||v>.9?polished:rubber,guide)
        for(let j=0;j<5;j++){
          const v=.159+.152*j
          g.strip(6,t=>face(-1,(2*t-1)*(.36+.034*v),.493+.296*v,.025),
            t=>face(-1,(2*t-1)*(.36+.034*v),.504+.296*v,.025),chrome,guide)
        }
        g.patch(frontTracks.slice(4,-4),[.109,.204,.291,.408],(x,t)=>face(end,x*.847,t,.024),rubber,guide)
      }else{
        g.patch(steps(8),[.289,.36,.51,.601],(x,v)=>face(1,(x*2-1)*(.329+(v-.39)*.436),v,.013),
          (x,v)=>v>.543?dark:panel,back)
        g.strip(6,u=>face(1,(2*u-1)*.409,.645,.022),u=>face(1,(2*u-1)*.409,.664,.022),chrome,guide)
        g.strip(10,t=>face(1,1.229*t-.614,.246,.016),t=>face(1,1.229*t-.614,.251,.016),panelSeam,back)
      }
      const point=face(end,0,rear?.739:.707,.047)
      f.disc(point,guide,.052,0x242d33,9,16)
      f.disc([point[0],point[1],point[2]+.002*end],guide,.042,0xafb9b8,3,16)
      f.disc([point[0],point[1],point[2]+.005*end],guide,.029,0x242d33,9,12)
    }else{
      g.patch([-.371,0,.371],[.15,.714],(x,t)=>face(end,x,t,.012),rear?dark:rubber,guide)
    }
    const y=rear?.554:.408
    const z=end*(l+.044)
    f.box(0,y,z-end*.024,.342,.174,.062,0x151918)
    f.label([0,y,z+.009*end],[.326*end,0,0],[0,.156,0],4)
  }

  if(fitted){
    brightwork(g,type,details,face,flank,lid,wind,roof)
    fitCabin(g,type,details)
  }
  for(const s of [-1,1])for(const c of [-axle,axle]){
    if(fitted){castWheel(g,type,details,s,c);continue}
    const guide:V3=[s,0,0],x=(w-.023)*s
    const rim=(t:number,d:number,offset:number):V3=>[x+s*offset,
      r+Math.cos(t*TAU)*r*d,c+Math.sin(t*TAU)*r*d]
    const tireProfile=close?[
      [-.213,.879],[-.195,.985],[-.156,1],[-.039,1],[-.013,.987],
      [.005,.933],[.011,.845],[0,.712],[.011,.669],[-.006,.64]
    ]:[[-.203,.949],[-.024,1],[0,.697],[-.002,.61]]
    const circle=steps(close?24:10)
    g.patch(circle,tireProfile.map((_,i)=>i),(t,v)=>{
      const [offset,d]=tireProfile[v]
      return rim(t,d,offset)
    },(u,v)=>close?v<4?tread:v<7?tire:v<8?polished:shoe:v<2?tire:chrome,
    (u,v)=>v<(close?4:1)?[0,Math.cos(u*TAU),Math.sin(u*TAU)]:guide)
    f.disc([x-s*.021,r,c],guide,.676*r,0x121619,0,close?22:11)
    if(!close){
      f.disc([x,r,c],guide,.482*r,0x76818a,3,9)
      continue
    }
    f.disc([x-s*.017,r,c],guide,.544*r,0x666a69,3,24)
    f.disc([x-s*.014,r,c],guide,.381*r,0x24292a,0,18)
    f.box(x-s*.008,r-.023,c+.112,.019,.112,.051,0x363f43)
    // Spokes have a full, fixed axial offset. Roll both position and normal in
    // the shader. Brake hardware remains stationary in the same instance.
    g.hinge(r,c)
    const n=utility?6:cab?7:5
    for(let k=0;k<n;k++){
      const angle=k/n
      const spoke=(u:number,v:number):V3=>{
        const t=angle+.025*v+u*mix(.039,.016,v)
        return rim(t,mix(.154,.674,v),.009+.011*Math.cos(Math.PI*u*.5)-.008*v)
      }
      g.patch([-1,-.648,-.234,.61,1],flat,spoke,(u,v)=>u<-.63?shoe:u<0?chrome:polished,guide)
      if(!cab){
        const tip=(t:number,v:number)=>rim(angle-.043*v+t*.009,mix(.34,.661,v),.011+.005*(1.-v))
        g.patch([-1,1],flat,tip,chrome,guide)
      }
      f.disc(rim(angle,.159,.024),guide,.009,0x363a3c,0,6)
    }
    f.disc([x+s*.023,r,c],guide,.066,0x838e94,3,14)
    f.disc([x+s*.026,r,c],guide,.039,0x232a2f,9,12)
    g.hinge()
  }
  return g.build()
}
