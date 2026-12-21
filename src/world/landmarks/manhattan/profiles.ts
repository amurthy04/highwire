import type {Building,GeoTile} from '../../../geo'
import {terrain} from '../../../terrain'
import {Site} from '../batch'

export type Plan=[number,number][]
export type Tier={p:Plan,lo:number,hi:number,bay:number,floor:number,style:number,tint:number}
type Tower={id:number,x:number,z:number,angle:number,parts:Tier[],start:number,baseId:number}

function block(x:number,z:number,corner=0):Plan {
  return corner ? [[-x+corner,-z],[x-corner,-z],[x,-z+corner],[x,z-corner],[x-corner,z],
    [-x+corner,z],[-x,z-corner],[-x,-z+corner]] : [[-x,-z],[x,-z],[x,z],[-x,z]]
}
// One measured quadrant, mirrored about the two principal axes.
function quarters(path:Plan):Plan {
  const right=path.map(([x,z]):[number,number]=>[x,-z]).concat([...path].reverse())
  return right.concat(right.map(([x,z])=>[-x,-z]))
}
function stages(data:[number,Plan,number,number,number][],tone:number):Tier[]{
  return data.map(([hi,p,bay,floor,style],i)=>({p,lo:i?data[i-1][0]:-3,hi,bay,floor,style,tint:tone}))
}

const uptown=Math.atan2(.484,.875)
// NYC OTI 2014 CityGML, DoITT 778052. Preserve the recess of the
// central three bays on both street fronts and the projecting wings.
// Repeated faces within a few cm of the same plane are regularized.
export const EMPIRE:Tower={
  id:69267708,x:3.6,z:-3.8,angle:uptown,baseId:-15000,start:-12000,
  parts:stages([
    [25.2,block(64.16,29.1,.45),2.72,4.85,0],
    [80.8,quarters([[14,20.45],[14,24.95],[35.7,24.95],[35.7,20.45],[46.94,20.45]]),2.73,3.73,0],
    [95.5,quarters([[14,20.45],[14,24.95],[35.7,24.95]]),2.73,3.73,0],
    [115,quarters([[8.6,14.1],[8.6,20.45],[28.2,20.45],[28.2,14.5],[34.92,14.5]]),2.79,3.86,0],
    [266.4,quarters([[8.6,14.1],[8.6,20.45],[28.2,20.45]]),2.79,3.67,0],
    [299.2,quarters([[10.38,14.1],[10.38,18.45],[26.24,18.45]]),2.64,3.65,0],
    [315.4,block(21.93,14.04,1.8),2.68,4,0],
    [322.7,block(20.83,12.88,1.5),2.7,3.65,0],
    [327.7,quarters([[12.36,10.18],[12.36,8.79],[14.85,8.79],[16.49,7.32]]),2.23,4.8,2],
    [331.2,[[-10.4,-8.7],[14.85,-8.7],[16.49,-7.32],[16.49,7.32],[14.85,8.7],[-10.4,8.7]],2.18,3.5,2],
    [333.4,block(10.4,8.68),2.34,2.2,2],
    [336.2,block(9.17,7.55),2.35,2.8,2]
  ],0xfbf2e4)
}

