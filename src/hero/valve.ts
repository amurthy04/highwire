import {
  BufferGeometry, Color, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial,
  Quaternion, Vector3, type Group
} from 'three'
import {SIDES,webSocket,type Pose,type Side} from './pose'
import {SilkFeed} from './feed'

type Ring=[height:number,radius:number,finish:number,axial?:number]
const X=new Vector3(1,0,0),Y=new Vector3(0,1,0)

/**
 * Dimensions in millimetres about the actual origin of a shot. The
 * flexible gasket extends below the palm surface, so the machined lip
 * stays seated when the wrist flexes against the deformed glove.
 */
function outlet(){
  const p:number[]=[],colors:number[]=[],finishes:number[]=[],idx:number[]=[]
  const palette=[
    [0x121621,.64,.10], // rubber
    [0x333b48,.46,.56], // anodized body
    [0x707886,.32,.78],
    [0xe0d8c8,.25,.84], // cut edge
    [0x9c1b20,.43,.43],
    [0x080b0f,.79,.08], // bore
    [0x995c36,.36,.71]
  ].map(([rgb,rough,metal])=>({c:new Color(rgb),rough,metal}))
  const ring=(center:Vector3,axis:Vector3,steps:number,profile:Ring[],squared=1)=>{
    const start=p.length/3
    const a=X.clone().projectOnPlane(axis).normalize(),b=axis.clone().cross(a)
    const edge=(t:number)=>squared===1?t:Math.sign(t)*Math.pow(Math.abs(t),squared)
    for(const [j,[h,r,finish,along=r]] of profile.entries()){
      const {c,rough,metal}=palette[finish]
      // Close each recessed bore with one shared centre. A full ring
      // at radius zero would add a degenerate face at every segment.
      if(!r){
        const hub=p.length/3
        const v=center.clone().addScaledVector(axis,h)
        p.push(v.x,v.y,v.z)
        colors.push(c.r,c.g,c.b)
        finishes.push(rough,metal)
        for(let i=0;i<steps;i++)idx.push(hub-steps+i,hub-steps+(i+1)%steps,hub)
        break
      }
      for(let i=0;i<steps;i++){
        const t=i*2*Math.PI/steps
        const v=center.clone().addScaledVector(a,r*edge(Math.cos(t)))
          .addScaledVector(b,along*edge(Math.sin(t))).addScaledVector(axis,h)
        p.push(v.x,v.y,v.z)
        colors.push(c.r,c.g,c.b)
        finishes.push(rough,metal)
        if(j){
          const left=start+(j-1)*steps+i,right=start+(j-1)*steps+(i+1)%steps
          idx.push(left,right,left+steps,right,right+steps,left+steps)
        }
      }
    }
  }
  ring(new Vector3(0,0,-8.3),Y,24,[
    [-16,6.9,0,10.1],[-12,8.1,0,11.3],[-4,8.6,0,11.3],[-2.9,8.4,0,11.1],
    [-2.3,7.8,1,10.8],[-1.85,7.2,4,10.2],[-1.3,7.2,4,10.1],
    [-1.1,7.2,1,10.1],[-.55,6.75,2,9.8],[-.38,6.4,1,9.5],
    [-.32,5.7,1,8.8],[-.32,0,1,0]
  ],.6)
  // Raised nickel throat, a thin copper seal and a recessed black bore.
  const axis=new Vector3(.08,.556,.831).normalize()
  ring(new Vector3(),axis,28,[
    [-6.3,5.6,1],[-1.9,5.64,1],[-1.75,5.61,2],[-1.56,5.18,0],
    [-1.42,4.87,0],[.86,4.87,2],[1.08,5,3],[1.38,5,3],
    [1.8,4.75,2],[1.91,4.58,2],[1.92,3.92,6],[1.68,3.52,2],
    [.74,3.51,5],[-.24,3.48,5],[-.25,0,5]
  ])
  for(const i of SIDES){
    ring(new Vector3(4.23*i,0,-14.73),Y,12,[
      [-.6,1.18,0],[-.16,1.15,2],[.02,.94,3],[.07,.53,2],[-.26,.42,0],[-.26,0,5]
    ])
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(p,3))
  g.setAttribute('color',new Float32BufferAttribute(colors,3))
  g.setAttribute('finish',new Float32BufferAttribute(finishes,2))
  g.setIndex(idx)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

let users=0
const geometry=outlet()
const material=new MeshStandardMaterial({vertexColors:true})
material.onBeforeCompile=shader=>{
  shader.vertexShader='attribute vec2 finish; varying vec2 vFinish;\n'+
    shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vFinish=finish;')
  shader.fragmentShader='varying vec2 vFinish;\n'+shader.fragmentShader.replace(
    '#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
    roughnessFactor=vFinish.x;
    metalnessFactor=vFinish.y;`)
}

/** Both outlets share a single set of materials and buffers. Align the
 * mount with the rest palm, then carry it on the final limited wrist. */
export class WristValves {
  private readonly mounts
  private disposed=false
  constructor(pose:Pose,parent:Group){
    this.mounts=SIDES.map(side=>{
      const hand=pose.hands.get(side)!
      const up=hand.dorsal.clone().negate()
      const x=up.clone().cross(hand.forward).normalize()
      const rest=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,up,hand.forward))
      const mesh=new Mesh(geometry,material)
      mesh.name=side===1?'Valve R':'Valve L'
      mesh.receiveShadow=true
      mesh.scale.set(.001*side,.001,.001)
      const feed=new SilkFeed(material,side)
      parent.add(mesh,feed.mesh)
      return {mesh,side,rest,end:hand.wrist.node,feed}
    })
    users++
  }
  update(origin:Vector3,lines:readonly {side:Side}[],left:number,right:number,
         sample:(side:Side,amount:number,out:Vector3)=>Vector3){
    for(const {mesh,side,rest,end,feed} of this.mounts){
      webSocket(side,mesh.position).applyMatrix4(end.matrixWorld).sub(origin)
      mesh.quaternion.setFromRotationMatrix(end.matrixWorld).multiply(rest)
      const active=lines[0]?.side===side||lines[1]?.side===side
      feed.update(origin,mesh.quaternion,active?(side<0?left:right):0,sample)
    }
  }
  dispose(){
    if(this.disposed)return
    this.disposed=true
    for(const {mesh,feed} of this.mounts){
      mesh.removeFromParent()
      feed.dispose()
    }
    if(--users)return
    geometry.dispose()
    material.dispose()
  }
}
