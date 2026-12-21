import type { GeoTile, Road, GeoArea } from '../../../src/geo/types'
import { rng } from '../../../src/street/math'

export function gridTile(tx:number,tz:number) {
  const x=tx*512,z=tz*512
  const seed = rng(937+tx*46+tz*713)
  const tile: GeoTile = {tx,tz,size:512,lod:'detail',buildings:[], roads:[],trees:[],areas:[]}
  const transects = [0,64,160,256,352,448,512]
  let id=tx*1000+tz*100
  for(let n=1; n<transects.length-1; n++) {
    const d=transects[n]
    for (const vertical of [true,false]) {
      const major=vertical || n===3
      const oneWay=vertical && n!==3
      const road: Road = {
        id:id++,points:[],kind:major?'primary':'residential',width:major?13.2:6.8,lanes:major?4:2,
        oneWay, bridge:false,tunnel:false
      }
      for (const s of transects) {
        road.points.push(x+(vertical?d:s),z+(vertical?s:d))
      }
      if (oneWay && n%2) for(let j=1;j<transects.length;j++) {
        road.points[j*2+1]=z+512-transects[j]
        road.points[1]=z+512
      }
      tile.roads.push(road)
    }
  }
  for(let i=1;i<transects.length-2;i++) for(let j=1;j<transects.length-2;j++) {
    const ax=x+transects[i]+13,az=z+transects[j]+13
    if(i===3 && j===2) {
      const lawn:GeoArea = {kind:'park',points:[ax,az,ax+70,az,ax+70,az+70,ax,az+70]}
      tile.areas.push(lawn)
      tile.roads.push({id:id++,points:[ax,az+4,ax+48,az+50,ax+70,az+64],kind:'trail',width:3,lanes:1,oneWay:false,bridge:false,tunnel:false})
      continue
    }
    for(let k=0;k<2;k++) for(let m=0;m<2;m++) {
      const fx=ax+k*35,fz=az+m*35
      tile.buildings.push({id:id++,kind:'apartments',height:9+seed()*41,base:0,
        points:[fx,fz,fx+33,fz,fx+33,fz+33,fx,fz+33]})
    }
  }
  return tile
}
