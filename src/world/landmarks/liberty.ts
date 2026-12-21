import type { Building,GeoTile } from '../../geo/types'
import { harborSite } from './harbor/plan'
import type { Harbor } from './harbor/plan'
import { silhouette } from './harbor/skyline'
import { streamHarbor } from './harbor/stream'
import type { LandmarkModel } from './manhattan'

// Only remove structures replaced at both travel and street scale. Preserve
// the hospital complex, ancillary buildings, trees, coastlines and mapped paths.
const replaced=new Set([
  65930824,1777517120,6158029,6158031,6158033,6158003,6158007,6158021,6158023,6158011,
  6158027,6158015,6158005,6158009,6158013,6158017,6158019,6158025,
  459302286,459302288,459302290,459302292,459302294,
])
const hospital=new Set([2122386442,2122386443,2122386445,2122386441,2122386440,2122386439,2122386438,2122386449])

export function harborTiles(tile:GeoTile):GeoTile {
  const x=tile.size*tile.tx,z=tile.size*tile.tz
  if(x> -4350||x+tile.size< -5300||z>6800||z+tile.size<5200)return tile
  const buildings:Building[]=[]
  for(const b of tile.buildings){
    const id=b.parentId??b.id
    if(replaced.has(id)||id===2122383363||id===2122383364||id===2122386447||b.doittId===221574)continue
    if(hospital.has(id)){
      // The south island is a series of brick pavilions, unified by limestone sills.
      buildings.push(Object.assign({...b},{style:8,bayWidth:2.79,floorHeight:3.86,tint:0xf7e5d6}))
    }else buildings.push(b)
  }
  return {...tile,buildings}
}

function model(name:Harbor):LandmarkModel {
  const site=harborSite(name)
  const base=silhouette(name,site)
  site.root.add(base)
  return {site,...streamHarbor(site,name,base)}
}

export const liberty=()=>model('liberty')
export const ellis=()=>model('ellis')
