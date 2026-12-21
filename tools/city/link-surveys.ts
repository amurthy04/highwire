/**
 * Join grouped building parts to the existing NYC OTI roof archive.
 * Run from the repo root with node --import tsx tools/city/link-surveys.ts.
 * The generated table holds only IDs and source signatures. Rendering and
 * collision both use RoofCell.read against the existing compressed assets.
 */
import {readFileSync,writeFileSync} from 'node:fs'
import {loadTile,type Building} from '../../src/geo'
import {loadRoofs,type RoofCell} from '../../src/world/roofs'
import {surveyGroup,shaftProfiles} from '../../src/city/surveys'
import {contains} from '../../src/world/spatial'

globalThis.fetch=async path=>new Response(readFileSync('public'+path))
const cells=JSON.parse(readFileSync('public/roofs/index.json','utf8')).tiles as string[]
const reserved=new Set([69267708,85001540,1427131552,522999848,531751296])
const family=(b:Building)=>b.parentId??b.id
const candidates=new Map<number,number>()
const links:number[][]=[]

// Reject a second use of an existing foreign key. Also check adjoining
// detail cells since the coarse index can omit low parts of a shared base.
type Ownership={parts:Set<number>;surveys:Set<number>}
const ownership=new Map<number,Ownership>()
async function available(tx:number,tz:number,parent:number,survey:number,shaft=false){
  for(let z=tz-1;z<=tz+1;z++)for(let x=tx-1;x<=tx+1;x++){
    const key=z*65536+x
    let m=ownership.get(key)
    if(!m){
      m={parts:new Set(),surveys:new Set()}
      for(const b of (await loadTile(x,z)).buildings){
        if(b.doittId)m.surveys.add(b.doittId)
        m.parts.add(family(b))
      }
      ownership.set(key,m)
    }
    if(m.surveys.has(survey)||(!shaft&&(x!==tx||z!==tz)&&m.parts.has(parent)))return false
  }
  return true
}

// Run the shared decoder's own coarse AABB and roof checks only on
// potentially overlapping records, including those without a foreign key.
function highRoofs(cell:RoofCell){
  const out=[]
  for(const [id,at] of cell.records){
    const v=cell.view,n=v.getUint16(at,true),vertices=v.getUint16(at+2,true)
    if(n<2 || n>95 || vertices>820)continue
    let i=at+4
    for(let j=0;j<n;j++)i+=2+v.getUint16(i,true)*2
    let top=0,x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
    for(let j=0;j<vertices;j++,i+=6){
      const x=cell.x+v.getInt16(i,true)*.1,z=cell.z+v.getInt16(i+2,true)*.1
      x0=Math.min(x,x0);x1=Math.max(x1,x)
      z0=Math.min(z,z0);z1=Math.max(z1,z)
      top=Math.max(top,v.getInt16(i+4,true)*.05)
    }
    if(top>=78)out.push({id,x0,z0,x1,z1,top})
  }
  return out
}

// Compare occupied ground area AND upper-storey massing. Centroid or box
// intersection alone can falsely pair buildings sharing a block or podium.
function compare(group:ReturnType<typeof surveyGroup>,parts:Building[],measured:Building[]){
  const {minX,minZ,maxX,maxZ,envelope}=group
  const step=Math.max(.375,Math.max(maxX-minX,maxZ-minZ)/280)
  const width=Math.ceil((maxX-minX+18)/step),height=Math.ceil((maxZ-minZ+18)/step)
  function raster(polygons:Building[]){
    const pixels=new Float32Array(width*height)
    for(const p of polygons){
      const m=surveyGroup([p])
      const x0=Math.floor((m.minX-minX+9)/step),x1=Math.ceil((m.maxX-minX+9)/step)
      const z0=Math.floor((m.minZ-minZ+9)/step),z1=Math.ceil((m.maxZ-minZ+9)/step)
      for(let z=z0;z<z1;z++)for(let x=x0;x<x1;x++){
        const i=z*width+x
        if(p.height>pixels[i]&&contains(p,minX-9+(x+.5)*step,minZ-9+(z+.5)*step))pixels[i]=p.height
      }
    }
    return pixels
  }
  const a=raster(parts),b=raster(measured)
  const high=envelope.height*.76
  let union=0,both=0,roof=0,shared=0,error=0
  for(let i=0;i<a.length;i++){
    if(a[i]||b[i])union++
    if(a[i]&&b[i]){both++;error+=Math.abs(a[i]-b[i])}
    if(a[i]>high||b[i]>high)roof++
    if(a[i]>high&&b[i]>high)shared++
  }
  return {overlap:both/union,upper:shared/roof,drift:error/both}
}

