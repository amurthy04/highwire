import {Vector3} from 'three'
import {roofAt,sweep} from './geometry'
import {baseOf} from './roof'
import type {MotionWorld} from './types'

/**
 * Street coordinates sometimes meet a facade or small piece of masonry.
 * Favour the requested pose. Only when it is cramped, try nearby ground
 * and several headings with room to walk and a clear shoulder camera.
 * The local query is shared by all trials and happens once per fast travel.
 */
export function streetArrival(world:MotionWorld,origin:Vector3,direction:Vector3) {
  const nearby=world.query(origin.x,origin.z,24)
  const dry=!world.water(origin.x,origin.z)
  const base=origin.clone(),forward=direction.clone()
  const point=new Vector3(),head=new Vector3(),look=new Vector3(),end=new Vector3()
  let best=-Infinity
  for(const radius of [0,1.65,3.4,5.5,8]) {
    if(best>=20-radius)break
    const count=radius?12:1
    for(let i=0;i<count;i++){
      const a=2*Math.PI*i/count
      const x=origin.x+radius*Math.cos(a),z=origin.z+radius*Math.sin(a)
      if(radius&&dry&&world.water(x,z))continue
      const floor=world.floor(x,z)
      let y=floor,valid=true
      for(const b of nearby){
        if(b.height<=floor||baseOf(b)>floor+2.25)continue
        const h=roofAt(b,x,z,.51)
        if(h>floor+.43){valid=false;break}
        y=Math.max(y,h)
      }
      if(!valid)continue
      point.set(x,y,z)
      head.set(x,y+1.17,z)
      for(const turn of [0,1,-1,2,-2,3,-3,4,-4,6,-6,8]){
        const phi=turn*Math.PI/8,c=Math.cos(phi),s=Math.sin(phi)
        const penalty=radius+4.3*Math.abs(phi)
        if(20-penalty<=best)continue
        look.set(direction.x*c-direction.z*s,0,direction.x*s+direction.z*c)
        end.copy(head).addScaledVector(look,14)
        const front=sweep(nearby,head,end,.49,.88,.77)?.distance??14
        end.copy(point).addScaledVector(look,-3.38)
        end.y+=1.85
        end.x-=.335*look.z
        end.z+=.335*look.x
        const rear=sweep(nearby,head,end,.35)
        const score=front+(rear?Math.min(3,rear.distance)-5:6)-penalty
        if(score<=best)continue
        best=score
        base.copy(point)
        forward.copy(look)
        if(score===20)return {base,forward,perch:false}
      }
    }
  }
  return {base,forward,perch:false}
}
