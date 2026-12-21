import { Face, Model, Work, ashlar, bronze, dark, edge, gold, hash, ivory, lead, sides,
  slate, tau, trim, verdigris, type Course, type P } from './fabric'

export type Style = 'collegiate'|'georgian'|'victorian'|'roman'|'library'
interface Bay {
  span:number
  storey:number
  pane:number
  width:number
  stone:number
  rise:number
}
const palette:Record<Style,Bay>={
  collegiate:{span:3.55,storey:3.7,pane:1,width:1.72,stone:trim,rise:0},
  georgian:{span:3.39,storey:3.55,pane:0,width:1.32,stone:ivory,rise:0},
  victorian:{span:3.32,storey:3.79,pane:7,width:1.42,stone:0xd9b995,rise:.29},
  roman:{span:3.05,storey:4.36,pane:3,width:1.56,stone:0xb59772,rise:.64},
  library:{span:3.16,storey:4.08,pane:1,width:1.91,stone:0xd4c9b3,rise:0},
}
export type Exclude = (wall:Course,u:number,y:number)=>boolean

/** Place the same bays at either distance. Only stone surrounds, reveals and
 * rainwater pipes require the close-range geometry. */
export function ranges(model:Model, work:Work, style:Style, near:boolean, skip?:Exclude) {
  const {stone,steel}=work
  const spec=palette[style]
  for(const wall of model.walls){
    const {f,width,hi,top,slope,exterior}=wall
    if(width<.58)continue
    const edgeHeight=exterior?Math.max(0,model.ground(f.x,f.z)):wall.lo
    const lo=Math.max(wall.lo,edgeHeight-.02)
    const cornice=(hi+top)*.5
    if(!near){
      if(exterior&&hi>2.3)f.box(stone,0,lo+.41,.035,width,.75,.21,style==='georgian'?0x917d67:edge)
      if(hi>lo+.38&&width>.87) {
        const c=style==='georgian'?0xdbcbb0:ashlar
        if(Math.abs(slope)<.09)f.box(stone,0,cornice-.083,.04,width+.05,.21,.31,c)
        else f.beam(stone,-width*.5,cornice-slope*.5-.08,width*.5,cornice+slope*.5-.08,.03,.23,c)
      }
    }
    if(hi-lo<2.25||width<1.73||(!exterior&&lo<.1))continue
    const floors=Math.max(1,Math.min(5,Math.round((hi-lo-.53)/spec.storey)))
    const rise=(hi-lo-.43)/floors
    const n=Math.max(1,Math.floor((width-.57)/spec.span+.51))
    const bay=(width-.35)/n
    const w=Math.min(spec.width,bay*.61)
    const h=Math.min(style==='georgian'?1.95:2.52,rise*.6)
    const round=spec.rise
    if(near){
      if(width>8&&exterior){
        for(const s of [-1,1]){
          if(s===1&&width<15)continue
          f.beam(steel,s*(width*.5-.3),.4,s*(width*.5-.3),hi-.14,.16,.116,lead,6)
        }
      }
      if(width>1.5&&hi-lo>2.7) {
        f.beam(stone,-width*.5,cornice-slope*.5-.32,width*.5,cornice+slope*.5-.32,.014,.13,dark)
      }
    }
    for(let j=0;j<floors;j++){
      const y=lo+.26+rise*(j+.5)-h*.5
      if(!near&&style==='victorian'&&width>3) {
        f.box(stone,0,y-.18,.015,width,.16,.16,spec.stone)
        f.box(stone,0,y-.39,.02,width,.084,.13,0x6c3a2f)
      }
      for(let i=0;i<n;i++){
        const x=(i-(n-1)*.5)*bay
        if(skip?.(wall,x,y))continue
        if(!near){
          f.pane(work.panes,spec.pane,x,y,w,h,round,false,.053)
          continue
        }
        f.box(stone,x,y-.071,.088,w+.34,.135,.35,spec.stone)
        f.box(stone,x,y-.153,.043,w+.22,.058,.19,edge)
        if(round){
          f.arch(stone,x,y+h-round,w+.09,round+.038,.086,.148,spec.stone,false,8)
        }else{
          f.box(stone,x,y+h+.09,.04,w+.32,.19,.235,spec.stone)
          f.box(stone,x,y+h+.017,.088,w+.06,.089,.085,edge)
        }
        if(style!=='georgian'||width>5){
          for(const s of [-1,1])f.box(stone,x+s*(w*.5+.041),y+(h-round)*.5,.058,.122,h-round,.20,spec.stone)
        }
        if(style==='library'||style==='collegiate'){
          f.box(stone,x,y+h*.5,.089,.087,h,.14,spec.stone)
          f.box(stone,x,y+h*.69,.086,w,.087,.15,spec.stone)
        }
      }
    }
  }
}

