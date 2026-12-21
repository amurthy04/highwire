import type {Finish,Shell} from './motorcar'
import {cross,minus,norm,plus,times,type V3} from './sculpt'
import {TAU,mix} from './math'

type Ring=[y:number,z:number,w:number,d:number]
const steps=(n:number)=>Array.from({length:n+1},(_,i)=>i/n)
const signed=(x:number,power:number)=>Math.sign(x)*Math.abs(x)**power
const seats:Finish=[0x365574,16],backs:Finish=[0x283846,16],steel:Finish=[0x979fa0,17]
const safety:Finish=[0xe7b63c,16],rim:Finish=[0x353639,16],rubber:Finish=[0x1b2022,16]
const dark:Finish=[0x241f1e,15],shoes:Finish=[0x302c2b,15]

/** Continuous round tube with one indexed ring per station. This keeps all
 * the handles, stanchions and seated limbs inside the two existing draws. */
function rod(g:Shell,a:V3,b:V3,r:number,d:number,finish:Finish,n=8){
  const axis=norm(minus(b,a))
  const x=norm(cross(axis,Math.abs(axis[1])>.8?[0,0,1]:[0,1,0])),y=cross(axis,x)
  const radial=(u:number)=>plus(times(x,Math.cos(TAU*u)),times(y,Math.sin(TAU*u)))
  g.patch(steps(n),[0,1],(u,v)=>plus(v===0?a:b,times(radial(u),v===0?r:d)),finish,radial,true)
}

function loft(g:Shell,x:number,rows:Ring[],coat:Finish,n=10,curve=.81){
  g.patch(steps(n),rows.map((_,i)=>i),(t,j)=>{
    const [y,z,w,d]=rows[j],a=t*TAU
    return [x+w*signed(Math.cos(a),curve),y,z+d*signed(Math.sin(a),curve)]
  },coat,(t,j)=>[Math.cos(t*TAU),j===0?-.36:j===rows.length-1?.57:0,Math.sin(t*TAU)],true)
}

/** Faces and hands sit behind the actual bus windows. All skin, fabric and
 * hair use tag 15, so parking the vehicle also empties the passenger seats. */
function rider(g:Shell,x:number,hip:number,z:number,k:number,standing=false) {
  const sign=x<0?-1:1
  const shirt:Finish=[[0x664738,0x293b4e,0xa75038,0x747369,0x3d5248,0x625971][k%6],15]
  const skin:Finish=[[0xd69767,0x926041,0xab7151,0xae7154,0xe5ad86,0x8d5940][k%6],15]
  const hair:Finish=[[0x4d3427,0x1c1a19,0x372a22,0x6a5e4f,0x39291f,0x1e1b19][k%6],15]
  const trousers:Finish=[k%3===2?0x403933:0x293245,15]
  const torso=hip+.41+(k%3-1)*.028
  const lean=standing?-.037:k%2?-.103:-.042
  const shoulder=z+lean,headZ=shoulder-.036
  loft(g,x,[
    [hip-.025,z,.125,.09],[hip+.098,z-.018,.165,.124],
    [hip+.224,z+lean*.66,.167,.122],[torso-.037,shoulder,.194,.109],
    [torso+.009,shoulder,.166,.086],[torso+.051,shoulder,.074,.069]
  ],shirt,12)
  const neck:V3=[x,torso+.03,shoulder]
  rod(g,neck,[x,torso+.134,headZ],.061,.053,skin,8)
  const headY=torso+.174
  loft(g,x,[
    [headY-.097,headZ-.03,.037,.04],[headY-.069,headZ-.01,.074,.08],
    [headY-.019,headZ,.089,.101],[headY+.038,headZ,.091,.101],
    [headY+.085,headZ+.008,.079,.087],[headY+.102,headZ+.013,.031,.049]
  ],skin,12,.88)
  g.patch(steps(14),[0,.21,.48,.71,.94,1],(u,v)=>{
    const a=u*TAU,s=Math.sin(a),c=Math.cos(a)
    const start=-.014-.077*s
    const angle=v*1.54
    const q=.026+.97*Math.cos(angle)
    return [x+.106*c*q,headY+mix(start,.139,Math.sin(angle)),headZ+.012+.13*s*q]
  },hair,(u,v)=>[Math.cos(u*TAU),v,Math.sin(u*TAU)],true)
  if(k%3===0){
    loft(g,x,[[headY-.235,headZ+.092,.061,.029],[headY-.169,headZ+.081,.091,.038],
      [headY+.046,headZ+.07,.1,.064],[headY+.092,headZ+.041,.086,.052]],hair,10)
  }
  // Profile, brows and ears remain legible behind the tinted upper panes.
  rod(g,[x,headY+.024,headZ-.098],[x,headY-.019,headZ-.119],.01,.014,skin,6)
  for(const s of [-1,1]){
    rod(g,[x+s*.026,headY+.017,headZ-.101],[x+s*.061,headY+.019,headZ-.079],.004,.003,dark,5)
    rod(g,[x+s*.092,headY-.041,headZ],[x+s*.092,headY+.004,headZ],.01,.015,skin,6)
    const shoulderPoint:V3=[x+s*.151,torso-.026,shoulder]
    const hold=standing&&s===sign
    const elbow:V3=hold?[x+s*.233,torso+.1,shoulder-.17]:
      [x+s*.202,torso-.226,z-.107]
    const hand:V3=hold?[x+s*.18,torso+.332,z-.2]:
      [x+s*.081,hip+.117,z-.307]
    rod(g,shoulderPoint,elbow,.07,.054,shirt)
    rod(g,elbow,hand,.056,.032,shirt)
    rod(g,hand,plus(hand,[0,hold?.036:-.023,-.054]),.034,.025,skin,6)
    const knee:V3=standing?[x+s*.09,hip-.399,z-.03]:[x+s*.087,hip-.017,z-.346]
    const ankle:V3=[x+s*.108,hip-(standing?.813:.36),standing?z+s*.069:z-.305]
    rod(g,[x+s*.083,hip+.028,z],knee,.088,.064,trousers)
    rod(g,knee,ankle,.067,.042,trousers)
    rod(g,plus(ankle,[0,-.021,.056]),plus(ankle,[0,-.039,-.146]),.058,.037,shoes,7)
  }
}

