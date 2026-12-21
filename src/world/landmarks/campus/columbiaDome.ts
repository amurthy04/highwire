import {ShapeUtils,Vector2} from 'three'
import {Face,Model,Sheet,Work,hash,tau,type P,type UV} from './fabric'
import survey from './columbiaSurvey.json'

const {cx,cz,profile,drum}=survey
const spring=5 // Last flat tread, where the curved shell begins.
const limestone=0xd3c8b5,cap=0xe2d8c6,soot=0x8e877a,bronze=0x3a3730
const point=(a:number,y:number,r:number):P=>[cx+Math.sin(a)*r,y,cz-Math.cos(a)*r]
function ring(r:number,n=36){
  const points:number[]=[]
  for(let j=0;j<n;j++){
    const [x,,z]=point(j*tau/n,0,r)
    points.push(x,z)
  }
  return points
}

/** Join the survey rings into one walkable roof. As in city/pitched,
 * one-point rings mark interior vertices. Only the outside perimeter
 * can catch a web or stop a runner against a vertical face. */
function shell(m:Model) {
  const n=36
  const xz:number[]=[],heights:number[]=[],holes:number[]=[],roofTriangles:number[]=[]
  for(let k=spring;k<profile.length;k++){
    const [y,r,inner]=profile[k],start=heights.length
    xz.push(...ring(inner??r,n))
    for(let j=0;j<n;j++){
      heights.push(y)
      if(!start)continue
      const a=start+j,b=start+(j+1)%n
      holes.push(a)
      roofTriangles.push(a-n,b-n,a,a,b-n,b)
    }
  }
  const top=heights.length-n
  for(let i=2;i<n;i++)roofTriangles.push(top,top+i-1,top+i)
  const form=m.site.poly(xz,30.5,heights[top],heights)
  Object.assign(form,{holes,roofTriangles})
}

/** Rotate the measured section. Split the courses at their real treads
 * below the dome. Above, interpolate the normals along the masonry. */
function calotte(m:Model){
  const sheet=new Sheet(),n=72
  const normal=(i:number)=>{
    const [y0,r0,a]=profile[Math.max(spring,i-1)]
    const [y1,r1]=profile[i+1]??[41.2,0]
    return Math.atan2(y1-y0,(a??r0)-r1)
  }
  for(let k=1;k<profile.length;k++) {
    const [lo,r0,r1]=profile[k-1],[hi,r,inner]=profile[k]
    const radius=r1??r0
    if(inner){
      m.site.poly(ring(r),lo,hi)
      for(let j=0;j<n;j++) {
        const a=j*tau/n,b=(j+1)*tau/n
        const hue=hash(j,k)
        const face=(bottom:number,top:number,off:number,color:number)=>{
          m.main.stone.face(point(a,bottom,r+off),point(a,top,r+off),
            point(b,top,r+off),color,point(b,bottom,r+off))
        }
        face(lo,lo+.066,0,0x938c7e)
        face(lo+.066,hi-.075,0,hue<.2?0xc2bbad:hue<.55?0xc9c1af:0xc6bfaf)
        face(hi-.075,hi,0,cap)
        m.main.stone.face(point(a,hi,r),point(a,hi,inner),
          point(b,hi,inner),0xbeb5a4,point(b,hi,r))
      }
      continue
    }
    const n0=normal(k-1),n1=normal(k)
    for(let j=0;j<n;j++){
      const a=j*tau/n,b=(j+1)*tau/n
      const tint=hash(j,k)
      const tone=tint<.12?0xc8bfae:tint<.6?0xcec6b6:0xd2c9b8
      const start=sheet.n.length
      // The 25 repeats cover the same longitude at every height. The
      // upper ashlars narrow as their supporting circumference decreases.
      const u=j*25/n,v=(k-6)*.25
      sheet.quad(point(a,lo,radius),point(a,hi,r),point(b,hi,r),point(b,lo,radius),
        [u,v],[u,v+.25],[u+25/n,v+.25],[u+25/n,v],tone)
      for(const [i,az,el] of [[0,a,n0],[1,a,n1],[2,b,n1],[3,b,n0]]) {
        const o=start+i*3
        sheet.n[o]=Math.sin(az)*Math.sin(el)
        sheet.n[o+1]=Math.cos(el)
        sheet.n[o+2]=-Math.cos(az)*Math.sin(el)
      }
    }
  }
  const [y,r]=profile[profile.length-1]
  shell(m)
  sheet.attach(m.site.root,'ashlar')
  for(let j=0;j<n;j++)m.main.stone.face(point(j*tau/n,y,r),[cx,y,cz],point((j+1)*tau/n,y,r),limestone)
}