export function lancet(g:Work,f:Face,x:number,y:number,w:number,h:number,
                       options:{rise?:number;kind?:number;double?:boolean;stone?:number;depth?:number}={}) {
  const r=options.rise??Math.min(h*.42,w*.84)
  const spring=y+h-r, d=options.depth??.08
  const t=Math.max(.085,Math.min(.31,w*.087)), c=options.stone??trim
  f.pane(g.panes,options.kind??2,x,y,w,h,r,true,d)
  f.arch(g.stone,x,spring,w+t*.67,r+t*.37,d+.08,t,c,true,w>2?12:8)
  for(const sign of [-1,1]){
    f.box(g.stone,x+sign*(w*.5+t*.38),(y+spring)*.5,d+.085,t,spring-y,t*1.5,c)
    f.box(g.stone,x+sign*(w*.5+t*.38),spring,d+.118,t*1.55,t*.73,t*1.74,c)
  }
  f.box(g.stone,x,y-t*.5,d+.105,w+3*t,t,t*2.21,c)
  if(options.double&&w>1.05){
    for(const s of [-1,1])f.arch(g.stone,x+s*w*.25,spring,w*.49,r*.58,d+.087,t*.74,c,true,8)
    f.box(g.stone,x,(y+spring)*.5,d+.087,t*.67,spring-y,t*1.11,c)
    f.ring(g.stone,x,spring+r*.475,d+.084,w*.121,t*.58,c,12)
    if(h>5)f.box(g.stone,x,y+(spring-y)*.51,d+.093,w,t*.73,t*1.46,c)
  }
}

export function gate(work:Work, f:Face, width=3.1, height=4.9, depth=.115) {
  const {stone}=work
  const spring=height*.59, rise=height-spring
  f.pane(work.panes,4,0,0,width,height,rise,true,depth)
  for(let j=0;j<3;j++){
    const x=width*.5+.12+j*.2, d=depth+.08+j*.112
    f.arch(stone,0,spring,x*2,rise+.098+j*.23,d,.214,j===1?edge:trim)
    for(const s of [-1,1])f.box(stone,x*s,spring*.5,d,.21,spring,.22,j===1?edge:trim)
  }
  for(const s of [-1,1]){
    const x=s*(width*.5+.32)
    f.box(stone,x,spring,depth+.18,.78,.24,.92,trim)
    f.box(stone,x,.23,depth+.18,.78,.46,.92,ashlar)
  }
  f.box(stone,0,.083,depth+.3,width+.61,.156,.74,edge)
}

export function chimney(g:Work,x:number,z:number,base:number,h:number,w=1,d=.81,c=0x8c604d) {
  g.stone.box(x,base+h*.5,z,w,h,d,c)
  g.stone.box(x,base+h-.37,z,w+.079,.11,d+.079,0x684531)
  g.stone.box(x,base+h-.125,z,w+.19,.235,d+.19,c)
  g.stone.box(x,base+h+.023,z,w-.14,.057,d-.14,dark)
  for(const p of [-1,1]){
    g.stone.cylinder(x+p*w*.225,base+h+.14,z,.132,.44,0xac795a,8)
    g.stone.cylinder(x+p*w*.225,base+h+.328,z,.159,.092,0xa56c4e,8)
  }
}

export function dormer(g:Work, f:Face, u:number, low:number, w:number, h:number, d:number, tint=trim) {
  const a=f.offset(u)
  const peak=low+h+w*.43
  a.box(g.stone,0,low+h*.5,-d*.5,w,h,d,tint)
  a.pane(g.panes,0,0,low+h*.06,w*.72,h*.81,0,true,.019)
  a.box(g.stone,0,low+h-.045,.028,w+.126,.11,.142,ashlar)
  g.stone.face(a.pt(-w*.5,low+h),a.pt(0,peak),a.pt(w*.5,low+h),tint)
  for(const s of [-1,1]){
    const dx=s*(w*.5+.096)
    g.stone.face(a.pt(0,peak+.042,.128),a.pt(dx,low+h-.01,.128),a.pt(dx,low+h-.01,-d),slate,
      a.pt(0,peak+.042,-d))
    a.beam(g.stone,0,peak,dx,low+h-.043,.12,.102,ivory)
  }
}

