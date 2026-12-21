import { readFile } from 'node:fs/promises'
import { loadTile, project } from '../../../src/geo'
import { loadTerrain } from '../../../src/terrain'
import { pack, unpack } from '../../../src/street/transfer'
import { makeCell } from '../../../src/street/network'
import { planting } from '../../../src/street/planting'
import { sites } from '../../../src/street/sites'
import { streets } from '../../../src/street/surfaces'
import { StreetGraph } from '../../../src/street/paths'

globalThis.fetch=async path=>new Response(await readFile('public'+path))
const points=[[-73.9857,40.7484],[-74.655,40.345],[-73.990,40.7059],[-73.967,40.777],[-74.000,42.25]]
for(const [lon,lat] of points) {
  const {x,z}=project(lon,lat)
  const tx=Math.floor(x/512),tz=Math.floor(z/512)
  const data=[]
  const total:Record<string,number>={}
  const max:Record<string,number>={}
  let start=performance.now()
  const phase=(label:string,measure?:number)=>{
    const value=measure??performance.now()-start
    total[label]=(total[label]??0)+value
    max[label]=Math.max(max[label]??0,value)
    start=performance.now()
  }
  for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++) {
    await loadTerrain((tx+dx+.5)*512,(tz+dz+.5)*512)
    data.push(await loadTile(tx+dx,tz+dz))
  }
  for(let pass=0;pass<3;pass++) {
    const graph=new StreetGraph()
    for(const tile of data) {
      start=performance.now()
      const cell=makeCell(tile)
      phase('cells')
      graph.add(cell)
      phase('graph')
      const msg=pack(tile,cell,'medium')
      phase('pack')
      unpack(msg)
      phase('unpack')
      const trees=planting(cell)
      phase('plant')
      const props=sites(cell,trees)
      phase('sitings')
      const g=streets(cell,'medium')
      phase('surfaces')
      phase('triangles',g.length/42)
      phase('trees',trees.length)
      phase('objects',props.length)
      phase('bldgs',tile.buildings.length)
    }
  }
  const round=(m:Record<string,number>,n=1)=>Object.fromEntries(Object.entries(m).map(([k,v])=>[k,+(v/n).toFixed(2)]))
  console.log(tx,tz,JSON.stringify(round(total,3*data.length)),'max',JSON.stringify(round(max)))
}
