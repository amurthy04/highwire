import {ShapeUtils,Vector2} from 'three'
import {lightCycle} from '../../../environment'
import {Details} from '../batch'
import {Face,tau,type P,type Model} from './fabric'
import survey from './columbiaSurvey.json'

/** Lower the submission cost of a 40-pixel library when looking uptown.
 * This reuses the close model's corners and height samples. The collision
 * model remains at full precision while the two representations switch. */
export function skyline(model:Model,lower:number[][],outer:number[][]){
  const mesh=new Details()
  const stone=0xc0b5a2,glass=0x494948,pale=0xcfc4b0
  const walls=(points:number[][],bottom:number,top:number,attic=false)=>{
    for(let i=0;i<points.length;i++){
      const [x,z]=points[i],[a,b]=points[(i+1)%points.length]
      const width=Math.hypot(a-x,b-z)
      if(width<.1)continue
      const f=new Face((x+a)/2,(z+b)/2,(a-x)/width,(b-z)/width)
      f.panel(mesh,0,bottom,width,top-bottom,0,attic?pale:stone)
      if(!attic&&width>4){
        const count=width>25?9:width>7?2:1
        const step=width/(count+1)
        for(let k=1;k<=count;k++){
          const u=k*step-width/2
          f.panel(mesh,u,4.5,1.78,4.5,.09,glass)
          f.panel(mesh,u,10.14,1.64,3.4,.09,glass)
        }
      }
      if(attic&&bottom===21&&width>16){
        for(let j=0;j<10;j++){
          const p=(t:number)=>f.pt(6.91*Math.cos(t),21.6+6.91*Math.sin(t),.09)
          mesh.face(f.pt(0,21.6,.09),p(j*Math.PI/10),p((j+1)*Math.PI/10),glass)
        }
      }
    }
  }
  walls(lower,-1.1,14.29)
  walls(outer,14.25,21,true)
  const drum=Array.from({length:survey.drum.length/2},(_,i)=>survey.drum.slice(i*2,i*2+2))
  walls(drum.filter((_,i)=>i!==4&&i!==5),21,30.65,true)
  for(let k=0;k<10;k++)mesh.box(.215+2.86*(k-4.5),9,30.545,1.17,10.57,1.29,pale)
  mesh.box(.215,14.238,29.316,28.662,.24,5.166,0x756e61)
  mesh.box(.215,1.322,29.34,30.74,4.71,5.18,0x86837d)
  mesh.face([-15,3.67,31.9],[-15,-.38,43.2],[15.45,-.38,43.2],0x988f81,[15.45,3.67,31.9])
  for(const {p} of survey.roofs){
    const verts:P[]=[]
    for(let i=0;i<p.length;i+=3)verts.push([p[i],p[i+2],p[i+1]])
    for(const [a,b,c] of ShapeUtils.triangulateShape(verts.map(([x,,z])=>new Vector2(x,z)),[])){
      mesh.face(verts[c],verts[b],verts[a],0x999486)
    }
  }
  const plate=drum.map(([x,z])=>new Vector2(x,z))
  const flat=(n:number):P=>[drum[n][0],30.65,drum[n][1]]
  for(const [a,b,c] of ShapeUtils.triangulateShape(plate,[]))mesh.face(flat(c),flat(b),flat(a),0xb6ad9b)
  const rows=[0,1,3,6,9,12,15],n=20
  const q=(i:number,j:number):P=>{
    const [y,r]=survey.profile[rows[i]],a=tau*j/n
    return [survey.cx+r*Math.sin(a),y,survey.cz-r*Math.cos(a)]
  }
  for(let k=1;k<rows.length;k++)for(let j=0;j<n;j++){
    mesh.face(q(k-1,j),q(k,j),q(k,j+1),k<4?stone:pale,q(k-1,j+1))
  }
  for(let j=0;j<n;j++)mesh.face(q(rows.length-1,j),[survey.cx,41.2,survey.cz],q(rows.length-1,j+1),pale)
  const distant=mesh.mesh(.031,.81)
  distant.name='Morningside Heights skyline'
  distant.visible=false
  distant.castShadow=false
  const building=model.site.root
  const full=building.children.filter(child=>child!==model.near)
  building.add(distant)
  return (d2:number)=>{
    const far=d2>(distant.visible?920**2:1050**2)
    if(far!==distant.visible){
      for(const child of full)child.visible=!far
      distant.visible=far
    }
    if(far&&'emissive' in distant.material){
      distant.material.emissive.setRGB(.13,.093,.061).multiplyScalar(lightCycle.night.value)
    }
  }
}
