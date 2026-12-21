import {Euler,Quaternion,SphereGeometry,Vector3} from 'three'
import {Details} from '../batch'
import type {Foundry} from '../harbor/surface'
import {LOW_GRADE,LOW_PAVING} from './columbiaWalk'
import {Face,Model,Work,hash,tau,type P} from './fabric'

// Alma Mater. The mapped position anchors a seated cast figure and a
// stepped granite plinth. The folds, book, owl and staff are modeled here.
const X=-.22,Z=51.90
const bronze=0x46645b,shade=0x263a33,light=0x859584,mid=0x5a7469
const stone=0xada292,edge=0xc5bba9,grain=0x978c7b
const base=(m:Model)=>m.ground(X,Z)+.14
function statuary(m:Model,alloy:Foundry,near:boolean) {
  const y0=base(m)+1.106
  const cast=new Details()
  const p=(x:number,y:number,z:number):P=>[X+x,y0+y,Z+z]
  const rod=(a:P,b:P,w:number,tone=bronze,n=6)=>cast.beam(p(...a),p(...b),w,tone,n)
  const block=(x:number,y:number,z:number,w:number,h:number,d:number,tone=bronze)=>{
    cast.box(...p(x,y,z),w,h,d,tone)
  }
  const round=new SphereGeometry(1,near?10:9,near?7:6)
  const shape=(x:number,y:number,z:number,w:number,h:number,d:number,tone=bronze,a=0,b=0,c=0)=>{
    cast.emit(round,new Vector3(...p(x,y,z)),new Quaternion().setFromEuler(new Euler(a,b,c)),w,h,d,tone)
  }
  // Form a continuous surface and calculate the shared tangent normal at
  // each knot. This keeps the rolled neck, drapery and cheekbones smooth
  // without accumulating a normal across the sharp edges of the plinth.
  const surface=(rows:number,n:number,point:(i:number,j:number)=>P,tint:(i:number,j:number)=>number)=>{
    const grid=Array.from({length:rows},(_,i)=>Array.from({length:n},(_,j)=>point(i,j)))
    const normal=grid.map((row,i)=>row.map((_,j)=>{
      const a=new Vector3(...row[(j+1)%n]).sub(new Vector3(...row[(j+n-1)%n]))
      const b=new Vector3(...grid[Math.min(rows-1,i+1)][j]).sub(new Vector3(...grid[Math.max(0,i-1)][j]))
      return a.cross(b).normalize()
    }))
    for(let i=0;i<rows-1;i++)for(let j=0;j<n;j++){
      const b=(j+1)%n
      const k=cast.size
      cast.face(grid[i][j],grid[i][b],grid[i+1][b],tint(i,j),grid[i+1][j])
      normal[i][j].toArray(cast.n,k*3)
      normal[i][b].toArray(cast.n,k*3+3)
      normal[i+1][b].toArray(cast.n,k*3+6)
      normal[i+1][j].toArray(cast.n,k*3+9)
    }
  }
  const head=()=>{
    // Width, depth, pitch and bridge relief progress from jaw to hairline.
    const rows=[
      [2.048,.069,.094,-.074,0],[2.08,.089,.138,-.057,0],
      [2.121,.111,.149,-.054,0],[2.159,.138,.15,-.066,0],
      [2.181,.146,.157,-.064,.001],[2.197,.149,.155,-.064,.005],
      [2.212,.152,.15,-.061,.008],[2.232,.156,.15,-.063,.028],
      [2.248,.164,.15,-.065,.059],[2.268,.169,.156,-.073,.051],
      [2.289,.176,.161,-.081,.032],[2.308,.178,.16,-.083,.023],
      [2.326,.179,.172,-.086,.014],[2.348,.18,.182,-.092,.007],
      [2.383,.18,.178,-.102,0],[2.45,.159,.17,-.116,0],
      [2.499,.126,.134,-.135,0],[2.529,.043,.066,-.149,0]
    ]
    const n=44
    surface(rows.length,n,(i,j)=>{
      const [y,w,depth,z,ridge]=rows[i]
      const a=tau*j/n,x=w*Math.sin(a),v=Math.cos(a)
      let relief=0
      if(v>0){
        const gauss=(x0:number,y0:number,u:number,h:number)=>Math.exp(-(((Math.abs(x)-x0)/u)**2+((y-y0)/h)**2))
        relief=ridge*gauss(0,y,.032,.01)+.014*gauss(.094,2.264,.046,.042)
          -.015*gauss(.072,2.302,.047,.022)+.009*gauss(.064,2.338,.051,.013)
          +.009*gauss(0,2.194,.052,.012)
      }
      return p(x,y,z+v*depth+relief)
    },(i,j)=>i<3||j>12&&j<n-12?bronze:mid)
  }
  // Loft the drapery around the seated figure. Fold ridges dip towards the
  // lap and spread towards the bronze hem instead of translating rigidly.
  const robe=(rows:number[][],n:number,pleats:number,amp:number)=>{
    const sample=(r:number[],j:number):P=>{
      const a=j*tau/n,[y,rad,depth,z,slant,phase]=r
      const u=Math.sin(a),v=Math.cos(a)
      const drape=amp*(Math.cos(pleats*a+phase)+.42*Math.cos(pleats*2*a+2.1*phase))
      return p(u*(rad+drape),y+slant*v*v, z+v*(depth+drape))
    }
    surface(rows.length,n,(k,j)=>sample(rows[k],j),(k,j)=>{
      const cavity=Math.cos((j+.5)*tau/n*pleats+rows[k][5])
      return k===0?shade:cavity<-.5?0x405f54:bronze
    })
  }
  if(!near){
    block(0,.036,0,1.827,.072,2.13,shade)
    block(0,.104,0,1.701,.081,2.013,bronze)
    // Chair, projecting seat rail and footrest.
    block(0,.213,.587,1.114,.165,.797,shade)
    block(0,.884,-.244,1.412,.169,1.052,shade)
    block(0,1.191,-.645,1.278,1.263,.163,bronze)
    for(const d of [-1,1]){
      for(const z of [-.695,.177]) {
        block(.635*d,.752,z,.139,1.263,.142,shade)
        block(.635*d,.262,z,.214,.172,.217,mid)
        block(.635*d,1.13,z,.201,.236,.178,bronze)
      }
      block(.645*d,1.392,-.251,.206,.11,1.187,mid)
      block(.637*d,1.665,-.704,.151,.578,.15,bronze)
      shape(.637*d,1.991,-.704,.103,.115,.099,mid)
      shape(.247*d,.283,.796,.106,.084,.216,mid)
    }
    robe([[.203,.529,.502,.443,.04,0],[.273,.545,.495,.427,.07,-.2],
      [.438,.472,.391,.419,-.007,.19],[.811,.435,.348,.391,-.067,.42],
      [1.04,.443,.449,.317,-.121,.31],[1.143,.441,.527,.209,-.047,.12],
      [1.178,.451,.447,.192,.02,-.23],[1.207,.431,.364,.151,.004,-.31],
      [1.224,.343,.252,.058,.023,-.14]],68,11,.036)
    robe([[.916,.423,.346,-.073,.007,.2],[1.065,.456,.373,-.064,.034,.14],
      [1.254,.381,.294,-.076,-.004,.14],[1.367,.301,.238,-.091,-.024,.41],
      [1.499,.308,.252,-.101,-.034,.49],[1.741,.399,.266,-.113,-.112,.33],
      [1.881,.446,.234,-.14,-.039,-.24],[1.968,.357,.218,-.142,-.055,-.24],
      [2.007,.159,.172,-.164,.014,.02]],58,9,.017)
    shape(0,2.039,-.129,.134,.178,.147,mid,.06)
    shape(0,2.325,-.179,.218,.273,.224,shade,-.133)
    head()
    for(const d of [-1,1]){
      shape(d*.184,2.316,-.115,.033,.067,.045,mid)
      shape(d*.111,2.152,-.298,.119,.179,.123,shade,-.294)
      const pt=(x:number,y:number,z:number):P=>[x*d,y,z]
      rod(pt(.344,1.819,-.12),pt(.733,1.717,.051),.214,bronze,10)
      rod(pt(.728,1.718,.052),pt(1.071,2.086,.209),.143,mid,9)
      shape(d*.743,1.744,.063,.1,.118,.101,mid)
      shape(d*1.106,2.115,.223,.103,.046,.066,mid,0,-.08,d*.379)
      const sleeve=(u:number,t:number):P=>{
        const fall=Math.sin(Math.PI*u)**.64
        const depth=.087*Math.sin(u*11*Math.PI+.9*t)
        return p(d*(.31+.596*u),1.934-.034*u-.128*Math.sin(Math.PI*u)-t*(.131+.54*fall),-.137+.248*u+.105+depth)
      }
      for(let i=0;i<20;i++)for(let j=0;j<4;j++){
        const u=i/20,v=(i+1)/20,t=j/4,b=t+.25
        cast.face(sleeve(u,t),sleeve(v,t),sleeve(v,b),j===3?mid:bronze,sleeve(u,b))
      }
      const rear=(u:number,t:number):P=>{
        const [x,y,z]=sleeve(u,t)
        return [x,y,z-.093-.166*(1-t)]
      }
      for(let i=0;i<20;i++){
        const a=i/20,b=(i+1)/20
        cast.face(rear(a,0),rear(b,0),rear(b,1),shade,rear(a,1))
        cast.face(sleeve(a,0),rear(a,0),rear(b,0),bronze,sleeve(b,0))
        cast.face(sleeve(a,1),sleeve(b,1),rear(b,1),mid,rear(a,1))
      }
    }
    // The right hand supports the scepter. The other hand is open.
    rod([-1.001,1.768,.189],[-1.287,2.838,.292],.05,light,8)
    shape(-1.285,2.827,.292,.092,.061,.092,light)
    rod([-1.28,2.81,.29],[-1.324,2.98,.317],.041,light)
    shape(-1.324,2.983,.317,.035,.038,.035,light)
    for(let j=0;j<6;j++){
      const a=j*tau/6
      rod([-1.284+.084*Math.sin(a),2.821,.292+.084*Math.cos(a)],
        [-1.318+.054*Math.sin(a),2.935,.31+.054*Math.cos(a)],.023,mid,5)
    }
    for(const d of [-1,1]){
      const page=(u:number,v:number,dy=0)=>p(d*u*.362,1.246+.053*u+.125*v+dy,.702-.51*v)
      cast.face(page(0,0),page(1,0),page(1,1),mid,page(0,1))
      cast.face(page(0,0,-.061),page(0,0),page(1,0),bronze,page(1,0,-.061))
      cast.face(page(1,0,-.061),page(1,0),page(1,1),bronze,page(1,1,-.061))
      cast.face(page(0,0,-.061),page(1,0,-.061),page(1,1,-.061),shade,page(0,1,-.061))
      cast.face(page(0,1,-.061),page(0,1),page(1,1),bronze,page(1,1,-.061))
    }
  }else{
    // Wreath, brows, lids and lips are solid patinated bronze.
    for(const d of [-1,1]){
      shape(.069*d,2.304,.056,.041,.01,.009,shade,0,d*.259,-d*.082)
      shape(.073*d,2.337,.076,.051,.01,.011,bronze,0,d*.365,-d*.125)
      shape(.066*d,2.311,.063,.039,.005,.006,mid,0,d*.245,-d*.112)
      shape(.019*d,2.238,.096,.021,.018,.017,bronze)
      for(let j=0;j<8;j++){
        const a=(j+.5)*.208
        shape(d*.203*Math.sin(a),2.497-.012*j,.003-.176*(1-Math.cos(a)),
          .055,.015,.036,j%2?mid:light,.14,d*a,d*(j%2?.467:-.283))
      }
      shape(.108*d,2.022,-.001,.12,.016,.019,light,0,0,d*.248)
      for(let j=0;j<3;j++){
        const y=1.859-.074*j
        for(let i=0;i<10;i++){
          const t=i/10,u=(i+1)/10
          const pt=(v:number):P=>[d*v*.323,y+.115*v*v,.131-.085*v*v-.019*j]
          rod(pt(t),pt(u),.022,j===1?shade:mid,5)
        }
      }
      const palm=d>0
      for(let j=0;j<4;j++){
        const offset=.024*(j-1.5)
        const length=.127-.017*Math.abs(j-1.5)
        if(palm){
          rod([d*1.129,2.117,.206+offset],[d*(1.142+length),2.16+.012*j,.207+offset*1.6],.026,mid,5)
        }else{
          rod([-1.079,2.123+offset,.245],[-1.119,2.123+offset,.326],.029,light,5)
          rod([-1.119,2.123+offset,.326],[-1.168,2.13+offset,.286],.023,mid,5)
        }
      }
      rod([d*1.094,2.123,.27],[d*1.155,2.161,.337],.035,mid,6)
      for(let j=0;j<4;j++){
        rod([0,1.216+j*.008,.71],[.353*d,1.273+j*.008,.71],.008,light,4)
      }
    }
    shape(0,2.186,.097,.043,.004,.007,shade)
    shape(0,2.179,.097,.034,.006,.007,mid)
    shape(0,1.942,.013,.058,.063,.034,mid)
    shape(0,1.943,.049,.021,.032,.008,light)
    // Tiny owl nestled in a fold of the gown.
    shape(-.416,.587,.66,.071,.106,.061,shade)
    shape(-.416,.665,.661,.079,.061,.055,mid)
    for(const d of [-1,1]){
      shape(-.416+d*.029,.67,.712,.023,.021,.007,shade)
      shape(-.416+d*.029,.67,.722,.008,.008,.006,light)
    }
  }
  round.dispose()
  const figure=cast.mesh()
  figure.material.dispose()
  figure.material=alloy.get('statue',true)
  figure.name=near?'Cast wreath, hands and owl':'Alma Mater'
  figure.userData.shared=true
  const group=near?m.near:m.site.root
  group.add(figure)
}

