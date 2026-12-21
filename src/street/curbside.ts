import { TAU, rng } from './math'
import { Sculpt, cross, minus, norm, type V3 } from './sculpt'

const STEEL=0x838d91,DARK=0x252a2d,IRON=0x171d20,CHROME=0xc6ced0
const METAL=1,ACCENT=7,FOLIAGE=8,STONE=9
const UP:V3=[0,1,0], OUT:V3=[1,0,0]

/** A curb-parallel steel hoop. The opening remains clear behind the frame. */
export function cycleStand(g:Sculpt,near:boolean) {
  for(const s of [-1,1]){
    const z=s*.343
    g.tube([0,-.083,z],[0,.714,z],.029,.029,STEEL,METAL,near?8:5,false)
    if(near){
      g.tube([0,-.036,z],[0,.032,z],.087,.081,DARK,METAL,9)
      for(const x of [-.053,.053])g.tube([x,.03,z],[x,.044,z],.011,.011,STEEL,METAL,5)
    }
  }
  const ring:V3[]=[[0,.714,-.343]]
  const n=near?4:2
  for(const sign of [-1,1]){
    for(let i=0;i<=n;i++){
      const a=(sign<0?i:n-i)*Math.PI/(2*n)
      if(sign<0&&!i)continue
      ring.push([0,.714+.118*Math.sin(a),sign*(.225+.118*Math.cos(a))])
    }
  }
  for(let i=1;i<ring.length;i++)g.tube(ring[i-1],ring[i],.029,.029,STEEL,METAL,near?8:5,false)
  if(near)for(const z of [-.343,.343]){
    g.tube([0,.46,z],[0,.491,z],.032,.032,0xe2e1d2,0,8,false)
    g.tube([0,.492,z],[0,.513,z],.032,.032,0x336087,0,8,false)
  }
}

/** Commuter bicycle locked to the stand. Local X runs from street to
 * sidewalk. Both faces of the rim, chain and rear reflector are modelled. */