function seat(g:Shell,x:number,y:number,z:number){
  loft(g,x,[[y-.085,z-.162,.159,.12],[y-.066,z-.163,.199,.204],
    [y-.012,z-.163,.202,.203],[y,z-.163,.132,.149]],seats,10,.49)
  loft(g,x,[[y-.044,z-.016,.168,.049],[y+.029,z-.01,.206,.06],
    [y+.307,z+.043,.188,.039],[y+.443,z+.048,.193,.047],
    [y+.502,z+.054,.152,.034],[y+.51,z+.056,.031,.016]],backs,12,.52)
  g.patch(steps(6),[0,.28,.77,1],(u,v)=>[
    x+.344*(u-.5),y+.027+.394*v,z-.075+.069*v+.02*(2*u-1)**2
  ],seats,[0,0,-1])
  const cap=(t:number):V3=>[x+.108*Math.cos(Math.PI*t),y+.481+.096*Math.sin(Math.PI*t),z+.056]
  for(let i=0;i<5;i++)rod(g,cap(i/5),cap((i+1)/5),.015,.015,steel,6)
}

function vanInterior(g:Shell) {
  const f=g.fittings
  // Pressed divider just behind the seats, with a caged parcel aperture.
  f.box(0,.516,-1.411,1.81,.068,1.49,0x1e2226,16)
  f.box(0,1.026,-.677,1.786,.97,.049,0x555c64,16)
  f.box(0,1.972,-.677,1.74,.361,.049,0x5b6166,16)
  f.box(0,1.652,-.638,1.77,.319,.02,0x181d21,16)
  for(const s of [-1,1]){
    f.box(s*.659,1.64,-.675,.414,.323,.055,0x555c64,16)
    f.box(s*.486,.692,-.969,.398,.314,.388,0x282d31,16)
    f.box(s*.922,.921,-1.438,.079,.436,1.52,0x30363b,16)
    rod(g,[s*.868,1.019,-1.317],[s*.868,1.023,-1.151],.014,.012,steel)
  }
  for(let k=-6;k<=6;k++)rod(g,[k*.068,1.48,-.681],[k*.068,1.843,-.681],.008,.008,steel,5)
  for(const x of [-.736,-.418,.418,.736])
    rod(g,[x,1.039,-.706],[x,2.052,-.706],.014,.014,rim,6)
  f.box(0,2.104,-1.09,1.574,.047,.786,0xbcb8ad,16)
  f.box(0,2.072,-1.223,.249,.017,.111,0xf5e3c4,19)
}

/** Low-floor transit layout. The curbside has a front and rear entrance.
 * A raised back platform clears the rear axle. The driver's plinth stays
 * independent from the boarding aisle and passenger standing space. */
