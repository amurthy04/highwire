import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Relief} from '../../src/city/relief'
import {PanelRuns,trim} from '../../src/city/profiles'

test('The relief patch follows real masonry, sash and glass through distance fading',()=>{
  const patch=new Relief()
  const panel=new PanelRuns()
  panel.add(-1.8,0,3.6,0,3.6,0,4,4,1,1,0,1,0xffffff,0)
  const origin=new Vector3(0,0,.4)
  const eye=new Vector3(0,2,3)
  const n=new Vector3(0,0,1)
  const result=trim({kind:'trim',serial:1,x:0,y:2,z:3,quality:'high'},[panel.finish()])
  function apply(r:number){
    patch.begin(origin,n,.4)
    for(const group of result.groups)patch.windows(group.matrix,group.attributes,group.count,eye,new Vector3(r,r,r))
  }
  apply(60)
  assert.ok(Math.abs(patch.at(-1.19,1.03)-.178)<.001)
  assert.equal(patch.at(.081,2.18),0)
  assert.ok(patch.at(-.968,1.25,.04)>.05)
  apply(4)
  const faded=patch.at(-1.19,1.03)
  assert.ok(faded>0&&faded<.178)
  apply(1)
  assert.equal(patch.maximum,0)
})

test('Raised stone on a setback cannot affect the face above or beside it',()=>{
  const patch=new Relief()
  const n=new Vector3(0,0,1)
  const a=new Float64Array([0,0,1,0,.25,20,31,.27, 0,0,1,0,5,28.9,29.08,.319])
  function read(x:number,y:number,z:number){
    patch.begin(new Vector3(x,y,z),n,.4)
    patch.courses(a)
  }
  read(0,28,.4)
  assert.equal(patch.at(-.24,.6),.27)
  assert.equal(patch.at(.33,.6),0)
  assert.equal(patch.at(0,1),.319)
  assert.ok(patch.at(.32,.45,.02,.03,.1)>0)
  read(0,28,.8)
  assert.equal(patch.maximum,0)
  read(0,32,.4)
  assert.equal(patch.maximum,0)
})
