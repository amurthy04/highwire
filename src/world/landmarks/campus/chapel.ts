import { Face, Model, Work, ashlar, edge, ivory, lead, tau, trim } from './fabric'
import { gate, lancet, pinnacle, spike } from './ornament'
import survey from './survey.json'

const limestone = 0xc3b9a4

function buttress(g:Work,f:Face,x:number,base:number,top:number,w:number,depth:number){
  const {stone}=g
  const h=top-base
  for(const [a,b,s] of [[-.055,.26,1],[.26,.55,.82],[.55,.88,.63],[.88,1,.48]]){
    const y=base+b*h
    f.box(stone,x,y-(b-a)*h*.5,depth*s*.44,w*(.73+.27*s),(b-a)*h,depth*s,ashlar)
    f.box(stone,x,y,depth*s*.47,w*(.86+.29*s),.17,depth*s+.21,trim)
    const left=x-w*.54,right=x+w*.54
    stone.face(f.pt(left,y+.08,depth*s+.075),f.pt(right,y+.08,depth*s+.075),
      f.pt(right,y+.49,depth*s*.47),limestone,f.pt(left,y+.49,depth*s*.47))
  }
}

function rose(g:Work,f:Face,y:number,r:number,d:number,n:number){
  f.ring(g.stone,0,y,d,r,.098*r,trim,n*3)
  f.ring(g.stone,0,y,d+.029,r*.89,.059*r,limestone,n*3)
  f.ring(g.stone,0,y,d+.069,r*.34,.066*r,trim,n*2)
  f.circle(g.steel,0,y,d-.038,r*.27,0x754031,12)
  for(let i=0;i<n;i++){
    const a=i*tau/n, s=Math.sin(a),c=Math.cos(a)
    const x=r*s*.61,v=y+r*c*.61
    f.ring(g.stone,x,v,d+.078,r*.214,r*.051,limestone,8)
    f.beam(g.stone,r*s*.28,y+r*c*.28,r*s*.41,y+r*c*.41,d+.056,r*.055,trim)
    f.beam(g.stone,r*s*.83,y+r*c*.83,r*s*.93,y+r*c*.93,d+.082,r*.058,trim)
  }
}

function window(g:Work,f:Face,y:number,w:number,h:number,d:number) {
  const rise=w*.79
  const spring=y+h-rise
  f.pane(g.panes,6,0,y,w,h,rise,true,d)
  for(const k of [0,1,2]){
    const width=w+.19+.39*k,plane=d+.091+k*.096
    f.arch(g.stone,0,spring,width,rise+.08+k*.23,plane,.209,k===1?edge:trim,true,20)
    for(const s of [-1,1])f.box(g.stone,s*width*.5,(y+spring)*.5,plane,.211,spring-y,.27,k===1?edge:trim)
  }
  f.box(g.stone,0,y-.23,d+.17,w+1.54,.41,.91,trim)
  for(const sign of [-1,1]){
    const a=f.offset(sign*w*.25,.095)
    a.arch(g.stone,0,spring,w*.492,w*.375,d+.014,.191,limestone,true,16)
    a.arch(g.stone,0,spring,w*.45,w*.335,d+.055,.116,trim,true,14)
    a.ring(g.stone,0,spring+w*.187,d+.105,w*.087,.116,trim,13)
    for(const s of [-1,1]){
      const u=s*w*.123
      a.arch(g.stone,u,spring,w*.246,w*.175,d+.008,.15,trim,true,8)
      a.box(g.stone,u,(spring+y)*.5,d+.061,.114,spring-y,.145,trim)
      a.box(g.stone,0,(spring+y)*.5,d+.061,.182,spring-y,.214,trim)
    }
  }
  f.box(g.stone,0,(spring+y)*.5,d+.21,.33,spring-y,.36,trim)
  f.box(g.stone,0,(spring+y)*.5,d+.165,w,.175,.17,limestone)
  rose(g,f,spring+rise*.487,w*.174,d+.25,8)
}

