import { DynamicDrawUsage, Float32BufferAttribute, Sphere, Vector3 } from 'three'
import type { Mesh } from 'three'
import type { Rig } from './skeleton'
import { lengths } from './regalia'
import { clamp } from '../actors'

/**
 * Couple the distal and proximal interphalangeal joints anatomically. The
 * knuckle has separate spread and flexion. Use the rendered vertices for
 * shadow casting and for the web support hull, including a clenched fist.
 * Only the position and normal buffers vary between hands.
 */
export function articulate(rig:Rig, digits:Mesh) {
  const rest = digits.geometry
  const position = rest.getAttribute('position').array
  const normal = rest.getAttribute('normal').array
  const g = rest.clone()
  rig.dynamic.push(g)
  g.boundingSphere = new Sphere(new Vector3(-.027,-.038,0),.139)
  const p = g.getAttribute('position') as Float32BufferAttribute
  const n = g.getAttribute('normal') as Float32BufferAttribute
  p.setUsage(DynamicDrawUsage)
  n.setUsage(DynamicDrawUsage)
  const dest=p.array,direction=n.array

  // Store two-bone weights once. Plate ends slip across the leather joint
  // as the fingers flex. A rigid break would reveal a hole at the knuckle.
  const hands = lengths.map(()=>({indices:[] as number[], hinges:new Float32Array(12)}))
  const section = new Uint8Array(p.count)
  const mix = new Float32Array(p.count)
  for(let i=0;i<p.count;i++){
    const finger=clamp(Math.round(position[i*3+2]/.032+1.5),0,3)
    hands[finger].indices.push(i)
    const l=-position[i*3+1]/lengths[finger]
    section[i]=l>.582?4:0
    const w=clamp((l-(l>.582?.64:.33))/.21)
    mix[i]=w*w*(3-2*w)
  }

  return (closing:number, time:number, accent:number)=>{
    // The offline visibility pass sees the shared mesh in its bind pose.
    digits.geometry=g
    for(let j=0;j<4;j++) {
      const {indices,hinges:h}=hands[j]
      const len=lengths[j]
      const pressure=clamp(closing+(2-j)*.048+.037*Math.sin(time*2.1+j*.8))
      const gap=(j-1.5)*(.025+.163*(1-pressure))+.03*accent
      const c=Math.cos(gap),s=Math.sin(gap)
      const base=-.12*(1.7-j)-.13*pressure+(j===3?.16:0)*accent
      const pip=-.065-1.31*pressure
      const dip=-.045-.93*pressure
      // Row pairs store the rotation followed by the pivot compensation.
      let angle=base, tx=0, ty=0
      for(let k=0;k<3;k++){
        const slot=4*k
        h[slot]=Math.cos(angle)
        h[slot+1]=Math.sin(angle)
        if(k){
          const pivot=-len*(k===1?.43:.745)
          tx+=pivot*(h[slot+1]-h[slot-3])
          ty+=pivot*(h[slot-4]-h[slot])
        }
        h[slot+2]=tx
        h[slot+3]=ty
        angle+=k===0?pip:dip
      }
      const cz=(j-1.5)*.032
      for(let q=0;q<indices.length;q++){
        const i=indices[q], k=section[i], offset=i*3
        const w=mix[i], v=1-w
        const ca=h[k]*v+h[k+4]*w, sa=h[k+1]*v+h[k+5]*w
        const x=position[offset], y=position[offset+1], z=position[offset+2]-cz
        const dx=ca*x-sa*y+h[k+2]*v+h[k+6]*w
        const dy=sa*x+ca*y+h[k+3]*v+h[k+7]*w
        dest[offset]=dx
        dest[offset+1]=c*dy+s*z
        dest[offset+2]=cz-s*dy+c*z
        const nx=normal[offset], ny=normal[offset+1], nz=normal[offset+2]
        const dn=sa*nx+ca*ny
        direction[offset]=ca*nx-sa*ny
        direction[offset+1]=c*dn+s*nz
        direction[offset+2]=-s*dn+c*nz
      }
    }
    p.needsUpdate=n.needsUpdate=true
  }
}
