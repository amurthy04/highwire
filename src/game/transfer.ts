import {fresh,type Settings,type RecordBook} from './records'
import {CHAPTERS,TRIALS} from './story'
import {PICKS,type Spot} from './places'

// Transfer only campaign state. Keep controls, graphics and sound on the
// destination machine, even when loading a save from a much faster Mac.
export function exportPatrol(book:RecordBook){
  const {settings,...progress}=book
  return JSON.stringify({format:'Highwire-1',progress},null,2)
}
export function readPatrol(source:string,settings:Settings):RecordBook {
  const invalid=():never=>{throw new Error('This file is not a valid Highwire save.')}
  if(source.length>256*1024)invalid()
  const parsed=JSON.parse(source)
  if(parsed?.format!=='Highwire-1'||parsed.progress?.version!==1)invalid()
  const data=parsed.progress,record=fresh()
  const keys=['xp','chapter','chapterStep','distance','time','lifetime','swingCount','highestSpeed',
    'tricks','perfect','combo','defeats','greetings'] as const
  for(const k of keys) {
    if(!Number.isFinite(data[k])||data[k]<0||data[k]>1e12)invalid()
    record[k]=data[k]
  }
  const {chapter,chapterStep}=record
  if(!Number.isInteger(chapter)||chapter>CHAPTERS.length||!Number.isInteger(chapterStep)||
    chapterStep>(CHAPTERS[chapter]?.trail?.length??0))invalid()
  if(!Array.isArray(data.points)||!data.points.every((n:unknown)=>typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<PICKS.length))invalid()
  if(!Array.isArray(data.cleared)||!data.cleared.every((k:unknown)=>typeof k==='string'&&k.length<=128))invalid()
  record.points=[...new Set<number>(data.points)]
  record.cleared=[...new Set<string>(data.cleared)]
  if(!data.times||typeof data.times!=='object'||Array.isArray(data.times))invalid()
  for(const {title} of TRIALS)if(title in data.times){
    const t=data.times[title]
    if(!Number.isFinite(t)||t<0||t>1e12)invalid()
    record.times[title]=t
  }
  function waypoint(s:Spot|null) {
    if(s===null)return null
    if(!s||![s.name,s.area].every(v=>typeof v==='string'&&v.length<512&&!/[<>]/.test(v))||
      ![s.x,s.z].every(n=>Number.isFinite(n)&&Math.abs(n)<524288))return invalid()
    const spot:Spot={name:s.name,area:s.area,x:s.x,z:s.z,street:s.street===true}
    if(s.dx!=null&&s.dz!=null&&[s.dx,s.dz].every(n=>Number.isFinite(n)&&Math.abs(n)<=2)){
      spot.dx=s.dx;spot.dz=s.dz
    }
    return spot
  }
  record.location=waypoint(data.location)
  record.tracked=waypoint(data.tracked)
  record.settings=settings
  return record
}
