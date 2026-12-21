import type {Dimensions,Finish,Shell} from './motorcar'
import {TAU,mix} from './math'
import {cross,norm,plus,times,type V3} from './sculpt'

type Guide=(u:number,v:number)=>V3
type Curve=(a:number,b:number,c:number,d?:number)=>V3
type Section=(t:number,v:number,proud?:number)=>V3
const black:Finish=[0x15191c,0],bright:Finish=[0xc2cace,3],alloy:Finish=[0x848c92,17]
const gun:Finish=[0x373f44,17],graphite:Finish=[0x21272c,17],silver:Finish=[0x929ba2,3]
const belt:Finish=[0x252729,14],grip:Finish=[0x1b1d1f,14],channel:Finish=[0x101214,14]
const up:V3=[0,1,0],front:V3=[0,0,-1]
const steps=(n:number)=>Array.from({length:n+1},(_,i)=>i/n)
const flat=[0,1]

/** True tyre, wheel and brake sections. Distances along the spindle are
 * metres from the bead. Radial coordinates are fractions of rolling radius
 * so a crossover and a city cab can have different sidewall aspect ratios.
 * Negative hinge height means the carrier steers but doesn't rotate. */
export function castWheel(g:Shell,kind:number,d:Dimensions,s:number,z:number){
  const f=g.fittings,r=d.wheel,x=s*(d.width/2-.023)
  const face:V3=[s,0,0]
  const rim=(a:number,v:number,offset:number):V3=>[x+s*offset,
    r+r*v*Math.cos(TAU*a),z+r*v*Math.sin(TAU*a)]
  const along=(v:number):V3=>[x+s*v,r,z]
  const width=kind===2?.66:kind===1?.638:.687
  const spin=(radius:number)=>g.hinge(radius,z)
  type Station=[number,number,Finish?]
  const sweep=(stations:Station[],n:number,base:Finish)=>{
    const guide:Guide=(t,i)=>{
      const p=stations[Math.max(i-1,0)],q=stations[Math.min(i+1,stations.length-1)]
      const dx=q[0]-p[0]
      return [s*r*(p[1]-q[1]),dx*Math.cos(TAU*t),dx*Math.sin(TAU*t)]
    }
    g.patch(steps(n),stations.map((_,i)=>i),
      (t,i)=>rim(t,stations[i][1],stations[i][0]),
      (_,i)=>stations[Math.floor(i)][2]??base,guide,true)
  }
  spin(r)
  // Both shoulders, three evacuation channels, two cap strips and a raised
  // moulding around the outer bead. The outboard face is gently convex.
  sweep([
    [-.211,width],[-.223,.811],[-.219,.914],[-.201,.977,grip],[-.182,.995,grip],
    [-.161,1,grip],[-.146,1,channel],[-.143,.983,channel],[-.137,.983,channel],
    [-.134,1,grip],[-.117,1,channel],[-.114,.981,channel],[-.106,.981,channel],
    [-.103,1,grip],[-.079,1,channel],[-.076,.983,channel],[-.07,.983,channel],
    [-.067,1,grip],[-.049,1,grip],[-.029,.993,grip],[-.013,.977],
    [.002,.933],[.008,.889],[.012,.838],[.011,.782],[.002,width+.024],
    [.002,width+.009,channel],[-.004,width]
  ],56,belt)
  // Angled shoulder sipes and the raised guide marks are modelled on the
  // circumference. They move with the rubber and never cross the ground.
  for(let i=0;i<42;i++){
    const a=i/42
    for(const side of [-1,1]){
      const tread:Guide=(u,v)=>{
        const t=a+u*.00159+side*v*.0046
        const off=side<0?[-.200,-.182,-.161]:[-.013,-.029,-.049]
        return rim(t,[.978,.997,1][v],off[v])
      }
      g.patch(flat,[0,1,2],tread,channel,[0,Math.cos(a*TAU),Math.sin(a*TAU)])
    }
    if(i%3===1){
      const begin=a+.001
      g.patch([begin,begin+.006],[.86,.901],(t,v)=>rim(t,v,mix(.0127,.0084,(v-.86)/.041)),
        grip,face)
    }
  }
  const w=width
  sweep([[-.195,w-.051],[-.037,w-.056],[-.013,w-.041,alloy],[.006,w-.019,bright],
    [.01,w-.009,bright],[.007,w,silver],[.001,w+.005]],48,graphite)
  // Turned brake disc, darker unswept hub and a ring of drilled holes.
  f.disc(along(-.083),face,w*r*.967,0x101215,0,32)
  sweep([[-.065,.533],[-.056,.539],[-.048,.535,alloy],[-.048,.356,gun],
    [-.042,.327],[-.038,.299]],36,gun)
  f.disc(along(-.038),face,r*.301,0x343a40,17,24)
  for(let i=0;i<20;i++){
    const a=i/20
    const hole=rim(a,.487,-.047)
    f.disc(hole,face,.0056,0x282c30,0,6)
  }
  // A solid, non-rolling caliper clamps the back of the rotor.
  spin(-r)
  const caliper:Finish=kind===0?[0x70453d,17]:[0x454a50,17]
  g.patch(steps(8),[0,.14,.27,.68,.86,1],(t,v)=>{
    const a=.171+t*.156
    const taper=.043*Math.abs(2*t-1)**3
    return rim(a,mix(.333+taper,.563-taper,v),-.041+.023*Math.sin(Math.PI*v)**.44)
  },caliper,face)
  g.strip(6,t=>rim(.19+.118*t,.409,-.016),t=>rim(.19+.118*t,.434,-.016),silver,face)
  spin(r)
  // Forged spokes with rolled edges and a machined face. Each style has
  // its own sweep and fork. The fixed brake hardware is visible in between.
  const spokes=kind===2?6:kind===1?7:5
  for(let k=0;k<spokes;k++){
    const a=k/spokes
    const blade=(u:number,v:number):V3=>{
      const taper=mix(kind===1?.039:.049,.016,v**.77)
      const rake=(kind===2?.012:.026)*v
      const offset=.019-.012*v+.008*Math.sin(Math.PI*v)-.022*Math.abs(u)**5
      return rim(a+rake+u*taper,mix(.146,w-.013,v),offset)
    }
    g.patch([-1,-.88,-.601,.27,.842,1],[0,.17,.449,.76,1],blade,
      (u)=>Math.abs(u)>.91?gun:u<-.58?alloy:bright,face)
    if(kind!==1){
      g.patch([-1,-.65,.61,1],[0,.38,.76,1],(u,v)=>
        rim(a+.002-.048*v+u*.011,mix(.287,w-.029,v),.017-.006*v-.009*u*u),
        u=>Math.abs(u)>.76?gun:silver,face)
    }
  }
  sweep([[-.013,.223],[.011,.221,bright],[.024,.203,alloy],[.026,.126,bright],
    [.028,.111,graphite],[.023,.093]],30,gun)
  f.disc(along(.023),face,.095*r,0x202a30,9,18)
  f.disc(along(.024),face,.057*r,0x929b9f,3,12)
  for(let i=0;i<5;i++){
    const at=(off:number)=>rim(i*.2+.087,.166,off)
    f.disc(at(.027),face,.0124,0x22272a,0,9)
    f.tube(at(.027),at(.032),.0089,.0077,0x83898e,17,6,false)
    f.disc(at(.032),face,.0077,0xbec6c6,3,6)
  }
  f.tube(rim(.077,w-.031,.001),rim(.077,w-.057,.021),.0047,.0044,0x14171a,0,6)
  g.hinge()
}

