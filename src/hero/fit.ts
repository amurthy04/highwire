import {Vector3} from 'three'
import {smooth} from './pose'

/**
 * One-time fitting in the unposed garment. Work in metres around the
 * measured arm and leg axes. Keeping vertex IDs and UVs stable lets the
 * skinned mesh read its per-vertex bake after fitting. The soles, fingertips
 * and eye frames are left as manufactured.
 */
function fit(x:number,y:number,z:number,to:Vector3){
  const side=x<0?-1:1, r=Math.abs(x)
  let dx=0,dy=0,dz=0
  if(y>1.58){
    // Draw the fabric taut over the ears and blend the narrowing top rings
    // into a continuously rounded crown above the forehead.
    const ear=smooth(.044,.081,r)*smooth(1.633,1.691,y)*smooth(1.756,1.714,y)
      *smooth(-.073,-.011,z)*smooth(.061,.022,z)
    dx-=.0032*ear
    dz+=.003*smooth(.045,.012,r)*smooth(-.132,-.151,z)*smooth(1.672,1.647,y)
    if(y>1.755){
      const t=(x/.080)**2+((y-1.748)/.088)**2+((z+.034)/.109)**2
      const w=.55*smooth(1.755,1.812,y)*(1/Math.sqrt(Math.max(.4,t))-1)
      dx+=w*r;dy+=w*(y-1.748);dz+=w*(z+.034)
    }
  }
  if(y>.95&&y<1.58){
    const torso=smooth(1.067,1.35,y)*smooth(1.55,1.433,y)*smooth(.253,.176,r)
    dx-=.019*torso*r
    dz-=.031*torso*z
    if(r>.142){
      const armX=r-.2311,armY=y-1.4642,armZ=z+.003
      const along=.651*armX-.759*armY+.01*armZ
      const distance=Math.max(0,Math.min(.261,along))
      const sleeve=.061*smooth(.142,.246,r)*smooth(.284,.188,along)*smooth(1.534,1.491,y)
      dx-=sleeve*(armX-.651*distance)
      dy-=sleeve*(armY+.759*distance)
      dz-=sleeve*(armZ-.01*distance)
      const ox=r-.401,oy=y-1.2663,oz=z+.0005
      const length=Math.max(0,.468*ox-.493*oy-.733*oz)
      const forearm=.034*smooth(.19,.286,along)*smooth(.218,.155,length)
        *smooth(.295,.399,r)*smooth(1.053,1.18,y)*smooth(.546,.493,r)
      dx-=forearm*(ox-.468*length)
      dy-=forearm*(oy+.493*length)
      dz-=forearm*(oz+.733*length)
      // Carry the glove cuff over the extensor tendons. Fade the effect
      // before the thumb and knuckles, preserving ground and wall contact.
      if(r>.42){
        const xw=r-.52882,yw=y-1.13170,zw=z+.20109
        const t=.419365*xw-.477320*yw-.772204*zw
        const gain=smooth(-.099,-.015,t)*smooth(.069,.018,t)*smooth(.42,.49,r)
        const fill=.157*gain*(.74604*xw+.66587*yw-.00644*zw)
        dx+=.74604*fill
        dy+=.66587*fill
        dz-=.00644*fill
      }
    }
  }
  if(y>.21&&y<1.007&&r<.3){
    // Taper the outer quadriceps and calf into the natural tendon. Retain
    // the patella and the ankle so the grounded contact probes remain valid.
    const upper=.066*smooth(.603,.731,y)*smooth(1.007,.847,y)*smooth(.0,.119,r)*smooth(.287,.23,r)
    const calf=.064*smooth(.217,.365,y)*smooth(.505,.426,y)
    dx-=upper*(r-.152+.089*(y-.558))+calf*(r-.152-.119*(.558-y))
    dz-=upper*(z+.012-.082*(y-.558))+calf*(z+.012-.026*(.558-y))
  }
  return to.set(x+side*dx,y+dy,z+dz)
}

/**
 * Transport normals using the cofactor of the fit Jacobian. Rebuilding
 * them from triangle adjacency would leave hard ridges along UV cuts.
 */
export function fitSuit(positions:Float32Array,normals:Float32Array){
  const p=new Vector3(),dx=new Vector3(),dy=new Vector3(),dz=new Vector3()
  const n=new Vector3(),v=new Vector3()
  const collar=new Map<string,number|number[]>()
  const h=.0002
  for(let i=0;i<positions.length;i+=3){
    const x=positions[i],y=positions[i+1],z=positions[i+2]
    if(y<=.217||Math.abs(x)>.674)continue
    // The shipped garment and mask share the collar positions and weights,
    // but older bakes only joined every second normal across this UV split.
    if(y>1.57&&y<1.629&&Math.abs(x)<.07&&z>-.081&&z<.042){
      const key=x+','+y+','+z,prior=collar.get(key)
      if(prior===undefined)collar.set(key,i)
      else if(typeof prior==='number')collar.set(key,[prior,i])
      else prior.push(i)
    }
    fit(x,y,z,p)
    fit(x+h,y,z,dx).sub(p)
    fit(x,y+h,z,dy).sub(p)
    fit(x,y,z+h,dz).sub(p)
    n.crossVectors(dy,dz).multiplyScalar(normals[i])
    n.addScaledVector(v.crossVectors(dz,dx),normals[i+1])
    n.addScaledVector(v.crossVectors(dx,dy),normals[i+2])
    n.normalize().toArray(normals,i)
    p.toArray(positions,i)
  }
  for(const pair of collar.values())if(typeof pair!=='number'){
    n.set(0,0,0)
    for(const i of pair)n.add(v.fromArray(normals,i))
    n.normalize()
    for(const i of pair)n.toArray(normals,i)
  }
}
