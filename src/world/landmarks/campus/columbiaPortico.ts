import {CanvasTexture,DoubleSide,Float32BufferAttribute,Mesh,MeshStandardMaterial,PlaneGeometry,SRGBColorSpace} from 'three'
import type {Details} from '../batch'
import {Face,Model,Work,tau,type P} from './fabric'
import {LOW_STAIR} from './columbiaWalk'

const limestone=0xc9bfae,shade=0x918778,white=0xe1d8c7
const granite=0x9a9286,rim=0xbbb3a7,copper=0x3e3e35
const {center,top}=LOW_STAIR,axis=30.544
const shafts=Array.from({length:10},(_,i)=>center+2.86*(i-4.5))

/** A shaft is hewn down its full length. Four facets per channel preserve
 * a small flat arris, a darker flute bottom and a grazing highlight. */
function turned(g:Details,x:number,levels:number[][],fluted=false) {
  const n=fluted?96:24
  const section=(j:number,level:number[]):P=>{
    const [y,rad]=level
    const a=j*tau/n
    const r=fluted?rad*[1,.951,.951,1][j%4]:rad
    return [x+r*Math.sin(a),y,axis-r*Math.cos(a)]
  }
  for(let k=1;k<levels.length;k++){
    const a=levels[k-1],b=levels[k]
    for(let j=0;j<n;j++) {
      const tone=fluted&&j%4===1?0xb8ad9b:b[2]??limestone
      g.face(section(j,a),section(j,b),section(j+1,b),tone,section(j+1,a))
    }
  }
}

function columns(m:Model) {
  const {stone}=m.main
  for(const x of shafts){
    stone.box(x,top+.114,axis,1.66,.228,1.66,0xb3a999)
    turned(stone,x,[[3.88,.819],[3.95,.819,white],[4.04,.73],[4.17,.692,shade],[4.225,.722,white],[4.296,.646]])
    turned(stone,x,[[4.28,.646],[7.45,.638,0xc6bca9],[11.49,.595,0xd0c6b6],[13.55,.546,limestone]],true)
    turned(stone,x,[[13.54,.545],[13.61,.596],[13.678,.586,shade],[13.756,.674,white],[13.898,.706],[13.984,.728,shade]])
    stone.box(x,14.048,axis,1.6,.211,1.34,limestone)
    stone.box(x,14.196,axis,1.78,.117,1.49,white)
    const foot:number[]=[]
    for(let i=0;i<12;i++)foot.push(x+.66*Math.sin(tau*i/12),axis-.66*Math.cos(tau*i/12))
    m.site.poly(foot,top,14.26)
  }
}

function capitals(g:Work){
  const {stone}=g
  for(const x of shafts){
    for(const sign of [-1,1]){
      const f=new Face(x,axis+sign*.611,-sign,0)
      f.box(stone,0,14.02,.016,1.418,.142,.144,0xb4a995)
      for(const side of [-1,1]){
        const u=side*.621,y=13.913
        f.circle(stone,u,y,.092,.255,shade,18)
        const p=(t:number,offset:number,depth:number)=>{
          const a=t*2.92*Math.PI-.37,r=.234-.181*t+offset
          return f.pt(u+side*Math.sin(a)*r,y+Math.cos(a)*r,depth)
        }
        for(let i=0;i<32;i++){
          const a=i/32,b=(i+1)/32
          stone.face(p(a,.024,.13),p(a,-.019,.147),p(b,-.019,.147),white,p(b,.024,.13))
          stone.face(p(a,-.019,.147),p(a,-.026,.097),p(b,-.026,.097),limestone,p(b,-.019,.147))
        }
        f.circle(stone,u,y,.14,.04,white,10)
        f.box(stone,u,13.93,-.2,.25,.375,.49,limestone)
      }
    }
    turned(stone,x,[[3.975,.76],[4.014,.779,white],[4.057,.738,limestone]])
  }
}

/** Stair noses share the same height and edge positions as the sweep
 * volumes, keeping both feet above the treads on a slow walk up. */