export function bicycle(g:Sculpt,near:boolean) {
  cycleStand(g,near)
  const x=.116
  const axle=.34
  const point=(y:number,z:number,offset=0):V3=>[x+offset,y,z]
  const rod=(a:V3,b:V3,r:number,c=DARK,tag=0,n=near?6:4)=>g.tube(a,b,r,r,c,tag,n,false)
  for(const z of [-.531,.531]){
    const center=point(axle,z)
    const rim=(t:number,r:number,d=0):V3=>point(axle+r*Math.cos(t*TAU),z+r*Math.sin(t*TAU),d)
    const n=near?28:14
    for(let j=0;j<n;j++){
      const u=j/n,v=(j+1)/n
      const guide:V3=[0,Math.cos((u+v)*Math.PI),Math.sin((u+v)*Math.PI)]
      g.quad(rim(u,.34,-.014),rim(u,.34,.014),rim(v,.34,.014),rim(v,.34,-.014),IRON,0,guide)
      for(const s of [-1,1]){
        const out:V3=[s,0,0],d=.017*s
        g.quad(rim(u,.339,d*.82),rim(v,.339,d*.82),rim(v,.312,d),rim(u,.312,d),0x202123,0,out)
        g.quad(rim(u,.312,d),rim(v,.312,d),rim(v,.293,d*.77),rim(u,.293,d*.77),STEEL,METAL,out)
      }
      if(near){
        g.quad(rim(u,.293,-.013),rim(u,.293,.013),rim(v,.293,.013),rim(v,.293,-.013),STEEL,METAL,[0,-guide[1],-guide[2]])
        const side=j%2?1:-1
        // Two alternating flanges feed the crossed spokes.
        const p=point(axle,z,side*.035)
        const t=u+side*.049
        const a=rim(t-.002,.293),b=rim(t+.002,.293)
        g.tri(p,a,b,0x819094,METAL,OUT)
        g.tri(p,b,a,0x819094,METAL,[-1,0,0])
      }
    }
    g.tube(point(axle,z,-.066),point(axle,z,.066),.027,.027,STEEL,METAL,near?9:5)
    if(near){
      for(const s of [-1,1])g.disc(point(axle,z,.068*s),[s,0,0],.013,IRON,0,7)
      const port=z>0?.27:.71
      for(const s of [-1,1]){
        g.quad(rim(port,.217,.008*s),rim(port+.041,.217,.008*s),rim(port+.041,.238,.008*s),rim(port,.238,.008*s),0xd78922,0,[s,0,0])
      }
    }
  }
  const crank=point(.294,-.112),saddle=point(.805,-.251),head=point(.831,.337)
  const front=point(.662,.393)
  for(const [a,b] of [[crank,saddle],[saddle,head],[head,front],[front,crank]]){
    rod(a,b,.021,0xffffff,ACCENT)
  }
  for(const s of [-1,1]){
    const a=point(.34,-.531,.047*s),b=point(.34,.531,.047*s)
    rod(a,crank,.012,0xffffff,ACCENT)
    rod(a,saddle,.011,0xffffff,ACCENT)
    rod(b,front,.014,0xffffff,ACCENT)
  }
  rod(saddle,point(.953,-.283),.016,STEEL,METAL)
  rod(head,point(.96,.296),.016,STEEL,METAL)
  rod(point(.96,.296),point(.992,.411),.017,STEEL,METAL)
  rod(point(.992,.411,-.223),point(.992,.411,.223),.013,STEEL,METAL)
  for(const s of [-1,1]){
    g.tube(point(.992,.411,.158*s),point(1.005,.372,.28*s),.018,.017,IRON,0,near?7:4)
    if(near)rod(point(.992,.411,.152*s),point(1.004,.445,.228*s),.006,STEEL,METAL)
  }
  // A broad saddle at the rear tapers forward above the seat post.
  g.tube(point(.965,-.36),point(.965,-.274),.053,.072,IRON,0,near?9:6)
  g.tube(point(.965,-.274),point(.952,-.133),.072,.023,IRON,0,near?9:6)
  g.box(x,.881,-.291,.058,.03,.032,0x8b1a16)
  if(!near)return
  g.disc(point(.294,-.112,.057),OUT,.092,0x646a6e,METAL,18)
  g.disc(point(.294,-.112,.059),OUT,.069,DARK,0,14)
  g.disc(point(.34,-.531,.055),OUT,.044,DARK,0,12)
  for(const s of [-1,1]){
    const y=.294+s*.125,z=-.112+s*.066
    rod(point(.294,-.112,.068*s),point(y,z,.073*s),.013,STEEL,METAL)
    g.box(x+.121*s,y,z,.097,.02,.063,DARK)
    rod(point(.34+s*.044,-.531,.049),point(.294+s*.09,-.112,.049),.006,IRON)
  }
  // U-lock wraps the hoop and the seat stays. Brake lines loop under the stem.
  for(const y of [.58,.688])rod([-.053,y,-.343],point(y,-.321,.074),.011,0x242429)
  rod([-.053,.58,-.343],[-.053,.688,-.343],.011)
  rod(point(.568,-.321,.074),point(.701,-.321,.074),.018,0xe8ae24)
  const cable=[point(.988,.422,.137),point(.912,.507,.084),point(.815,.502,.041),point(.721,.441),front]
  for(let i=1;i<cable.length;i++)rod(cable[i-1],cable[i],.0036,IRON,0,4)
}

/** Precast, fluted plaza pot with three distinct layers of foliage. */
export function planter(g:Sculpt,near:boolean) {
  const count=near?24:10
  const band=(a:number,b:number,r:number,q:number,c:number,tag:number)=>{
    g.tube([0,a,0],[0,b,0],r,q,c,tag,count,false)
  }
  band(-.09,.055,.309,.312,0x454747,STONE)
  band(.055,.11,.312,.367,0x87847d,STONE)
  band(.11,.47,.367,.458,0xa09b8e,STONE)
  band(.47,.522,.458,.469,0x696762,STONE)
  band(.522,.57,.469,.458,0xacaaa2,STONE)
  g.disc([0,.57,0],UP,.458,0xb1ada4,STONE,count)
  g.disc([0,.571,0],UP,.404,0x352e22,0,count)
  const random=rng(92409)
  const leaves=near?89:28
  for(let j=0;j<leaves;j++){
    const a=TAU*(j*.618033989+random()*.084),x=Math.cos(a),z=Math.sin(a)
    const ring=(j%3)/2
    const base=.04+.254*ring+random()*.07
    const wide=.027+.032*random()+(near?0:.042)
    const height=.265+.341*random()-.206*ring
    const reach=(.121+random()*.115)*(.67+.54*ring)
    const start:V3=[x*base,.563,z*base]
    const side=(s:number):V3=>[x*(base+.39*reach)-z*wide*s,.572+.77*height,z*(base+.39*reach)+x*wide*s]
    const tip:V3=[x*(base+reach),.593+height-.182*ring*ring,z*(base+reach)]
    const c=[0x324c21,0x45552a,0x62713b,0x526334,0x546a2d][j%5]
    const face=(a:V3,b:V3,d:V3,rgb:number)=>{
      const n=norm(cross(minus(b,a),minus(d,a)))
      g.tri(a,b,d,rgb,FOLIAGE,n)
      g.tri(a,d,b,rgb,FOLIAGE,[-n[0],-n[1],-n[2]])
    }
    if(near) {
      const ridge=side(0)
      ridge[1]+=.031
      for(const s of [-1,1]){
        const p=side(s)
        face(start,p,ridge,j%2?0x293e1b:0x344a26)
        face(ridge,p,tip,c)
      }
    }else{
      face(start,side(1),side(-1),0x293f1c)
      face(tip,side(-1),side(1),c)
    }
  }
}

