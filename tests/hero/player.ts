import {BufferAttribute,BufferGeometry,Group,Line3,MeshStandardMaterial,SkinnedMesh,Vector3} from 'three'
import {Player} from '../../src/hero'
import {suit,model} from './fixture'
import {SkinPalette} from '../../src/hero/skinning'

/** Run the real actor, including joint speed limits, with no WebGL context. */
export function probe(){
  const {root,skeleton}=suit()
  // Pose fits the neck on construction. Reconstruct the original rest
  // positions before handing the skeleton to the production player.
  skeleton.bones.forEach((b,i)=>b.position.fromArray(model.nodes[model.skins[0].joints[i]].translation))
  const geom=new BufferGeometry()
  geom.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0]),3))
  const mesh=new SkinnedMesh(geom,new MeshStandardMaterial())
  mesh.name='SpiderSuit'
  mesh.bind(skeleton)
  const player=new Player(new Group().add(root,mesh))
  const joint=(id:string)=>new Vector3().setFromMatrixPosition(skeleton.getBoneByName(id)!.matrixWorld)
    .applyMatrix4(mesh.matrixWorld)
  const sleeveGap=(side:-1|1)=>{
    const id=side===1?'_R':'_L'
    const mask=new Vector3(0,.041,-.0095).applyMatrix4(skeleton.getBoneByName('head')!.matrixWorld)
      .applyMatrix4(mesh.matrixWorld)
    const gap=(a:Vector3,b:Vector3)=>new Line3(a,b).closestPointToPoint(mask,true,new Vector3()).distanceTo(mask)
    const elbow=joint('lowerarm'+id)
    return Math.min(gap(joint('upperarm'+id),elbow),gap(elbow,joint('wrist'+id)))
  }
  return {player,joint,sleeveGap,sample:()=>new SkinPalette(skeleton),mesh}

}