/** Tapered masonry or sheet-metal spire with triangular ridges. */
export function spike(g:Work,x:number,z:number,r:number,low:number,high:number,tone:number,n=4,metal=false) {
  const batch=metal?g.steel:g.stone
  const p=(i:number):P=>[x+Math.sin((i+.5)*tau/n)*r,low,z+Math.cos((i+.5)*tau/n)*r]
  for(let i=0;i<n;i++)batch.face(p(i),p(i+1),[x,high,z],tone)
}

export function pinnacle(g:Work,x:number,z:number,y:number,w:number,h:number){
  g.stone.box(x,y+.29*h,z,w,h*.63,w,ashlar)
  g.stone.box(x,y+h*.17,z,w*1.27,w*.36,w*1.27,trim)
  g.stone.box(x,y+h*.58,z,w*1.19,w*.36,w*1.19,trim)
  spike(g,x,z,w*.76,y+h*.6,y+h*.98,trim)
  g.stone.box(x,y+h-.08,z,w*.39,w*.51,w*.39,trim)
}

export function crenels(g:Work, f:Face, width:number, y:number, step=1.72){
  f.box(g.stone,0,y-.026,.04,width,.31,.56,ashlar)
  f.box(g.stone,0,y-.22,.112,width+.06,.118,.48,trim)
  const n=Math.max(2,Math.round(width/step)), s=width/n
  for(let i=0;i<n;i++){
    const x=s*(i+.5-n*.5)
    f.box(g.stone,x,y+.37,.047,s*.52,.58,.38,ashlar)
    f.box(g.stone,x,y+.665,.062,s*.57,.098,.43,trim)
  }
}

export function tower(model:Model, work:Work, w:number,d:number, h:number, mode:'holder'|'cleveland'|'firestone', close=false) {
  const {stone}=work
  const tall=mode==='cleveland', library=mode==='firestone'
  const corners=tall?1.26:.97
  const belfry=library?7.6:tall?12.8:10
  const upper=h-belfry-2
  const start=library?13:10
  const faces=sides(0,mode==='holder'?.35:0,w,d)
  for(let j=0;j<faces.length;j++){
    const f=faces[j]
    const width=j%2?d:w
    const n=library?3:tall?2:2
    const spacing=(width-corners*1.42)/n
    if(close){
      for(const side of [-1,1]){
        for(let k=0;k<3;k++){
          const x=side*(width*.5-.44-k*.24)
          f.box(stone,x,(h+start)*.5,.22-.09*k,.22,h-start,.42, k===0?trim:ashlar)
        }
      }
      for(let k=0;k<n;k++){
        const x=spacing*(k+.5-n*.5)
        const target=width/n
        if(!library) {
          for(let l=0;l<6;l++)f.box(stone,x,upper+1.1+l*belfry*.087,.18,target*.56,.084,.181,edge)
          f.box(stone,x,upper+belfry*.42,.242,.113,belfry*.85,.23,trim)
        }
        for(const s of [-1,1])f.box(stone,x+s*(target*.333),h-2.43,.16,.154,1.34,.21,ashlar)
      }
      for(let i=0;i<(tall?5:4);i++){
        const x=(i-(tall?2:1.5))*1.06
        f.box(stone,x,h-.94,.121,.55,.92,.23,edge)
        f.box(stone,x,h-.94,.214,.44,.8,.118,ashlar)
      }
      continue
    }
    crenels(work,f,width,h-.41,tall?1.17:1.59)
    for(const y of [start+.25,upper-1.26,upper-.82,h-1.71]){
      f.box(stone,0,y,.058,width+.11,.21,.44,trim)
      f.box(stone,0,y-.17,.064,width+.06,.128,.38,edge)
    }
    for(let i=0;i<n;i++){
      const x=spacing*(i+.5-n*.5)
      lancet(work,f,x,upper,spacing*(library?.61:.69),belfry-.25,
        {double:!library,kind:library?2:5})
    }
    if(library){
      for(let k=0;k<3;k++)f.pane(work.panes,1,(k-1)*1.78,19.9,1.26,2.08)
    }else{
      for(const sign of [-1,1]){
        lancet(work,f,sign*(tall?1.91:1.22),upper-6.8,tall?1.32:1.1,4.45,{kind:2})
      }
      if(tall)for(const sign of [-1,1])f.pane(work.panes,1,sign*1.91,15.8,.78,2.1)
    }
  }
  if(close)return
  for(const i of [-1,1])for(const j of [-1,1]){
    const x=i*(w*.5-.18),z=j*(d*.5-.18)
    const top=h+(tall?2.36:library?.42:1.78)
    const pier=tall?1.78:1.39
    stone.box(x,(top+start)*.5,z,pier*.82,top-start,pier*.82,ashlar)
    stone.box(x,(start+upper)*.5,z,pier,upper-start,pier,edge)
    for(const y of [start,upper-1.31,upper-.71,h-1.7,h-.22,top])stone.box(x,y,z,pier+.08,.28,pier+.08,trim)
    if(library) {
      stone.box(x,top+.38,z,pier*.78,.75,pier*.78,ashlar)
    } else {
      pinnacle(work,x,z,top,pier*.65,tall?2.52:1.86)
      for(const s of [-1,1])pinnacle(work,x+i*pier*.32,z+s*pier*.32,top-.16,.37,1.1)
    }
    model.site.prism(x-pier*.47,x+pier*.47,z-pier*.47,z+pier*.47,start,top+(library?.7:tall?2.45:1.79))
  }
}

