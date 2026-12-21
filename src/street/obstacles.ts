import type { GeoTile } from '../geo/types'
import type { Handhold,StreetObstacle } from '../motion/types'
import type { Tree } from './planting'
import type { StreetGraph } from './paths'
import type { IncidentCar } from './roadside'
import { SIGNAL,LAMP,PARKING,BIN,HYDRANT,NEWS,BENCH,STOP,CART,BICYCLE,PLANTER,METER,COLLECTION,RACK,type Site } from './sites'
import { siteIdBase } from './targets'
import { VEHICLES } from './vehicleMesh'

type Car = IncidentCar & {speed:number}

// Local half extents and top elevations for hardware.ts and curbside.ts.
// Leave room below the lamp arms and above the solid rims of the planters.
type Profile={length:number;width:number;top:number;post?:boolean;x?:number;z?:number;handhold?:Handhold}
const profiles:Record<number,Profile>={
  [SIGNAL]:{length:.16,width:.16,top:6.93,post:true},
  [LAMP]:{length:.16,width:.16,top:8.078,post:true},
  [PARKING]:{length:.06,width:.06,top:2.828,post:true},
  [STOP]:{length:.09,width:.09,top:3.417,post:true},
  [BIN]:{length:.335,width:.335,top:.911,handhold:{along:0,across:0,ring:.268}},
  [HYDRANT]:{length:.24,width:.2,top:.834,x:-.04,handhold:{along:0,across:-.04}},
  [NEWS]:{length:.615,width:.256,top:1.184,x:-.028,handhold:{along:.319,across:-.028,length:.186,width:.119,pair:true}},
  [BENCH]:{length:.93,width:.315,top:.915,x:.025,handhold:{along:0,across:-.235,length:.825}},
  [CART]:{length:1.09,width:.64,top:2.535,z:.11},
  [BICYCLE]:{length:.871,width:.285,top:1.036,x:.116,handhold:{along:-.274,across:0}},
  [PLANTER]:{length:.469,width:.469,top:.57,handhold:{along:0,across:0,ring:.431}},
  [METER]:{length:.218,width:.177,top:1.796,x:.016},
  [COLLECTION]:{length:.284,width:.274,top:1.113,x:.035,handhold:{along:0,across:.035,length:.156}},
  [RACK]:{length:.429,width:.087,top:.861,handhold:{along:0,across:0,length:.171}},
}
const span=32
const key=(i:number,j:number)=>i*65536+j
type Block={
  tile:GeoTile; base:number; trees:readonly Tree[]; sites:readonly Site[]; fixed:number
  bins:Map<number,number[]>; i0:number;i1:number;j0:number;j1:number
}
function empty():StreetObstacle {
  return {kind:'fixture',id:0,x:0,z:0,base:0,height:0,dx:0,dz:1,halfLength:0,halfWidth:0,speed:0}
}

function intersects(x:number,z:number,dx:number,dz:number,l:number,w:number,radius:number) {
  const a=Math.max(0,Math.abs(x*dx+z*dz)-l)
  const b=Math.max(0,Math.abs(z*dx-x*dz)-w)
  return a*a+b*b<=radius*radius
}

/** Keep the same source arrays as Fixtures and Foliage. Culling and camera
 * rotation must not remove a solid from under the player. Only store indices
 * for fixed placements, even on woodland tiles with thousands of trees. */
export class StreetObstacles {
  private readonly blocks:Block[]=[]
  private readonly pool=Array.from({length:32},empty)
  // Borrowed prefixes avoid growing a fresh array when the result goes from
  // empty to occupied. Larger survey queries can reuse a separate buffer.
  private readonly views=this.pool.map((_,n)=>this.pool.slice(0,n))
  private readonly large:StreetObstacle[]=[]
  private count=0

  constructor(private readonly graph:StreetGraph) {}

  add(tile:GeoTile,trees:readonly Tree[],sites:readonly Site[]) {
    this.remove(tile)
    const block:Block={tile,trees,sites,base:siteIdBase(tile),fixed:sites.length,bins:new Map(),
      i0:Infinity,i1:-Infinity,j0:Infinity,j1:-Infinity}
    const index=(x:number,z:number,n:number)=>{
      const i=Math.floor(x/span),j=Math.floor(z/span),k=key(i,j)
      block.i0=Math.min(block.i0,i);block.i1=Math.max(block.i1,i)
      block.j0=Math.min(block.j0,j);block.j1=Math.max(block.j1,j)
      const list=block.bins.get(k)
      if(list)list.push(n)
      else block.bins.set(k,[n])
    }
    // Compact ornamental crowns have their stems buried in the ground.
    for(let i=0;i<trees.length;i++)if(trees[i].size>=.3)index(trees[i].x,trees[i].z,~i)
    for(let i=0;i<sites.length;i++)index(sites[i].x,sites[i].z,i)
    this.blocks.push(block)
  }
  remove(tile:GeoTile) {
    const index=this.blocks.findIndex(b=>b.tile===tile)
    if(index>=0)this.blocks.splice(index,1)
  }

