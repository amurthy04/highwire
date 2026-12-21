import {project,type GeoTile} from './geo/types'
import {terrain} from './terrain'

export type BridgeKind='stone'|'steel'|'lattice'|'arch'|'cantilever'
function span(name:string, kind:BridgeKind, lon:number,lat:number, dx:number,dz:number,
              length:number, main:number,width:number,deck:number,peak:number,color:number) {
  const center=project(lon,lat)
  const norm=Math.hypot(dx,dz)
  const ux=dx/norm,uz=dz/norm
  return {name,kind,x:center.x,z:center.z,ux,uz,length,main,width,deck,peak,color}
}
export type Span=ReturnType<typeof span>
// Alignments were fitted to the OSM carriageways sampled at midspan and
// both towers in the streamed tiles. Longitudinal placement also uses the
// tower footprints where available. The deck profiles use approximate
// engineering dimensions and omit minor vertical curves and ramp branches.
export const BRIDGES=[
  span('Brooklyn Bridge','stone',-73.99634577,40.70568495,69098,72287,1490,486.3,27,41.4,84.3,0xad967c),
  span('Manhattan Bridge','steel',-73.99045602,40.70696612,38972,92093,1780,448,36.5,44.5,102.4,0x52758e),
  span('Williamsburg Bridge','lattice',-73.97214003,40.71357474,92886,37057,2000,488,40,43,102,0x5e6977),
  span('Queensboro Bridge','cantilever',-73.9543325,40.7567985,86785,49683,1640,360,30,43,107,0x987964),
  span('George Washington Bridge','lattice',-73.9526820,40.8516707,96817,25038,1630,1067,38,69,184,0x84929e),
  span('Verrazzano-Narrows Bridge','steel',-74.04544584,40.60634564,92096,-39150,2580,1298,35,76,211,0x839297),
  span('Bear Mountain Bridge','steel',-73.9836527,41.3199662,99985,1772,720,497,17,48,110,0x657c78),
  span('Bayonne Bridge','arch',-74.1421892,40.6418796,29795,-95706,1570,511,32,67,99,0x88949d),
  span('Delaware Memorial Bridge','steel',-75.5192237,39.6893902,91500,40345,3200,655,23,59,136,0x7896a2),
  span('Delaware Memorial Bridge South','steel',-75.5194027,39.6887046,91500,40345,3180,655,23,59,136,0x7896a2)
]
export function alongSpan(b:Span,u:number,v=0) {
  return {x:b.x+b.ux*u-b.uz*v,z:b.z+b.uz*u+b.ux*v}
}
export function spanGrade(b: Span,u:number,ends?:[number,number]):number {
  const a=Math.abs(u)
  const deck=b.deck-1.8*Math.pow(Math.min(1,2*a/b.main),2)
  if(a<=b.main*.5)return deck
  const edge=alongSpan(b,Math.sign(u)*b.length*.5)
  const h=ends?ends[u<0?0:1]:terrain(edge.x,edge.z)+.39
  return deck+(h-deck)*Math.min(1,(2*a-b.main)/(b.length-b.main))
}
export function mainBridge(x:number,z:number,roadX=0,roadZ=0) {
  for(const b of BRIDGES) {
    const dx=x-b.x,dz=z-b.z
    if(Math.abs(dx)>b.length*.6 || Math.abs(dz)>b.length*.6)continue
    const margin=Math.abs(dz*b.ux-dx*b.uz)-b.width*.5
    if(margin>17)continue
    const u=dx*b.ux+dz*b.uz
    if(Math.abs(u)>b.length*.5)continue
    // A different elevated road may run under the bridge at its approach.
    const along=roadX*b.ux+roadZ*b.uz
    if(along*along < .36*(roadX*roadX+roadZ*roadZ))continue
    const y=spanGrade(b,u)
    if(margin<=6)return y
    const t=(margin-6)/11
    return y+(terrain(x,z)+.39-y)*t*t*(3-2*t)
  }
  return 0
}

// Generic building extrusion closes these measured bridge portals and
// adds windows to the towers. Filter only the exact duplicate records and
// the two spurious mid-channel bridge footprints, in both map LODs.
const represented=new Set([
  2139162773,2139161410,2139172037,                         // Brooklyn
  2139162767,2139161409,                                    // Manhattan
  2155873952,2155873953,2155889514,                         // Williamsburg
  2155811837,2155811835,2155811834,2155811836,              // Queensboro
  2122514625,2122514626,                                    // Verrazzano
])
export function removeBridgeFootprints(tile:GeoTile):GeoTile {
  if(!tile.buildings.some(b=>represented.has(b.parentId??b.id)))return tile
  return {...tile,buildings:tile.buildings.filter(b=>!represented.has(b.parentId??b.id))}
}

export function anchorStation(b:Span) {
  return b.main*.5+Math.min(b.main*.59,(b.length-b.main)*.375)
}

export function lowerDeckDepth(b:Span) {
  return b.name.startsWith('George')?10.2:b.name.startsWith('Verrazzano')?8.9:
    b.name.startsWith('Manhattan')||b.kind==='cantilever'?7.4:0
}

/** Paired columns supporting the approaches. Share the footing layout with
 * the street worker, which can run before the bridge model is loaded. */
export function* approachBents(b:Span,ends?:[number,number]) {
  const stop=b.main*.5+(b.kind==='cantilever'?281:0)
  const reach=b.length*.5-stop
  const count=Math.max(2,Math.round(reach/(b.name.startsWith('Bear')?39:b.kind==='stone'?64:82)))
  const lower=lowerDeckDepth(b),anchor=anchorStation(b)
  for(const side of [-1,1])for(let i=1;i<count;i++){
    const u=side*(stop+reach*i/count)
    const h=spanGrade(b,u,ends)-(lower&&Math.abs(u)<=anchor?lower:2.37)
    if(h>=1.5)yield {u,h,offset:b.width*.5*.67,width:3.55,depth:4.7,top:h-.61}
  }
}

export function suspensionAnchorage(b:Span,side:number,ends?:[number,number]) {
  const u=side*anchorStation(b),end=spanGrade(b,u,ends)
  const large=b.name.startsWith('George')||b.name.startsWith('Verrazzano')
  const h=end+(b.kind==='stone'?4.74:large?8.95:4.13)
  return {u,end,h,offset:b.width*.5+1.63,width:large?7.71:5.22,depth:large?19.8:13.1,top:h+.84}
}

export function promenadeLift(b:Span,u:number) {
  return 1.38*Math.max(0,Math.min(1,(anchorStation(b)-Math.abs(u))/41))
}

/** The elevated boardwalk passes through the central openings of both
 * Brooklyn towers and rejoins the approaches at its anchorages. */
export function mainBridgeTrail(x:number,z:number){
  const b=BRIDGES[0]
  const dx=x-b.x,dz=z-b.z
  if(Math.abs(dz*b.ux-dx*b.uz)>2.86)return 0
  const u=dx*b.ux+dz*b.uz
  const rise=promenadeLift(b,u)
  return rise>0?spanGrade(b,u)+rise:0
}
