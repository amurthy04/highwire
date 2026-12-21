/** East Hill. Roof ridges, footprint cuts and the clock tower pyramid all
 * share their vertices with the game collision database. */
import survey from './survey.json'
import { Face, Model, Work, ashlar, bronze, dark, edge, gold, ivory, lead,
  sides, slate, tau, trim, type Course, type P } from './fabric'
import { chimney, clock, dormer, ranges, weatherVane } from './ornament'

const ochre=0xb59670, salmon=0xae5e43, brown=0x824636, biscuit=0xe9c9a3

function rounded(g:Work,f:Face,x:number,y:number,w:number,h:number,kind=3,
                 depth=.085,tone=trim,segments=9) {
  const r=w*.5, spring=y+h-r, t=Math.min(.26,Math.max(.093,w*.117))
  f.pane(g.panes,kind,x,y,w,h,r,false,depth)
  f.arch(g.stone,x,spring,w+t,r+t*.5,depth+.085,t,tone,false,segments)
  for(const s of [-1,1]){
    f.box(g.stone,x+s*(r+t*.5),(y+spring)*.5,depth+.055,t,spring-y,t*1.39,tone)
    f.box(g.stone,x+s*(r+t*.5),spring,depth+.076,t*1.57,t,t*1.8,tone)
  }
  f.box(g.stone,x,y-t*.46,depth+.074,w+t*3,t,t*1.79,tone)
}

function keystones(g:Work,f:Face,u:number,spring:number,radius:number,w:number,d:number,
                    n=13,c1=trim,c2=ashlar) {
  for(let i=0;i<n;i++){
    const a=tau*.5*(i+.017)/n,b=tau*.5*(i+.983)/n
    const k=(r:number,t:number):P=>f.pt(u+r*Math.cos(t),spring+r*Math.sin(t),d)
    const r=radius+(i*2===n-1?1.38:1)*w
    g.stone.face(k(r,a),k(radius,a),k(radius,b),i%2?c1:c2,k(r,b))
  }
}

export function mcgraw(){
  const m=new Model('McGraw Tower',survey.mcgraw,7,0xffedcb).shell()
  const {main:g}=m
  const {stone,steel}=g
  for(const {f,width,exterior} of m.walls) {
    if(!exterior||width<5.8)continue
    for(const [h,t,d] of [[.81,.29,.43],[2.42,.23,.38],[32.83,.29,.5],[33.25,.15,.36],[40.37,.28,.61],[40.74,.24,.88]]) {
      f.box(stone,0,h,.05,width+d*.38,t,d,trim)
      f.box(stone,0,h-t*.74,.04,width+d*.36,t*.49,d*.68,ochre)
    }
    for(let i=0;i<7;i++){
      const y=9.58+i*2.86
      f.pane(g.panes,2,0,y,.245,1.42,.14,false,.065)
      f.box(stone,0,y-.055,.066,.49,.115,.25,ashlar)
    }
    for(let i=-1;i<=1;i++){
      rounded(g,f,i*.93,4.37,.49,2.3,2,.068,ochre,7)
      rounded(g,f,i*1.64,33.48,1.21,4.84,5,.11,ochre)
    }
    clock(g,f,30.07,1.63,.098,10.16)
    for(const s of [-1,1]) {
      f.box(stone,s*(width*.5-.28),21.35,.012,.48,37.8,.11,0xc1aa86)
      f.box(stone,s*2.56,35.68,.035,.28,5.1,.27,trim)
      for(const y of [33.46,37.83])f.box(stone,s*2.56,y,.054,.56,.343,.37,ochre)
    }
    for(let i=-6;i<=6;i++)f.box(stone,i*.49,39.94,.044,.21,.39,.35,ashlar)
  }
  for(const i of [-1,1])for(const j of [-1,1]){
    steel.beam([i*3.44,40.72,j*3.7],[0,51.63,0],.117,lead)
  }
  steel.cylinder(0,51.65,0,.112,.736,gold,8)
  steel.cylinder(0,51.87,0,.24,.172,bronze,12)
  return m.complete(detail=>{
    for(const {f,width} of m.walls)if(width>5.8){
      for(let i=-1;i<=1;i++) {
        const x=i*1.64
        keystones(detail,f,x,37.715,.624,.234,.3)
        for(let k=0;k<15;k++)f.box(detail.steel,x,33.7+k*.254,.139,1.16,.077,.158,dark)
        for(const s of [-1,1]){
          const [a,,b]=f.pt(x+s*.683,0,.242)
          detail.stone.cylinder(a,35.62,b,.116,4.16,trim,8)
        }
      }
      for(let i=0;i<60;i++){
        const s=Math.sin(tau*i/60),c=Math.cos(tau*i/60)
        if(i%5)f.beam(detail.steel,s*1.349,30.07+c*1.349,s*1.476,30.07+c*1.476,.187,.029,dark)
      }
      for(let i=0;i<7;i++){
        const y=9.58+i*2.86
        f.box(detail.stone,0,y+1.437,.035,.496,.17,.191,ochre)
        f.box(detail.stone,0,y+.617,.093,.275,.075,.13,edge)
      }
    }
  })
}

