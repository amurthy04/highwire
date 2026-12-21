import type {GeoTile} from '../../../geo'
import type {LandmarkModel} from '../manhattan'
import type {Details} from '../batch'
import {Face, Model, Work, type P} from './fabric'
import {archCarvings, archSculpture, marbleFinish} from './washingtonCarving'
import {fountain, plaza} from './washingtonFountain'

// NYC OTI 442932, detail tile (-2,3). Keep the current rectangular footprint
// and bearing. The 2014 CityGML cell (-1,0) provides a single roof at 20.75 m.
// The older survey is offset slightly from the more recent footprint. Its
// polygon has no arch opening. The vault, parapet and carving are interpretations
// guided by the 30 × 47 ft clear passage, 77 ft overall height and site history.
// https://washingtonsqpark.org/history/
const footprint=2139101810
const location={
  x:-962.03125,z:1906.8125,angle:Math.atan2(10.5,16.3125)*180/Math.PI,
  ids:[footprint],roofs:[],walls:[],
}
const ft=.3048
const R=15*ft, spring=32*ft, crown=47*ft, top=77*ft
const half=9.115, depth=2.79
const marble=0xf5f2e8, recess=0xcabfb1, warm=0xeae5d9, drip=0xb2a89b

/** Remove only the municipal solid. Keeping the raw street tile intact also
 * rejects the spurious tree point in the middle of the arch. */
export function washingtonBuildings(tile:GeoTile):GeoTile {
  if(tile.tx!==Math.floor(location.x/tile.size)||tile.tz!==Math.floor(location.z/tile.size))return tile
  const buildings=tile.buildings.filter(b=>b.id!==footprint)
  return buildings.length===tile.buildings.length?tile:{...tile,buildings}
}

// Relieved mouldings on all four faces. A single swept course has no coplanar
// end caps under the next course. Profiles are (height, projection, colour).
function mould(g:Details,x:number,w:number,d:number,profile:number[][]){
  const point=(row:number,i:number):P=>{
    const [y,p]=profile[row]
    return [x+(i===0||i===3?-1:1)*(w+p),y,(i<2?-1:1)*(d+p)]
  }
  for(let i=1;i<profile.length;i++)for(let j=0;j<4;j++){
    const k=(j+1)%4
    g.face(point(i-1,j),point(i,j),point(i,k),profile[i][2],point(i-1,k))
  }
}

function pier(m:Model,side:number){
  const g=m.main.stone,w=(half-R)/2,x=side*(half-w)
  // The block below the visible shoe reaches the lowest corner of the DEM.
  g.box(x,-.11,0,2*w+.72,1.10,depth*2+.72,0xb5ada2)
  mould(g,x,w,depth,[
    [.44,.36,drip],[.53,.36,warm],[.58,.3,marble],[.63,.29,drip],
    [.70,.16,warm],[2.24,.16,warm],[2.29,.19,recess],[2.37,.19,marble],
    [2.39,.25,recess],[2.54,.25,marble],[2.60,.08,warm],[2.69,.08,recess],
    [2.74,.01,warm],[2.83,.01,marble],[2.85,0,recess],
    [9.13,0,warm],[9.15,.036,drip],[9.22,.036,marble],[9.30,.105,warm],
    [9.46,.105,warm],[9.49,.195,recess],[9.55,.195,marble],
    [9.60,.273,recess],[spring,.273,marble],[spring,0,warm],
  ])
  // Separate pilaster planes cast fine contact shadows on the returns.
  for(const f of [new Face(x,-depth),new Face(x,depth,-1),new Face(half*side,0,0,side)]){
    const front=f.dz===0
    const width=front?2*w:2*depth
    for(const sign of [-1,1]){
      const u=sign*(width*.5-.255)
      f.box(g,u,5.96,.026,.516,6.32,.072,marble)
      f.box(g,u-sign*.241,5.96,.051,.045,6.32,.054,recess)
    }
  }
  const [x0,x1]=[x-w,x+w]
  // The spring course stands proud into the passage. Preserve clearance at
  // the centre and allow a wall run to continue into the upper body.
  m.site.prism(x0-.27,x1+.27,-depth-.29,depth+.29,-.7,2.58)
  m.site.prism(x0,x1,-depth-.06,depth+.06,2.58,16.48)
  m.site.prism(x0-.2,x1+.2,-depth-.22,depth+.22,9.27,spring)
}