function stairs(m:Model) {
  const {stone}=m.main
  const {begin,end,n}=LOW_STAIR,run=(end-begin)/n
  const foot=m.ground(center,end)+.135
  const rise=(top-foot)/n
  const left=center-13.105,right=center+13.105
  for(let k=0;k<n;k++){
    const hi=top-k*rise,front=begin+(k+1)*run
    const z=front-run/2
    stone.box(center,hi-rise*.5-.022,z,right-left,rise+.044,run+.012,k%5===3?0x9a958c:granite)
    stone.box(center,hi-.024,front-.011,right-left,.048,.061,rim)
    m.site.prism(left,right,front-run,front,-1,hi)
  }
  for(const s of [-1,1]){
    const x=center+14.231*s
    const stripe=(v:number,h:number,a:number):P=>[x+a,h,v]
    const profile=(a:number,b:number,h:number,tint:number)=>{
      const u=stripe(begin,top+h,a),v=stripe(begin,top+h,b)
      const w=stripe(end,foot+h,b),t=stripe(end,foot+h,a)
      stone.face(u,t,w,tint,v)
      for(const i of [a,b])stone.face(stripe(begin,-1,i),stripe(begin,top+h,i),
        stripe(end,foot+h,i),granite,stripe(end,-1,i))
    }
    profile(-1.12,1.12,.75,granite)
    // Full-sized diagonal coping above the stepped retaining wall.
    const side=(dx:number,h:number)=>stripe(begin,top+h,dx)
    const toe=(dx:number,h:number)=>stripe(end,foot+h,dx)
    for(const sign of [-1,1]){
      stone.face(side(sign*1.16,.72),side(sign*1.16,.913),toe(sign*1.16,.913),rim,toe(sign*1.16,.72))
    }
    stone.face(side(-1.16,.913),toe(-1.16,.913),toe(1.16,.913),rim,side(1.16,.913))
    stone.box(x,foot+.035,end+.16,2.264,1.51,.67,granite)
    stone.box(x,foot+.853,end+.181,2.344,.184,.738,rim)
    m.site.poly([x-1.16,begin,x+1.16,begin,x+1.16,end,x-1.16,end],-1,top+.913,
      [top+.913,top+.913,foot+.913,foot+.913])
    m.site.prism(x-1.172,x+1.172,end,end+.55,-1,foot+.945)
  }
}

function door(g:Work) {
  const f=new Face(center,26.815,-1)
  const {stone,steel}=g
  f.box(stone,0,8.2,.072,5.28,8.63,.152,0x9b9282)
  f.box(stone,0,8.12,.19,4.89,8.45,.102,shade)
  f.box(steel,0,7.891,.284,4.223,8.01,.087,0x222523)
  for(const k of [-1,0,1]){
    const u=k*1.33
    f.pane(g.panes,7,u,4.015,1.289,3.33,0,false,.346)
    f.pane(g.panes,3,u,7.751,1.289,3.947,0,false,.346)
    for(const s of [-1,1]){
      f.box(steel,u+s*.642,7.903,.37,.108,7.825,.129,copper)
      f.box(steel,u+s*.123,5.027,.466,.043,.672,.064,0xb8995b)
      for(const y of [4.7,5.35])f.box(steel,u+s*.123,y,.438,.054,.043,.116,0xa59163)
    }
    for(const y of [4.18,5.078,6.876,9.06,10.28])f.box(steel,u,y,.367,1.248,.089,.114,copper)
    f.box(steel,u,4.239,.375,1.259,.454,.115,0x534a38)
  }
  for(const side of [-1,1]) {
    f.box(stone,side*2.3,7.905,.338,.34,8.006,.219,limestone)
    f.box(stone,side*2.524,8.15,.192,.145,8.316,.113,white)
  }
  f.box(steel,0,7.568,.391,4.23,.362,.238,0x574934)
  f.box(stone,0,12.118,.336,4.956,.45,.248,limestone)
  f.box(stone,0,12.498,.351,5.449,.257,.66,white)
  f.box(stone,0,3.787,.378,5.466,.244,.719,granite)
}