  private write(id:number,kind:StreetObstacle['kind'],x:number,z:number,base:number,top:number,
      dx:number,dz:number,halfLength:number,halfWidth:number,speed=0,hold?:Handhold) {
    const o=this.pool[this.count++]??=empty()
    o.handhold=hold
    o.id=id;o.kind=kind;o.x=x;o.z=z;o.base=base;o.height=base+top
    o.dx=dx;o.dz=dz;o.halfLength=halfLength;o.halfWidth=halfWidth;o.speed=speed
  }
  private site(id:number,s:Site,x:number,z:number,radius:number) {
    const p=profiles[s.kind]
    if(!p||Math.abs(s.x-x)>radius+1.5||Math.abs(s.z-z)>radius+1.5)return
    if(p.post) {
      if((s.x-x)**2+(s.z-z)**2<=(radius+p.width)**2)
        this.write(id,'post',s.x,s.z,s.y,p.top,0,1,p.width,p.width)
      return
    }
    const sin=Math.sin(s.yaw),cos=Math.cos(s.yaw)
    const px=s.x+cos*(p.x??0)+sin*(p.z??0),pz=s.z-sin*(p.x??0)+cos*(p.z??0)
    // The cart counter runs along local X. All other fittings follow Z.
    const dx=s.kind===CART?cos:sin,dz=s.kind===CART?-sin:cos
    if(!intersects(px-x,pz-z,dx,dz,p.length,p.width,radius))return
    const top=s.kind===PLANTER?p.top*(.93+.16*s.style):p.top
    this.write(id,'fixture',px,pz,s.y,top,dx,dz,p.length,p.width,0,p.handhold)
  }
  private vehicle(car:Car,x:number,z:number,radius:number) {
    const l=car.length*.5,w=car.width*.5
    const u=car.x-x,v=car.z-z
    // A tile can be released between a physics substep and the next
    // traffic update, which is when orphaned vehicles leave the fleet.
    if(Math.abs(u)>radius+l+w||Math.abs(v)>radius+l+w||!this.graph.has(car.route))return
    // The front of a rendered car is local -Z, even midway through a turn.
    const dx=-Math.sin(car.yaw),dz=-Math.cos(car.yaw)
    if(!intersects(u,v,dx,dz,l,w,radius))return
    const roof=VEHICLES[car.kind].height+(car.kind===4?.24:0) // bus roof unit
    this.write(car.id,'vehicle',car.x,car.z,car.y,roof,dx,dz,l,w,car.parked?0:car.speed)
  }

  query(x:number,z:number,radius:number,cars:readonly Car[],runaway:Car|null):readonly StreetObstacle[] {
    if(radius<0||!Number.isFinite(x+z+radius))return this.views[0]
    this.count=0
    const reach=radius+1.5 // includes the outer corner of the largest cart
    const i0=Math.floor((x-reach)/span),i1=Math.floor((x+reach)/span)
    const j0=Math.floor((z-reach)/span),j1=Math.floor((z+reach)/span)
    for(let b=0;b<this.blocks.length;b++) {
      const block=this.blocks[b]
      const endI=Math.min(i1,block.i1),endJ=Math.min(j1,block.j1)
      for(let i=Math.max(i0,block.i0);i<=endI;i++)for(let j=Math.max(j0,block.j0);j<=endJ;j++){
        const bin=block.bins.get(key(i,j))
        if(!bin)continue
        for(let k=0;k<bin.length;k++){
          const n=bin[k]
          if(n>=0)this.site(block.base-n,block.sites[n],x,z,radius)
          else {
            const t=block.trees[~n],r=.19*t.size
            if((t.x-x)**2+(t.z-z)**2>(radius+r)**2)continue
            this.write(block.base-2**19-(~n),'tree',t.x,t.z,t.y,(t.profile===4?10.14:8.69)*t.size,0,1,r,r)
          }
        }
      }
      // Nearby buildings can add or remove plaza furniture after assembly.
      // These sites are spaced >1.6 m apart. A metre cell within the tile
      // identifies the same fixture even when its source slot changes.
      if(block.sites.length<=block.fixed)continue
      const tile=block.tile,x0=tile.tx*tile.size,z0=tile.tz*tile.size
      if(x<x0-reach||x>x0+tile.size+reach||z<z0-reach||z>z0+tile.size+reach)continue
      for(let n=block.fixed;n<block.sites.length;n++){
        const s=block.sites[n]
        const local=(Math.floor(s.x)-x0)*tile.size+Math.floor(s.z)-z0
        this.site(block.base-2**18-local,s,x,z,radius)
      }
    }
    for(let n=0;n<cars.length;n++)this.vehicle(cars[n],x,z,radius)
    if(runaway)this.vehicle(runaway,x,z,radius)
    if(this.count<this.views.length)return this.views[this.count]
    for(let n=0;n<this.count;n++)this.large[n]=this.pool[n]
    this.large.length=this.count
    return this.large
  }
}