function urisGate(g:Work){
  // Entrance set into the northeast return, alongside the reading room.
  const f=new Face(9.53,-14.13,0,1)
  for(let j=0;j<7;j++) {
    const h=2.1-j*.151
    f.box(g.stone,0,h-.22,.86+j*.39,4.57+j*.097,.46,.45,ashlar)
    f.box(g.stone,0,h,.88+j*.39,4.61+j*.097,.095,.48,trim)
  }
  f.box(g.stone,0,1.43,.37,4.75,1.4,1.1,ashlar)
  rounded(g,f,0,2.08,3.75,5.02,4,.121,trim,18)
  for(let i=0;i<3;i++)f.arch(g.stone,0,5.225,4.04+i*.31,2.02+i*.155,.293+i*.071,.168,i%2?edge:trim,false,17)
  keystones(g,f,0,5.225,2.33,.37,.532,17,trim,0xd8cbb3)
  for(const s of [-1,1]){
    f.box(g.stone,s*2.79,7.62,.123,.62,11.95,.43,trim)
    for(const y of [2.25,5.24,8.74,11.57,13.19])f.box(g.stone,s*2.79,y,.152,.91,.33,.69,trim)
    f.box(g.stone,s*.781,3.66,.19,.123,3.16,.17,bronze)
    f.box(g.stone,s*2.09,3.65,.318,.46,3.15,.54,ivory)
    f.box(g.stone,s*2.26,5.19,.343,.895,.32,.71,trim)
  }
  f.box(g.stone,0,5.23,.212,3.74,.179,.23,trim)
  for(const y of [8.25,8.62,11.75,12.11,13.14,13.53]){
    f.box(g.stone,0,y,.19,6.43,.212,.64,trim)
  }
  for(let k=-1;k<=1;k++)f.pane(g.panes,3,k*1.68,8.7,1.53,2.99,0,false,.106)
  for(let k=-1.5;k<=1.5;k++)for(const s of [-1,1]){
    const [a,,b]=f.pt(k*1.68+s*.117,0,.29)
    g.stone.cylinder(a,10.2,b,.115,2.92,trim,8)
    for(const y of [8.82,11.52])g.stone.cylinder(a,y,b,.162,.249,ashlar,8)
  }
  for(let k=-5;k<=5;k++)f.ring(g.stone,k*.5,12.61,.34,.181,.081,trim,8)
  f.beam(g.steel,0,5.92,0,6.82,.57,.044,dark)
  f.box(g.steel,0,5.81,.57,.31,.42,.31,bronze)
}

export function uris(){
  const m=new Model('Uris Library',survey.uris,8,0xffefd6).shell()
  const {main:g}=m
  const custom=({f}:Course,u:number)=>{
    const [x,,z]=f.pt(u,0)
    return (x>9&&z<-11.2&&x<10)||(z>22.2&&x<-.95&&x> -14.1)||(x>22&&Math.abs(z-2.5)<2.7)
  }
  ranges(m,g,'roman',false,custom)
  urisGate(g)
  const south=new Face(-7.82,22.85,-1)
  const east=new Face(22.77,2.29,0,1)
  for(let i=-1;i<=1;i++) {
    rounded(g,south,i*2.36,7.34,1.79,5.52,3,.109,trim)
    rounded(g,south,i*2.21,14.22,1.54,i===0?3.77:2.77,2,.108,ochre)
    south.pane(g.panes,3,i*2.29,1.48,1.76,3.54)
    rounded(g,east,i*1.46,6.93,1.14,3.81,2,.108,trim)
    east.pane(g.panes,3,i*1.46,2.28,1.27,2.48)
  }
  for(const y of [1.17,5.29,6.94,13.28]){
    south.box(g.stone,0,y,.063,12.95,.198,.45,trim)
  }
  for(const s of [-1,1]) {
    south.beam(g.stone,0,21.02,s*6.87,13.81,.09,.46,trim)
    south.box(g.stone,s*5.43,6.3,.14,.87,15.5,.57,ashlar)
    for(const h of [1.43,5.42,13.78])south.box(g.stone,s*5.43,h,.29,1.28,.342,.93,trim)
    south.pane(g.panes,2,s*4.46,7.32,.53,2.65,.21,false,.089)
    chimney(g,-10.2,-15.9+s*3.4,17.74,4.07,.937,.92,0xb19371)
  }
  chimney(g,-18.95,1.6,17.72,4.03,1.09,1.59,0xb19371)
  g.steel.beam([-32.93,21.41,3.35],[14.91,21.41,3.35],.29,lead)
  return m.complete(d=>{
    ranges(m,d,'roman',true,custom)
    for(let i=-1;i<=1;i++)keystones(d,south,i*2.36,11.965,.965,.183,.321,13)
    for(const s of [-1,1]){
      for(let j=0;j<3;j++)south.box(d.stone,s*5.39,6+j*1.68,.39,.14,1.55,.29,trim)
    }
  })
}

