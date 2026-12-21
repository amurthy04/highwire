import assert from 'node:assert/strict'
import {test} from 'node:test'
import {freshSettings} from '../../src/game/records'
import {controlGroups} from '../../src/ui/menu'
import {diveHelp} from '../../src/ui/guidance'

test('the controls guide distinguishes an air dodge from a trick and a combat counter',()=>{
  const groups=controlGroups(freshSettings()).flat()
  const binding=(group:string,move:string)=>groups.find(([title])=>title===group)?.[1]
    .find(([label])=>label===move)?.slice(1)
  assert.deepEqual(binding('Air tricks','Air dodge'),['A / D + X','Stick ← / → + B'])
  assert.deepEqual(binding('Air tricks','Barrel roll'),['A / D + T','Stick ← / → + L3'])
  assert.deepEqual(binding('Combat','Dodge to counter'),['X, then F','B, then X'])
})

test('the controls keep the combined dive and explain how to add a catch after a free dive',()=>{
  for(const swingToggle of [false,true]){
    const settings={...freshSettings(),swingToggle}
    const row=controlGroups(settings)[0][0][1].find(([label])=>label==='Dive and auto-catch')
    assert.deepEqual(row?.slice(1),swingToggle?['Hold C + tap Shift','Hold LT + tap RT']:['Hold C + Shift','Hold LT + RT'])
    assert.match(diveHelp(settings,false),swingToggle?/C alone.*tap Shift.*Release C/:/C alone.*hold Shift.*Release C/)
    assert.match(diveHelp(settings,true),swingToggle?/LT alone.*tap RT.*Release LT/:/LT alone.*hold RT.*Release LT/)
    assert.doesNotMatch(diveHelp({...settings,manualSwing:true},false),/low catch|Wings/)
  }
})
