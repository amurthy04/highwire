// Only bind geometry goes to the GPU job. No images, rig names or skin textures.
import {readFileSync,writeFileSync} from 'node:fs'
const data=readFileSync('public/hero/suit.glb')
const length=data.readUInt32LE(12)
const g=JSON.parse(data.toString('utf8',20,20+length))
const primitive=g.meshes[0].primitives[0]
function read(i,format,n){
 const a=g.accessors[i],v=g.bufferViews[a.bufferView]
 if(a.componentType!==format||v.byteStride)throw Error('Expected tightly packed suit attributes')
 const t=format===5126?Float32Array:Uint16Array
 return new t(data.buffer,data.byteOffset+28+length+(a.byteOffset||0)+(v.byteOffset||0),a.count*n)
}
const p=read(primitive.attributes.POSITION,5126,3),normal=read(primitive.attributes.NORMAL,5126,3),ix=read(primitive.indices,5123,1)
let hash=2166136261
for(const v of new Uint8Array(p.buffer,p.byteOffset,p.byteLength)) hash=Math.imul(hash^v,16777619)
const h=new Uint32Array([0x314f4148,hash,p.length/3,ix.length/3])
writeFileSync(process.argv[2]||'bind.dat',Buffer.concat([h,p,normal,ix].map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength))))
console.log(h)
