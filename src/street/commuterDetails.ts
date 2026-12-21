import * as T from 'three'
import { random, TAU } from './math'

/** Optional fitted pieces share palette records, skinning transforms and
 * coarse shadows with the body. No scene nodes per person or camera update. */
export const BAG=10, HAT=11, SPECS=12, SCARF=13, TRIM=14, PATTERN=15, COLLAR=16, HAND=17
const PACKS=[0x253345,0x414447,0x865839,0x766453,0x36353a,0x514436,0x245056,0x703739]
const CAPS=[0x2b384c,0x35463e,0x305580,0x9d543c,0x6c6965,0x7c3037,0x292629,0xb39168]
const SCARVES=[0xb68553,0x5c4550,0x7d2634,0x716862,0x334d55,0x42516c,0xa99b85,0x91524a]
const FRAMES=[0x1e1c1a,0x332a26,0x453123,0x5c5350]
export function attire(rows:Float32Array,at:number,id:number,model:number,staff:boolean) {
  const set=(slot:number,color:number,on:boolean)=>{
    const i=at+slot*4
    rows[i]=(color>>>16)/255
    rows[i+1]=((color>>>8)&255)/255
    rows[i+2]=(color&255)/255
    rows[i+3]=on?1:0
  }
  const bag=!staff && random(id+127)<(model===2?.16:.29)
  const cap=!(model%2) && (staff||random(id+94)<.32)
  const glasses=random(id+324)<(model===2?.64:.20)
  const scarf=!staff && random(id+291)<(model%2?.34:.18)
  set(BAG,PACKS[Math.floor(random(id+140)*PACKS.length)],bag)
  set(HAT,CAPS[Math.floor(random(id+243)*CAPS.length)],cap)
  set(SPECS,FRAMES[Math.floor(random(id+166)*FRAMES.length)],glasses)
  set(SCARF,SCARVES[Math.floor(random(id+235)*SCARVES.length)],scarf)
  set(TRIM,random(id+330)>.6?0xbcb2a5:0x484849,bag)
  const coat=at+4*4,neck=at+COLLAR*4
  for(let i=0;i<3;i++)rows[neck+i]=rows[coat+i]*.84
  rows[neck+3]=!scarf&&random(id+702)<.56?1:0
  const i=at+PATTERN*4
  rows[i]=random(id+774)
  rows[i+1]=random(id+264)
  rows[i+2]=random(id+119)
  rows[i+3]=1
}

type Point=[number,number,number]
type Band=[y:number,xRadius:number,zRadius:number,zCenter:number,shade:number]
const rounded=(x:number,n:number)=>Math.sign(x)*Math.pow(Math.abs(x),n)

/** Construct the same pieces for the four packed rest shapes. Vertices use
 * the existing 'garment' channel so hidden pieces collapse in the depth and
 * colour passes together. Units are metres. Positive Z faces the back. */
