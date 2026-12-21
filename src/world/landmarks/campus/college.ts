import survey from './survey.json'
import { Face, Model, Work, arch, ashlar, dark, edge, ivory, lead, trim, type Course } from './fabric'
import { chimney, crenels, dormer, gate, lancet, pinnacle, ranges, tower, weatherVane } from './ornament'

/** Gothic arch across the public footpath, cut all the way through the
 * two original building outlines. Match the vault underside for traversal. */
function vault(m:Model){
  const {site,main:g}=m
  const north=new Face(0,-7.62),south=new Face(0,7.61,-1,0)
  const spring=4.07, rise=2.72, span=5.79
  const lift=(t:number)=>{
    const [x,y]=arch(t)
    return [x*span*.5, spring+rise*y]
  }
  for(let j=0;j<16;j++){
    const [x,y]=lift(j/16), [a,b]=lift((j+1)/16)
    const left=north.pt(x,y),right=north.pt(a,b)
    const inner=south.pt(-x,y),outer=south.pt(-a,b)
    g.wall.quad(left,right,outer,inner,[x/3,0],[a/3,0],[a/3,4.9],[x/3,4.9],0xa49c8f)
    for(const f of [north,south]){
      g.wall.quad(f.pt(x,y),f.pt(x,7.17),f.pt(a,7.17),f.pt(a,b),
        [x/3,y/3],[x/3,2.39],[a/3,2.39],[a/3,b/3])
    }
    if(a-x>.018&&Math.min(y,b)<6.64)site.prism(x,a,-7.52,7.52,(y+b)*.5,6.84)
  }
  for(const f of [north,south]){
    for(const k of [0,1,2,3]){
      const depth=.08+.14*k
      const width=span+.18+k*.42
      const tone=k%2?ashlar:trim
      f.arch(g.stone,0,spring,width,rise+.105+k*.24,depth,.226,tone,true,18)
      for(const sign of [-1,1])f.box(g.stone,sign*width*.5,(spring-.5)*.5,depth,.218,spring+.5,.25,tone)
    }
    for(const sign of [-1,1]){
      f.box(g.stone,sign*3.29,spring,.28,1.02,.27,.91,trim)
      f.box(g.stone,sign*3.29,.25,.28,1.08,.91,.96,ashlar)
      f.box(g.stone,sign*4.45,8.56,.067,.27,17.73,.28,trim)
      f.box(g.stone,sign*4.45,8.15,.18,.59,.41,.48,trim)
    }
    f.box(g.stone,0,8.18,.127,11.86,.41,.47,trim)
    f.box(g.stone,0,7.92,.119,11.81,.15,.44,edge)
    f.box(g.stone,0,13.47,.156,11.93,.31,.43,ashlar)
    f.box(g.stone,0,18.41,.13,12.1,.39,.48,trim)
    for(let k=-2;k<=2;k++){
      lancet(g,f,k*1.68,9.26,1.19,3.46,{kind:2,depth:.17})
      lancet(g,f,k*1.68,14.32,1.27,2.86,{kind:1,depth:.18})
    }
    crenels(g,f,13.72,19.27,1.62)
  }
  // Receding vault ribs with spring blocks at the inner piers.
  for(const z of [-7.17,-3.5,0,3.5,7.18]){
    const f=new Face(0,z)
    f.arch(g.stone,0,spring,span-.14,rise-.036,0,.219,ashlar,true,16)
    for(const s of [-1,1]){
      f.box(g.stone,s*2.773,1.74,0,.224,4.72,.276,edge)
      f.box(g.stone,s*2.73,spring,0,.381,.256,.404,ashlar)
    }
  }
}