/** An independent dial on each side of a clock tower. */
export function clock(g:Work,f:Face,y:number,r:number,d:number,hour=10.15){
  f.circle(g.steel,0,y,d,r*1.05,bronze)
  f.circle(g.stone,0,y,d+.022,r*.97,ivory)
  f.circle(g.glow,0,y,d+.032,r*.94,0xffe3a0)
  f.ring(g.steel,0,y,d+.066,r,.076,0x493d2b)
  f.ring(g.steel,0,y,d+.069,r*.74,.025,bronze)
  // Radial brass Roman numerals. On this outward-facing plane, positive
  // horizontal offsets go left when viewed from the street.
  const figures=['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI']
  for(const [i,figure] of figures.entries()){
    const s=-Math.sin(i*tau/12),c=Math.cos(i*tau/12)
    let center=(figure.length-1)*.041
    for(const letter of figure) {
      const point=(x:number,v:number):P=>f.pt(r*(s*v+c*(x+center)),y+r*(c*v-s*(x+center)),d+.093)
      if(letter==='I')g.steel.beam(point(0,.779),point(0,.921),r*.019,dark)
      else for(const sign of [-1,1]){
        g.steel.beam(point(letter==='X'?-sign*.037:0,.779),point(sign*.037,.921),r*.019,dark)
      }
      center-=.082
    }
  }
  for(const [a,h,w] of [[hour/12,.563,.089],[hour%1,.83,.061]]){
    const s=-Math.sin(a*tau),c=Math.cos(a*tau)
    f.beam(g.steel,-s*r*.17,y-c*r*.17,s*r*h,y+c*r*h,d+.105,r*w,dark)
  }
  f.circle(g.steel,0,y,d+.175,r*.074,gold,10)
}

export function weatherVane(g:Work,x:number,z:number,y:number,scale=1) {
  const s=scale
  g.steel.cylinder(x,y+.81*s,z,.042*s,1.73*s,gold,8)
  g.steel.cylinder(x,y+.41*s,z,.151*s,.24*s,bronze,10)
  g.steel.beam([x-.79*s,y+1.24*s,z],[x+.8*s,y+1.24*s,z],.055*s,gold)
  g.steel.face([x+.64*s,y+1.03*s,z],[x+1.07*s,y+1.24*s,z],[x+.64*s,y+1.45*s,z],gold)
  g.steel.face([x-.3*s,y+1.24*s,z],[x-.86*s,y+1.58*s,z],[x-.86*s,y+.92*s,z],gold)
}

export function ribs(g:Work,x:number,z:number,profile:number[][],segments=16, tone=verdigris) {
  for(let i=0;i<segments;i++){
    const p=(k:number,r:number,y:number):P=>[x+r*Math.cos(k*tau/segments),y,z+r*Math.sin(k*tau/segments)]
    for(let j=0;j<profile.length-1;j++){
      const [a,ra]=profile[j],[b,rb]=profile[j+1]
      const u0=5*i/segments, u1=5*(i+1)/segments
      const v0=a*.3,v1=b*.3
      g.copper.quad(p(i,ra,a),p(i,rb,b),p(i+1,rb,b),p(i+1,ra,a),[u0,v0],[u0,v1],[u1,v1],[u1,v0])
      if(i%2===0)g.steel.beam(p(i,ra+.02,a),p(i,rb+.02,b),.069,tone,5)
    }
  }
}
