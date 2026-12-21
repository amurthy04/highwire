import {removeBridgeFootprints} from '../bridges'
import {loadTile} from '../geo/loader'
import {DETAIL_SIZE} from '../geo/types'
import {elevateTile,loadTerrain} from '../terrain'
import {Batch,emitBuilding,resolveSeams} from './geometry'
import {pack} from './kernel'
import {infillLots,type LotsJob,type LotsResult} from './lots'

self.onmessage=async({data}:MessageEvent<LotsJob>)=>{
  const {id,x,z,quality,represented}=data
  const result:LotsResult={id,count:0}
  const transfer:Transferable[]=[]
  try {
    const [tile]=await Promise.all([loadTile(x,z),loadTerrain(x*DETAIL_SIZE,z*DETAIL_SIZE)])
    const raw=removeBridgeFootprints(tile)
    const subset=infillLots(raw.buildings,represented,quality)
    if(subset.length) {
      const {buildings}=elevateTile({...raw,buildings:subset})
      const seams=resolveSeams(buildings,false),batch=new Batch()
      for(const b of buildings)emitBuilding(batch,b,false,seams.get(b))
      if(batch.size){
        const g=result.batch=pack(batch,x,z)
        result.count=subset.length
        transfer.push(g.position.buffer,g.normal.buffer,g.uv.buffer,g.tint.buffer,g.panel.buffer,g.span.buffer,g.triangles.buffer)
      }
    }
  } catch(e) {result.error=String(e)}
  self.postMessage(result,{transfer})
}