function plazaSurface(m:Model,g:Work){
  const y=(u:number,v:number)=>m.ground(u,v)+LOW_GRADE
  const q=(u:number,v:number):P=>[u,y(u,v),v]
  const band=(x0:number,x1:number,z0:number,z1:number,nx:number,nz:number,tile:number)=>{
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const u=x0+(x1-x0)*i/nx,a=x0+(x1-x0)*(i+1)/nx
      const v=z0+(z1-z0)*j/nz,b=z0+(z1-z0)*(j+1)/nz
      const tint=hash(i+u,j+v)
      const color=tile|| (tint<.18?0xa69b8e:tint<.58?0x9e968a:0xaaa091)
      g.stone.face(q(u,v),q(u,b),q(a,b),color,q(a,v))
    }
  }
  for(const [w,z0,z1,nx,nz,tint] of LOW_PAVING)band(-w,w,z0,z1,nx,nz,tint)
  // Granite courses over the broad sloping approach. The 64 m terrain
  // model has no separate change of datum for the lower plaza landings.
  for(const [start,end,half,total] of [[48.94,50.12,21,4],[54.17,58.46,21,9],[78.3,82.02,41.4,7]]){
    for(let j=0;j<total;j++){
      const v=start+(end-start)*j/total
      for(let a=-half;a<half-.01;a+=3){
        const b=Math.min(half,a+3)
        const t=(x:number,z:number):P=>[x,y(x,z)+.022,z]
        g.stone.face(t(a,v),t(a,v+.058),t(b,v+.058),0x857968,t(b,v))
      }
    }
  }
}