/** Rectilinear slate roof with four sloping faces and standing corner seams. */
function pyramid(g:Work,x:number,z:number,a:number,b:number,lo:number,hi:number) {
  const before=sides(x,z,a*2),after=sides(x,z,b*2)
  for(let i=0;i<4;i++){
    const f=before[i],h=after[i]
    const v=Math.hypot(hi-lo,a-b)/2.69
    g.roof.quad(f.pt(-a,lo),h.pt(-b,hi),h.pt(b,hi),f.pt(a,lo),
      [-a/2.69,0],[-b/2.69,v],[b/2.69,v],[a/2.69,0])
    g.steel.beam(f.pt(-a,lo),h.pt(-b,hi),.112,lead)
  }
}

function sageTower(m:Model) {
  const {main:g,site}=m
  const x=-34.75,z=.04
  const f=new Face(x-3.34,z,0,-1)
  g.stone.box(x,11.59,z,6.64,25.1,6.78,salmon)
  for(const face of sides(x,z,6.68,6.8)) {
    face.box(g.stone,0,23.93,.083,7.16,.434,.73,biscuit)
    face.box(g.stone,0,24.22,.093,7.28,.174,.93,brown)
    face.box(g.stone,0,16.46,.027,6.82,.172,.295,biscuit)
    face.box(g.stone,0,20.83,.027,6.89,.128,.32,biscuit)
    const [a,,b]=face.pt(0,0,.002)
    const r=3.33
    g.wall.quad(face.pt(-r,-1.38,.022),face.pt(-r,24.09,.022),face.pt(r,24.09,.022),face.pt(r,-1.38,.022),
      [0,-.59],[0,10.56],[2.923,10.56],[2.923,-.59],0xfff7f0)
    for(let k=-1;k<=1;k++){
      rounded(g,face,1.372*k,18.79,.903,2.94,2,.17,biscuit)
      keystones(g,face,1.372*k,21.278,.541,.17,.43,9,biscuit,brown)
    }
    for(let i=-8;i<=8;i++)face.box(g.stone,i*.385,23.41,.046,.139,.62,.26,biscuit)
    for(const side of [-1,1]) {
      face.box(g.stone,side*3.115,16.08,.08,.355,14.1,.32,brown)
      g.steel.cylinder(a+side*3.135*face.dx,24.36,b+side*3.135*face.dz,.074,.82,bronze,7)
    }
    for(const k of [-1,1])rounded(g,face,.796*k,13.66,1.16,2.78,7,.145,trim)
    face.arch(g.stone,0,15.89,3.14,1.61,.283,.219,biscuit,false,14)
    keystones(g,face,0,15.89,1.686,.235,.434,15,biscuit,brown)
  }
  const entry=f.offset(0,.069)
  rounded(g,entry,0,.89,3.26,5.87,4,.12,biscuit)
  entry.arch(g.stone,0,5.13,3.96,1.98,.284,.23,biscuit,false,17)
  for(const side of [-1,1])entry.box(g.stone,side*1.965,2.96,.304,.273,4.39,.42,trim)
  entry.box(g.stone,0,9.59,.5,4.89,4.27,1.27,0x534739)
  for(let i=-2;i<=2;i++)entry.pane(g.panes,7,i*.862,7.86,.764,3.41,0,false,1.18)
  for(const y of [7.81,11.37])entry.box(g.steel,0,y,.61,5.09,.27,1.59,bronze)
  for(let j=0;j<20;j++) {
    const y=.879-j*.172
    entry.box(g.stone,0,y-.216,.66+j*.349,4.43,.413,.409,ashlar)
    entry.box(g.stone,0,y,.67+j*.349,4.48,.074,.436,trim)
    for(const s of [-1,1])entry.box(g.stone,s*2.4,y-.3,.66+j*.349,.534,1.32,.401,0x998773)
  }
  for(const s of [-1,1]){
    g.steel.beam(entry.pt(s*2.036,1.92,.47),entry.pt(s*2.036,-1.33,7.2),.091,dark,8)
    for(let i=0;i<11;i++)entry.box(g.steel,s*2.036,1.35-i*.32,.47+i*.673,.052,1.11,.052,dark)
  }
  site.prism(x-3.34,x+3.34,z-3.4,z+3.4,-2.6,24.24)
  pyramid(g,x,z,3.69,1.127,24.29,31.63)
  pyramid(g,x,z,1.69,.093,33.59,38.16)
  g.steel.box(x,32.56,z,2.45,2.15,2.45,bronze)
  for(const h of sides(x,z,2.46)) {
    for(let k=-1;k<=1;k++)rounded(g,h,k*.66,31.79,.41,1.45,5,.06,ochre,6)
  }
  for(const h of sides(x,z,6.49)){
    dormer(g,h,0,25.24,1.24,1.42,1.12,edge)
  }
  weatherVane(g,x,z,38.13,.731)
  for(const [bottom,top,a,b] of [[24.24,31.63,3.66,1.182],[33.59,38.12,1.61,.109]]) {
    for(const h of sides(x,z,2*a)) {
      const p=[h.pt(-a,bottom),h.pt(a,bottom),h.pt(b,top,b-a),h.pt(-b,top,b-a)]
      site.poly(p.flatMap(([a,,b])=>[a,b]),bottom,top,[bottom,bottom,top,top])
    }
  }
  site.prism(x-1.173,x+1.173,z-1.173,z+1.173,24.22,33.6)
}

