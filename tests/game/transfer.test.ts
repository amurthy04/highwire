import test from 'node:test'
import assert from 'node:assert/strict'
import {exportPatrol,readPatrol} from '../../src/game/transfer'
import {fresh,freshSettings} from '../../src/game/records'
import {PixelBudget} from '../../src/engine/quality'

test('portable progress preserves checkpoints and uses the new Mac settings',()=>{
  const book=fresh()
  book.location={name:'Home',area:'Manhattan',x:100,z:200,dx:.5,dz:0,street:true}
  book.chapter=2;book.chapterStep=2;book.xp=220;book.points=[0,1];book.times.Crosstown=14.19
  const settings=freshSettings();settings.quality='medium';settings.swapMouse=true
  const result=readPatrol(exportPatrol(book),settings)
  assert.deepEqual(result,{...book,settings})
})
test('reject malformed saves before overwriting any progress',()=>{
  for(const extra of [{xp:-20},{tricks:'4'},{chapter:100},{chapterStep:12},{cleared:false},{times:{Crosstown:'x'}},
    {location:{name:'<a>',area:'City',x:0,z:0}},{points:[1.5]}])
    assert.throws(()=>readPatrol(exportPatrol(Object.assign(fresh(),extra)),freshSettings()))
})
test('dynamic resolution responds to sustained misses and ignores isolated stalls',()=>{
  const budget=new PixelBudget('high',false)
  const sample=(n:number,seconds:number)=>Array.from({length:n},()=>budget.tick(seconds)).filter(Boolean).length
  assert.equal(sample(240,1/60),0)
  assert.equal(sample(1,.33)+sample(150,1/60),0)
  assert.equal(sample(120,1/30),1)
  assert.equal(sample(180,1/60),0)
  assert.equal(sample(840,1/60),1)
})
