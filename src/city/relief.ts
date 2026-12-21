import type {Vector3} from 'three'
import type {WallRelief} from '../motion/types'

/** A reusable contact patch on a facade. Coordinates are relative to
 * the climber's feet. Keep this separate from the collision cylinder
 * so a hand can follow a raised sash without jogging the chase camera. */
export class Relief implements WallRelief {
  private spans:number[]=[]
  private used=0
  private x=0
  private y=0
  private z=0
  private nx=0
  private nz=0
  private gap=0
  maximum=0

  begin(pos:Vector3,normal:Vector3,gap:number){
    this.used=this.maximum=0
    this.x=pos.x;this.y=pos.y;this.z=pos.z
    this.nx=normal.x;this.nz=normal.z;this.gap=gap
  }

  private add(cx:number,base:number,top:number,w:number,depth:number){
    if(depth<.002||Math.abs(cx)>w+1.5||base>2.65||top<-.46)return
    this.maximum=Math.max(depth,this.maximum)
    const p=this.spans
    p[this.used++]=cx-w;p[this.used++]=cx+w
    p[this.used++]=base;p[this.used++]=top;p[this.used++]=depth
  }

  /** The same fins and cornices emitted with the wall mesh. */
  courses(a:Float64Array){
    const {nx,nz,x,y,z,gap}=this
    for(let i=0;i<a.length;i+=8){
      if(a[i+5]>y+2.65||a[i+6]<y-.46||a[i+2]*nz-a[i+3]*nx<.9998)continue
      const dx=a[i]-x,dz=a[i+1]-z
      const d=dx*nx+dz*nz+gap
      if(Math.abs(d)>.05)continue
      this.add(dx*nz-dz*nx,a[i+5]-y,a[i+6]-y,a[i+4],d+a[i+7])
    }
  }

  /** Mirror the trim shader at the panel centre, including the depth
   * fade. The box transform contains the exact window-bay placement. */
  windows(m:ArrayLike<number>,attr:ArrayLike<number>,count:number,eye:Vector3,radii:Vector3){
    const {nx,nz,x,y,z,gap}=this
    for(let i=0,j=0;i<count*16;i+=16,j+=12){
      const cy=m[i+13]
      if(cy<y-4||cy>y+6)continue
      const ax=m[i+8],az=m[i+10],depth=nx*ax+nz*az
      if(depth<=0||Math.abs(ax*nz-az*nx)>.019*depth)continue
      const dx=m[i+12]-x,dz=m[i+14]-z
      const cx=dx*nz-dz*nx
      const wx=Math.abs(m[i]*nz-m[i+2]*nx),wy=Math.abs(m[i+4]*nz-m[i+6]*nx)
      if(Math.abs(cx)>(wx+wy)*.5+1.5)continue
      const back=attr[j+8],level=attr[j+9],taper=attr[j+10]
      const plane=gap+nx*dx+nz*dz-depth*.5-back
      if(Math.abs(plane)>.05)continue
      const radius=level<.5?radii.x:level<1.5?radii.y:radii.z
      if(radius<.001)continue
      const d=Math.hypot(x+dx-nx*(.5*depth+back)-eye.x,cy-eye.y,z+dz-nz*(.5*depth+back)-eye.z)
      if(d>=radius)continue
      const t=Math.max(0,(d/radius-.68)/.32),weight=1-t*t*(3-2*t)
      const sx=taper>.5&&(taper<1.5||taper>2.5)?weight:1,sy=taper>1.5?weight:1
      const halfY=.5*(Math.abs(m[i+1])*sx+Math.abs(m[i+5])*sy)
      this.add(cx,cy-y-halfY,cy-y+halfY,.5*(wx*sx+wy*sy),plane+weight*(back+depth+.018)-.018)
    }
  }

  /** A raised coping can sit above the surveyed flat roof. Ignore
   * window hardware from a higher storey on the same vertical plane. */
  lip(height:number) {
    let rise=0
    const a=this.spans
    for(let i=0;i<this.used;i+=5){
      const d=a[i+3]-height
      if(d<=rise||d>.31||a[i+2]>height+.01||a[i]>.38||a[i+1]<-.38)continue
      rise=d
    }
    return rise
  }

  at(x:number,y:number,w=0,h=w,margin=0) {
    const a=this.spans
    let depth=0
    for(let i=0;i<this.used;i+=5){
      if(a[i+4]<=depth)continue
      const dist=Math.max(a[i]-x-w,x-w-a[i+1],a[i+2]-y-h,y-h-a[i+3])
      if(dist<=0)depth=a[i+4]
      else if(dist<margin){
        const t=dist/margin
        depth=Math.max(depth,a[i+4]*(1-t*t*(3-2*t)))
      }
    }
    return depth
  }
}
