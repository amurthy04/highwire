import type {Batch} from './geometry'

export const STEEL=57, PALE=56, STONE=58, SILVER=59, BRONZE=60
const TAU=2*Math.PI

/** A beam with triangular cross-section for splayed supports and handrails. */
export function beam(t:Batch,x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,r:number,material=STEEL) {
  const dx=x1-x0,dy=y1-y0,dz=z1-z0
  const length=Math.sqrt(dx*dx+dy*dy+dz*dz)
  if(length<.008)return
  const horizontal=Math.sqrt(dx*dx+dz*dz)
  const ux=horizontal<.001 ? 1 : -dz/horizontal
  const uz=horizontal<.001 ? 0 : dx/horizontal
  const vx=dy*uz/length, vy=(dz*ux-dx*uz)/length, vz=-dy*ux/length
  for(let i=0;i<3;i++) {
    const a=TAU*i/3,b=TAU*(i+1)/3
    const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b)
    const ax=ux*ca+vx*sa,ay=vy*sa,az=uz*ca+vz*sa
    const bx=ux*cb+vx*sb,by=vy*sb,bz=uz*cb+vz*sb
    const nx=ax+bx,ny=ay+by,nz=az+bz
    const k=t.size
    t.vertex(x0+r*ax,y0+r*ay,z0+r*az,nx,ny,nz,0,0,material)
    t.vertex(x0+r*bx,y0+r*by,z0+r*bz,nx,ny,nz,1,0,material)
    t.vertex(x1+r*bx,y1+r*by,z1+r*bz,nx,ny,nz,1,1,material)
    t.vertex(x1+r*ax,y1+r*ay,z1+r*az,nx,ny,nz,0,1,material)
    t.quad(k)
  }
}