function transitInterior(g:Shell) {
  const f=g.fittings
  f.box(0,.398,-1.80,2.26,.079,7.55,0x42484b,16)
  f.box(0,.577,3.74,2.25,.321,3.493,0x353738,16)
  f.box(0,.806,5.246,2.244,.413,.563,0x3b3f43,16)
  f.box(-.607,.756,-4.483,.973,.409,.878,0x36383b,16)
  f.box(-.57,.548,-4.798,1.05,.33,1.424,0x292c2f,16)
  f.box(-.52,1.115,-4.102,1.223,.075,.09,0x777b7b,16)
  f.box(0,2.678,0,2.332,.077,11.05,0x908f86,16)
  for(const z of [1.962,2.156]){
    f.box(0,z<2?.519:.65,z,.824,.15,.178,0x373839,16)
    f.box(0,z<2?.598:.729,z-.083,.823,.013,.033,0xecaf3a,16)
  }
  for(const s of [-1,1]){
    const x=s*.416
    for(const z of [-3.56,3.56]){
      f.box(s*.855,.729,z,.534,.67,1.087,0x393e42,16)
      f.box(s*.855,1.088,z,.559,.068,1.086,0x53585c,16)
    }
    // Ceiling lighting, stop-request cord, and rail for standing riders.
    f.box(s*.773,2.581,.0,.301,.102,10.723,0x71726f,16)
    for(let j=0;j<7;j++)f.box(s*.742,2.523,-4.665+j*1.556,.137,.016,1.342,0xf7f1dd,19)
    rod(g,[x,2.217,-3.918],[x,2.217,5.22],.022,.022,steel)
    rod(g,[s*1.133,1.724,-3.814],[s*1.133,1.724,5.117],.005,.005,safety,5)
    for(const z of [-3.907,-2.922,-1.533,-.055,1.849,3.18,4.669]){
      rod(g,[x,z<1.97?.44:.719,z],[x,2.609,z],.019,.019,steel)
      rod(g,[x,1.08,z],[x,1.36,z],.024,.024,safety)
    }
    for(let j=0;j<7;j++){
      const z=-3.45+1.276*j
      rod(g,[x,2.214,z],[x,2.054,z-.069],.011,.016,rim,6)
      rod(g,[x,2.214,z],[x,2.054,z+.069],.011,.016,rim,6)
      rod(g,[x,2.054,z-.069],[x,2.054,z+.069],.019,.019,safety,7)
    }
    for(const z of [-3.161,-2.179,-1.389,-.598,.214,1.063,1.866,2.958,3.756,4.596,5.332]){
      if(s===1&&z>.24&&z<1.86)continue
      const y=z>2.6||z< -3?1.128:.843
      seat(g,s*.907,y,z)
      if(z>-.2&&z<2&&s===-1)continue
      seat(g,s*.486,y,z)
    }
  }
  // Keep a clear wheelchair space on the curb side and populate distinct
  // window seats rather than placing identical silhouettes behind every bay.
  rider(g,-.907,.873,-2.31,0)
  rider(g,.907,.873,-1.519,1)
  rider(g,-.907,.873,.083,2)
  rider(g,.907,1.158,3.625,3)
  rider(g,-.907,1.158,4.464,4)
  rider(g,.236,1.329,.871,5,true)
  rod(g,[.416,1.877,.663],[.416,2.217,.663],.017,.017,steel)
  // Farebox, card reader, fare display and driver's protective frame.
  f.box(.217,.834,-4.462,.236,.789,.314,0x343a42,16)
  f.box(.217,1.247,-4.476,.265,.079,.341,0x5a6269,16)
  f.box(.218,1.302,-4.552,.126,.05,.126,0x206fb7,19)
  f.box(.209,1.257,-4.647,.167,.053,.008,0x5d9f85,19)
  rod(g,[-.019,.489,-4.111],[-.019,2.594,-4.111],.026,.026,steel)
  rod(g,[-1.09,1.732,-4.102],[-.019,1.732,-4.102],.021,.021,steel)
  for(const z of [-4.21,.513,1.799]){
    rod(g,[.896,.44,z],[.896,2.547,z],.021,.021,safety)
    rod(g,[.896,1.326,z],[1.174,1.326,z],.019,.019,safety)
  }
}

export function fitCommercial(g:Shell,bus:boolean){
  if(bus)transitInterior(g)
  else vanInterior(g)
}
