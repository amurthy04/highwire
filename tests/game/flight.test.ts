import test from 'node:test'
import assert from 'node:assert/strict'
import {PixelBudget} from '../../src/engine/quality'
import {PICKS,district} from '../../src/game/places'

test('Map and HUD agree at the perch, tower, bridge and campus launch points',()=>{
  for(const spot of PICKS.filter(p=>['Midtown perch','Empire State Building','Chrysler Building','Times Square','Brooklyn Bridge',
    'Grand Central Terminal','Columbia University','New York University','Cornell University','Princeton University'].includes(p.name))){
    assert.equal(district(spot),spot.area.split(',')[0],spot.name)
  }
})

test('Cinematic auto quality keeps the full resolution at 30 fps and drops a full step on sustained overload',()=>{
  const budget=new PixelBudget('high',false,true)
  const sample=(n:number,seconds:number)=>Array.from({length:n},()=>budget.tick(seconds)).filter(Boolean).length
  assert.equal(sample(360,1/30),0)
  assert.equal(sample(1,.244)+sample(120,1/30),0)
  assert.equal(sample(66,1/15),1)
  assert.equal(budget['scale'],.85)
  assert.equal(sample(45,1/15),0)
  assert.equal(sample(70,1/15),1)
  assert.equal(budget['scale'],.75)
  budget.reset()
  assert.equal(budget['scale'],1)
})