function archway(m:Model){
  const g=m.main.stone
  const height=16.41,corner=Math.atan2(height-spring,half)
  const at=(a:number,r:number,z:number):P=>[-r*Math.cos(a),spring+r*Math.sin(a),z]
  // Include both top corners exactly. A uniformly tessellated fan clips the
  // tips of the spandrels and leaks sky along the cornice at grazing angles.
  const angles=Array.from({length:49},(_,i)=>i*Math.PI/48)
  angles.push(corner,Math.PI-corner)
  angles.sort((a,b)=>a-b)
  const outer=(a:number)=>Math.min(half/Math.abs(Math.cos(a)),(height-spring)/Math.sin(a))
  for(let i=1;i<angles.length;i++){
    const a=angles[i-1],b=angles[i]
    g.face(at(a,R,-depth),at(b,R,-depth),at(b,R,depth),0xb8aea3,at(a,R,depth))
    for(const s of [-1,1]){
      const from=s<0?a:b,to=s<0?b:a,z=depth*s
      g.face(at(from,R,z),at(from,outer(from),z),at(to,outer(to),z),warm,at(to,R,z))
      // Four radial bands on each face produce continuous moulded archivolts.
      const rings=[[0,-.01],[.035,.104],[.164,.104],[.212,.058],[.58,.068],[.69,.183],[.86,.183],[.95,-.01]]
      const colors=[recess,marble,drip,warm,recess,marble,recess]
      for(let k=1;k<rings.length;k++){
        const [r0,d0]=rings[k-1],[r1,d1]=rings[k]
        g.face(at(from,R+r0,z+s*d0),at(from,R+r1,z+s*d1),at(to,R+r1,z+s*d1),colors[k-1],at(to,R+r0,z+s*d0))
      }
    }
  }
  for(const s of [-1,1]){
    const edge=new Face(half*s,0,0,s)
    edge.panel(g,0,spring,2*depth,height-spring,0,warm)
    const f=new Face(0,depth*s,-s)
    const y=crown-.13
    g.face(f.pt(-.42,y,.245),f.pt(-.636,height,.286),f.pt(.636,height,.286),marble,f.pt(.42,y,.245))
    for(const sign of [-1,1]){
      const x=.42*sign
      g.face(f.pt(x,y,.245),f.pt(.636*sign,height,.286),f.pt(.636*sign,height,-.005),recess,f.pt(x,y,-.005))
    }
    f.box(g,0,y+.033,.116,.84,.085,.27,warm)
  }
  // A single cap with no underside data would block the pass. Short nested
  // horizontal spans fit the curved soffit to within 15 cm for the swept
  // cylinder and camera while retaining just one continuous walkable roof.
  for(let i=0;i<16;i++){
    const a=i/16,b=(i+1)/16
    const l=R*Math.sqrt(1-b*b),r=R*Math.sqrt(1-a*a)
    const low=spring+R*(a+b)*.5-.118
    for(const s of [-1,1]){
      const x=s*(l+r)*.5
      m.site.prism(x-(r-l)/2,x+(r-l)/2,-depth,depth,low,16.46)
    }
  }
}

