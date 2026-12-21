import { readFile } from 'node:fs/promises'
import { loadTerrain, elevateTile, terrain } from '../../src/terrain'
import { loadRoofs, applySurveys } from '../../src/world/roofs'
import { loadTile } from '../../src/geo'
import { SpatialIndex } from '../../src/world/spatial'
import type { MotionBuilding } from '../../src/motion'
import { Site } from '../../src/world/landmarks/batch'
import { CAP } from '../../src/world/landmarks/perch'
import { empire, chrysler, surveyedTowers } from '../../src/world/landmarks/manhattan'

/** Exercise the same 2.56 km area through the packaged map loaders. */
export async function midtown(landmarks=false) {
  const buildings:MotionBuilding[]=[]
  const world=Object.assign(new SpatialIndex(),{buildings})
  const previous=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  try {
    for(const x of [-512,0])for(const z of [-512,0])await loadTerrain(x,z)
    for(let tx=-2;tx<=2;tx++)for(let tz=-2;tz<=2;tz++){
      const tile=await loadTile(tx,tz)
      const cell=await loadRoofs(Math.floor(tx/4),Math.floor(tz/4))
      const measured=applySurveys(elevateTile(tile),cell)
      const geo=landmarks ? surveyedTowers(measured) : measured
      world.add(geo)
      buildings.push(...geo.buildings)
    }
  } finally {
    globalThis.fetch=previous
  }
  if(landmarks) {
    // Same collision prism as the rendered starting cornice, without a DOM
    // texture loader. Test against the actual Empire and Chrysler spires too.
    const site=new Site(536.15625,terrain(537.035,-369.171)+158,-366.71875,
      Math.atan2(6.6875,12.0625),-203001)
    site.prism(-6.955,6.955,-0.648,0.47,-0.24,CAP)
    world.register(site,site.forms)
    for(const model of [empire(),chrysler()]) {
      world.register(model,model.site.forms)
      model.site.dispose()
    }
  }
  return world
}
