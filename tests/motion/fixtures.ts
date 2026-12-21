import { Vector3 } from 'three'
import type { MotionBuilding, MotionWorld } from '../../src/motion'

export const north=new Vector3(0,0,-1)
export const still=new Vector3()
export function block(
  id:number, x:number, z:number, w:number, d:number, height:number, base=0,
):MotionBuilding {
  return { id, height, base, points:[x,z,x+w,z,x+w,z+d,x,z+d] }
}

export function city(buildings:MotionBuilding[]=[],water=false):MotionWorld {
  const bounds=buildings.map(b=>{
    const xs=b.points.filter((_,i)=>i%2===0)
    const zs=b.points.filter((_,i)=>i%2===1)
    return {b,x0:Math.min(...xs),z0:Math.min(...zs),x1:Math.max(...xs),z1:Math.max(...zs)}
  })
  return {
    floor:()=>0, water:()=>water,
    query(x,z,r) {
      const out:MotionBuilding[]=[]
      for (const box of bounds) {
        if (box.x0<=x+r && box.x1>=x-r && box.z0<=z+r && box.z1>=z-r) out.push(box.b)
      }
      return out
    },
  }
}

export function avenue(width=36, height=120, count=60, gap=17):MotionWorld {
  const blocks:MotionBuilding[]=[]
  for (let i=0;i<count;i++) {
    const z=100-(i+1)*(70+gap)
    blocks.push(block(i*2,-width/2-32,z,32,70,height))
    blocks.push(block(i*2+1,width/2,z,32,70,height))
  }
  return city(blocks)
}
