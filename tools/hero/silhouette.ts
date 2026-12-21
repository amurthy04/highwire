/**
 * Cheap CPU pose audit from the actual four-weight dual quaternion vertices.
 * Perspective-free grey orthographic views reveal pinches and faulty stance
 * without a browser, lighting, colour grading or textures. Emits binary PPM.
 *
 * node_modules/.bin/tsx tools/hero/silhouette.ts idle 0 | convert ppm:- idle.png
 */
import {Vector3} from 'three'
import {readFileSync} from 'node:fs'
import {attribute, primitive, motion} from '../../tests/hero/fixture'
import {makeProbe} from '../../tests/hero/skin'
import {movement} from '../../src/hero/movement'
import {resetScratch} from '../../src/hero/pose'
import type {MotionMode} from '../../src/motion/types'

const indices=attribute(primitive.indices)
const mode=(process.argv[2]||'idle') as MotionMode
const crouch=mode==='perch'?readFileSync(new URL('../../src/hero/crouch.bin',import.meta.url)):undefined
const lift=mode==='swing'?readFileSync(new URL('../../src/hero/lift.bin',import.meta.url)):undefined
const {rig,update,transform,palette}=makeProbe(crouch?Uint8Array.from(crouch).buffer:undefined,lift?Uint8Array.from(lift).buffer:undefined)
palette.hipFit=lift?1:0
const time=Number(process.argv[3]||0)
const focus=process.argv[4]||''
const spin=mode==='swing',air=spin||mode==='fall'||mode==='glide'
const point=new Vector3(11,31,-44+64*time/1.60)
const s=motion({
  mode,age:time,phase:time%1,grounded:!air,vel:spin?new Vector3(0,25*Math.sin((time/1.6-.5)*Math.PI),-32):new Vector3(0,0,-8),
  anchors:spin?[{point,side:1,age:time,buildingId:1,length:40,tension:Math.min(1,2*time/1.6)}]:[]
})
resetScratch()
movement(rig,s,{time,stride:time%1,heading:0,bank:0,previousSide:1})
update()
const points=Array.from({length:attribute(primitive.attributes.POSITION).length/3},(_,i)=>transform(i).clone())
const center=focus?rig.at(focus).position.clone().applyQuaternion(rig.orientation).add(rig.base):new Vector3(0,mode==='perch'?.501:air?1.03:.903,0)
const azimuth=[Math.PI,Math.PI*.72,Math.PI*.5,0]
const height=490,width=focus?392:air?390:mode==='perch'?393:268,full=width*azimuth.length
const pixels=Buffer.alloc(height*full*3,41)
const scale=height/(focus?.44:mode==='perch'?1.29:air?2.33:2.01)
const z=new Float32Array(width*height)
for(const [index,theta] of azimuth.entries()){
  z.fill(-Infinity)
  const cs=Math.cos(theta),sn=Math.sin(theta)
  const projected=points.map(p=>{
    const x=p.x-center.x,y=p.y-center.y,z=p.z-center.z
    return [width*.5+scale*(x*cs-z*sn),height*.5-scale*y,scale*(x*sn+z*cs)]
  })
  for(let i=0;i<indices.length;i+=3){
    const [ax,ay,az]=projected[indices[i]], [bx,by,bz]=projected[indices[i+1]], [cx,cy,cz]=projected[indices[i+2]]
    const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(width-1,Math.floor(Math.max(ax,bx,cx)))
    const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(height-1,Math.floor(Math.max(ay,by,cy)))
    if(x1<x0||y1<y0)continue
    const a=bx-ax,b=by-ay,c=cx-ax,d=cy-ay,h=bz-az,k=cz-az
    const nx=b*k-d*h,ny=c*h-a*k,nz=a*d-c*b
    if(Math.abs(nz)<1e-8)continue
    const dir=Math.sign(nz)/Math.hypot(nx,ny,nz)
    const lum=Math.min(240,78+145*Math.max(0,(-.52*nx-.67*ny+.53*nz)*dir)+42*Math.pow(1-Math.abs(nz*dir),3))
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const f=((x-ax)*d-(y-ay)*c)/nz,g=((y-ay)*a-(x-ax)*b)/nz
      if(f<0||g<0||f+g>1)continue
      const depth=az+f*h+g*k
      if(depth<z[y*width+x])continue
      z[y*width+x]=depth
      const ptr=3*(y*full+index*width+x)
      pixels[ptr]=pixels[ptr+1]=pixels[ptr+2]=lum
    }
  }
}
process.stdout.write('P6\n'+full+' '+height+'\n255\n')
process.stdout.write(pixels)