function turrets(m:Model,g:Work){
  for(const i of [-1,1])for(const j of [-1,1]){
    const x=i*(i>0?7.58:6.35), z=j*7.24
    const apothem=1.91*Math.cos(Math.PI/8)
    const r=1.91*Math.sin(Math.PI/8)
    const cap:[number,number,number]=[x,21.27,z]
    for(let k=0;k<8;k++){
      const a=k*Math.PI/4,c=Math.cos(a),s=Math.sin(a)
      const f=new Face(x+s*apothem,z-c*apothem,c,s)
      const u0=k*.375,u1=(k+1)*.375
      const top=21.27,low=-3.5
      g.wall.quad(f.pt(-r,low),f.pt(-r,top),f.pt(r,top),f.pt(r,low),
        [u0,low/3.9],[u0,top/3.9],[u1,top/3.9],[u1,low/3.9],0xede3d1)
      g.stone.face(f.pt(-r,top),cap,f.pt(r,top),edge)
      if((j*c<-.66||i*s>.66)&&!(k%2))for(const y of [2.72,9.39,14.36]){
        lancet(g,f,0,y,.72,2.35,{kind:2})
      }
    }
    for(const h of [1.14,8.12,13.5,18.48,20.47,21.25]){
      g.stone.cylinder(x,h,z,2.056,.273,trim,8)
      g.stone.cylinder(x,h-.21,z,1.965,.19,ashlar,8)
    }
    const ring=[]
    for(let k=0;k<8;k++){
      const a=Math.PI*k/4,c=Math.cos(a),s=Math.sin(a)
      g.stone.box(x+1.58*c,21.66,z+1.58*s,.69,.675,.56,ashlar,-a)
      g.stone.box(x+1.58*c,22.03,z+1.58*s,.765,.119,.655,trim,-a)
      ring.push(x+1.94*c,z+1.94*s)
    }
    m.site.poly(ring,-.8,21.87)
  }
  for(const side of [-1,1])crenels(g,new Face(side*7.94,0,0,side),14.52,19.24,1.7)
}

export function blair(){
  const m=new Model('Blair Arch and Buyers Hall',survey.blair,3,0xe7dfd1).shell()
  const skip=(course:Course,u:number)=>{
    const [x,,z]=course.f.pt(u,0)
    return Math.abs(x)<10.4&&Math.abs(z)<10.8
  }
  ranges(m,m.main,'collegiate',false,skip)
  vault(m)
  turrets(m,m.main)
  const f=new Face(-8.83,-5.3,-.705,.709)
  for(let i=0;i<5;i++){
    const [x,,z]=f.pt(8+i*13.1,0,5.3)
    chimney(m.main,x,z,10.21,3.17,1.13,.79,0x8a6751)
  }
  return m.complete(g=>{
    ranges(m,g,'collegiate',true,skip)
    for(let i=0;i<10;i++)dormer(g,f.offset(0,1.54),4.73+6.37*i,8.57,1.32,1.21,2.13)
    for(const f of [new Face(0,-7.6),new Face(0,7.62,-1)]){
      for(const i of [-1,1])for(let j=0;j<6;j++){
        const y=4.39+j*.515
        f.box(g.stone,i*4.78,y,.041,.32,.473,.35,j%2?edge:ashlar)
      }
    }
  })
}

function libraryEntry(m:Model,g:Work){
  const f=new Face(7.22,18.92,-1)
  const {stone}=g
  gate(g,f,4.43,5.86,.29)
  for(const s of [-1,1]) {
    f.box(stone,s*5.47,5.95,.27,1.29,12.74,1.17,ashlar)
    for(const y of [1.39,6.25,10.54,12.13])f.box(stone,s*5.47,y,.31,1.57,.27,1.41,trim)
    lancet(g,f,s*3.76,1.11,1.17,4.26,{kind:2})
    for(let i=0;i<2;i++)f.pane(g.panes,1,s*(1.01+2.09*i),7.37,1.67,3.21)
    const [x,,z]=f.pt(s*5.47,0,.32)
    pinnacle(g,x,z,12.13,1.3,1.84)
  }
  f.box(stone,0,6.91,.32,12.94,.39,.66,trim)
  f.box(stone,0,11.6,.26,13.49,.21,.81,trim)
  crenels(g,f,13.73,12.08,1.22)
  for(let i=0;i<5;i++)f.box(stone,0,.48-i*.128,1.06+i*.46,6.2+i*.32,.17,.54,trim)
  const solarium=new Face(22.08,18.91,-1)
  for(let i=-4;i<=4;i++){
    solarium.pane(g.panes,3,i*1.69,.35,1.58,3.27)
    solarium.box(g.steel,i*1.69+.79,1.99,.067,.112,3.39,.181,lead)
  }
  solarium.box(g.stone,0,3.83,.31,16.1,.21,.94,trim)
  m.site.prism(1.11,13.02,18.6,19.4,0,1.12)
}

