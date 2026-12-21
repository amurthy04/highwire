import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,ShaderLib,Vector3,type WebGLProgramParametersWithUniforms} from 'three'
import {movement} from '../../src/hero/movement'
import {ContactShade} from '../../src/hero/occlusion'
import {resetScratch,SIDES,suffix} from '../../src/hero/pose'
import {motion,suit} from './fixture'

test('Sleeve occlusion follows the blended elbow, cuff and glove through a loaded inversion',()=>{
  const {rig,root,skeleton}=suit()
  const shade=new ContactShade(skeleton)
  const shader={...ShaderLib.standard,uniforms:{}} as WebGLProgramParametersWithUniforms
  shade.setup(shader)
  const joints=shader.uniforms.hSleeves.value as Float32Array
  const yaw=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),1.24)
  const actual=new Vector3(),expected=new Vector3()
  const line={side:1 as const,age:1.52,tension:.88,length:55,point:new Vector3(18,50,-18),buildingId:1}
  const state=motion({mode:'swing',grounded:false,anchors:[line],vel:new Vector3(0,-14,-28)})
  for(let k=0;k<=64;k+=4){
    resetScratch()
    state.age=line.age=1.52+k/60
    movement(rig,state,{time:state.age,stride:0,heading:0,bank:0,previousSide:1,
      pullIntent:Math.min(1,k/24,(64-k)/18),curl:Math.min(1,k/32,(64-k)/24)})
    rig.apply(1,1/60)
    root.updateMatrixWorld(true)
    shade.update(yaw,rig.orientation)
    assert.equal(shader.uniforms.hSleeves.value,joints)
    for(const [i,side] of SIDES.entries()){
      const start=i*12
      for(const [j,name] of ['lowerarm','wrist','finger3-1'].entries()){
        actual.fromArray(joints,start+4*j)
        expected.setFromMatrixPosition(rig.at(name+suffix(side)).node.matrixWorld)
        assert.ok(actual.distanceTo(expected)<1e-6)
      }
      const cuff=joints[start+7]
      assert.ok(cuff>.02&&cuff<joints[start+3]&&cuff<joints[start+11])
    }
  }
})
