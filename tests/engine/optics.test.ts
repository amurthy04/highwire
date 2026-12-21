import test from 'node:test'
import assert from 'node:assert/strict'
import {FocusPull} from '../../src/engine/optics'
import {freshSettings} from '../../src/game/records'
test('Cinematic optics balance two actors in reciprocal metres',()=>{
  const lens=new FocusPull()
  lens.track(1/60,2.1,5,0,43,0,1)
  assert.ok(lens.focus>2.1&&lens.focus<5)
  for(const z of [2.1,5])assert.ok(Math.abs(1/z-1/lens.focus)*lens.aperture<.00085)
  const slow=lens.aperture
  lens.track(0,2.1,5,50,80,0,0,true)
  assert.ok(lens.aperture<slow)
})
test('Focus changes without a step as a swing goes past a nearby wall',()=>{
  const lens=new FocusPull().track(1/60,4.35,0,40,65,0)
  assert.ok(Math.abs(lens.focus-4.35)<.0001)
  lens.track(1/60,1.92,0,20,65,0)
  assert.ok(lens.focus<4.35&&lens.focus>1.92)
  for(let i=0;i<90;i++)lens.track(1/60,1.92,0,20,65,0)
  assert.ok(Math.abs(lens.focus-1.92)<.0001)
  lens.track(1/120,2.15,0,0,58,0,0,true)
  assert.equal(lens.focus,2.15)
  lens.clear()
  lens.track(0,0,-1,0,66,0)
  assert.ok(Number.isFinite(lens.aperture)&&lens.focus>0)
})
test('New patrols use the full weather cycle, shutter and lens',()=>{
  const s=freshSettings()
  assert.ok(s.blur&&s.focus&&s.weather==='cycle')
})
