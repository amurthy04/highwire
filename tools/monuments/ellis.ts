import type { Stage,Carver,Point } from './stage'
import { towerXs,towerZs } from '../../src/world/landmarks/harbor/plan'

const red=0xa9644c, sienna=0x904638, trim=0xe5dac1, sand=0xccbaa1, amber=0xffc164
const shadow=0x534744, slate=0x586768, patina=0x748883, dark=0x282b2a, steel=0x565653
const lite=0xabc0c3, pane=0x33484f
const HALF=Math.PI*.5
const {sin,cos,PI}=Math

function panel(b:Carver,x:number,y:number,z:number,w:number,h:number,c:number) {
  const a=w*.5,d=h*.5
  b.face([x-a,y-d,z],[x+a,y-d,z],[x+a,y+d,z],c,[x-a,y+d,z])
}

/** Stone voussoirs and recessed glass around a rectangular or round-headed light. */
function arch(s:Stage,x:number,y:number,z:number,span:number,h:number,border:number,n=16,fan=false) {
  const glass=s.layer(fan||Math.sin(x*11.17+y)>0?'window':'glass'),stone=s.layer('stone'),metal=s.layer('alloy')
  const r=span/2,center=y+h-r
  const visible=z+.088,frame=z+.295
  panel(glass,x,y+(h-r)/2,visible,span,h-r,pane)
  const point=(a:number,rr:number,d:number):Point=>[x+rr*cos(a),center+rr*sin(a),d]
  for(let j=0;j<n;j++){
    const a=PI*j/n,b=PI*(j+1)/n
    const key=j===Math.floor(n/2)
    const outer=r+border*(key?1.27:1)
    const d=frame+(s.near&&key?.094:0)
    glass.face([x,center,visible],point(a,r,visible),point(b,r,visible),pane)
    stone.face(point(a,r,d),point(a,outer,d),point(b,outer,d),j%2?trim:sand,point(b,r,d))
    if(s.near)stone.face(point(a,r,visible),point(a,r,d),point(b,r,d),shadow,point(b,r,visible))
  }
  for(const sign of [-1,1]) {
    const u=x+sign*(r+.5*border)
    stone.box(u,y+(h-r)*.5,z+.16,border,h-r,.31,trim)
    if(!s.near)continue
    stone.box(u,center,z+.23,border*1.57,border*.73,.42,sand)
    stone.box(u,y+border*.47,z+.16,border*1.28,border,.39,sand)
  }
  if(!s.near) {
    panel(stone,x,center,frame,span,.21,trim)
    return
  }
  stone.box(x,y-.13,z+.23,span+border*2.1,.266,.47,sand)
  panel(metal,x,center,z+.205,span,.157,dark)
  const count=fan?8:3
  for(let i=1;i<count;i++)panel(metal,x-r+i*span/count,y+(h-r)/2,z+.191,fan?.119:.076,h-r,steel)
  if(fan){
    for(let i=1;i<8;i++)metal.beam([x,center,z+.19],point(i*PI/8,r,z+.19),.119,steel)
    for(let i=1;i<5;i++)panel(metal,x,y+i*(h-r)/5,z+.196,span,.116,steel)
    for(const delta of [-span/6,span/6])stone.box(x+delta,y+(h-r)*.5,z+.287,.237,h-r,.38,sand)
    stone.box(x,y+.135,z+.485,span+.25,.33,.98,trim)
  }
}

function sash(s:Stage,x:number,y:number,z:number,w:number,h:number,trimmed=true) {
  const stone=s.layer('stone'),glass=s.layer(Math.cos(x*11.13+y*5.08)>.29?'window':'glass'),metal=s.layer('alloy')
  panel(glass,x,y,z+.06,w,h,pane)
  if(!s.near)return
  if(trimmed){
    panel(stone,x,y+h*.5+.13,z+.17,w+.53,.38,trim)
    panel(stone,x,y-h*.5-.069,z+.17,w+.47,.249,sand)
    for(const sign of [-1,1])panel(stone,x+sign*(w*.5+.071),y,z+.128,.177,h+.11,sand)
    panel(stone,x,y+h*.5+.129,z+.185,.344,.493,sand)
  }
  panel(metal,x,y,z+.089,.086,h,steel)
  panel(metal,x,y+.046*h,z+.093,w,.091,steel)
  panel(metal,x,y+.276*h,z+.093,w,.066,dark)
}