export function sage(){
  const m=new Model('Sage Hall',survey.sage,9,0xfff1df,true).shell()
  const g=m.main
  const custom=(wall:Course,u:number)=>{
    const [x,,z]=wall.f.pt(u,0)
    return x< -34.4&&Math.abs(z)<26.39
  }
  ranges(m,g,'victorian',false,custom)
  sageTower(m)
  for(const [cx,cz,w] of [[-35.22,-11.34,15.37],[-35.17,11.74,15.8],[-36.94,-21.84,6.59],[-36.16,22.87,6.94]]){
    const f=new Face(cx,cz,0,-1)
    const end=w<10
    for(const y of [.34,3.54,7.28,11.15,end?14.34:12.9]){
      f.box(g.stone,0,y,.061,w,.164,.295,biscuit)
      f.box(g.stone,0,y-.254,.051,w,.091,.233,brown)
    }
    const n=end?1:3
    for(let j=0;j<n;j++){
      const u=(j-(n-1)*.5)*(w/n)
      for(let k=0;k<3;k++){
        const y=.96+k*3.77
        const width=k===2?.696:.848
        const count=k===2?3:2
        for(let i=0;i<count;i++){
          const a=u+(i-(count-1)*.5)*(width+.246)
          if(k===2)rounded(g,f,a,y,width,2.34,7,.108,biscuit,7)
          else {
            f.pane(g.panes,7,a,y,width,2.08,.21,false,.112)
            f.arch(g.stone,a,y+1.87,width+.13,.26,.127,.13,k?biscuit:salmon,false,6)
          }
        }
        f.box(g.stone,u,y-.076,.12,2.762,.162,.318,biscuit)
      }
      if(!end)dormer(g,f.offset(0,-.29),u,13.39,1.62,1.52,1.95,ashlar)
      else {
        for(let i=-1;i<=1;i++)rounded(g,f,i*.925,12.82,.681,1.65,7,.134,biscuit)
        dormer(g,f.offset(0,-.19),0,15.67,1.45,1.32,2.13,brown)
      }
    }
    for(let j=0;j<(end?2:4);j++){
      const x=(j-(end?.5:1.5))*3.33
      f.pane(g.panes,7,x,-1.21,.74,1.02,0,false,.129)
      f.box(g.stone,x,-.151,.127,.99,.154,.247,trim)
    }
    for(const sign of [-1,1]){
      const [x,,z]=f.pt(sign*(w*.5-.117),0,-4.33)
      chimney(g,x,z,15.15,end?4.7:2.867,.887,1.22,0x9a503d)
    }
  }
  return m.complete(close=>{
    ranges(m,close,'victorian',true,custom)
    for(const sign of [-1,1]){
      const f=new Face(-35.21,sign*11.39,0,-1)
      for(let i=-17;i<=17;i++)f.box(close.stone,i*.427,12.56,.074,.141,.41,.255,biscuit)
      for(let i=-1;i<=1;i++) {
        const x=i*5.17
        for(let j=-1;j<=1;j++)f.box(close.stone,x+j*.984,5.686,.135,.111,2.2,.17,biscuit)
      }
    }
  })
}