function attic(m:Model){
  const g=m.main.stone
  mould(g,0,half,depth,[
    [16.4,0,marble],[16.49,.105,recess],[16.61,.105,marble],[16.71,.181,drip],
    [16.79,.181,warm],[16.82,.031,recess],[18.27,.031,warm],
    [18.34,.162,recess],[18.42,.162,marble],[18.55,.322,recess],
    [18.78,.322,warm],[18.83,.486,drip],[18.98,.486,warm],
    [19.06,.587,recess],[19.30,.587,marble],[19.37,.486,marble],
    [19.41,.114,warm],[19.53,.114,drip],[19.61,.164,marble],
    [19.88,.164,warm],[19.95,.032,recess],[22.98,.032,warm],
    [23.06,.127,marble],[23.11,.127,drip],[23.18,.243,recess],[23.33,.243,marble],
    [23.38,.191,warm],[top,.191,marble]
  ])
  // The OTI patch gives a roof datum for the lower attic. Make the upper
  // maintenance deck playable, set 39 cm down from the dressed parapet.
  const roof=top-.39
  // A recessed roof lets the player land between the two raised facades.
  // Keep a single support plane and a separate collision rim on all sides.
  g.box(0,roof-.12,0,2*half-.45,.24,2*depth-.45,0x91877c)
  for(let i=-9;i<=9;i++){
    const x=i*.891
    m.main.steel.box(x,roof+.012,0,.024,.026,4.43,0x766e63)
  }
  m.main.steel.box(-6.72,roof+.093,.43,1.631,.19,1.193,0x777a74)
  m.main.steel.box(-6.72,roof+.204,.43,1.724,.073,1.279,0xa2a396)
  m.site.prism(-7.56,-5.87,-.205,1.065,roof,roof+.24)
  for(const f of [new Face(0,-depth),new Face(0,depth,-1),new Face(half,0,0,1),new Face(-half,0,0,-1)]){
    const w=f.dz===0?half:depth
    f.box(g,0,(top+roof)*.5,-.274,2*w-(f.dz===0?.12:1.115),top-roof,.553,0xc9c1b4)
    f.box(g,0,top-.053,-.191,2*w+(f.dz===0?.372:-1.152),.108,.769,marble)
    f.box(g,0,roof+.076,-.541,2*w-(f.dz===0?.94:1.207),.149,.118,0x948871)
    for(const side of [-1,1]){
      const x=side*(w-.89)
      f.box(g,x,21.47,.083,1.277,2.97,.14,marble)
      f.box(g,x,21.49,.14,.929,2.62,.042,recess)
      f.box(g,x,21.49,.163,.837,2.527,.037,warm)
    }
  }
  m.site.prism(-half-.18,half+.18,-depth-.18,depth+.18,16.4,roof)
  for(const s of [-1,1]){
    m.site.prism(-half-.19,half+.19,s*depth-.38-.19*s,s*depth+.38-.19*s,roof,top)
    m.site.prism(s*half-.38-.19*s,s*half+.38-.19*s,-depth+.56,depth-.56,roof,top)
  }
}

export function washingtonSquare():LandmarkModel {
  const m=new Model('Washington Square Arch and fountain',location,12,marble)
  for(const s of [-1,1])pier(m,s)
  archway(m)
  attic(m)
  archSculpture(m,depth)
  const jets=fountain(m)
  const stone=marbleFinish()
  const model=m.complete()
  stone.install(m.site.root)

  // Approaching through the city gives ample time to prepare the carving in
  // small batches before it can be seen. Arrival by map completes all batches
  // immediately. Only visuals are staged, never traversal or collisions.
  let animate:LandmarkModel['update']
  function* prepare(){
    const batch=new Work()
    yield* archCarvings(batch,depth,half,R,spring)
    plaza(m,batch)
    yield
    batch.attach(m.near)
    yield
    stone.install(m.near)
    const spray=yield* jets
    animate=spray.update
  }
  const work=prepare()
  return {
    site:m.site,
    update(t,p){
      model.update?.(t,p)
      const d2=p?(p.x-m.site.x)**2+(p.y-m.site.y)**2+(p.z-m.site.z)**2:Infinity
      if(!animate&&d2<680**2){
        do{
          if(work.next().done)break
        }while(d2<322**2)
      }
      m.near.visible=!!animate&&d2<260**2
      animate?.(t,p)
    },
    dispose(){
      work.return()
      stone.dispose()
      model.dispose?.()
    }
  }
}

export const washingtonSite={
  name:'washington',x:location.x,z:location.z,distance:1740,build:washingtonSquare
}
