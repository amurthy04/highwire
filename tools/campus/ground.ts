import {readFile} from 'node:fs/promises'
import {loadTerrain,terrain} from '../../src/terrain'
import survey from '../../src/world/landmarks/campus/survey.json'
globalThis.fetch=async path=>new Response(new Uint8Array(await readFile('public'+path)))
for(const [name,b] of Object.entries(survey)){
  await loadTerrain(b.x,b.z)
  const angle=b.angle*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),g=terrain(b.x,b.z)
  const sample=(u:number,v:number)=>terrain(b.x+u*c-v*s,b.z+u*s+v*c)-g
  const range=b.walls.map(([x,z])=>sample(x,z))
  console.log(name,[g,Math.min(...range),Math.max(...range),sample(0,-10),sample(0,10),sample(39,0),sample(-39,0)].map(v=>v.toFixed(2)).join(' '))
}