/** Concentric chrome barrel, baffle and curved projector optic. */
export function projector(g:Shell,center:V3,out:V3){
  const x=norm(cross(out,up)),y=cross(x,out)
  const shell:Finish=[0x213242,9],optic:Finish=[0x8399a6,18],low:Finish=[0xaad2e7,4]
  const parts:[number,number,Finish][]=[
    [.050,-.006,graphite],[.048,.003,alloy],[.045,.006,bright],
    [.042,.006,silver],[.039,.002,shell],[.035,-.002,[0x6e8393,3]],
    [.032,.001,optic],[.028,.005,optic],[.021,.008,low],[.011,.010,low],[.001,.011,low]
  ]
  g.patch(steps(24),parts.map((_,i)=>i),(u,v)=>{
    const [radius,depth]=parts[v]
    return plus(plus(center,times(out,depth)),plus(times(x,radius*Math.cos(TAU*u)),times(y,radius*Math.sin(TAU*u))))
  },(t,v)=>parts[Math.floor(v)][2],out,true)
}

/** Rounded stainless belt returns and flocked vertical glass channels.
 * In particular the B-pillar gets a lined inner face. The far side is
 * visible through the cabin when moving alongside a parallel car. */
export function beltTrim(g:Shell,s:number,utility:boolean,at:Section,flank:Section,axle:number){
  const guide:V3=[s,.23,0],inside:V3=[-s,0,0]
  const end=utility?.914:.867
  for(const [a,b] of [[.031,.069],[.45,.524],[.731,.756],[end,end+.029]]){
    g.patch([0,.15,.39,.63,.85,1],steps(11),(u,v)=>
      at(mix(a,b,u),.06+v*.87,.001+.008*Math.sin(u*Math.PI)),
      (u,v)=>u<.18||u>.8?black:[0x252b30,9],guide)
    g.patch([0,.24,.72,1],steps(7),(u,v)=>
      at(mix(a,b,u),v,-.009-.018*Math.sin(Math.PI*u)),[0x37383a,16],inside)
  }
  for(const row of [.067,.934]){
    g.patch(steps(24),[0,.18,.58,.83,1],(u,v)=>
      at(mix(.048,end+.016,u),row+(v-.5)*.037,.0038+.008*Math.sin(v*Math.PI)),
      (u,v)=>v<.15||v>.87?black:v<.411?alloy:bright,guide)
    g.patch(steps(22),[0,.22,.47,.74,1],(u,v)=>
      at(mix(.041,end+.018,u),row+(v-.5)*.081,-.011-.007*Math.sin(v*Math.PI)),
      [0x373638,16],inside)
  }
  if(s===1){
    // A stamped filler door above the aft shoulder. Form its lip directly
    // on the curved quarter panel rather than using a flat decal.
    g.patch(steps(36),[0,.17,.32,.416,.5,.66,.78,.879,1],(u,v)=>{
      const d=.742+v*.516
      return flank(axle+.327+.084*d*Math.sin(TAU*u),.739+.083*d*Math.cos(TAU*u),
        .0028+.0015*Math.sin(Math.PI*v)-.0023*Math.exp(-177*(v-.5)**2))
    },[0xffffff,1],guide,true,{channels:(u,v)=>[(v-.5)*.04,1,1]})
  }
}