/** Convert the municipal hip planes to lit geometry and to the same
 * triangulated collision slopes. The portico is open at pedestrian height. */
function hips(m:Model){
  const stone=m.main.stone
  const support=(v:P[])=>{
    const y=v.map(p=>p[1])
    return m.site.poly(v.flatMap(([x,,z])=>[x,z]),14.22,Math.max(...y),y)
  }
  // The survey panels share full XYZ edges along each hip. Remove
  // those edges from the collision perimeter while keeping the ridges.
  const edges=new Set<string>()
  const panels=survey.roofs.map(({p})=>{
    const v:P[]=[]
    for(let i=0;i<p.length;i+=3)v.push([p[i],p[i+2],p[i+1]])
    const sides=v.map((a,i)=>[a,v[(i+1)%v.length]])
    for(const [a,b] of sides)edges.add(`${a}/${b}`)
    return {v,sides}
  })
  const rim=new Map<string,P>(),triangles:P[]=[]
  for(const {v,sides} of panels){
    const outer=sides.filter(([a,b])=>!edges.has(`${b}/${a}`))
    // The well floor and north coping are separate at their real heights.
    const separate=outer.length===sides.length
    if(separate)support(v)
    else for(const [a,b] of outer)rim.set(String(a),b)
    for(const [a,b,c] of ShapeUtils.triangulateShape(v.map(([x,,z])=>new Vector2(x,z)),[])){
      stone.face(v[c],v[b],v[a],0x9d978b)
      if(!separate)triangles.push(v[a],v[b],v[c])
    }
  }
  // One boundary follows the eaves, turns into the north well and
  // returns around the drum. Append the interior ridge vertices last.
  const vertices:P[]=[],indices=new Map<string,number>(),holes:number[]=[]
  const index=(p:P)=>{
    const key=String(p),known=indices.get(key)
    if(known!==undefined)return known
    const i=vertices.length
    if(i>=rim.size)holes.push(i)
    indices.set(key,i)
    vertices.push(p)
    return i
  }
  let p=rim.values().next().value!
  for(let i=0;i<rim.size;i++){
    index(p)
    p=rim.get(String(p))!
  }
  const roofTriangles=triangles.map(index)
  Object.assign(support(vertices),{holes,roofTriangles})
  // North maintenance well, 1.95 m below the adjacent roof line.
  for(const x of [-8.84,4.78]){
    stone.face([x,19,-28.1],[x,21.1,-28.1],[x,21.8,-22.4],soot,[x,19,-22.4])
    stone.face([x,19,-22.4],[x,21.8,-22.4],[x,21,-16.3],soot,[x,19,-16.3])
  }
  stone.box(-2.03,20.02,-28.07,13.65,2.07,.16,soot)
}

