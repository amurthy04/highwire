import {lowLibrary,lowSurvey} from './campus/columbia'
import {washingtonSite,washingtonBuildings} from './campus/washington'
import type {GeoTile} from '../../geo'
import { mcgraw, sage, uris } from './campus/cornell'
import {blair, firestone, holder, cleveland} from './campus/college'
import {chapel} from './campus/chapel'
import {nassau} from './campus/nassau'
import survey from './campus/survey.json'

const catalogue = { nassau, chapel, blair, firestone, holder, cleveland, mcgraw, uris, sage }
const listed = Object.keys(catalogue) as (keyof typeof catalogue)[]
const replaced = new Set([...listed.flatMap(name=>survey[name].ids),...lowSurvey.ids])

/** Landmark models include the same survey profiles in Site.forms. The raw
 * tile stays intact for street decoration, minimap and terrain queries. */
export function campusBuildings(tile:GeoTile):GeoTile {
  tile=washingtonBuildings(tile)
  const x=tile.tx*tile.size,z=tile.tz*tile.size
  const nj=x< -56400&&x+tile.size> -57600&&z<45600&&z+tile.size>44100
  const ny=x< -210500&&x+tile.size> -211250&&z< -188300&&z+tile.size> -189000
  const plaza=x<2048&&x+tile.size>1960&&z< -6570&&z+tile.size> -6700
  if(!(nj||ny||plaza))return tile
  return {...tile,buildings:tile.buildings.filter(b=>!replaced.has(b.id))}
}

export const campusSites=[...listed.map(name=>{
  const {x,z}=survey[name]
  return {name,x,z,distance:4700,build:catalogue[name]}
}),washingtonSite,{name:'lowLibrary',x:lowSurvey.x,z:lowSurvey.z,distance:4700,build:lowLibrary}]
