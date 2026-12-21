import type {Building, GeoPolygon} from '../geo/types'

/** A manually authored tier uses the same atlas, materials and shadow
 * receiver as streamed architecture. Colours are multiplicative sRGB. */
export interface ArchitecturePart extends GeoPolygon {
  id: number
  base: number
  height: number
  style: number
  bayWidth?: number
  floorHeight?: number
  tint?: number
  roofStyle?: number
}

export type Parcel = Building & {part?: boolean; parentId?: number; roofY?: number[]}

export function hash(value: number) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b)
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296
}

const widths = [
  2.38, 3.10, 2.05, 3.2, 3.18, 3.32, 4.52, 4.76,
  2.68, 2.85, 2.32, 2.48, 3.80, 3.55, 3.71, 3.62,
  1.66, 3.20, 3.05, 4.72, 1.48, 3.25, 2.84, 3.72,
  3.02, 2.83, 4.55, 4.20, 5.27, 4.06, 5.48, 3.45
]

const mineral = [0xfffaf0,0xfff6e2,0xfffacf,0xf6efed,0xe7e1e3,0xfffffe,0xf4dcca,0xe3cdc0]
const cladding = [0xd6e1f2,0xe6f4f5,0xffffff,0xf3f0e6,0xf3faf8,0xffeddf,0xe8faff,0xede5dc]
const siding = [0xbcc7d4,0xeff1ea,0xffffff,0xffedca,0xe2f4f0,0xeddbc5,0x9faebb,0xd5a789]
const brick = [0xddd5c6,0xc1c9c4,0xfff8dc,0xf5e4e4,0xe4c3ae,0xffdabc,0xd5cccc,0xffffff]

export interface BuildingPlan {
  style: number
  roof: number
  tint: number
  seed: number
  bay: number
  floors: number
  retail: boolean
  floor0: number
  ground: number
  foundation: number
  h: number
  eave: number
  suburban: boolean
  pitch: number
  area: number
  nx: number
  nz: number
  cx: number
  cz: number
  extent: number
}

export interface Footprint {
  area: number
  cx: number
  cz: number
  extent: number
  nx: number
  nz: number
  maxEdge: number
}

export function footprint(p: GeoPolygon): Footprint {
  const n = (p.holes?.[0] ?? p.points.length/2)*2, a = p.points
  let area = 0, x = 0, z = 0, max = 0, nx = 1, nz = 0
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  for (let j=n-2,i=0; i<n; j=i,i+=2) {
    const ax=a[i], az=a[i+1], dx=ax-a[j], dz=az-a[j+1]
    const l = dx*dx + dz*dz
    if (l > max) { max=l; nx=dx; nz=dz }
    x0=Math.min(x0,ax); z0=Math.min(z0,az); x1=Math.max(x1,ax); z1=Math.max(z1,az)
    const t = a[j]*az - a[j+1]*ax
    area += t
    x += (ax+a[j])*t
    z += (az+a[j+1])*t
  }
  const d = Math.sqrt(max) || 1
  return {
    area: Math.abs(area)*.5,
    cx: area ? x/(3*area) : a[0], cz: area ? z/(3*area) : a[1],
    extent: Math.max(x1-x0,z1-z0), nx:nx/d, nz:nz/d, maxEdge:d
  }
}

