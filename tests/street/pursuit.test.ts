import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3} from 'three'
import {loadTile} from '../../src/geo'
import {StreetGraph} from '../../src/street/paths'
import {makeCell} from '../../src/street/network'
import {Motion} from '../../src/motion'
import {midtown} from '../motion/midtown'
import {Pursuit,PURSUIT_START as start} from '../../src/street/pursuit'
import type {ExitPlan} from '../../src/street/roadside'

const step=1/60
async function setup(){
  const graph=new StreetGraph()
  const world=await midtown(true)
  const original=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  try {
    for(let x=-1;x<=0;x++)for(let z=-1;z<=0;z++)graph.add(makeCell(await loadTile(x,z)))
  }finally{globalThis.fetch=original}
  const hero=new Motion(world)
  const forward=new Vector3(start.dx,0,start.dz).normalize()
  hero.teleport(new Vector3(start.x,world.floor(start.x,start.z),start.z),forward)
  const events:string[]=[],exits:ExitPlan[]=[],witnesses:boolean[]=[]
  const run=Pursuit.launch(graph,hero.pos,[],k=>events.push(k),(_,v)=>witnesses.push(v),x=>exits.push(x))
  assert.ok(run)
  return {graph,hero,events,exits,witnesses,run,forward}
}

test('Real Fifth Avenue swing, held catch and delayed start reach a stop across connected ways',async()=>{
  const {hero,events,exits,witnesses,run,forward}=await setup()
  const roads=new Set<number>()
  const old=new Vector3()
  assert.ok(!run.catchWeb([]))
  let braked=false,witnessedTug=false
  for(let i=0;i<60*26&&!run.finished;i++){
    if(i>=60)hero.update(step,{forward,move:forward,swing:true})
    old.copy(run.van)
    const speed=run.van.speed
    run.update(step,hero.pos,[],true)
    roads.add(run.van.route.road.id)
    assert.ok(old.distanceTo(run.van)<.62,'vehicle jumped across a join')
    if(run.view.phase==='braking')braked=true
    if(run.view.phase==='chase'&&run.van.speed<speed-.1)witnessedTug=true
  }
  assert.ok(roads.size>=3)
  assert.ok(braked&&witnessedTug)
  assert.equal(run.view.phase,'saved')
  assert.equal(run.van.speed,0)
  assert.equal(run.view.perfect,0)
  assert.deepEqual(events,['caught','caught','caught','saved'])
  assert.ok(witnesses.includes(false)&&witnesses.includes(true))
  assert.equal(exits.length,1)
  assert.equal(run.catchWeb([]),false)
})

test('Open beats reward timing, reject spamming, and disallow catches through buildings',async()=>{
  const {run,hero,events,graph}=await setup()
  assert.ok(!run.catchWeb([]))
  run.update(step,hero.pos,[],false)
  assert.deepEqual(events,['miss'])
  const solid=graph.solid.bind(graph)
  graph.solid=()=>true
  for(let i=0;i<151;i++){
    hero.pos.copy(run.van).add(new Vector3(3,2,-7))
    run.update(step,hero.pos,[],false)
  }
  assert.ok(run.view.ready&&!run.view.inReach)
  assert.ok(!run.catchWeb([]))
  graph.solid=solid
  let taps=0
  for(let i=0;i<900&&!run.finished;i++){
    hero.pos.copy(run.van).add(new Vector3(1,3,-6))
    run.update(step,hero.pos,[],false)
    if(run.view.ready&&run.view.inReach&&run.view.window<=.55&&run.catchWeb([])){
      taps++
      assert.equal(run.catchWeb([]),false)
    }
  }
  assert.equal(taps,3)
  assert.equal(run.view.perfect,3)
  assert.equal(events.filter(v=>v==='saved').length,1)
})

test('Giving up, timing out or evicting an active road never awards a rescue',async()=>{
  for(const reason of ['idle','expired','evicted']){
    const {run,events,graph,hero,exits}=await setup()
    if(reason==='evicted')for(const c of graph.cells.values())graph.remove(c)
    for(let i=0;i<1800&&!run.finished;i++){
      if(reason==='expired')hero.pos.copy(run.van)
      run.update(step,hero.pos,[],reason==='idle')
    }
    assert.ok(run.finished)
    assert.deepEqual(events,['lost'])
    assert.equal(exits.length,0)
    if(reason==='expired')assert.equal(run.view.remaining,0)
  }
})

test('A missing dispatch road or remote launch request cannot spawn a van',async()=>{
  const {graph,hero}=await setup()
  const noop=()=>{}
  assert.equal(Pursuit.launch(new StreetGraph(),hero.pos,[],noop,noop,noop),null)
  assert.equal(Pursuit.launch(graph,new Vector3(),[],noop,noop,noop),null)
})
