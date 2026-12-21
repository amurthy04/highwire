import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3} from 'three'
import {BRIDGES,removeBridgeFootprints} from '../../src/bridges'
import {loadTile} from '../../src/geo'
import {raycast} from '../../src/motion/geometry'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {skyline} from '../../src/world/landmarks/bridgeStructure'
import {contains,SpatialIndex} from '../../src/world/spatial'
import {makeCell} from '../../src/street/network'
import {StreetObstacles} from '../../src/street/obstacles'
import {StreetGraph} from '../../src/street/paths'
import {planting} from '../../src/street/planting'
import {LAMP,SIGNAL,sites} from '../../src/street/sites'
import {FixtureTargets} from '../../src/street/targets'
import {decodeSites,encodeSites,pack,unpack} from '../../src/street/transfer'

test('Street furniture and landing points clear the bridge columns while lights remain under the deck',async()=>{
  const fetch=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  try{
    for(const [name,tx,tz] of [
      ['Manhattan Bridge',-1,9],['Manhattan Bridge',-2,7],['Williamsburg Bridge',1,7],
      ['Bayonne Bridge',-26,21],['George Washington Bridge',4,-23],['Verrazzano-Narrows Bridge',-12,31],
    ] as const){
      const b=BRIDGES.find(b=>b.name===name)!
      await loadTerrain(b.x,b.z)
      await loadTerrain(tx*512,tz*512)
      const {site}=skyline(b)
      const piers=site.forms.filter(f=>f.base<0&&!f.roofY)
      const solids=new SpatialIndex()
      solids.register(site,piers)
      const tile=elevateTile(removeBridgeFootprints(await loadTile(tx,tz)))
      const cell=makeCell(tile),job=pack(tile,cell,'high')
      const worker=makeCell(unpack(job),job.urban)
      const props=decodeSites(encodeSites(sites(worker,planting(worker))))
      assert.deepEqual(props,decodeSites(encodeSites(sites(cell,planting(cell)))))
      const obstacles=new StreetObstacles(new StreetGraph()),targets=new FixtureTargets()
      obstacles.add(tile,[],props)
      targets.add(tile,props)
      for(const s of props){
        assert.ok(!piers.some(p=>s.y<p.height&&contains(p,s.x,s.z)),name)
        if(s.kind===LAMP||s.kind===SIGNAL)targets.show(s)
      }
      for(const {pos,id} of targets.perches(cell.x,cell.z,512)){
        const post=obstacles.query(pos.x,pos.z,4,[],null).find(o=>o.id===id)!
        assert.ok(post)
        assert.equal(raycast(solids,new Vector3(post.x,pos.y,post.z),pos,.16),null,name)
      }
      if(tx===-1&&tz===9){
        // The DUMBO signal stood outside a pier, but its head was inside.
        assert.equal(targets.perches(-237.56,4958.55,.1).length,0)
        assert.equal(obstacles.query(-241.29,4958.39,.1,[],null).length,0)
        const lamp=targets.perches(-252.04,4951.28,.1)[0]
        assert.ok(lamp&&site.forms.some(p=>p.base>lamp.pos.y&&contains(p,lamp.pos.x,lamp.pos.z)))
      }
      site.dispose()
    }
  }finally{globalThis.fetch=fetch}
})
