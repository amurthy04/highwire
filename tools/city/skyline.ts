/**
 * Run after link-surveys.ts with node --import tsx tools/city/skyline.ts.
 * Extract upper roof surfaces from the same detail tiles that replace each
 * skyline bucket. Distant streaming never needs the full NYC roof archive.
 */
import {readFileSync,writeFileSync} from 'node:fs'
import {loadTile,type Building} from '../../src/geo'
import {loadRoofs,applySurveys} from '../../src/world/roofs'
import {measuredProfiles,surveyGroup} from '../../src/city/surveys'
import {footprint} from '../../src/city/style'
import {contains} from '../../src/world/spatial'
import links from '../../src/city/survey-links.json'

globalThis.fetch=async file=>new Response(readFileSync('public'+file))
const linked=new Map(links.map(row=>[row[2],row]))
const reserved=new Set([69267708,85001540,1427131552,522999848,531751296])
const cells=JSON.parse(readFileSync('public/roofs/index.json','utf8')).tiles as string[]
const output:number[][]=[]
let triangles=0

function top(b:Building,patches:Building[]){
  // Keep the mapped shaft and only the distinctly smaller volumes on top.
  // Reject a misaligned or redeveloped lot, a deep setback requiring its
  // own podium, or a roof that would be too complex for a far mesh.
  const area=footprint(b).area
  const ranked=patches.map(p=>({p,...footprint(p)})).sort((a,b)=>b.p.height-a.p.height)
  const deckLimit=area*.34
  // An explicitly isolated shaft already carries the measured deck.
  let occupied=0,base=patches[0].base
  if(!base)for(const {p,area} of ranked){
    if(occupied+area>deckLimit){base=p.height;break}
    occupied+=area
  }
  const peak=ranked[0].p.height
  if(base<b.height*.86||Math.abs(peak-b.height)>14||peak-base<3.5)return
  const crest=ranked.filter(({p,area,cx,cz})=>area>17&&!p.holes?.length&&p.height>base+2.8&&
    p.roofY!.every(v=>v>base+.65)&&contains(b,cx,cz))
  if(!crest.length||crest[0].p.height<peak-2.6)return
  const extra=crest.reduce((a,t)=>a+t.p.points.length/2*3-2,0)
  if(extra>96)return
  // [building, survey, input signature, owner X, owner Z, deck height,
  //  ...[point count, ...[X, Z, Y]]]. Use native decimetres relative to
  // the first vertex and original 5 cm heights relative to ground.
  const row=[b.id,patches[0].doittId!,surveyGroup([b]).signature,b.ownerX!,b.ownerZ!,Math.round(base*20)]
  const x0=Math.round(b.points[0]*10),z0=Math.round(b.points[1]*10)
  for(const {p} of crest){
    row.push(p.points.length/2)
    for(let i=0;i<p.points.length;i+=2){
      row.push(Math.round(p.points[i]*10)-x0,Math.round(p.points[i+1]*10)-z0,Math.round(p.roofY![i/2]*20))
    }
  }
  triangles+=extra
  output.push(row)
}

for(const key of cells){
  const [tx,tz]=key.split('_').map(Number)
  const tile=await loadTile(tx,tz,'distant')
  const details=new Map<number,Building[]>()
  for(const b of tile.buildings){
    const id=b.parentId??b.id
    if(b.height<102||reserved.has(id)||b.base>.1||b.roofY)continue
    const row=linked.get(id),record=b.doittId??row?.[3]
    if(!record||(b.parentId&&row?.[5]!==b.id))continue
    const x=b.ownerX!,z=b.ownerZ!,owner=x+65536*z
    let parts=details.get(owner)
    if(!parts){
      const cell=await loadRoofs(tx,tz)
      const detail=await loadTile(x,z)
      parts=measuredProfiles(applySurveys(detail,cell),cell).buildings
      details.set(owner,parts)
    }
    const patches=parts.filter(p=>p.id===b.id&&p.doittId===record&&p.roofY)
    if(patches.length>1&&patches.length<=90)top(b,patches)
  }
}
output.sort((a,b)=>a[0]-b[0])
console.log(output.length,'skyline roofs, at most',triangles,'extra triangles')
writeFileSync('src/city/skyline-roofs.json','[\n'+output.map(row=>'  '+JSON.stringify(row)).join(',\n')+'\n]\n')
