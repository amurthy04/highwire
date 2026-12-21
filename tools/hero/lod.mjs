// Rebuild after tools/hero/build.py. Keep UV seams and border topology, and
// weight the error metric by joint influences to preserve moving silhouettes.
import {readFileSync,writeFileSync} from 'node:fs'
import {MeshoptSimplifier as reduce} from 'meshoptimizer'
const path = new URL('../../public/hero/suit.glb',import.meta.url)
const bytes = readFileSync(path)
const size = bytes.readUInt32LE(12)
const model = JSON.parse(bytes.toString('utf8',20,20+size))
const mesh = model.meshes[0].primitives[0]
function attribute(index) {
  const a=model.accessors[index],v=model.bufferViews[a.bufferView]
  const ctor={5126:Float32Array,5121:Uint8Array,5123:Uint16Array}[a.componentType]
  return new ctor(bytes.buffer,bytes.byteOffset+28+size+v.byteOffset,v.byteLength/ctor.BYTES_PER_ELEMENT)
}
const ix=Uint32Array.from(attribute(mesh.indices))
const [p,n,uv,j,w]=['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0'].map(k=>attribute(mesh.attributes[k]))
const count=p.length/3,attributes=new Float32Array(count*13)
const groups=['pelvis','spine','upperleg','lowerleg','upperarm','lowerarm','twist','wrist']
const jointGroups=model.skins[0].joints.map(id=>groups.findIndex(s=>model.nodes[id].name.startsWith(s)))
for(let i=0;i<count;i++) {
  attributes.set(n.subarray(3*i,3*i+3),i*13)
  attributes.set(uv.subarray(2*i,2*i+2),i*13+3)
  for(let k=4*i;k<4*i+4;k++){
    const g=jointGroups[j[k]]
    if(g>=0)attributes[i*13+5+g]+=w[k]/255
  }
}
await reduce.ready
reduce.useExperimentalFeatures=true
const levels=[]
for(const [target,error] of [[43600,.0019],[19800,.0049]]) {
  const [indices,err]=reduce.simplifyWithAttributes(ix,p,3,attributes,13,
    [.006,.006,.006,.11,.11,...groups.map(()=>.021)],null,target*3,error,['LockBorder','ErrorAbsolute'])
  console.log(indices.length/3,'triangles,',new Set(indices).size,'vertices, metric',err)
  levels.push(Uint16Array.from(indices))
}
let hash=2166136261
for(const k of new Uint8Array(p.buffer,p.byteOffset,p.byteLength))hash=Math.imul(hash^k,16777619)
const header=new Uint32Array([0x31444f4c,hash,levels[0].length,levels[1].length])
writeFileSync(new URL('suit.lod',path),Buffer.concat([header,...levels].map(a=>Buffer.from(a.buffer))))
