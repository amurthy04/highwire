/**
 * Rasterise the game survey for a sky-visibility and bounce-light bake.
 * Only anonymous height, material class and facade bearing are retained.
 * No scene resources, downloaded textures, user data or credentials.
 */
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {loadTile,type Building} from '../../src/geo'
import {loadTerrain,elevateTile,terrain} from '../../src/terrain'
import {loadRoofs,applySurveys} from '../../src/world/roofs'
import {surveyedTowers} from '../../src/world/landmarks/manhattan'
import {prepareCityLandmarks} from '../../src/city/theatre'
import {edges} from '../../src/city/geometry'
import {plan} from '../../src/city/style'
import {SUN} from '../../src/environment'

globalThis.fetch=async (url:RequestInfo|URL)=>{
  const path=String(url)
  if(!path.startsWith('/') || path.includes('..'))throw new Error('Only local game resources are permitted')
  try {return new Response(await readFile('public'+path))}
  catch {return new Response(null,{status:404})}
}

const regions:Record<string,number[]>=JSON.parse(await readFile('tools/irradiance/regions.json','utf8'))
const key=process.argv[3]??'midtown'
const region=key==='midtown'?[0,-576,0]:regions[key]
if(!Array.isArray(region))throw Error('Unknown survey')
const extent=3072,startX=region[0]-1536,startZ=region[1]-1536,guard=512
const output=process.argv[2]??'work/irradiance/job'
await mkdir(output,{recursive:true})
const bytes=Buffer.alloc(64+4*extent*extent)
bytes.write('HWGIMAP1',0,'ascii')
bytes.writeUInt32LE(extent,8);bytes.writeUInt32LE(extent,12)
bytes.writeFloatLE(startX,16);bytes.writeFloatLE(startZ,20);bytes.writeFloatLE(1,24)
bytes.writeUInt32LE(guard,28)
bytes.writeFloatLE(SUN.x,32);bytes.writeFloatLE(SUN.y,36);bytes.writeFloatLE(SUN.z,40)
const cells=new Uint32Array(bytes.buffer,bytes.byteOffset+64,extent*extent)
const baseX=Math.floor(startX/512)-1,baseZ=Math.floor(startZ/512)-1
const endX=Math.floor((startX+extent)/512)+1,endZ=Math.floor((startZ+extent)/512)+1
for(const x of [startX-512,startX+extent+512])
  for(const z of [startZ-512,startZ+extent+512])await loadTerrain(x,z)
const encode=(value:number)=>Math.min(65535,Math.max(0,Math.round((value+64)*20)))
for(let j=0;j<extent;j++)for(let i=0;i<extent;i++)
  cells[j*extent+i]=encode(terrain(startX+i+.5,startZ+j+.5))|(32<<16)

let buildings=0
const outside:number[]=[],crossings:number[][]=[]
function raster(b:Building,style:number) {
  const p=b.points,ys=b.roofY
  outside.length=0
  let lo=extent,hi=-1,minX=extent,maxX=-1
  edges(b,(i,j)=>{
    const x=p[i*2]-startX,z=p[i*2+1]-startZ
    const dx=p[j*2]-p[i*2],dz=p[j*2+1]-p[i*2+1]
    const length=Math.hypot(dx,dz)
    if(length<.03)return
    const y=ys?.[i]??b.height, dy=(ys?.[j]??b.height)-y
    const normal=Math.round(Math.atan2(dx,-dz)*128/Math.PI)&255
    outside.push(x,z,dx,dz,length,y,dy,normal)
    lo=Math.min(lo,z);hi=Math.max(hi,z)
    minX=Math.min(minX,x);maxX=Math.max(maxX,x)
  })
  if(outside.length<24 || minX>=extent || maxX<0 || hi<0 || lo>=extent)return
  buildings++
  for(let row=Math.max(0,Math.ceil(lo-.5));row<Math.min(extent,Math.ceil(hi-.5));row++){
    const y=row+.5
    crossings.length=0
    for(let k=0;k<outside.length;k+=8) {
      const z=outside[k+1],dz=outside[k+3]
      if((z>y)===(z+dz>y))continue
      const f=(y-z)/dz
      crossings.push([outside[k]+outside[k+2]*f,outside[k+5]+outside[k+6]*f])
    }
    crossings.sort((a,b)=>a[0]-b[0])
    for(let j=0;j+1<crossings.length;j+=2) {
      const [ax,ay]=crossings[j],[bx,by]=crossings[j+1]
      const first=Math.max(0,Math.ceil(ax-.5)),last=Math.min(extent,Math.ceil(bx-.5))
      for(let i=first;i<last;i++){
        const x=i+.5,offset=row*extent+i
        const h=encode(ay+(by-ay)*(x-ax)/(bx-ax))
        if((cells[offset]&65535)>=h)continue
        // The closest real edge gives a stable wall normal for the sun
        // cosine. This avoids a staircase of axis-aligned grid normals.
        let facing=0,best=Infinity
        for(let k=0;k<outside.length;k+=8){
          const vx=x-outside[k],vz=y-outside[k+1]
          const u=outside[k+2],v=outside[k+3],length=outside[k+4]
          const a=Math.min(1,Math.max(0,(vx*u+vz*v)/(length*length)))
          const d=(vx-u*a)**2+(vz-v*a)**2
          if(d<best){best=d;facing=outside[k+7]}
        }
        cells[offset]=h|(Math.min(31,style)<<16)|(facing<<24)
      }
    }
  }
}

for(let tx=baseX;tx<=endX;tx++)for(let tz=baseZ;tz<=endZ;tz++) {
  const raw=elevateTile(await loadTile(tx,tz))
  const data=await loadRoofs(Math.floor(tx/4),Math.floor(tz/4))
  const tile=prepareCityLandmarks(surveyedTowers(applySurveys(raw,data)))
  const leaders=new Map<number,Building>()
  for(const b of tile.buildings) {
    const k=b.parentId??b.id,prev=leaders.get(k)
    if(!prev||prev.height<b.height)leaders.set(k,b)
  }
  const styles=new Map<number,number>()
  for(const [id,b] of leaders)styles.set(id,plan(b).style)
  for(const b of tile.buildings)raster(b,styles.get(b.parentId??b.id)??0)
}
bytes.writeUInt32LE(buildings,44)
let walls=0,peak=0
for(const v of cells){if((v>>16&255)<32)walls++;peak=Math.max(peak,(v&65535)/20-64)}
if(key!=='midtown'&&(buildings<120||walls<40000||peak<8))throw Error('Insufficient survey support: '+key)
if(key==='midtown'&&(walls<1_000_000||peak<350))throw new Error('Expected Midtown survey missing')
await writeFile(output+'/'+key+'.bin',bytes)
console.log({key,buildings,surveyCells:cells.length,walls,peak,bytes:bytes.byteLength,sun:SUN.toArray()})
