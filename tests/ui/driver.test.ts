import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PerspectiveCamera,Vector3} from 'three'
import {driverMarker} from '../../src/ui/hud'

function scene(w=960,h=540){
  const camera=new PerspectiveCamera(62,w/h,.1,3000)
  const at=(x:number,y:number,depth:number,lift:number)=>{
    const scale=h*.5*camera.projectionMatrix.elements[5]/depth
    return new Vector3((x-w*.5)/scale,(h*.5-y)/scale-lift,-depth)
  }
  const actor={pos:at(w*.45,h*.36,3.3,1.85),mode:'idle' as const}
  const area={top:Math.max(h<375?80:94,h*.235),bottom:Math.min(h*.665,h-186),waypointX:-Infinity,waypointY:0,edge:false}
  const mark=(x:number,y:number)=>driverMarker(at(x,y,16,1.9),actor,camera,w,h,area)
  return {camera,actor,area,mark}
}

test('facing a driver keeps the marker on the car as the upper story cue crosses it',()=>{
  // Captured approach at 960 × 540, also scaled to the smaller original viewport.
  for(const scale of [1,880/960]){
    const {area,mark}=scene(960*scale,540*scale)
    area.edge=true
    area.waypointY=118.8*scale
    for(const [x,y,pin] of [[474.6,246,555.6],[470.6,207.3,536.3],[466.9,209.3,536.3],[464.8,209.7,536.3]]){
      area.waypointX=pin*scale
      const p=mark(x*scale,y*scale)!
      assert.ok(Math.abs(p.x-x*scale)<.01)
      assert.equal(p.labelX,p.x)
      assert.ok(p.y+26<540*scale*.36,'keep the entire label above the head')
      assert.ok(p.pinY!==undefined&&p.pinY>=76&&p.pinY+64<=p.y,'preserve a separate story cue')
    }
  }
})

test('the text stays on screen while the icon follows a visible car in the HUD margin',()=>{
  const {actor,camera,area,mark}=scene()
  for(const x of [24,936]){
    const p=mark(x,455)!
    assert.ok(Math.abs(p.x-x)<.01)
    assert.ok(p.labelX>=104&&p.labelX<=856)
    assert.equal(p.y,area.bottom)
  }
  assert.equal(mark(-12,245),undefined)
  assert.equal(mark(480,561),undefined)
  assert.equal(driverMarker(new Vector3(0,0,12),actor,camera,960,540,area),undefined)
})

test('a short landscape view can stack an upper bearing between the corner controls',()=>{
  const {area,mark}=scene(667,375)
  area.edge=true
  area.waypointX=367
  area.waypointY=83
  const p=mark(324,138)!
  assert.ok(p.pinY!==undefined&&p.pinY>=30&&p.pinY+64<=p.y)
  assert.ok(p.y+26<129)
})

test('an in-frame route stays fixed and a crowded phone screen yields only during overlap',()=>{
  const {area,mark}=scene()
  area.waypointX=735
  area.waypointY=239
  const stacked=mark(700,264)!
  assert.equal(stacked.pinY,area.waypointY)
  assert.ok(stacked.y+55<=area.waypointY)
  const phone=scene(568,320)
  phone.area.waypointX=202
  phone.area.waypointY=90
  const near=phone.mark(210,149)!
  assert.equal(near.pinY,undefined)
  assert.ok(Math.abs(near.x-210)<.01)
  assert.equal(phone.mark(448,149)?.pinY,90)
})
