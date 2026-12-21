/** Generate the optional --preset nyc acquisition list from the bundled
 * coarse footprint catalog. No map API is involved in this step.
 * Run ./node_modules/.bin/tsx tools/city/roof-selection.ts from the root. */
import {readFile,writeFile} from 'node:fs/promises'
import {loadTile} from '../../src/geo'
import {footprint} from '../../src/city/style'

globalThis.fetch=async url=>new Response(new Uint8Array(await readFile('public'+url)))
type Cell={tx:number;tz:number;sum:number;nyc:number;top:number}
const rows=new Map<string,Cell>()
for(let x=-3;x<=6;x++)for(let z=-7;z<=4;z++){
  const tile=await loadTile(x,z,'distant')
  for(const b of tile.buildings){
    const {cx,cz,area}=footprint(b)
    const tx=Math.floor(cx/256),tz=Math.floor(cz/256)
    const key=tx+'_'+tz
    let row=rows.get(key)
    if(!row){row={tx,tz,sum:0,nyc:0,top:0};rows.set(key,row)}
    row.sum+=area
    row.top=Math.max(row.top,b.height)
    if(b.doittId)row.nyc++
  }
}
const groups:Record<string,number[][]>={}
function select({tx,tz,sum,nyc,top}:Cell){
  const add=(zone:string,zoom:number)=>(groups[zone]??=[]).push([tx,tz,zoom])
  if(tx>=-4&&tx<5&&tz>=-6&&tz<2)return add('midtown',19)
  const districts:[string,number,number][]=[['village',-4,7],['financial',-9,15],
    ['columbia',8,-26],['brooklyn-heights',-1,15],['harlem-center',12,-34]]
  for(const [name,a,b] of districts)
    if(tx>=a-2&&tx<a+2&&tz>=b-2&&tz<b+2)return add(name,19)

  // Avoid acquiring mostly empty, rural, river or out-of-city cells. An
  // actual municipal ID must occur in every additional selected square.
  if(!nyc||Math.round(sum)<2500)return
  const x=(tx+.5)*256,z=(tz+.5)*256
  const along=x*.484-z*.875,cross=x*.875+z*.484
  if(along>=-5550&&along<=2800&&cross>=-1740&&cross<=1370)return add('manhattan',19)
  if(along>2800&&along<=8100&&cross>=-1840&&cross<=1080)return add('uptown',18)
  if(along>8100&&along<=11900&&cross>=-1640&&cross<=1360)return add('harlem',18)
  if(cross>=1360&&x>=-2500&&x<=4900&&z>=2400&&z<=8300&&Math.round(top)>26)return add('brooklyn',18)
  if(cross>=1350&&x>=1650&&x<=5700&&z>=-2850&&z<=2350&&Math.round(top)>26)return add('queens',18)
  if(x>=1750&&x<=6650&&z>=-13700&&z<=-8500&&Math.round(top)>=38)return add('bronx',18)
}
for(const row of rows.values())select(row)
const order=['midtown','columbia','village','financial','brooklyn-heights','harlem-center',
  'manhattan','uptown','harlem','brooklyn','queens','bronx']
const list=order.map(name=>{
  const pages=groups[name]
  pages.sort((a,b)=>a[1]-b[1]||a[0]-b[0])
  console.log(name,pages.length,'pages at zoom',pages[0][2])
  return '  '+JSON.stringify(name)+': '+JSON.stringify(pages)
})
await writeFile('tools/city/roof-pages.json','{\n'+list.join(',\n')+'\n}\n')
