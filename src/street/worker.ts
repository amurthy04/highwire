import { loadTerrain } from '../terrain'
import { makeCell } from './network'
import { streets, farBridges } from './surfaces'
import { planting } from './planting'
import { sites } from './sites'
import { encodeSites, encodeTrees, unpack, type BuildJob, type Built } from './transfer'

self.onmessage=async ({data}:MessageEvent<BuildJob>)=>{
  try {
    const tile=unpack(data)
    const {tx,tz,size,detail,urban,quality}=data
    if(data.elevation)await loadTerrain((tx+.5)*size,(tz+.5)*size)
    const cell=detail?makeCell(tile,urban):undefined
    const trees=cell?planting(cell):[]
    const output:Built={
      vertices:cell?streets(cell,quality):farBridges(tile,quality),
      trees:encodeTrees(trees),
      sites:encodeSites(cell?sites(cell,trees):[]),
    }
    self.postMessage(output,{transfer:[output.vertices.buffer,output.trees.buffer,output.sites.buffer]})
  } catch(error) {
    self.postMessage({failed:true,reason:String(error)})
  }
}
