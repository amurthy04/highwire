/** Standalone, offline A/B view of unretouched game PNGs. */
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
const targets=[
  {id:'duel',name:'Duel',title:'Closing the gap',a:'moon-strike',b:'harbor-strike',summary:'A web snare followed by a strike. Watch the space between the characters as the new combat camera turns. Both shots use the normal player camera. The fight moved to the waterfront.'},
  {id:'perch',name:'Rooftop',title:'On the ledge in Midtown',a:'studio-perch',b:'finish-perch',summary:'Compare the line from the shoulder to the fingertips, the knee, and the contact between the boots and the parapet. The revised frame uses the combined suit and lighting work.'},
  {id:'swing',name:'Web catch',title:'Both hands on the line',a:'reach-catch',b:'finish-catch',summary:'A controlled replay after 139 simulation steps. Look for the raised hand meeting the line. The direction of the arm follows the attachment point.'},
  {id:'princeton',name:'Princeton',title:'Nassau Hall',a:'travel-8',b:'bell-8',summary:'Two arrivals from the map at street level. The new footpath lines up with the front entrance. This comparison changes both the camera position and the graphics preset.'},
  {id:'cornell',name:'Cornell',title:'McGraw Tower',a:'travel-9',b:'spire-9',summary:'A second campus approach. The tower is the focus of the new view across Ho Plaza. These arrivals also use different graphics presets.'},
  {id:'harbor',name:'Liberty',title:'Liberty Island',a:'bell-12',b:'spire-12',summary:'On the left, the lightweight statue was still visible when the loading screen dropped. Fast travel now waits for the close sculpture and stonework before revealing the island.'},
  {id:'mask',name:'Armor',title:'After the shield breaks',a:'review-doomarmor',b:'moon-doomarmor',summary:'An inspection camera during a web snare, with the simulation held at the same point. Look at the visor, the edges of the armor and the web against the shoulders.'},
  {id:'street',name:'Street',title:'Looking down Seventh Avenue',a:'review-street',b:'contact-street',summary:'Two stages of the street lighting and traffic work. The nearest car, reflected light and the material of the suit all change. Traffic and pedestrians move independently.'},
  {id:'storm',name:'Rain',title:'Times Square after dark',a:'studio-rain',b:'mirror-rain',summary:'Both captures show the same storm conditions. Look at the reflection from the billboards along the wet road.'},
  {id:'lens',name:'Lens',title:'A still from the game camera',a:'print-instant',b:'print-lens',summary:'The same photo exported twice in the game. Check the far towers and the ridge of the suit. Use the center control to alternate between the two files.',labels:['Instant','16 samples']},
]
const path=s=>['work/captures/','work/reference/'].map(r=>r+s+'.png').find(f=>existsSync(f))
const png=s=>{const file=readFileSync(path(s));return {url:'data:image/png;base64,'+file.toString('base64'),size:[file.readUInt32BE(16),file.readUInt32BE(20)]}}
const selected=targets.filter(t=>[t.a,t.b].every(k=>path(k)))
const data=selected.map(t=>{
 const a=png(t.a),b=png(t.b)
 if([a,b].some(p=>Math.abs(p.size[0]/p.size[1]-16/9)>.002))throw new Error('Unexpected format, '+t.id)
 return {...t,aw:a.size,bw:b.size,a:a.url,b:b.url}
})
if(!data.length)throw new Error('No completed captures. Run the inspection scenes first.')
const template=readFileSync('tools/compare.html','utf8')
mkdirSync('artifacts',{recursive:true})
writeFileSync('artifacts/render-review.html',template.replace('/*IN_GAME_CAPTURES*/[]',()=>JSON.stringify(data)))
console.log('Scenes',selected.map(d=>d.name).join(', '))