export function fitAccessories(geo:T.BufferGeometry,model:number,lod:number) {
  // Subdivision leaves some coincident vertices at the crown and two
  // zero-length normals on packed eye highlights. Keep all normals unit
  // length for the angular response. Use sensible pole normals at the crown.
  const p=geo.getAttribute('position'),nrm=geo.getAttribute('normal'),cloth=geo.getAttribute('garment')
  const n=new T.Vector3()
  for(let i=0;i<p.count;i++) {
    // The swept fringe can stick through the back of the first cap. Taper
    // only its outermost curls, leaving the brow, crown and temples in place.
    if(model===0&&cloth.getX(i)===1&&p.getY(i)>1.666&&p.getY(i)<1.788) {
      const x=p.getX(i),z=p.getZ(i)+.033
      const radius=Math.hypot(x/.106,z/.118)
      if(radius>.946) {
        const fit=.946/radius
        p.setXYZ(i,x*fit,p.getY(i),z*fit-.033)
      }
    }
    n.fromBufferAttribute(nrm,i)
    const length=n.lengthSq()
    if(length<.01) {
      if(p.getY(i)>1.8)n.set(0,1,0)
      else n.set(0,0,-1)
    } else if(length<.96||length>1.04)n.normalize()
    else continue
    nrm.setXYZ(i,n.x,n.y,n.z)
  }
  if(lod>=2)return
  const head=3,spine=1,fine=lod===0
  const pos:number[]=[],weight:number[]=[],colour:number[]=[],indices:number[]=[]
  function vertex([x,y,z]:Point,slot:number,anchor:number,value:number) {
    pos.push(x,y,z)
    weight.push(anchor,anchor,0)
    colour.push(slot,value,value,value)
  }
  // Keep separate vertices for the reverse side so averaged normals never
  // cancel to zero along straps, seams and the underside of the bill.
  function reverseSide(start:number,first:number) {
    const span=pos.length/3-start,end=indices.length
    for(let j=start;j<start+span;j++) {
      pos.push(pos[3*j],pos[3*j+1],pos[3*j+2])
      weight.push(weight[3*j],weight[3*j+1],weight[3*j+2])
      colour.push(colour[4*j],colour[4*j+1]*.74,colour[4*j+2]*.74,colour[4*j+3]*.74)
    }
    for(let i=first;i<end;i+=3)indices.push(indices[i]+span,indices[i+2]+span,indices[i+1]+span)
  }
  function loft(slot:number,anchor:number,rings:Band[],n:number,curve=1,fold=0) {
    const base=pos.length/3
    // The two ends of a jacket meet the two lapels. Leave the front open,
    // close each end individually, and keep scarf and hat lofts continuous.
    const open=slot===COLLAR
    const span=open?n+1:n
    for(let row=0;row<rings.length;row++){
      const [y,rx,rz,z,shade]=rings[row]
      const top=row/(rings.length-1)
      for(let j=0;j<span;j++) {
        const a=open?(j/n-.5)*(TAU-1.23-.44*top):j*TAU/n
        let drape=fold*(Math.sin(a*2+row*.48)+.34*Math.cos(a*3))
        if(open) {
          const front=Math.max(0,-Math.cos(a))
          drape+=(model%2?.023:.043)-(.029+.012*top)*front**2
          drape+=.0032*Math.sin(a*3+.5+top*2.6)+.0021*Math.cos(a*5-top*2.)
        }
        if(slot===SCARF) {
          const front=Math.max(0,-Math.cos(a))
          const edge=row/(rings.length-1)
          drape+=front*(.025*Math.sin(a*1.54+edge)-.033+.023*edge)+.011*Math.sin(2*a+.9)
        }
        const neck=slot===COLLAR?(model%2?.009:-.018):0
        vertex([rx*rounded(Math.sin(a),curve),y+drape,z+neck+rz*rounded(Math.cos(a),curve)],slot,anchor,shade)
        if(!row)continue
        if(open&&j===n)continue
        const i=base+(row-1)*span+j,k=base+(row-1)*span+(j+1)%span
        indices.push(i,k,i+span,k,k+span,i+span)
      }
    }
    if(open)for(let row=0;row<rings.length-2;row++) {
      const i=base+row*span
      const inner=base+span*(rings.length-1)
      indices.push(inner,i,i+span,inner+n,i+span+n,i+n)
    }
  }
  function cord(slot:number,anchor:number,pts:Point[],r:number,shade:number,close=false) {
    const line=new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(...p)),close)
    const tube=new T.TubeGeometry(line,pts.length,r,4,close)
    const p=tube.getAttribute('position'),base=pos.length/3
    for(let i=0;i<p.count;i++)vertex([p.getX(i),p.getY(i),p.getZ(i)],slot,anchor,shade)
    for(const index of tube.index!.array)indices.push(base+index)
    tube.dispose()
  }

  // Padded day pack, zipped pocket and folded shoulder straps.
  const bottom=1.01
  const back=model===1?.229:model===3?.215:.209
  const pack:Band[]=[[bottom,.012,.018,back,.55],[1.031,.131,.083,back,.69],
    [1.076,.155,.092,back,.9],[1.324,.153,.085,back-.025,1.02],
    [1.410,.132,.076,back-.043,1.01],[1.451,.074,.046,back-.052,.96],
    [1.457,.006,.004,back-.052,.78]]
  loft(BAG,spine,fine?pack:[pack[0],pack[2],pack[4],pack[6]],fine?16:8,.65)
  // Rest-space measurements across each packed coat. The ribbon tilts
  // over the shoulder, follows the chest and twists to wrap around the ribs.
  const crest=model%2?1.541:1.560
  const chest=[
    [.079,.102,.126,.135,.125,.114,.090],
    [.052,.084,.118,.146,.136,.113,.092],
    [.085,.108,.133,.144,.141,.131,.117],
    [.053,.086,.117,.142,.125,.099,.080],
  ][model]
  const rib=[.145,.159,.16,.155][model]
  type Ribbon=[x:number,y:number,z:number,dx:number,dy:number,dz:number]
  const ribbon:Ribbon[]=[
    [.105,1.378,.176,.017,0,0],[.106,1.468,.125,.019,-.004,0],
    [.108,1.516,.094,.019,-.004,0],[.108,model%2?1.535:1.543,.067,.019,0,0],
    [.108,crest,.014,.019,.002,0],[.108,model%2?1.516:model===2?1.547:1.541,-.038,.019,model%2?-.003:.001,0],
    [.110,1.497,-chest[0]-.009,.019,0,.003],[.110,1.461,-chest[1]-.009,.019,0,.004],
    [.107,1.412,-chest[2]-.010,.019,0,.004],[.104,1.347,-chest[3]-.014,.019,0,.005],
    [.106,1.281,-chest[4]-.009,.018,0,.009],[.115,1.219,-chest[5]-.009,.016,.004,.010],
    [.130,1.166,-chest[6]-.009,.011,.008,.012],[rib-.001,1.128,-.074,.004,.011,.006],
    [rib+.007,1.11,-.040,0,.012,.003],[rib+.007,1.105,.008,0,.012,0],
    [rib-.005,1.099,.062,0,.012,0],[.134,1.09,.124,0,.012,0],[.120,1.087,.186,0,.012,0],
  ]
  const strap=fine?ribbon:[0,2,4,6,9,12,15,18].map(j=>ribbon[j])
  for(const sign of [-1,1]){
    const start=pos.length/3,first=indices.length
    for(let j=0;j<strap.length;j++){
      const [x,y,z,dx,dy,dz]=strap[j]
      for(const u of [-1,1])vertex([(x+u*dx)*sign,y+u*dy,z+u*dz],BAG,spine,dx<.012?.71:.91)
      if(j){
        const i=start+2*(j-1)
        if(sign>0)indices.push(i,i+1,i+2,i+1,i+3,i+2)
        else indices.push(i,i+2,i+1,i+1,i+2,i+3)
      }
    }
    reverseSide(start,first)
  }
  if(fine){
    loft(BAG,spine,[
      [1.068,.04,.009,back+.082,.51],[1.082,.128,.032,back+.083,.88],
      [1.248,.123,.032,back+.071,1.08],[1.272,.093,.021,back+.073,.69],
      [1.279,.069,.003,back+.068,.45]],12,.66)
    cord(TRIM,spine,[[-.082,1.246,back+.102],[-.038,1.251,back+.105],[.041,1.251,back+.105],[.083,1.246,back+.102]],.0021,.92)
    cord(TRIM,spine,[[.058,1.25,back+.106],[.062,1.234,back+.108],[.060,1.22,back+.108]],.0031,.92)
    cord(BAG,spine,[[-.047,1.43,back-.058],[-.03,1.469,back-.046],[.032,1.469,back-.046],[.046,1.43,back-.058]],.008,.74)
  }

  // Some jackets have a standing ribbed collar around the packed lining.
  const collar:Band[]=[[1.447,.090,.088,0,.55],[1.479,.121,.119,0,.79],
    [1.498,.113,.107,0,.98],[1.516,.103,.096,0,.91],[1.534,.092,.092,0,.96],
    [1.539,.093,.093,0,.81],[1.545,.095,.093,0,1.02],[1.55,.088,.080,0,1.08],
    [1.539,.047,.043,0,.38]]
  loft(COLLAR,spine,fine?collar:[collar[0],collar[2],collar[7],collar[8]],fine?26:8,1,.003)
  // Knit cowl, asymmetrically folded where it meets the collar.
  const cowl:Band[]=[
    [1.473,.093,.106,.004,.48],[1.497,.137,.147,-.008,.76],
    [1.517,.147,.162,-.005,.96],[1.531,.135,.148,-.008,.76],
    [1.542,.143,.154,-.007,1.01],[1.562,.126,.123,-.004,.83],
    [1.581,.125,.125,-.003,.98],[1.592,.107,.104,0,1.04],[1.574,.061,.051,.0,.51]]
  loft(SCARF,spine,fine?cowl:[cowl[0],cowl[2],cowl[6],cowl[8]],fine?24:8,1,.009)

  // Crown clearance matches each hair mesh. A short bill or a folded cuff.
  if(model===0||model===2) {
    const z=model===0?-.033:-.043
    const band:Band[]=[[1.715,.087,.093,z,.62],[1.720,.106,.118,z,.82],
      [1.725,.107,.119,z,.97],[1.743,.107,.121,z,.97],[1.748,.104,.12,z,.71],
      [1.775,.104,.118,z,.96],[1.793,.101,.113,z,.96],[1.813,.091,.10,z,.99],
      [1.827,.079,.085,z,1],[1.840,.061,.066,z,.99],[1.848,.044,.048,z,.98],
      [1.853,.013,.014,z,.83],[1.855,.009,.009,z,.95],[1.856,.0005,.0005,z,.99]]
    loft(HAT,head,fine?band:[band[0],band[3],band[6],band[13]],fine?32:9)
    if(model===0&&fine){
      // The bill has a rounded stitched rim, a shaded underside and an
      // actual cross-section at the front edge, where it is seen in profile.
      const start=pos.length/3,n=26
      const section=[[0,0,.74],[.27,.0007,.96],[.79,.0007,1],[.974,.0005,.92],
        [1,-.0004,1.08],[.999,-.0027,.89],[.967,-.0039,.65],[.44,-.0034,.64],[0,-.004,.53]]
      for(let i=0;i<=n;i++){
        const a=2*i/n-1
        for(let j=0;j<section.length;j++) {
          const [u,drop,shade]=section[j]
          const x=(.082+.012*u)*a
          const y=1.747-.018*a*a-.013*u+drop
          const depth=.109-.047*a*a+u*(.086-.071*a*a)
          vertex([x,y,z-depth],HAT,head,shade)
          if(i===0||j===0)continue
          const k=start+i*section.length+j,s=k-section.length
          indices.push(s-1,k-1,s,s,k-1,k)
        }
      }
    }else if(model===0){
      const first=pos.length/3,n=6,from=indices.length
      for(let i=0;i<=n;i++){
        const a=i*2/n-1
        const x=.084*a,y=1.749-.017*a*a
        vertex([x,y,z-.113+.043*a*a],HAT,head,.88)
        vertex([x*1.14,y-.014,z-.199+.115*a*a],HAT,head,.97)
        if(i){
          const j=first+2*(i-1)
          indices.push(j,j+2,j+1,j+1,j+2,j+3)
        }
      }
      reverseSide(first,from)
    }
  }
  if(fine&&model!==2) {
    // The third body already has round wire frames in the fitted head.
    // Eyepieces follow the face, independent of eyelid and pupil motion.
    const z=[-.14,-.119,-.151,-.114][model]
    const y=[1.701,1.6923,1.6944,1.6948][model]
    for(const s of [-1,1]){
      const rim:Point[]=[]
      for(let i=0;i<14;i++) {
        const a=i*TAU/14
        const x=.035+.025*rounded(Math.sin(a),.72)
        rim.push([s*x,y+.018*rounded(Math.cos(a),.75),z+.011*(x/.06)**2])
      }
      cord(SPECS,head,rim,.00195,1,true)
      cord(SPECS,head,[[s*.059,y+.005,z+.009],[s*.075,y+.004,z+.025],[s*.081,y+.004,-.033],[s*.08,y-.002,.003]],.0025,.85)
    }
    cord(SPECS,head,[[-.012,y+.004,z],[0,y+.007,z-.003],[.012,y+.004,z]],.0021,1)
  }
  // Use the same packed attribute layout and index type as the body.
  const extra=new T.BufferGeometry()
  extra.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  extra.setIndex(indices)
  extra.computeVertexNormals()
  const normals=Int8Array.from(extra.getAttribute('normal').array,v=>Math.round(v*127))
  const count=geo.getAttribute('position').count
  for(const [key,values] of [['position',pos],['rigBones',weight],['garment',colour],['normal',normals]] as const){
    const attr=geo.getAttribute(key)
    const combined=key==='normal'?new Int8Array(attr.array.length+values.length):new Float32Array(attr.array.length+values.length)
    combined.set(attr.array)
    combined.set(values,attr.array.length)
    geo.setAttribute(key,new T.BufferAttribute(combined,attr.itemSize,attr.normalized))
  }
  const original=geo.index!.array
  const all=new Uint16Array(original.length+indices.length)
  all.set(original)
  for(let i=0;i<indices.length;i++)all[original.length+i]=count+indices[i]
  geo.setIndex(new T.BufferAttribute(all,1))
  extra.dispose()
}