/** Solar pay station. The display and coin slot face the sidewalk. */
export function meter(g:Sculpt,near:boolean){
  g.box(0,.045,0,.279,.197,.397,IRON)
  g.box(0,.659,0,.201,1.218,.331,0x303e47,METAL)
  g.box(0,1.377,0,.298,.744,.4,0x28323a,METAL)
  g.box(0,1.739,0,.32,.075,.429,DARK)
  g.box(.156,1.39,0,.02,.571,.339,0xa3a7a1,METAL)
  g.box(.17,1.544,0,.016,.133,.273,0x16232e)
  g.box(.17,1.395,.021,.017,.033,.161,IRON)
  g.label([-.154,1.365,0],[0,0,.301],[0,.506,0],2)
  g.label([.117,.744,0],[0,0,-.256],[0,.425,0],2)
  if(!near)return
  for(const s of [-1,1])g.box(0,1.347,.209*s,.166,.57,.017,0x244977)
  g.box(.182,1.546,0,.01,.102,.237,0x51696b)
  g.box(.181,1.432,-.096,.009,.026,.073,0xa8b497)
  for(let i=0;i<4;i++)for(let j=0;j<3;j++){
    g.box(.184,1.308-.045*i,-.072+.072*j,.018,.033,.049,i===3?[0xaa3929,0x6b737a,0x3a8048][j]:DARK)
  }
  g.box(.129,.438,0,.061,.049,.22,IRON)
  g.box(0,1.783,0,.276,.018,.363,0x203343,METAL)
  for(let i=-2;i<=2;i++)g.box(0,1.794,.063*i,.28,.004,.006,STEEL,METAL)
}

/** Recessed parcel flap, cast feet and rolled canopy on a collection box. */
export function collection(g:Sculpt,near:boolean){
  const blue=0x214676
  for(const s of [-1,1])for(const t of [-1,1]){
    g.box(.201*s,.093,.232*t,.069,.332,.061,0x263954,METAL)
  }
  g.box(0,.536,0,.477,.686,.526,blue)
  g.box(.243,.524,0,.022,.573,.444,0x183456)
  g.box(.256,.524,0,.013,.553,.426,blue)
  const n=near?13:6
  const roof=(i:number,s:number):V3=>[.239*Math.cos(i*Math.PI/n),.878+.237*Math.sin(i*Math.PI/n),s*.264]
  for(let i=0;i<n;i++) {
    g.quad(roof(i,1),roof(i,-1),roof(i+1,-1),roof(i+1,1),blue,0,UP)
    for(const s of [-1,1])g.tri([0,.878,.264*s],roof(i,s),roof(i+1,s),blue,0,[0,0,s])
  }
  g.box(.238,.891,0,.043,.146,.502,0x102744)
  g.box(.268,.877,0,.028,.074,.461,0x375888)
  g.box(.288,.845,0,.04,.031,.352,CHROME,METAL)
  g.box(.27,.671,0,.023,.157,.211,0xe4e1d6)
  if(!near)return
  g.box(.285,.716,0,.006,.019,.188,0x9e372e)
  for(let j=0;j<4;j++)g.box(.284,.686-j*.018,0,.006,.006,.145,0x314663)
  for(const s of [-1,1]){
    g.box(0,.685,.266*s,.313,.171,.012,0xd6d8cb)
    for(const k of [-1,1])g.tube([k*.145,.76,.275*s],[0,.657,.275*s],.009,.009,blue,0,4,false)
    g.box(.267,.39,.202*s,.033,.046,.046,STEEL,METAL)
  }
}
