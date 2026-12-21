import type {Dimensions,Finish,Shell} from './motorcar'
import {TAU,mix,smooth} from './math'
import {minus,plus,times,type V3} from './sculpt'

const charcoal:Finish=[0x22262a,16],leather:Finish=[0x474849,16]
const suede:Finish=[0x373b3e,16],stitch:Finish=[0x7a766c,16]
const jacket:Finish=[0x384353,15],collar:Finish=[0x272d38,15]
const seatbelt:Finish=[0x1a2024,15],hair:Finish=[0x211a17,15]
const back:V3=[0,0,1]
const steps=(n:number)=>Array.from({length:n+1},(_,i)=>i/n)
type Ring=[height:number,centreZ:number,halfWidth:number,halfDepth:number]
type Path=(t:number)=>V3
const pow=(x:number,k:number)=>Math.sign(x)*Math.abs(x)**k

/** An enclosed cabin for the optically transparent front sheet. The far
 * window stays open to the scenery. Tag 15 describes the person, independent
 * of the seat and belt sockets, so a parked car really can be empty. */
export function fitCabin(g:Shell,kind:number,fit:Dimensions) {
  const f=g.fittings
  const bus=kind===4,van=kind===3,commercial=bus||van
  const x0=bus?-.222:van?-.117:0,z0=bus?-4.438:van?-.978:0
  const y0=[0,.059,.151,.49,.574][kind],rake=kind===2?.016:.041
  const rim:Finish=bus?[0x2d3b4b,16]:kind===1?[0x2d3031,16]:kind===2?[0x58483d,16]:leather
  const point=(x:number,y:number,z:number):V3=>[x+x0,y+y0,z+z0]
  const at=(p:V3):V3=>point(...p)
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,c:number,tag=16)=>
    f.box(...point(x,y,z),w,h,d,c,tag)
  const pipe=(a:V3,b:V3,ra:number,rb:number,color:Finish,n=8,caps=false)=>
    f.tube(at(a),at(b),ra,rb,color[0],color[1],n,caps)
  const band=(path:Path,segments:number,r:number,color:Finish,n=6)=>{
    for(let i=0;i<segments;i++)pipe(path(i/segments),path((i+1)/segments),r,r,color,n)
  }
  // Horizontal sections with eased corners. Separate bolsters and padded
  // inserts have their own tangents and seams instead of painted creases.
  const loft=(x:number,rows:Ring[],color:Finish,n=16,k=.64)=>{
    g.patch(steps(n),rows.map((_,i)=>i),(t,i)=>{
      const [y,z,w,d]=rows[i],a=t*TAU
      return point(x+w*pow(Math.cos(a),k),y,z+d*pow(Math.sin(a),k))
    },color,(t,i)=>[Math.cos(t*TAU),i===0?-.54:i===rows.length-1?.54:0,Math.sin(t*TAU)],true)
  }
  const pad=(x:number,y:number,z:number,w:number,h:number,d:number,c:Finish,n=14,k=.72)=>{
    const s:Ring[]=[]
    for(let i=0;i<=7;i++) {
      const a=Math.PI*(i/7-.5)*.986,u=Math.cos(a)**k
      s.push([y+h*pow(Math.sin(a),k),z,w*u,d*u])
    }
    loft(x,s,c,n,k)
  }
  for(const s of [-1,1])for(const row of [0,1]){
    if(commercial&&row||bus&&s>0)continue
    const x=.409*s+(van&&s===1?.234:0),z=row?.937:.035
    const top=row?.992:1.057,dy=top-1
    const seat:Ring[]=[
      [.432,z-.212,.11,.127],[.45,z-.212,.219,.185],[.502,z-.214,.235,.233],
      [.551,z-.219,.233,.236],[.571,z-.216,.193,.199],[.575,z-.216,.027,.025]
    ]
    loft(x,seat,suede,14)
    const backrest:Ring[]=[
      [.491,z-.045,.166,.065],[.533,z-.042,.208,.083],[.61,z-.031,.228,.087],
      [.776,z-.019,.221,.073],[.946+dy,z+.013,.195,.065],
      [top-.014,z+.027,.161,.042],[top,z+.031,.122,.024],[top+.003,z+.033,.015,.009]
    ]
    loft(x,backrest,rim,16)
    for(const side of [-1,1]){
      pad(x+side*.183,.765+.5*dy,z-.083,.052,.231+.5*dy,.054,rim,10)
      const stitchCurve:Path=u=>[x+side*(.158-.025*u*u),.608+u*(.35+dy),z-.119+.033*u*u]
      band(stitchCurve,6,.0028,stitch,4)
      pipe([x+side*.067,top-.043,z+.033],[x+side*.067,top+.111,z+.038],
        .0072,.0072,[0x858788,16],6)
    }
    loft(x,[
      [top+.018,z+.037,.067,.029],[top+.025,z+.035,.119,.054],
      [top+.064,z+.039,.142,.067],[top+.159,z+.049,.129,.068],
      [top+.193,z+.055,.108,.049],[top+.198,z+.055,.019,.015]
    ],rim,16)
    const border:Path=t=>[x+.128*Math.cos(TAU*t),top+.107+.082*Math.sin(TAU*t),z-.002]
    band(border,14,.0022,stitch,4)
    box(x-s*.232,.568,z-.077,.038,.046,.058,0x322e2d)
    box(x-s*.232,.593,z-.077,.024,.009,.03,0x992a22)
  }
  // Rear parcel shelf, centre tunnel and edge liners. Bound the footwell
  // with inside-facing panels so pavement never shows through the floor.
  if(!commercial) {
    box(0,.469,.909,.225,.332,.224,0x383839)
    box(0,.462,-.311,.203,.253,.834,0x282b2e)
    pad(0,.597,-.125,.102,.058,.195,charcoal,10)
    box(0,.881,1.283,1.52,.107,kind===2?.95:.541,0x393b3e)
    box(0,.292,.018,1.53,.078,2.41,0x151718)
    const half=fit.width*.411
    for(const s of [-1,1]){
      box(s*half,.651,.097,.071,.55,2.19,0x292e32)
      for(const z of [-.514,.537]) {
        pad(s*(half-.033),.793,z,.036,.079,.259,charcoal,10)
        pipe([s*(half-.069),.85,z-.091],[s*(half-.069),.863,z+.045],
          .009,.008,[0x777b7c,16],6)
      }
    }
  }
  // Curved dash with a separate instrument hood and centre stack.
  g.patch(steps(22),[0,.12,.43,.82,.91,.97,1],(u,v)=>{
    const x=(u*2-1)*.749,t=v*Math.PI*.5
    return point(x,.703+.265*Math.cos(t)-.026*x*x,-1.216+.542*Math.sin(t)+x*x*.019)
  },charcoal,[0,1,1])
  pad(-.411,.953,-.867,.251,.089,.159,charcoal,18)
  for(const s of [-1,1]){
    const x=-.411+s*.086
    f.disc(point(x,.968,-.716),back,.069,0x151c20,16,16)
    for(let i=0;i<10;i++){
      const a=-2.21+.514*i,b=.054
      pipe([x+b*Math.sin(a),.968+b*Math.cos(a),-.703],
        [x+(b+.007)*Math.sin(a),.968+(b+.007)*Math.cos(a),-.703],
        .0015,.0014,[0x9faaa5,19],4)
    }
    pipe([x,.968,-.702],[x+s*.031,.999,-.702],.0021,.0013,[0xb94b35,19],5)
  }
  box(0,.97,-.839,.257,.171,.045,0x24282b)
  box(0,.974,-.813,.229,.147,.01,0x214157,19)
  for(const s of [-1,1])for(let j=0;j<5;j++)
    box(s*.169,.897+j*.014,-.739,.062,.006,.022,0x1a1c1f)
  box(.376,.881,-.733,.37,.013,.033,0x696965)
  // Tilted leather wheel, steering column and three satin spokes.
  const centre:V3=[-.414,.954,-.556]
  const wheelN:V3=[0,.378,.926]
  const wheel=(t:number,rad=.169):V3=>plus(centre,[rad*Math.cos(t*TAU),
    wheelN[2]*rad*Math.sin(t*TAU),-wheelN[1]*rad*Math.sin(t*TAU)])
  const radial=(u:number,v:number):V3=>plus(times(minus(wheel(u,1),centre),Math.cos(v*TAU)),
    times(wheelN,Math.sin(v*TAU)))
  g.patch(steps(36),steps(8),(u,v)=>at(plus(wheel(u),times(radial(u,v),.0175))),charcoal,radial,true)
  pipe([-.414,.866,-.767],centre,.057,.042,charcoal,12)
  pad(centre[0],centre[1],centre[2],.076,.064,.041,charcoal)
  for(const t of [.02,.48,.75]){
    pipe(wheel(t,.045),wheel(t,.158),.019,.024,[0x585d60,16],7)
    pipe(wheel(t,.092),wheel(t,.117),.024,.026,charcoal,6)
  }
  // Mirror and folded sun visors, fixed to the header above the glass.
  const mirrorZ=bus?-.899:van?-.763:kind===2?-.677:-.593
  pad(0,1.296,mirrorZ,.116,.033,.021,charcoal,12)
  box(0,1.296,mirrorZ+.019,.197,.041,.006,0x768382)
  pipe([0,1.301,mirrorZ],[0,1.366,mirrorZ-.034],.009,.014,charcoal)
  for(const s of [-1,1])box(s*.354,1.357,mirrorZ+.164,.338,.025,.165,0x4f4e4c)

  // Occupant in a seated driving pose. The windshield never samples a
  // driver texture. Glass, mirror, palms, hair, sleeves, belt and dashboard
  // have distinct depths even at a shallow crossing angle.
  const dx=-.409
  const face:Finish=[kind===2?0x976348:kind===1?0xb47752:0xc9906c,15]
  loft(dx,[
    [.584,-.119,.135,.109],[.672,-.126,.156,.119],[.816,-.16,.171,.119],
    [.936,-.155,.189,.097],[.991,-.14,.186,.082],[1.029,-.127,.107,.063],
    [1.041,-.126,.052,.052]
  ],jacket,20)
  pipe([dx,.992,-.132],[dx,1.118,-.156],.066,.052,face,12)
  pad(dx,1.021,-.129,.099,.031,.061,collar,12)
  const skull:Ring[]=[
    [1.064,-.226,.018,.019],[1.073,-.205,.049,.053],[1.099,-.189,.071,.081],
    [1.141,-.177,.088,.096],[1.17,-.172,.092,.106],
    [1.195,-.176,.092,.103],[1.227,-.167,.094,.113],
    [1.259,-.161,.092,.109],[1.294,-.156,.084,.093],[1.315,-.153,.055,.066],
    [1.322,-.153,.013,.017]
  ]
  // Use the same cross-sections for skin and hair so the forehead can
  // never cut through the crown. The last station closes the crown.
  const scalp=(u:number,k:number,offset:number)=>{
    const a=u*TAU,j=Math.min(9,Math.floor(k)),t=k-j
    const [height,z,width,depth]=skull[j].map((v,i)=>mix(v,skull[j+1][i],t))
    const c=pow(Math.cos(a),.89),s=pow(Math.sin(a),.89)
    const orbit=Math.exp(-((Math.abs(c)-.428)**2)*18-((height-1.194)**2)*2700)
    return point(dx+(width+offset)*c,height,
      z+s*(depth+offset)+.006*orbit*smooth(.52,.85,-s))
  }
  g.patch(steps(36),[0,1,2,2.5,3,4,5,5.51,6,7,8,9,10],(u,k)=>scalp(u,k,0),
    face,(u,k)=>[Math.cos(u*TAU),.15*(k-5),Math.sin(u*TAU)],true)
  g.patch(steps(40),[0,.054,.122,.233,.341,.472,.641,.78,.897,.954,1],(u,v)=>{
    const a=u*TAU,s=Math.sin(a)
    const roots=4.65-2.44*s+.235*Math.sin(3*a)-.72*Math.exp(-30*(s+.37)**2)
    const k=mix(roots,10,Math.min(1,v/.954))
    const volume=smooth(0,.127,v)*(.010+.002*Math.cos(5*a))
    const p=scalp(u,k,.0017+volume)
    p[1]+=.019*smooth(.27,.97,v)+volume*(.37-.28*s)
    if(v===1)return point(dx+.0007*Math.cos(a),1.348,-.153+.0007*s)
    return p
  },hair,(u,v)=>[Math.cos(u*TAU),v,Math.sin(u*TAU)],true)
  loft(dx,[
    [1.137,-.269,.012,.006],[1.144,-.277,.016,.016],[1.15,-.283,.013,.019],
    [1.16,-.278,.011,.016],[1.191,-.272,.009,.010],[1.21,-.267,.012,.008]
  ],face,12,.96)
  band(t=>[dx+.046*(t-.5),1.116+.0019*Math.cos(t*Math.PI*2),-.272+.004*(2*t-1)**2],
    6,.0025,[0x673c2d,15],5)
  for(const s of [-1,1]){
    pad(dx+s*.092,1.168,-.158,.013,.026,.013,face,8)
    pad(dx+s*.103,1.168,-.157,.003,.014,.008,[0x794435,15],7)
    const eye:Path=t=>[dx+s*(.026+.031*t),1.19+.006*Math.sin(Math.PI*t),-.274+.014*t]
    band(eye,6,.0022,[0x271c1a,15],5)
    pad(dx+s*.04,1.19,-.268,.006,.005,.005,[0x352823,15],8)
    band(t=>[dx+s*(.019+.044*t),1.209+.006*Math.sin(t*Math.PI),-.278+.022*t*t],6,.0036,hair,5)
    const shoulder:V3=[dx+s*.167,.937,-.151],elbow:V3=[dx+s*.205,.791,-.358]
    const wrist:V3=wheel(s>0?.067:.413)
    pipe(shoulder,elbow,.075,.059,jacket,12)
    pad(...shoulder,.073,.071,.078,jacket,11)
    pad(...elbow,.057,.063,.064,jacket,10)
    pipe(elbow,plus(wrist,[0,-.021,.021]),.057,.035,jacket,11)
    pipe(plus(wrist,[0,-.046,.043]),wrist,.034,.027,collar,10)
    pad(...wrist,.031,.041,.024,face,10)
    pipe(plus(wrist,[-s*.009,.005,.014]),plus(wrist,[-s*.028,.029,-.005]),.013,.01,face,7)
    for(let k=0;k<4;k++){
      const knuckle=plus(wrist,[s*(.025-.005*k),-.024+k*.014,-.003])
      const finger=plus(knuckle,[-s*.01,.003,-.019])
      pipe(knuckle,finger,.009,.007,face,6)
      pipe(finger,plus(finger,[-s*.028,.003,-.001]),.007,.0058,face,6,true)
    }
  }
  const strap=(t:number,a:number)=>point(dx-.185+.337*t+a,.997-t*.341+a,
    -.211-.083*Math.sin(Math.PI*t)+rake*(1-t))
  g.strip(13,t=>strap(t,-.016),t=>strap(t,.016),seatbelt,[0,0,-1])
}