// DoITT 464793. Correct the survey's vertical datum at the documented
// 1,046-foot tip, keeping the sampled relative heights between terraces.
export const CHRYSLER_SHIFT=327.2-1046*.3048
export const CHRYSLER:Tower={
  id:85001540,x:874,z:-357,angle:uptown,baseId:-16000,start:-13000,
  parts:stages([
    [27.5,[[-30.95,-30.5],[30.87,-30.5],[30.87,-22.2],[24.2,2.4],[19.6,30.2],[-30.95,30.2]],2.47,5.15,2],
    [66.9,[[-30.95,-30.5],[30.87,-30.5],[30.87,-22.2],[28.3,-12.5],[16.9,-12.5],[16.9,12.3],[22,12.3],
      [19.6,30.2],[-30.95,30.2],[-30.95,12.3],[-13.92,12.3],[-13.92,-12.6],[-30.95,-12.6]],2.47,3.38,2],
    [90,[[-25.1,-24.7],[25,-24.7],[25,-12.5],[16.9,-12.5],[16.9,12.3],[22,12.3],[20.4,24.1],
      [-25.1,24.1],[-25.1,12.3],[-13.92,12.3],[-13.92,-12.6],[-25.1,-12.6]],2.5,3.37,2],
    [100.7,[[-22.7,-22.04],[22,-22.04],[22,-12.5],[14.8,-12.5],[14.8,12.3],[22,12.3],[20.8,21.4],
      [-22.7,21.4],[-22.7,12.3],[-13.92,12.3],[-13.92,-12.6],[-22.7,-12.6]],2.53,3.57,2],
    [113.2,block(13.54,18.97),2.45,3.19,2],
    [204.2,block(13.54,16.31),2.274,3.26,2],
    [213.9,quarters([[8.96,16.31],[8.96,11.96],[11.28,9.52],[13.54,9.52]]),2.42,3.23,2],
    [235.5,quarters([[6.06,13.72],[6.06,12.3],[8.18,10.24],[10.24,10.24],[10.24,8.18],[12.3,6.06],[13.72,6.06]]),2.42,3.6,2]
  ],0xfffbf3).map((p,i)=>({...p,hi:p.hi-CHRYSLER_SHIFT,lo:i?p.lo-CHRYSLER_SHIFT:p.lo}))
}

// The major axis of the mapped 1 WTC podium is 27.3° in world space.
// The triangular glass envelope starts at the 185-foot plinth.
export const TRADE:Tower={
  id:1427131552,x:-2320,z:3933,angle:Math.atan2(20.9,61.9)+Math.atan2(.15,.99),
  baseId:-17000,start:2139098824,parts:stages([[185*.3048,block(30.48,30.48),.871,4.14,16]],0xa2b6bd)
}
export const towers=[EMPIRE,CHRYSLER,TRADE]
export function locate(t:Tower){
  return new Site(t.x,terrain(t.x,t.z),t.z,t.angle,t.baseId)
}

export function surveyedTowers(tile:GeoTile):GeoTile {
  if(tile.tx*tile.size>2200 || tile.tz*tile.size>6220 || (tile.tx+1)*tile.size< -4400 || (tile.tz+1)*tile.size< -3800)return tile
  const buildings:Building[]=[]
  for(const b of tile.buildings) {
    const id=b.parentId??b.id
    if(id===EMPIRE.id||id===CHRYSLER.id||id===TRADE.id)continue
    if(id===522999848)buildings.push(Object.assign({...b},{style:4,bayWidth:4.69,floorHeight:4.71,tint:0xfffbef}))
    else if(id===531751296)buildings.push(Object.assign({...b},{style:16,bayWidth:1.76,floorHeight:4.1,tint:0xc7d7db}))
    else buildings.push(b)
  }
  for(const tower of towers) {
    if(Math.floor(tower.x/tile.size)!==tile.tx||Math.floor(tower.z/tile.size)!==tile.tz)continue
    const site=locate(tower)
    const ownerX=Math.floor(tower.x/512),ownerZ=Math.floor(tower.z/512)
    for(const [i,tier] of tower.parts.entries()){
      const form=site.poly(tier.p.flat(),tier.lo,tier.hi)
      // Keep the previous tower IDs, including Chrysler's uppermost shaft.
      const id=tower.start-(tower===CHRYSLER?tower.parts.length-i-1:i)
      buildings.push(Object.assign({...form,kind:'office' as const,id,ground:site.y,ownerX,ownerZ},
        {customTrim:true,style:tier.style,bayWidth:tier.bay,floorHeight:tier.floor,tint:tier.tint}))
    }
  }
  return {...tile,buildings}
}
