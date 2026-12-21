import test from 'node:test'
import assert from 'node:assert/strict'
import {project} from '../../src/geo'
import {district,TRADE_PLAZA} from '../../src/game/places'

test('Exchange Place to Lower Manhattan stays on the Hudson until the Battery Park City seawall',()=>{
  const cross=(lon:number)=>district(project(lon,40.7164))
  assert.equal(cross(-74.0339),'Jersey City')
  assert.equal(cross(-74.0324),'Jersey City')
  for(let lon=-74.0319;lon<=-74.0173;lon+=.0002)assert.equal(cross(lon),'Hudson River',String(lon))
  assert.equal(cross(-74.0169),'Battery Park City')
  assert.equal(district(TRADE_PLAZA),'Financial District')
  assert.equal(district(project(-74.011,40.721)),'Tribeca')
  // Piers and inlets interrupt the banks on both sides of this crossing.
  assert.equal(district(project(-74.0315,40.7169)),'Jersey City')
  assert.equal(district(project(-74.0315,40.7165)),'Hudson River')
  assert.equal(district(project(-74.017,40.713)),'Hudson River')
  assert.equal(district(project(-74.01695,40.714)),'Battery Park City')
})

test('the Hudson follows the bend past Hoboken, Weehawken and the George Washington Bridge',()=>{
  const cross=(lat:number,...lons:number[])=>lons.map(lon=>district(project(lon,lat)))
  assert.deepEqual(cross(40.744,-74.025,-74.022,-74.016,-74.01,-74.007),
    ['Hoboken','Hudson River','Hudson River','Hudson River','Chelsea'])
  assert.deepEqual(cross(40.766,-74.019,-74.01,-73.996),['Weehawken','Hudson River','Hell’s Kitchen'])
  assert.deepEqual(cross(40.85,-73.966,-73.952,-73.945),['Fort Lee','Hudson River','Washington Heights'])
})

test('the upper harbor keeps its islands distinct from open water and both river mouths',()=>{
  const cross=(lat:number,...lons:number[])=>lons.map(lon=>district(project(lon,lat)))
  const bay='New York Harbor'
  assert.deepEqual(cross(40.6895,-74.049,-74.0445,-74.042,-74.018,-74.011),
    [bay,'Liberty Island',bay,'Governors Island',bay])
  assert.deepEqual(cross(40.699,-74.045,-74.042,-74.041,-74.039,-74.037),
    [bay,'Ellis Island',bay,'Ellis Island',bay])
  assert.deepEqual(cross(40.703,-74.025,-74.0126,-74.004),['Hudson River','Financial District','East River'])
  assert.equal(district(project(-74.048,40.7)),'Liberty State Park')
  assert.equal(district(project(-74.073,40.643)),'Staten Island')
})

test('crossing from Manhattan to Hunters Point and Gantry Plaza changes the HUD at the river',()=>{
  const cross=(lon:number)=>district(project(lon,40.7444))
  assert.equal(cross(-73.9762),'Kips Bay')
  for(const lon of [-73.9706,-73.969,-73.966,-73.963,-73.9594])assert.equal(cross(lon),'East River')
  for(const lon of [-73.9588,-73.9561,-73.949])assert.equal(cross(lon),'Long Island City')
  assert.equal(district(project(-73.9574,40.7471)),'Long Island City')
  assert.equal(district(project(-73.9608,40.7407)),'Long Island City')
  assert.equal(district(project(-73.97,40.7494)),'Tudor City')
  assert.equal(district(project(-73.959,40.7358)),'Greenpoint')
})

test('the two East River channels keep Roosevelt Island separate from both banks',()=>{
  const labels=[-73.963,-73.9586,-73.9553,-73.9518,-73.948].map(lon=>district(project(lon,40.756)))
  assert.deepEqual(labels,['Midtown East','East River','Roosevelt Island','East River','Long Island City'])
  assert.equal(district(project(-73.9411,40.7719)),'Roosevelt Island')
  assert.equal(district(project(-73.9411,40.774)),'East River')
})
