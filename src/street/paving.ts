import type {BufferGeometry} from 'three'

const STEP=14
const SPAN=12
const code=(x:number,z:number)=>x+z*262144
type Section={vertices:Float32Array;faces:number[]}

/** A vertical query on the same interleaved triangles used by the road
 * and frontage renderers. The geometry owns the index lease. A tile may
 * have several independently loaded surfaces in the same square. */
export class Paving {
  private cells=new Map<number,Section[]>()
  add(mesh:BufferGeometry,vertices:Float32Array){
    const entries=new Map<number,Section>()
    // Use a small grid so runtime queries only touch the few overlapping
    // triangles at a crossing, not the entire half-kilometre street tile.
    for(let i=0;i+STEP*3<=vertices.length;i+=STEP*3){
      const a=i,b=i+STEP,c=b+STEP
      const ax=vertices[a],az=vertices[a+2]
      const bx=vertices[b],bz=vertices[b+2]
      const cx=vertices[c],cz=vertices[c+2]
      if(Math.abs((bx-ax)*(cz-az)-(bz-az)*(cx-ax))<.000001)continue
      const left=Math.floor(Math.min(ax,bx,cx)/SPAN),right=Math.floor(Math.max(ax,bx,cx)/SPAN)
      const back=Math.floor(Math.min(az,bz,cz)/SPAN),front=Math.floor(Math.max(az,bz,cz)/SPAN)
      for(let j=back;j<=front;j++)for(let k=left;k<=right;k++){
        const id=code(k,j)
        let part=entries.get(id)
        if(!part){
          part={vertices,faces:[]}
          entries.set(id,part)
          const list=this.cells.get(id)
          if(list)list.push(part)
          else this.cells.set(id,[part])
        }
        part.faces.push(i)
      }
    }
    const drop=()=>{
      for(const [id,part] of entries){
        const list=this.cells.get(id)
        if(!list)continue
        if(list.length===1)this.cells.delete(id)
        else list.splice(list.indexOf(part),1)
      }
      mesh.removeEventListener('dispose',drop)
    }
    mesh.addEventListener('dispose',drop)
  }
  /** A bare terrain tile sits 18 mm below the survey grid. The road mesh
   * supplies raised walkways and sloping curb cuts. Bridge decks have
   * their own prisms and must never pull a player through an overpass. */
  height(x:number,z:number,terrain:number){
    let y=terrain-.018
    const list=this.cells.get(code(Math.floor(x/SPAN),Math.floor(z/SPAN)))
    if(!list)return y
    for(const section of list){
      const v=section.vertices,faces=section.faces
      for(let i=0;i<faces.length;i++){
        const a=faces[i],b=a+STEP,c=b+STEP
        if(v[a+1]<=y&&v[b+1]<=y&&v[c+1]<=y)continue
        const dx=x-v[a],dz=z-v[a+2]
        const bx=v[b]-v[a],bz=v[b+2]-v[a+2]
        const cx=v[c]-v[a],cz=v[c+2]-v[a+2]
        const inv=1/(bx*cz-bz*cx)
        const r=(dx*cz-dz*cx)*inv
        if(r<-.000005||r>1.000005)continue
        const s=(bx*dz-bz*dx)*inv
        if(s<-.000005||s+r>1.000005)continue
        const top=v[a+1]+(v[b+1]-v[a+1])*r+(v[c+1]-v[a+1])*s
        if(top>y&&top<=terrain+.205)y=top
      }
    }
    return y
  }
}