/** Individual reflector ribs under a continuous swept light guide. */
export function lightBar(g:Shell,at:Section,rear:boolean,s:number) {
  const guide:V3=[s*.31,0,rear?1:-1]
  const color:Finish=rear?[0xa61d13,8]:[0x7a8492,9]
  const source:Finish=rear?[0xc82616,5]:[0xaec3c9,4]
  g.patch(steps(18),[0,.039,.157,.197],(u,v)=>
    at(u,v,.002+.007*Math.sin(Math.PI*v/.197)),(u,v)=>v<.03||v>.156?color:source,guide)
  for(let j=0;j<15;j++){
    const a=(j+.26)/15
    g.patch([0,.3,.76,1],flat,(t,v)=>at(a+t*.035,.034+.123*v,.007+.004*Math.sin(Math.PI*t)),color,guide)
  }
  g.patch(steps(16),[0,.37,.88,1],(u,v)=>at(u,.941+.066*v,.003+.008*Math.sin(Math.PI*v)),
    (u,v)=>rear?color:v<.32?silver:gun,guide)
}

export function brightwork(g:Shell,kind:number,fit:Dimensions,face:Curve,flank:Curve,lid:Curve,wind:Curve,roof:Section){
  const f=g.fittings
  const length=fit.length/2,guard=fit.axle-fit.wheel-.094
  for(const s of [-1,1]){
    const side:V3=[s,0,0]
    // Sill return, lower bumper reflectors and a shallow painted belt lip.
    g.patch(steps(22),[0,.24,.52,1],(t,v)=>{
      const y=(kind===2?.231:.177)+.058*v
      return flank(s,(2*t-1)*guard,y,.017+.016*Math.sin(Math.PI*v))
    },(u,v)=>v>.76?gun:graphite,side)
    for(const end of [-1,1]){
      const outward:V3=[0,0,end]
      const sensor=face(end,s*.535,end<0?.42:.368,.010)
      f.disc(sensor,outward,.0141,0x282e35,9,10)
      f.disc(plus(sensor,times(outward,.0017)),outward,.0104,0xffffff,1,10)
      // A narrow moulding around the curved, bonded windshield.
      const v=(t:number,u:number)=>wind(end,s*(.879+.034*u),.06+t*.862,
        .0028+.006*Math.sin(Math.PI*u))
      g.patch(steps(12),[0,.23,.67,1],v,(u,x)=>x>.69?gun:black,[0,.58,end])
      g.patch(steps(13),[0,.37,.75,1],(t,u)=>lid(end,s*(.787+.017*u),t,
        .002+.0036*Math.sin(Math.PI*u)),[0xffffff,1],up)
    }
    const well=(t:number,v:number):V3=>face(-1,s*(.584+.241*t),.212+.068*t+.097*v,
      .026+.009*Math.sin(Math.PI*v))
    g.patch(steps(8),[0,.22,.43,.57,.81,1],well,(u,v)=>v>.764?bright:gun,front)
    for(const k of [0,1,2]){
      const q=well(.251+k*.233,.492)
      f.disc(plus(q,[0,0,-.004]),front,.017,0x232b37,9,12)
      f.disc(plus(q,[0,0,-.006]),front,.012,0x9bb4bd,18,10)
    }
  }
  // The lower air intake has a real woven lattice behind its rolled rim.
  for(const slope of [-1,1])for(let j=0;j<=19;j++) {
    const t0=-.266+.028*j
    g.patch([0,.5,1],flat,(t,v)=>face(-1,t0+slope*.039*(t-.5)+(v-.5)*.0048,
      .139+t*.195,.029+.0023*(slope+1)),slope<0?gun:graphite,front)
  }
  for(let j=0;j<5;j++){
    const t=.159+.152*j
    g.patch(steps(12),[0,.43,.76,1],(u,v)=>face(-1,(2*u-1)*(.355+.034*t),
      .493+.296*t+.014*v,.024+.008*Math.sin(Math.PI*v)),(u,v)=>v<.23?gun:bright,front)
  }
  // Formed trunk spoiler and a shadowed license recess, with fixing screws.
  g.patch(steps(18),[0,.31,.59,.82,1],(u,v)=>lid(1,(u*2-1)*.82,.865+v*.125,
    .002+Math.sin(Math.PI*u)*(.011+.019*Math.sin(Math.PI*v))),[0xffffff,1],up)
  for(const s of [-1,1])for(const end of [-1,1]){
    const y=end<0?.408:.554
    f.disc([s*.102,y+.060,end*(length+.055)],[0,0,end],.0054,0x5a5e62,17,8)
  }
  if(kind!==1){
    // Shark-fin antenna with a broad gasket and a swept crest.
    g.patch(steps(16),[0,.09,.37,.78,1],(u,v)=>{
      const a=u*TAU,scale=.98-.88*v
      const t=.773+.089*v+scale*.061*Math.sin(a)
      return roof(.039*scale*Math.cos(a),t,.002+.058*v)
    },(u,v)=>v<.09?black:[0xffffff,1],(u,v)=>[Math.cos(u*TAU),.33,Math.sin(u*TAU)],true)
  }
}