function wings(s:Stage) {
  const brick=s.layer('brick'),stone=s.layer('stone'),roof=s.layer('slate')
  // Side pavilions and their belt courses, matched to the surveyed footprints.
  for(const sign of [-1,1]){
    const x=.35+sign*39.25
    brick.box(x,7.17,.49,40.38,24.52,50.7,red)
    stone.box(x,1.18,.49,40.71,6.86,51.01,sand)
    roof.box(x,19.76,.49,40.11,1.28,50.43,slate)
    for(const [y,w,c]of [[4.51,.495,trim],[5.11,.26,sand],[9.07,.25,sand],[13.29,.27,sand],[17.91,.24,trim],[18.84,.62,trim],[19.35,.311,sand]]) {
      if(s.near||w>.3)stone.box(x,y,.49,41.13,w,51.5,c)
    }
    for(let j=0;j<3;j++) {
      const isEnd=j===2
      const width=isEnd?50.7:40.38
      const turn=isEnd?sign*HALF:j*PI
      s.at(isEnd?x+sign*20.19:x,0,isEnd?.49:.49+25.35*(j?-1:1),turn,()=>{
        const points=isEnd?11:9
        const offset=sign*(j?-1:1)
        for(let k=0;k<points;k++){
          const u=(k-(points-1)/2)*4.29
          if(!isEnd&&u*offset< -11.1)continue
          sash(s,u,2.42,.174,1.43,1.93,false)
          sash(s,u,7.076,0,2.23,2.917)
          sash(s,u,11.24,0,2.23,2.916)
          if(s.near)arch(s,u,13.95,0,2.32,3.16,.289,9)
          else sash(s,u,15.29,0,2.35,3.15)
        }
        if(!isEnd) {
          // Slightly projecting tower bases terminate the arcaded center.
          const u=-offset*15.226
          brick.box(u,11.631,.346,7.34,13.56,.763,sienna)
          for(const sign of [-1,1]) {
            stone.box(u+3.313*sign,11.878,.71,.735,14.499,.47,trim)
            if(s.near)for(let k=0;k<9;k++)stone.box(u+3.313*sign,5.849+k*1.416,.891,.972,.688,.329,sand)
          }
          arch(s,u,6.047,.742,4.127,9.565,.613,s.near?15:8,true)
          stone.box(u,16.558,.873,6.041,.384,.526,trim)
          stone.box(u,5.231,.712,7.714,.446,1.198,trim)
          for(let k=-1;k<=1;k++)sash(s,u+k*1.914,2.16,.165,1.4,3.195,false)
        }
        for(const d of [-1,1]){
          const v=d*(width/2-.712)
          stone.box(v,11.636,.071,1.256,13.509,.372,sand)
          if(s.near)for(let i=0;i<11;i++)stone.box(v,5.66+1.152*i,.28,i%2?1.27:1.71,.59,.18,trim)
        }
        if(s.near){
          for(let i=0;i<points*3;i++)panel(stone,(i+.5)*width/(points*3)-width*.5,18.314,.35,.584,.223,sand)
          stone.box(0,20.03,-.023,width+.46,.69,.412,trim)
          stone.box(0,20.4,-.025,width+.54,.156,.57,sand)
        }
      })
    }
    // Smaller attic roof behind the parapets.
    roof.slope(x+sign*4.09,.49,20.31,21.97,28.12,45.69,23.12,40.68,slate)
    if(s.near)for(let k=0;k<5;k++) {
      const z=-15.15+k*8.01
      roof.box(x+sign*3.83,22.13,z,15.872,.398,2.41,patina)
      for(let j=-2;j<=2;j++)s.layer('glass').box(x+sign*3.83+j*2.995,22.391,z,2.73,.233,2.11,0x50626b)
    }
  }
}