export function chooseStyle(b: Parcel, fp: Footprint) {
  const {cx:x, cz:z, area} = fp
  const id = b.parentId ?? b.id
  const year = b.year && b.year > 1600 ? b.year : 0
  const h = b.height - (b.ground ?? 0)
  const a = hash(id), c = hash(id ^ 0x7159eea3)
  const mix = (options: number[]) => options[Math.floor(c * options.length)]
  const mt = x*.875 + z*.484
  const ml = x*.484 - z*.875
  // Architectural eras are a fallback when construction or material data
  // is absent. Distinguish the Manhattan spine and the university district.
  const dense = Math.abs(mt) < 1730 && ml > -5800 && ml < 11400
  const campus = ((x+56060)/1430)**2 + ((z-44560)/1020)**2 < 1
  const suburban = !dense && h < 12.8 && area<360 && (b.kind==='residential' || b.kind==='other')
  let style = 8

  if (b.kind==='church') style = mix([7,26,26])
  else if (b.kind==='garage') style = h>6.2 ? 30 : 29
  else if (b.kind==='industrial' || (area>1250 && h<11 && !dense))
    style = year && year<1962 ? mix([12,28]) : mix([27,27,28,29])
  else if (campus && area>190 && (!year || year<1955))
    style = mix([7,9,26,26,26])
  else if (b.material==='glass') style = mix([16,17,18,20,20,21,22])
  else if (b.material==='metal') style = h>20 ? mix([16,17,21]) : 27
  else if (b.material==='wood') style = 24
  else if (b.material==='stone') style = mix([0,1,2,3,4,5,6,7,26])
  else if (b.material==='concrete') style = mix([3,5,14,18,19,23])
  else if (b.material==='brick') style = mix([8,9,10,11,12,13,14,15])
  else if (suburban) style = mix([24,24,24,25,25,8,10])
  else if (!dense && b.kind==='apartments' && h<18) style=mix([8,9,10,11,13])
  else if (!dense && b.kind==='other' && area<650 && h<10) style=mix([8,10,11,13,25])
  else if (b.kind==='institutional' && h<32)
    style = year>=1960 ? mix([5,14,19,23]) : mix([4,6,7,12,13,26])
  else if (year>0 && year<1948) {
    style = h>70 ? mix([0,0,1,2,2,3,10,14]) :
      h>32 ? mix([0,1,2,3,4,6,7,8,10,11,12,13,14]) :
      mix([4,6,7,8,8,9,9,10,11,11,12,12,13,15])
  } else if (year>=1948 && year<=1985) {
    style = h>60 ? mix([5,17,18,18,19,21,22,23]) :
      mix([5,8,10,11,13,14,15,15,18,19,23])
  } else if (h>102 || year>1985 && h>42 || b.kind==='office' && h>22) {
    style = mix([16,16,17,17,18,19,20,20,21,22,23])
  } else if (h>45) {
    style = mix([0,2,5,6,11,14,15,16,17,18,19,21,23])
  } else if (year > 1985) {
    style = mix([5,13,14,15,16,17,18,19,23])
  } else if (b.kind==='commercial' && !dense && h<14) {
    style = mix([5,12,14,27,28])
  } else {
    style = mix([4,5,6,8,9,10,11,11,12,13,14,15,18,19])
  }
  const isGlass = style>=16 && style<=23
  const palette = isGlass ? cladding : style===24 ? siding : style>=8 && style<=13 ? brick : mineral
  const tint = palette[Math.floor(hash(id ^ 0x35a37c)*palette.length)]
  const band = hash(id ^ 0x241ef)
  const hasShop = b.kind==='commercial' || dense && a<.39 &&
    !isGlass && style<24 && h<63 || b.kind==='office' && a<.17
  const shop = hasShop && (!b.part || b.base===(b.ground??0))
  const pitched = b.roof==='gabled' || b.roof==='hipped' || b.roof==='pyramidal' ||
    !b.roof && (suburban || b.kind==='church' || campus && style===26)
  const roof = pitched ? band<.72 ? 44 : band<.9 ? 46 : 45 :
    band<.29 ? 40 : band<.53 ? 41 : band<.78 ? 42 : 43
  return {style, tint, shop, suburban, pitched, roof}
}