// Each semicircle has its own bronze web, recessed glass and limestone
// reveals. Model the primary mullions so they cast shadows onto the lights.
function lunette(g:Work,f:Face) {
  const r=6.9, sill=21.61
  const arc=(x:number)=>sill+Math.sqrt(Math.max(0,r*r-x*x))
  const q=(x:number,y:number,d:number)=>f.pt(x,y,d)
  const {stone,steel,panes}=g
  f.box(stone,0,sill-.22,.217,15.79,.45,.9,limestone)
  f.box(stone,0,sill-.06,.242,15.88,.13,.98,cap)
  const bays=7
  for(let j=0;j<bays;j++){
    const a=-r+2*r*j/bays,b=-r+2*r*(j+1)/bays
    const cell=hash(j+f.x,f.z)>.51?15:7
    const uv=(u:number,h:number):UV=>[(3+.015+.97*u)/4,1-(Math.floor(cell/4)+.987-.97*(h-sill)/r)/4]
    const slices=j===0||j===bays-1?8:3
    for(let k=0;k<slices;k++){
      const l=k/slices,t=(k+1)/slices
      const x=a+(b-a)*l,y=a+(b-a)*t
      const left=arc(x),right=arc(y)
      const p0=q(x,sill,.05),p1=q(x,left,.05),p2=q(y,right,.05),p3=q(y,sill,.05)
      if(j===0&&k===0)panes.triangle(p0,p2,p3,uv(l,sill),uv(t,right),uv(t,sill))
      else if(j===bays-1&&k===slices-1)panes.triangle(p0,p1,p2,uv(l,sill),uv(l,left),uv(t,sill))
      else panes.quad(p0,p1,p2,p3,uv(l,sill),uv(l,left),uv(t,right),uv(t,sill))
    }
    if(!j)continue
    const h=arc(a)-sill
    f.box(steel,a,sill+h/2,.131,.164,h,.205,bronze)
    f.box(steel,a,sill+h/2,.241,.058,h,.039,0x78654c)
  }
  for(let i=1;i<5;i++){
    const y=r*i/5
    f.box(steel,0,sill+y,.093,Math.sqrt(r*r-y*y)*2,.071,.11,bronze)
  }
  for(let i=0;i<36;i++){
    const a=Math.PI*i/36,b=Math.PI*(i+1)/36
    const pt=(angle:number,rad:number,d:number)=>q(Math.cos(angle)*rad,sill+Math.sin(angle)*rad,d)
    stone.face(pt(a,r,.03),pt(a,r,.46),pt(b,r,.46),soot,pt(b,r,.03))
    stone.face(pt(a,r,.46),pt(b,r,.46),pt(b,r+.45,.46),i%4?limestone:0xc9beac,pt(a,r+.45,.46))
    stone.face(pt(a,r+.45,.46),pt(b,r+.45,.46),pt(b,r+.45,0),0xc3b7a5,pt(a,r+.45,0))
  }
  f.arch(steel,0,sill,2*r-.03,r-.015,.12,.15,bronze,false,36)
  f.arch(stone,0,sill,2*r+.91,r+.455,.46,.136,cap,false,36)
}

export function upperLibrary(m:Model){
  hips(m)
  const g=m.main,stone=g.stone
  m.site.poly(drum,19,30.65)
  const top=Array.from({length:drum.length/2},(_,i)=>new Vector2(drum[2*i],drum[2*i+1]))
  for(const [u,v,w] of ShapeUtils.triangulateShape(top,[])){
    const p=(i:number):P=>[drum[2*i],30.65,drum[2*i+1]]
    stone.face(p(w),p(v),p(u),0xb5ab9a)
  }
  // Coalesce the three collinear north segments, retaining the chamfers.
  const path=top.filter((_,i)=>i!==4&&i!==5)
  for(let i=0;i<path.length;i++){
    const a=path[i],b=path[(i+1)%path.length],width=a.distanceTo(b)
    const f=new Face((a.x+b.x)/2,(a.y+b.y)/2,(b.x-a.x)/width,(b.y-a.y)/width)
    f.panel(stone,0,19,width,11.65,0,0xcabeac)
    const w=width+.07
    f.box(stone,0,29.62,.086,w,.45,.225,limestone)
    f.box(stone,0,29.87,.151,w+.14,.13,.394,soot)
    f.box(stone,0,30.079,.207,w+.28,.29,.53,cap)
    f.box(stone,0,30.33,.096,w+.13,.2,.24,limestone)
    f.box(stone,0,30.537,.173,w+.36,.225,.44,cap)
    if(width>16)lunette(g,f)
  }
  calotte(m)
}