function front(s:Stage) {
  const brick=s.layer('brick'),stone=s.layer('stone'),glass=s.layer('glass')
  const metal=s.layer('alloy'),roof=s.layer('slate')
  // Three monumental arches behind the limestone entrance arcade.
  brick.box(.35,7.74,.5,38.7,25.38,37,red)
  stone.box(.35,1.023,.5,39.26,7.44,37.44,sand)
  for(const sign of [-1,1])s.at(.35,0,sign===1?19:-18,sign===1?0:PI,()=>{
    for(const y of [4.94,5.56,17.53,18.06,19.08,20.17])
      stone.box(0,y,.19,39.41,y===19.08?.68:.305,.74,trim)
    for(let j=-1;j<=1;j++){
      const x=j*12.149
      arch(s,x,6.09,.059,9.84,10.83,.701,s.near?27:11,true)
      for(let k=-1;k<=1;k++) {
        const u=x+k*3.11
        glass.box(u,2.56,.296,2.562,4.58,.14,dark)
        if(!s.near)continue
        metal.box(u,2.121,.443,2.321,3.417,.204,0x604d36)
        for(let m=-1;m<=1;m++)panel(glass,u+m*.676,2.59,.573,.587,2.164,0x263b40)
        stone.box(u-1.556,2.729,.326,.48,5.35,1.171,trim)
      }
    }
    for(const k of [-1.5,-.5,.5,1.5]){
      const x=k*12.149
      stone.box(x,11.189,.223,.994,12.047,.788,sand)
      stone.box(x,11.592,.735,.687,11.717,.567,trim)
      for(const y of [5.88,16.71,17.168])stone.box(x,y,.811,1.31,.366,.755,trim)
      if(s.near){
        for(let j=0;j<5;j++)stone.box(x,7.02+j*1.91,.978,.83,.429,.379,trim)
        s.layer('light').box(x,5.426,1.09,.409,.36,.393,amber)
      }
    }
    if(s.near)for(let i=-17;i<=17;i++)stone.box(i*1.071,18.546,.418,.493,.567,.611,sand)
    // A deep projecting entry canopy and the slender ironwork supporting it.
    roof.slope(0,3.013,4.742,5.105,34.633,6.13,33.161,5.61,patina)
    metal.box(0,4.655,5.969,34.651,.31,.197,steel)
    for(const k of [-5,-3,-1,1,3,5]){
      metal.box(k*3.079,2.235,5.72,.207,5.371,.207,steel)
      if(s.near)for(const side of [-1,1])metal.beam([k*3.079,3.588,5.72],[k*3.079+side*1.06,4.654,5.72],.119,steel)
    }
  })
  roof.box(.35,20.295,.5,38.85,.211,37.18,slate)
  // Terminal flagpole.
  metal.cylinder(.35,13.62,36.43,.143,32.196,lite,8)
  stone.cylinder(.35,.67,36.43,1.86,1.79,sand,12)
  stone.cylinder(.35,1.622,36.43,1.241,.228,trim,12)
  s.layer('gold').cylinder(.35,29.708,36.43,.206,.304,amber,6)
}

function clockTower(s:Stage) {
  const brick=s.layer('brick'),stone=s.layer('stone'),roof=s.layer('slate'),gold=s.layer('gold')
  // Four copper-domed towers sit astride the central registry hall.
  brick.box(0,24.991,0,6.76,10.79,6.55,sienna)
  stone.box(0,30.91,0,7.098,1.847,6.92,sand)
  for(const [y,w,h,c] of [[20.698,7.27,.416,sand],[22.981,7.46,.386,trim],[23.58,7.81,.679,sand],
    [24.149,7.44,.255,trim],[30.125,7.771,.623,trim],[30.698,8.027,.419,sand],[31.785,7.69,.251,trim]])stone.box(0,y,0,w,h,w,c)
  for(let k=0;k<4;k++)s.at(0,0,0,k*HALF,()=>{
    for(const side of [-1,1]){
      stone.box(side*2.898,25.42,3.196,1.084,10.31,.701,sand)
      if(s.near)for(const y of [21,21.87,22.71,24.453,29.487])stone.box(side*2.899,y,3.441,1.318,.399,.615,trim)
    }
    for(const side of [-1,1]) {
      arch(s,side*1.039,24.558,3.383,1.452,4.616,.26,s.near?9:5)
      sash(s,side*1.131,21.878,3.383,1.334,1.422,false)
    }
    if(s.near)for(let j=-3;j<=3;j++)panel(stone,j*.83,31.195,3.621,.576,.644,trim)
  })
  const n=s.near?24:10
  roof.pier(0,0,31.79,32.223,3.559,3.36,slate,n)
  let prev=32.221,pr=3.44
  const tiers=s.near?7:3
  for(let j=1;j<=tiers;j++) {
    const a=1.398*j/tiers
    const y=32.221+3.485*sin(a),r=3.44*cos(a)
    roof.pier(0,0,prev,y,pr,r,patina,n)
    prev=y;pr=r
  }
  if(s.near)for(let k=0;k<10;k++){
    const t=k*PI/5
    const at=(i:number):Point=>[3.466*cos(t)*cos(i*.235),32.238+3.517*sin(i*.235),3.466*sin(t)*cos(i*.235)]
    for(let i=0;i<6;i++)roof.beam(at(i),at(i+1),.087,slate)
  }
  roof.pier(0,0,35.66,36.4,.743,.472,slate,n)
  gold.pier(0,0,36.364,37.119,.268,.056,amber,6)
}