for(const key of cells){
  const [tx,tz]=key.split('_').map(Number)
  const coarse=await loadTile(tx,tz,'distant')
  for(const b of coarse.buildings){
    if(b.height<90 || b.doittId || b.roofY || reserved.has(family(b)))continue
    const owner=b.ownerZ!*65536+b.ownerX!
    const known=candidates.get(family(b))
    candidates.set(family(b),known===undefined||known===owner?owner:Infinity)
  }
}
const tiles=new Set([...candidates.values()].filter(Number.isFinite))
const sourceIDs=new Set<number>()
for(const owner of tiles){
  const tx=(owner<<16)>>16,tz=(owner-tx)/65536
  const tile=await loadTile(tx,tz)
  const cell=await loadRoofs(Math.floor(tx/4),Math.floor(tz/4))
  if(!cell)continue
  const entries=highRoofs(cell)
  const groups=new Map<number,Building[]>()
  for(const b of tile.buildings){
    const id=family(b)
    if(candidates.get(id)!==owner)continue
    if(!groups.has(id))groups.set(id,[])
    groups.get(id)!.push(b)
  }
  for(const [id,parts] of groups){
    if(parts.some(b=>b.roofY||b.doittId||(b.year??0)>2015||b.base>1))continue
    const group=surveyGroup(parts)
    const {minX,minZ,maxX,maxZ,envelope,signature}=group
    const good=[]
    for(const row of entries){
      const diff=Math.abs(row.top-envelope.height)
      if(diff>Math.min(13,.085*envelope.height))continue
      if(Math.max(Math.abs(row.x0-minX),Math.abs(row.x1-maxX),
        Math.abs(row.z0-minZ),Math.abs(row.z1-maxZ))>5)continue
      if(sourceIDs.has(row.id))continue
      const measured=cell.read({...envelope,doittId:row.id})
      if(!measured || measured.length<=parts.length)continue
      const {overlap,upper,drift}=compare(group,parts,measured)
      if(overlap>=.92&&upper>=.81&&drift<=7.5)good.push({row,measured})
    }
    if(good.length===1 && await available(tx,tz,id,good[0].row.id)){
      const {row,measured}=good[0]
      sourceIDs.add(row.id)
      links.push([tx,tz,id,row.id,signature])
      console.log(tx,tz,id,row.id,parts.length,'->',measured.length)
      continue
    }
    if(good.length)continue
    const shafts=parts.filter(p=>p.height>envelope.height*.76)
    if(shafts.length!==1)continue
    const shaft=shafts[0],shaftGroup=surveyGroup(shafts)
    const ridge=[]
    for(const row of entries){
      if(sourceIDs.has(row.id)||Math.abs(row.top-shaft.height)>7)continue
      if(row.x0>shaftGroup.minX+2||row.x1<shaftGroup.maxX-2||
         row.z0>shaftGroup.minZ+2||row.z1<shaftGroup.maxZ-2)continue
      const raw=cell.read({...shaftGroup.envelope,doittId:row.id})
      if(!raw)continue
      const measured=shaftProfiles(shaft,raw)
      if(measured.length<2)continue
      const bounds=surveyGroup(measured)
      if(Math.max(Math.abs(bounds.minX-shaftGroup.minX),Math.abs(bounds.maxX-shaftGroup.maxX),
        Math.abs(bounds.minZ-shaftGroup.minZ),Math.abs(bounds.maxZ-shaftGroup.maxZ))>1.6)continue
      const {overlap,drift}=compare(shaftGroup,shafts,measured)
      if(overlap>=.94&&drift<=6)ridge.push({row,measured,overlap,drift})
    }
    if(ridge.length===1 && await available(tx,tz,id,ridge[0].row.id,true)){
      const {row,measured,overlap,drift}=ridge[0]
      sourceIDs.add(row.id)
      links.push([tx,tz,id,row.id,signature,shaft.id])
      console.log(tx,tz,id,row.id,'shaft',shaft.id,'->',measured.length,overlap,drift)
    }
  }
}
links.sort((a,b)=>a[1]-b[1]||a[0]-b[0]||a[2]-b[2])
console.log(links.length,'qualified profiles')
writeFileSync('src/city/survey-links.json','[\n'+links.map(row=>'  '+JSON.stringify(row)).join(',\n')+'\n]\n')