// The actual inscription is read from the south. Rasterize at the point of
// first approach, with a shadow/highlight couplet for the incised letter edge.
const lines=[
  'LIBRARY OF COLUMBIA UNIVERSITY',
  "KING’S COLLEGE FOUNDED IN THE PROVINCE OF NEW YORK",
  'BY ROYAL CHARTER IN THE REIGN OF GEORGE II',
  'PERPETUATED AS COLUMBIA COLLEGE BY THE PEOPLE OF THE STATE OF NEW YORK',
  'WHEN THEY BECAME FREE AND INDEPENDENT',
  'MAINTAINED AND CHERISHED FROM GENERATION TO GENERATION',
  'FOR THE ADVANCEMENT OF THE PUBLIC GOOD AND THE GLORY OF ALMIGHTY GOD'
]
function inscription(m:Model){
  if(typeof document==='undefined')return
  const canvas=document.createElement('canvas')
  canvas.width=2048
  canvas.height=464
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const line=(str:string,y:number,h:number,tracking:number)=>{
    ctx.font=h+'px "Times New Roman", Times, serif'
    const width=(v:string)=>ctx.measureText(v).width
    const ext=[...str].reduce((sum,v)=>sum+width(v)+tracking,0)-tracking
    const scale=Math.min(1,1968/ext)
    let x=(canvas.width/scale-ext)/2
    ctx.save()
    ctx.scale(scale,1)
    for(const ch of str) {
      ctx.fillStyle='rgba(255,246,220,0.85)'
      ctx.fillText(ch,x+1,y+1.45)
      ctx.fillStyle=y>384?'#e2c181':h<50?'rgba(86,75,61,.93)':'#41382d'
      ctx.fillText(ch,x,y)
      x+=width(ch)+tracking
    }
    ctx.restore()
  }
  line(lines[0],85,77,18)
  for(let i=1;i<lines.length;i++)line(lines[i],130+40*i,31,4.8)
  line('ALMA MATER',445,62,13)
  const tex=new CanvasTexture(canvas)
  tex.colorSpace=SRGBColorSpace
  tex.anisotropy=8
  const paint=new MeshStandardMaterial({map:tex,transparent:true,depthWrite:false,side:DoubleSide,roughness:.91})
  const panel=(name:string,y:number,z:number,h:number,a:number,b:number,width=26.98,x=center)=>{
    const geo=new PlaneGeometry(width,h)
    geo.setAttribute('uv',new Float32BufferAttribute([0,1-a/canvas.height,1,1-a/canvas.height,0,1-b/canvas.height,1,1-b/canvas.height],2))
    const mesh=new Mesh(geo,paint)
    mesh.position.set(x,y,z)
    mesh.receiveShadow=true
    mesh.name=name
    m.near.add(mesh)
  }
  panel('Library of Columbia University',15.493,31.965,1.23,0,114)
  panel('King’s College charter',18.96,31.922,3.09,130,384)
  panel('Alma Mater',m.ground(-.22,51.9)+.824,53.169,.163,392,464,2.153,-.22)
  return tex
}

export function portico(m:Model){
  const {stone}=m.main
  stone.box(center,1.25,29.334,30.752,4.83,5.2,granite)
  stone.box(center,3.545,29.319,30.91,.24,5.228,rim)
  stone.box(center,14.276,29.28,28.68,.112,5.209,shade)
  m.site.prism(center-15.376,center+15.376,26.65,31.934,-1.165,top)
  m.site.prism(center-2.733,center+2.733,26.8,27.555,top,3.909)
  m.site.prism(center-2.51,center+2.51,26.8,27.239,3.908,12.57)
  door(m.main)
  columns(m)
  stairs(m)
}

export function closePortico(m:Model,g:Work){
  capitals(g)
  // The coffered canopy is overhead when the player walks between columns.
  for(let i=-4;i<=4;i++){
    const x=center+i*2.86
    g.stone.box(x,14.207,28.77,2.455,.025,2.787,0x8e8576)
    g.stone.box(x,14.19,28.77,2.17,.035,2.489,0xb6ac9b)
    g.stone.box(x,14.171,28.77,1.81,.037,2.16,0x9f9486)
    g.stone.box(x,14.135,28.77,.305,.048,.305,0xd2c2ac)
  }
  for(let k=-29;k<=29;k++)g.stone.box(center+k*.482,16.493,32.102,.225,.232,.362,0xd8cbb2)
  return inscription(m)
}
