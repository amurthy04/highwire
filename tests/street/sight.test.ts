import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {CanopyView,arborDepth,arborMaterial,distantArbors} from '../../src/street/arborLight'

test('The tree opening follows the suit, including an off-centre shoulder view',()=>{
  const view=new CanopyView(),eye=new T.Vector3(-87,15,34),feet=new T.Vector3(-85,10,31)
  view.update(eye,feet)
  const axis=view.treeSight.value
  const endpoint=view.treeEye.value.clone().addScaledVector(new T.Vector3(axis.x,axis.y,axis.z),axis.w)
  assert.ok(endpoint.distanceTo(feet.clone().add(new T.Vector3(0,1.07,0)))<1e-6)
  const first=axis.clone()
  feet.x+=1
  view.update(eye,feet)
  assert.notDeepEqual(axis,first)
  assert.deepEqual(view.treeEye.value,eye)
  view.update(eye,new T.Vector3(eye.x,eye.y-1.07,eye.z))
  assert.equal(axis.w,0)
  view.update(eye,feet.addScalar(80))
  assert.equal(axis.w,0)
  view.update(eye)
  assert.equal(axis.w,0)
})

test('Canopy colour and depth share the same opening without a magnified screen of discarded texels',()=>{
  const atlas=new T.Texture(),clock={value:0},view=new CanopyView()
  const bark=arborMaterial(atlas,atlas,clock,view)
  const far=distantArbors(atlas,clock,view)
  const shadow=arborDepth(atlas,clock,view)
  const programs=[bark,far,shadow].map(mat=>{
    const src=mat===shadow?T.ShaderLib.depth:T.ShaderLib.lambert
    const p={vertexShader:src.vertexShader,fragmentShader:src.fragmentShader,uniforms:{} as Record<string,T.IUniform>}
    mat.onBeforeCompile(p as Parameters<T.Material['onBeforeCompile']>[0],{} as T.WebGLRenderer)
    assert.equal(p.uniforms.treeSight,view.treeSight)
    assert.equal(p.uniforms.treeEye,view.treeEye)
    assert.ok(p.vertexShader.includes('instanceMatrix[3].xyz-treeEye'))
    assert.ok(p.fragmentShader.includes('vTreeDelta.w'))
    assert.doesNotMatch(p.fragmentShader,/floor\(vMapUv\*/)
    const start=p.fragmentShader.indexOf('vec3 toBranch')
    const end=p.fragmentShader.indexOf('discard;',start)
    assert.ok(start>0&&end>start)
    return p.fragmentShader.slice(start,end)
  })
  assert.equal(new Set(programs).size,1)
  for(const material of [bark,far,shadow])material.dispose()
  atlas.dispose()
})