export function plan(part: Parcel | ArchitecturePart, detail=true): BuildingPlan {
  const authored = 'style' in part
  const fp = footprint(part)
  const {style, tint, shop, suburban, pitched, roof} = authored
    ? {style:part.style, tint:part.tint??0xffffff, shop:false, suburban:false,
       pitched:false, roof:part.roofStyle??41}
    : chooseStyle(part,fp)
  const id = authored ? part.id : part.parentId??part.id
  const ground = authored ? 0 : part.ground ?? 0
  const span = part.height-part.base
  const lobby = !authored && detail && part.base-ground<.15 && span>2.6 && style!==30 &&
    (style!==27 && style!==28 || shop)
  const high = style<8 || style>=16 && style<24 || style===26
  const nominal = authored && part.floorHeight || (suburban ? 2.78 : high ? 3.84 : 3.18)
  const pitch = !authored && !part.roofY && pitched && !part.holes?.length && fp.extent<65
    ? Math.min(span*(suburban && span>=5.5?.184:.23), Math.sqrt(fp.area)*.159, 2.1) : 0
  const actual = span-pitch
  const count = Math.max(1, Math.round(actual / nominal))
  const adjustment = Math.min(.52, Math.max(0, (actual/count-2.8)*.55))
  const floor0 = lobby ? actual/count + (count>1?adjustment:0) : 0
  const foundation = !authored && part.ground!=null && part.base-ground<.12 ?
    Math.min(part.minGround==null ? ground-8 : part.minGround-.3, ground) : part.base
  return {
    ...fp, style, tint, roof, suburban, ground, foundation, pitch, floor0, retail:shop,
    h:span, eave:part.height - pitch,
    bay: authored && part.bayWidth || (widths[style]??3.2) * (.94 + hash(id^162)*.12),
    floors:count - (lobby?1:0),
    seed:Math.floor(hash(id^8475)*255)
  }
}

/** Pick broad outside walls in each principal direction, avoiding doors in
 * tiny returns and alcoves. Both workers use these offsets in facade metres. */
export function houseEntries(b:GeoPolygon,fp:Pick<Footprint,"cx"|"cz"|"nx"|"nz">,style:number) {
  const p=b.points, n=b.holes?.[0]??p.length/2
  const marks=new Map<number,number>()
  const best=[0,0,0,0], face=[-1,-1,-1,-1]
  for(let j=n-1,i=0;i<n;j=i++) {
    const x=p[2*i],z=p[2*i+1],dx=p[2*j]-x,dz=p[2*j+1]-z
    const w=Math.hypot(dx,dz)
    if(w<4.1)continue
    const out=((z-fp.cz)*dx-(x-fp.cx)*dz)/w
    if(out<1.2)continue
    const across=dx*fp.nx+dz*fp.nz,along=dx*fp.nz-dz*fp.nx
    const k=Math.abs(across)>Math.abs(along)?(across<0?0:1):(along<0?2:3)
    const score=out*Math.min(w,12)
    if(score>best[k]) { best[k]=score;face[k]=i }
  }
  // Allow front and back access at the ends and a side entry on long houses.
  for(const i of [face[best[0]>best[1]?0:1],face[2],face[3]]) {
    if(i<0)continue
    const j=(i+n-1)%n,w=Math.hypot(p[2*i]-p[2*j],p[2*i+1]-p[2*j+1])
    const panel=w<8.65?w:5.3
    marks.set(i,w*.5+panel*(style===24?.217:.275))
  }
  return marks
}

/** Compact street-worker metadata. The full roof and survey attributes stay
 * with the architecture worker, only homes with front gardens need a tag. */
export type GardenParcel=Parcel & {garden?:number}
export function gardenStyle(b:GardenParcel) {
  if(b.garden!==undefined)return b.garden
  const h=b.height-b.base
  if(b.part || b.roofY || b.holes?.length || b.base-(b.ground??0)>.12 ||
    h<3.2 || h>15 || (b.kind!=='residential' && b.kind!=='apartments' && b.kind!=='other')) return 0
  const s=plan(b)
  if(s.retail || !s.floor0 || s.area<48 || s.extent>48)return 0
  if((s.suburban || b.kind==='apartments' && s.area<1050) &&
     (s.style===24 || s.style===25 || s.style>=8 && s.style<16))
    return s.style
  return 0
}