function west(m:Model) {
  const g=m.main,{stone}=g
  const f=new Face(-39.27,.45,0,-1)
  window(g,f,10.05,8.57,15.65,.156)
  gate(g,f,4.62,7.18,.56)
  for(const s of [-1,1]){
    const sub=f.offset(s*5.33)
    gate(g,sub,2.03,4.95,.39)
    lancet(g,f,s*6.55,10.03,1.1,8.52,{kind:6,depth:.16})
    buttress(g,f,s*8.36,.18,24.8,1.48,2.13)
    buttress(g,f,s*3.42,.18,8.73,1.13,2.24)
    f.beam(stone,0,9.54,s*3.62,6.84,1.34,.37,trim)
    f.beam(stone,0,9.13,s*3.28,6.72,1.31,.19,edge)
    stone.face(f.pt(0,9.46,1.17),f.pt(s*3.54,6.82,1.17),f.pt(0,7.86,1.17),limestone)
    f.box(stone,s*5.26,5.92,.38,2.77,.57,1.16,ashlar)
    f.box(stone,s*5.26,6.22,.52,2.96,.147,1.27,trim)
    f.box(stone,s*5.35,7.33,.063,2.51,1.92,.191,edge)
    for(let i=0;i<4;i++){
      const u=s*5.35+(i-1.5)*.61
      f.box(stone,u,7.33,.193,.452,1.79,.154,ashlar)
    }
    const [x,,z]=f.pt(s*8.36,0,.71)
    pinnacle(g,x,z,24.85,1.11,3.11)
    m.site.prism(x-.57,x+.57,z-.57,z+.57,21.7,27.78)
  }
  const front=m.ground(-41,0)
  for(let i=0;i<5;i++){
    f.box(stone,0,front+i*.11-.133,3.12-i*.46,16.3-i*.62,.28,.48,limestone)
  }
  f.box(stone,0,front+.181,.69,14.0,.556,1.37,ashlar)
  f.box(stone,0,9.08,.171,16.9,.37,.64,trim)
  f.box(stone,0,9.36,.279,16.9,.098,.68,edge)
  f.circle(stone,0,8.35,1.38,.48,edge)
  f.ring(stone,0,8.35,1.46,.39,.12,trim)
}

function crossing(m:Model){
  const g=m.main
  for(const dir of [-1,1]) {
    const east=dir>0
    const f=new Face(east?39.66:-39.32,.45,0,dir)
    const width=east?7.39:8.7
    const foot=32-width*.94
    if(east){
      window(g,f,5.9,8.57,19.86,.128)
      for(const s of [-1,1])buttress(g,f,s*6.46,-1.03,25.6,1.42,1.91)
      f.box(g.stone,0,4.19,.13,13.59,.44,.58,limestone)
    }
    for(const s of [-1,1]){
      f.beam(g.stone,0,32.16,s*width,foot,.13,.45,trim)
      f.beam(g.stone,0,31.45,s*width,foot-.68,.12,.165,edge)
      f.beam(g.stone,0,31.09,s*width,foot-1.05,.13,.118,ashlar)
    }
    for(let i=0;i<3;i++){
      lancet(g,f,(i-1)*1.17,27.33,.69,i===1?2.52:1.84,{kind:5,depth:.184})
    }
    f.box(g.stone,0,32.73,.047,.231,2.58,.287,trim)
    f.box(g.stone,0,33.28,.047,1.23,.237,.279,trim)
    const t=new Face(11.7,dir<0?-15.52:15.33,-dir,0)
    window(g,t,8.56,7.63,15.44,.162)
    for(const s of [-1,1]){
      t.beam(g.stone,0,30.57,s*7.7,24.32,.083,.38,trim)
      buttress(g,t,s*5.89,.14,24.41,1.17,1.36)
    }
    t.box(g.stone,0,7.37,.067,12,.36,.44,limestone)
  }
  g.steel.box(.29,32.08,.45,79.85,.22,.32,lead)
  g.steel.box(11.7,30.45,-.11,.31,.19,30.67,lead)
  for(const [x,y] of [[2.57,33.2],[17.82,29.4]]){
    for(const h of [14.91,23.61,y-1.23,y-.12])g.stone.cylinder(x,h,-14.49,2.51,.283,trim,8)
    g.stone.cylinder(x,y-.36,-14.49,2.37,1.1,ashlar,8)
    spike(g,x,-14.49,2.49,y+.14,y+1.78,0x766f65,8)
    pinnacle(g,x,-14.49,y+1.39,.51,1.1)
    m.site.prism(x-1,x+1,-15.5,-13.5,y,y+1.85)
  }
}