function vault(s:Stage) {
  const brick=s.layer('brick'),stone=s.layer('stone'),roof=s.layer('slate'),glass=s.layer('glass')
  brick.box(.55,23.04,.24,60.91,5.678,21.2,red)
  for(const sign of [-1,1]) {
    s.at(.55,0,.24+10.6*sign,sign===1?0:PI,()=>{
      stone.box(0,25.838,.13,61.79,.519,.466,trim)
      for(let i=-6;i<=6;i++){
        const x=i*4.401
        sash(s,x,23.337,.103,3.44,3.171,false)
        if(s.near)stone.box(x-2.135,23.019,.203,.475,4.978,.401,sand)
      }
    })
  }
  const point=(x:number,a:number):Point=>[x,25.92+4.28*sin(a),.24-10.6*cos(a)]
  const count=s.near?21:7
  for(let k=0;k<count;k++){
    const a=k*PI/count,b=(k+1)*PI/count
    const mat=k/count>.34&&k/count<.64?glass:roof
    mat.face(point(-29.94,a),point(-29.94,b),point(31.04,b),mat===glass?0x506371:patina,point(31.04,a))
    for(const x of [-29.94,31.04])stone.face([x,25.92,.24],point(x,a),point(x,b),sand)
  }
  if(s.near)for(let j=0;j<=14;j++) {
    const x=-29.94+j*60.98/14
    for(let k=0;k<count;k++)roof.beam(point(x,k*PI/count),point(x,(k+1)*PI/count),.132,slate)
  }
}

function baggage(s:Stage) {
  const stone=s.layer('stone'),brick=s.layer('brick'),roof=s.layer('slate')
  for(const [x0,x1,z0,z1,h]of [[-18.94,19,-40.55,-18,9.25],[-94.05,-24.25,-99.34,-74.08,13.62],
    [-94.05,-24.25,-74.08,-38.64,19.5],[-75.4,-70.44,-38.65,2.85,7.25],[-70.44,-58.95,-2.45,2.85,7.25],[-28.72,-18.9,-38.64,-27.3,9.24]]) {
    const x=(x0+x1)/2,z=(z0+z1)/2,w=x1-x0,d=z1-z0
    brick.box(x,h*.5-2.5,z,w,h+5,d,red)
    stone.box(x,h-.94,z,w+.655,.543,d+.68,trim)
    stone.box(x,.166,z,w+.356,5.55,d+.353,sand)
    roof.box(x,h,z,w+.253,.184,d+.26,slate)
    for(let j=0;j<4;j++){
      const u=j%2===0?w:d
      const a=j*HALF
      const n=Math.floor(u/4.56)
      const levels=Math.floor((h-1.45)/4.29)
      s.at(x+sin(a)*w*.5,0,z+cos(a)*d*.5,a,()=>{
        for(let i=0;i<n;i++){
          if(!s.near&&i%2===1)continue
          const offset=(i-(n-1)/2)*4.46
          for(let l=0;l<levels;l++)sash(s,offset,4.853+4.11*l,0,s.near?2.215:3.611,2.753,l===levels-1)
        }
      })
    }
    if(s.near&&w>40){
      for(let i=0;i<6;i++){
        const xx=x0+5.2+11.774*i
        roof.slope(xx,z,h+.017,h+.837,6.604,d-4.339,4.803,d-6.023,patina)
        s.layer('glass').box(xx,h+.894,z,3.718,.136,d-7.41,0x415361)
      }
    }
  }
}

export function registration(s:Stage) {
  wings(s)
  front(s)
  vault(s)
  baggage(s)
  for(const x of towerXs)for(const z of towerZs)s.at(x,0,z,0,()=>clockTower(s))
}