export function firestone(){
  const m=new Model('Firestone Library',survey.firestone,4,0xfbf5e8,false,0xc1c5c4).shell()
  const skip=(course:Course,u:number)=>{
    const [x,,z]=course.f.pt(u,0)
    return course.top>25 || z>18.4 && x>0 && x<31
  }
  ranges(m,m.main,'library',false,skip)
  tower(m,m.main,8.44,11.06,32,'firestone')
  libraryEntry(m,m.main)
  for(const wall of m.walls) {
    const {width,exterior,hi,f}=wall
    if(!exterior||width<6||hi<7.26)continue
    const n=Math.max(2,Math.floor((width-.5)/3.16+.51))
    for(let i=0;i<=n;i++){
      const x=(i-n*.5)*(width-.35)/n
      f.box(m.main.stone,x,hi*.5,.073,.238,hi,.38,ashlar)
      f.box(m.main.stone,x,hi-.14,.117,.493,.64,.44,trim)
    }
  }
  return m.complete(g=>{
    ranges(m,g,'library',true,skip)
    tower(m,g,8.44,11.06,32,'firestone',true)
    const f=new Face(7.22,18.92,-1)
    for(let i=-4;i<=4;i++)f.box(g.stone,i*1.044,8.99,.095,.089,3.51,.232,trim)
  })
}

function collegiate(m:Model,isCleveland:boolean) {
  const w=isCleveland?11.64:8.14, d=isCleveland?11.42:7.91,h=isCleveland?42.7:36.4
  const style=isCleveland?'cleveland':'holder'
  const f=isCleveland?new Face(0,6.37,-1,0):new Face(.24,-3.628)
  const skip=(course:Course,u:number,y:number)=>{
    const [x,,z]=course.f.pt(u,y)
    return course.top>25||(Math.abs(x)<4.98&&Math.abs(z)<7.1)
  }
  const g=m.main
  ranges(m,g,'collegiate',false,skip)
  tower(m,g,w,d,h,style)
  gate(g,f,isCleveland?3.09:2.47,4.92,.097)
  for(const s of [-1,1])lancet(g,f,s*1.25,6.48,1.51,3.37,{kind:1})
  if(!isCleveland){
    const north=new Face(26,-3.72)
    const rear=new Face(26,6.88,-1,0)
    for(const x of [-17.43,-5.39,6.14,18.09])chimney(g,x+26,1.54,11.8,3.75,1.2,1.61,0x856b57)
    for(const facade of [north,rear]){
      for(const s of [-1,1]){
        const x=19.86*s
        facade.box(g.stone,x,5,.13,.64,10.35,.64,ashlar)
        for(const y of [1.16,4.92,9.99])facade.box(g.stone,x,y,.18,.81,.24,.79,trim)
      }
    }
    const east=new Face(60.24,31.29,0,1)
    for(const u of [-19.26,-7.56,7.62,19.31]){
      const [x,,z]=east.pt(u,0,-5.01)
      chimney(g,x,z,11.9,3.44,1.32,1.33,0x856b57)
    }
  }else{
    weatherVane(g,-3.6,-3.15,h+.25,.91)
    for(const x of [-19.19,-29.53,-40.95]){
      chimney(g,x,-.26,15.63,2.33,1.49,.82,0x846751)
    }
    const bay=new Face(-49.1,7.78,-1)
    for(const x of [-2.31,0,2.31])lancet(g,bay,x,13.71,1.61,5.12,{kind:2})
    crenels(g,bay,7.84,20.76)
  }
  return m.complete(close=>{
    ranges(m,close,'collegiate',true,skip)
    tower(m,close,w,d,h,style,true)
    if(!isCleveland){
      for(const side of [new Face(26,-2.61),new Face(26,5.89,-1)]){
        for(let k=-4;k<=4;k++)dormer(close,side,k*4.55,10.74,1.44,1.18,2.71)
      }
      const south=new Face(26,66.31,-1)
      for(let k=-3;k<=3;k++)dormer(close,south,k*5.35,10.93,1.58,1.26,2.48)
    }else{
      for(const side of [new Face(-25,-4),new Face(-25,3.95,-1)]){
        for(let k=-3;k<=3;k++)dormer(close,side,k*5.2,13.94,1.69,1.28,2.63)
      }
    }
  })
}

export function holder(){
  return collegiate(new Model('Holder Tower and Madison Hall',survey.holder,5,0xe1dcd3).shell(),false)
}
export function cleveland(){
  return collegiate(new Model('Cleveland Tower, Old Graduate College',survey.cleveland,6,0xd7d2c9).shell(),true)
}