export function plaza(m:Model,alloy:Foundry){
  const g=m.main
  plazaSurface(m,g)
  const y=base(m)
  for(const [lo,hi,w,d,c] of [[-.18,.129,2.66,2.85,grain],[.129,.291,2.47,2.667,edge],
    [.291,.391,2.29,2.541,grain],[.391,.951,2.164,2.392,stone],[.951,1.034,2.26,2.51,grain],[1.034,1.106,2.32,2.586,edge]]){
    g.stone.box(X,y+(lo+hi)/2,Z,w,hi-lo,d,c)
  }
  m.site.prism(X-1.33,X+1.33,Z-1.425,Z+1.425,y-.23,y+.29)
  m.site.prism(X-1.124,X+1.124,Z-1.28,Z+1.28,y+.29,y+1.106)
  m.site.prism(X-.802,X+.802,Z-.86,Z+.78,y+1.106,y+2.26)
  m.site.prism(X-.667,X+.667,Z-.786,Z+.137,y+2.26,y+3.193)
  m.site.prism(X-.204,X+.204,Z-.378,Z+.049,y+3.193,y+3.715)
  statuary(m,alloy,false)
}

export function closePlaza(m:Model,g:Work,alloy:Foundry){
  statuary(m,alloy,true)
  const f=new Face(X,Z+1.198,-1)
  f.box(g.steel,0,base(m)+.684,.026,.923,.271,.043,shade)
  f.box(g.steel,0,base(m)+.684,.057,.819,.218,.012,bronze)
}