function aisles(m:Model){
  const g=m.main
  for(const side of [-1,1]){
    const south=side>0
    const aisle=new Face(-18.09,south?10.07:-10.94,-side,0)
    const main=new Face(-18.09,south?10.07:-7.79,-side,0)
    const count=south?7:6
    const width=south?42.01:35.36,step=width/count
    for(let i=0;i<=count;i++){
      const x=(i-count*.5)*step+(south?0:-3.08)
      buttress(g,aisle,x,-.07,south?22.92:14.1,1.1,south?2.03:1.69)
      if(!south){
        buttress(g,main,x,14.4,24.22,.84,1.09)
        g.stone.beam(main.pt(x,20.2,.46),aisle.pt(x,13.64,.93),.61,limestone)
        g.stone.beam(main.pt(x,19.38,.46),aisle.pt(x,12.5,1.13),.37,edge)
      }
      const [u,,v]=aisle.pt(x,0,.65)
      pinnacle(g,u,v,south?22.97:14.23,.61,1.95)
      if(i===count)continue
      const bay=x+step*.5
      lancet(g,main,bay,15.19,3.71,south?6.86:7.31,{double:true,kind:6,depth:.15})
      lancet(g,aisle,bay,3.67,3.39,south?8.7:8.56,{double:true,kind:6,depth:.17})
    }
    for(const y of [2.81,13.1])aisle.box(g.stone,south?0:-3.07,y,.091,width,.204,.337,trim)
    main.box(g.stone,south?0:-3.07,south?22.62:23.77,.122,width,.376,.441,limestone)
    const chancel=new Face(32.62,south?7.87:-7.51,-side,0)
    for(const s of [-1,1]){
      buttress(g,chancel,s*5.17,-.67,24.8,1.06,1.6)
      lancet(g,chancel,s*2.53,6.74,3.35,15.11,{kind:6,double:true,depth:.162})
    }
    buttress(g,chancel,0,-.6,24.8,1.06,1.6)
  }
}

function carving(g:Work) {
  const west=new Face(-39.28,.45,0,-1)
  for(const s of [-1,1]) {
    for(const y of [5.6,13,20.4]){
      const f=west.offset(s*8.36,.97)
      lancet(g,f,0,y,.49,2.03,{kind:5,depth:y>17?.49:y>9?.84:1.25})
    }
    for(let i=0;i<16;i++){
      const t=(i+.5)/16
      west.box(g.stone,s*8.41*t,31.22-7.95*t,.27,.24,.56,.32,ivory)
    }
    for(const x of [2.69,4.03,6.58]){
      west.box(g.stone,s*x,2.77,.77,.224,4.48,.31,trim)
      west.box(g.stone,s*x,5.07,.75,.49,.22,.47,ivory)
    }
    for(let i=0;i<5;i++){
      const x=2.46+i*.188
      west.arch(g.stone,0,4.24,x*2,3.03+i*.274,.76+i*.124,.12,trim)
    }
  }
}

export function chapel(){
  const model=new Model('Princeton University Chapel',survey.chapel,2,0xfff8eb).shell()
  west(model)
  crossing(model)
  aisles(model)
  return model.complete(carving)
}
