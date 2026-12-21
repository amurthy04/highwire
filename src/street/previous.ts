import * as T from 'three'

// Instance slots are compacted every tick. Match the *actor* and store a
// projection already combined on the CPU so a millimetre of motion is still
// resolvable at the ends of the state map.
export class PriorInstances {
  private keys=new Map<number,number>()
  private inverse=new T.Matrix4()
  private world=new T.Matrix4()
  private model=new T.Matrix4()
  private matrix=new T.Matrix4()
  readonly rowData:Float32Array
  private rows=0
  constructor(readonly width:number,readonly capacity:number){
    this.rowData=new Float32Array(width*4*capacity)
  }
  index(key:number){
    if(!Number.isFinite(key))return -1
    return this.keys.get(key)??-1
  }
  reset(camera:T.PerspectiveCamera) {
    this.keys.clear()
    this.rows=0
    this.inverse.copy(camera.matrixWorldInverse)
  }
  add(camera:T.PerspectiveCamera,mesh:T.InstancedMesh,slot:number,key:number){
    if(!Number.isFinite(key)||this.rows>=this.capacity)return -1
    if(this.keys.has(key)){
      // An ambiguous ID should use regular depth history, not its neighbour.
      this.keys.set(key,-1)
      return -1
    }
    const row=this.rows++
    this.keys.set(key,row)
    mesh.getMatrixAt(slot,this.model)
    this.world.multiplyMatrices(mesh.matrixWorld,this.model)
    this.matrix.multiplyMatrices(this.inverse,this.world).premultiply(camera.projectionMatrix)
    this.matrix.toArray(this.rowData,row*this.width*4)
    return row*this.width*4
  }
}

export const previousInstance=/* glsl */`
uniform highp sampler2D oldPlacement;
mat4 oldProjection(int k){
  return mat4(texelFetch(oldPlacement,ivec2(0,k),0),texelFetch(oldPlacement,ivec2(1,k),0),
    texelFetch(oldPlacement,ivec2(2,k),0),texelFetch(oldPlacement,ivec2(3,k),0));
}
`

// A proxy owns its material and instance buffer. Keep source buffers and
// all attributes (including garment/wheel controls) under their normal owner.
export function velocityView(source:T.InstancedMesh,material:T.ShaderMaterial){
  const view=new T.InstancedMesh(source.geometry,material,source.instanceMatrix.count)
  view.matrixAutoUpdate=false;view.matrixWorldAutoUpdate=false
  view.frustumCulled=false;view.visible=false
  view.instanceMatrix.setUsage(T.DynamicDrawUsage)
  return view
}

export function prepareView(source:T.InstancedMesh,view:T.InstancedMesh){
  const visible=source.visible&&source.count>0&&!!source.parent
  view.visible=visible
  if(!visible)return false
  view.count=source.count
  view.instanceMatrix.array.set(source.instanceMatrix.array.subarray(0,view.count*16))
  view.instanceMatrix.clearUpdateRanges()
  view.instanceMatrix.addUpdateRange(0,view.count*16)
  view.instanceMatrix.needsUpdate=true
  view.matrixWorld.copy(source.matrixWorld)
  return true
}
