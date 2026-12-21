import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Details,Site } from './batch'
import { lightCycle } from '../../environment'
import { terrain } from '../../terrain'
import type { LandmarkModel } from './manhattan'

export const START={x:540.766938, z:-364.36785, dx:-.593381, dz:.804922}
export const CAP=.72

/** The south cornice just north of East 39th. Surface coordinates match
 * the mapped long edge of the rooftop, including the masonry return. */
export function cornice():LandmarkModel {
  const y=terrain(537.035,-369.171)+158
  const originX=536.15625,originZ=-366.71875
  const alpha=Math.atan2(6.6875,12.0625)
  const site=new Site(originX,y,originZ,alpha,-203001)
  site.root.name='Carved parapet and copper flashing'
  const layers=new T.TextureLoader()
  const stone=layers.load('/world/limestone.jpg'), tin=layers.load('/world/flashing.jpg')
  for(const tex of [stone,tin]){
    tex.wrapS=tex.wrapT=T.RepeatWrapping
    tex.anisotropy=8
    tex.colorSpace=T.SRGBColorSpace
  }
  const point=new T.Vector3(-5000,0,0)
  const mat=new T.MeshStandardMaterial({
    map:stone,bumpMap:stone,bumpScale:.024,roughness:.76,metalness:.045,color:0xc7bcab
  })
  const bronze=new T.MeshStandardMaterial({
    map:tin,bumpMap:tin,bumpScale:.004,roughness:.47,metalness:.64,color:0x677785
  })
  mat.onBeforeCompile=shader=>{
    shader.uniforms.shadowCenter={value:point}
    shader.uniforms.wet=lightCycle.storm
    shader.vertexShader='varying vec3 vLocal;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvLocal=position;')
    shader.fragmentShader='varying vec3 vLocal; uniform vec3 shadowCenter; uniform float wet;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor *= 1. - .76*wet;')
      .replace('#include <opaque_fragment>',`
        vec2 dist=vLocal.xz-shadowCenter.xz;
        float contact=exp(-6.7*dot(dist,dist));
        vec2 shadow=dist+vec2(-.18,.15);
        float ao=exp(-dot(shadow,shadow)*2.2);
        float power=1.-smoothstep(.21,1.9,abs(vLocal.y-shadowCenter.y));
        outgoingLight*=1.-power*(.39*contact+.21*ao);
        // Sand inclusions and hairline pitting in the cut slab, filtered
        // at grazing angles to keep the surface still under camera motion.
        vec2 grain=vLocal.xz*203.;
        vec2 cell=floor(grain);
        vec3 hash=fract(vec3(cell.xyx)*.1031);
        hash+=dot(hash,hash.yzx+33.33);
        float seed=fract((hash.x+hash.y)*hash.z);
        float visible=1.-smoothstep(.46,1.34,length(fwidth(grain)));
        float pit=(1.-smoothstep(.06,.36,length(fract(grain)-.5)))*step(.93,seed);
        outgoingLight*=1.+visible*((seed-.5)*.12-.54*pit);
        outgoingLight*=1.-wet*.31;
        #include <opaque_fragment>
      `)
  }
  const limestone:T.BufferGeometry[]=[],metal:T.BufferGeometry[]=[]
  function slab(x:number,z:number,h:number,w:number,d:number,t:number,r:number,finish=false){
    const g=new RoundedBoxGeometry(w,t,d,2,r)
    g.translate(x,h,z)
    const uv=g.getAttribute('uv'),p=g.getAttribute('position'),n=g.getAttribute('normal')
    for(let i=0;i<p.count;i++){
      const a=Math.abs(n.getX(i)),b=Math.abs(n.getY(i)),c=Math.abs(n.getZ(i))
      const u=a>b&&a>c?p.getZ(i):p.getX(i)
      const v=b>a&&b>c?p.getZ(i):p.getY(i)
      uv.setXY(i,u*.54+x*.144,v*.54+x*.238)
    }
    ;(finish?metal:limestone).push(g)
  }
  const width=13.91
  slab(0,0,.125,width,.74,.78,.008)
  slab(0,-.021,.516,width+.108,.92,.11,.013)
  slab(0,-.01,.579,width+.154,.97,.036,.002,true)
  for(let i=0;i<9;i++){
    const x=(i-4)*width/9
    slab(x,-.09,.655,width/9-.011,1.119,.13,.011)
    slab(x,.383,.321,width/9-.011,.043,.241,.009)
  }
  slab(0,-.387,.13,width,.064,.52,.014,true)
  slab(0,-.498,.028,width,.264,.018,.003,true)
  const hardware=new Details()
  for(let j=-6;j<=6;j+=.75){
    hardware.box(j,.187,-.424,.042,.375,.021,0x657079)
    hardware.beam([j,.31,-.421],[j,.31,-.45],.036,0xa7acb8,6)
    hardware.cylinder(j,.046,-.571,.012,.025,0xafb5bf,6)
  }
  for(const [list,material] of [[limestone,mat],[metal,bronze]] as const) {
    const mesh=new T.Mesh(mergeGeometries(list),material)
    mesh.castShadow=mesh.receiveShadow=true
    site.root.add(mesh)
    for(const g of list)g.dispose()
  }
  site.root.add(hardware.mesh(.61,.42))
  site.prism(-width/2,width/2,-.648,.47,-.24,CAP)
  return {site,update:(_,p)=>{
    if(p) point.copy(p).sub(site.root.position).applyAxisAngle(axis,alpha)
  },dispose:()=>{stone.dispose();tin.dispose()}}
}
const axis=new T.Vector3(0,1,0)
