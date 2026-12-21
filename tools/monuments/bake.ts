import type { BufferGeometry } from 'three'
import { writeFile, mkdir } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { Stage } from './stage'
import { shore } from './shore'
import { occlusion } from './visibility'
import type { Layout } from '../../src/world/landmarks/harbor/stream'
import type { Finish } from '../../src/world/landmarks/harbor/surface'
import { sculpture } from './statue'
import { fort } from './fort'
import { registration } from './ellis'

function pack(geometry:Map<Finish,BufferGeometry>,fine:boolean) {
  const rows:Layout[]=[]
  const buffers:Buffer[]=[]
  let triangles=0
  for(const [kind,g]of geometry){
    const count=g.getAttribute('position').count
    const indices=g.index!.array
    if(!process.env.FLAT&&['statue','stone','ramparts','brick','slate'].includes(kind)){
      const dense=kind==='statue'
      occlusion(g,dense?(fine?62:30):14,dense?(fine?1376:896):688,dense?.8:.44)
    }
    const p=g.getAttribute('position').array
    const a=g.getAttribute('normal').array
    const c=g.getAttribute('color').array
    g.computeBoundingBox()
    const {min,max}=g.boundingBox!
    const step=Math.max(max.x-min.x,max.y-min.y,max.z-min.z)/65532
    const center=min.clone().lerp(max,.5).toArray()
    const xyz=new Int16Array(count*3)
    const n=new Int8Array(count*3)
    const tint=new Uint8Array(count*3)
    for(let i=0;i<p.length;i++) {
      if(!Number.isFinite(p[i]+a[i]+c[i]))throw new Error('Invalid '+kind+' vertex '+i)
      xyz[i]=Math.round((p[i]-center[i%3])/step)
      n[i]=Math.round(a[i]*127)
      tint[i]=Math.max(0,Math.min(255,Math.round(c[i]*255)))
    }
    const index=count>65535?new Uint32Array(indices):new Uint16Array(indices)
    rows.push([kind,count,index.length,...center,step])
    buffers.push(Buffer.from(xyz.buffer),Buffer.from(n.buffer),Buffer.from(tint.buffer),Buffer.from(index.buffer))
    if(index.byteLength%4)buffers.push(Buffer.alloc(4-index.byteLength%4))
    triangles+=indices.length/3
    console.log(kind,Math.round(indices.length/3)+' triangles',count+' vertices')
  }
  const header=Buffer.from(JSON.stringify(rows))
  const prefix=Buffer.alloc(4+4*Math.ceil(header.length/4))
  prefix.writeUint32LE(header.length)
  header.copy(prefix,4)
  const encoded=gzipSync(Buffer.concat([prefix,...buffers]),{level:9})
  console.log(triangles,'triangles total,',Math.round(encoded.byteLength/1024),'KiB')
  return encoded
}
await mkdir('public/monuments',{recursive:true})
for(const name of ['liberty','ellis'])for(const tier of ['near','mid']){
  if(process.argv[2]&&process.argv[2]!==name)continue
  if(process.argv[3]&&process.argv[3]!==tier)continue
  const id=name+'-'+tier
  console.time(id)
  const stage=new Stage(tier==='near')
  if(name==='liberty'){
    sculpture(stage)
    fort(stage)
  }else registration(stage)
  await shore(stage,name as 'liberty'|'ellis')
  const data=pack(stage.end(),stage.near)
  await writeFile('public/monuments/'+id+'.coast',data)
  console.timeEnd(id)
}
