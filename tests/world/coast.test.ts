import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Mesh,PerspectiveCamera,Raycaster,Scene,Texture,TextureLoader,Vector3,type WebGLRenderer} from 'three'
import {loadTerrain,terrain,waterDatum,elevateTile,coastAt} from '../../src/terrain'
import {loadCoast} from '../../src/coast'
import {loadTile,project} from '../../src/geo'
import {SpatialIndex} from '../../src/world/spatial'
import {Motion} from '../../src/motion'
import {Water} from '../../src/world/water'

async function disk(run:()=>Promise<void>){
  const previous=globalThis.fetch
  try{
    globalThis.fetch=async url=>new Response(new Uint8Array(await readFile('public'+url)))
    await run()
  }finally{globalThis.fetch=previous}
}

test('The Hudson and East River have level tides with the original pier and inland lake grades intact',()=>disk(async()=>{
  const world=new SpatialIndex()
  const reservoir=project(-73.962,40.785),cayuga=project(-76.52,42.5)
  for(const [x,z,wet,ground,datum] of [
    [-3826,3657,true,6.791,0],[-3826,3480,false,5.301,5.301],
    [2091,-603,true,8.436,0],[2296,-601,false,3.77,3.77],
    [reservoir.x,reservoir.z,true,37,37],[cayuga.x,cayuga.z,true,116,116]
  ] as const){
    await loadTerrain(x,z)
    const tile=elevateTile(await loadTile(Math.floor(x/512),Math.floor(z/512)))
    world.add(tile)
    assert.equal(world.water(x,z),wet)
    assert.ok(Math.abs(terrain(x,z)-ground)<.002)
    assert.ok(Math.abs(waterDatum(x,z)-datum)<.002)
    assert.ok(Math.abs(world.floor(x,z)-datum-(wet?.225:.135))<.002)
    world.remove(tile)
  }
}))

test('The East River render and reflected camera agree with the waterline beside a high quay',()=>disk(async()=>{
  const scene=new Scene()
  await loadTerrain(2267,-601)
  const tile=await loadTile(4,-2)
  const load=TextureLoader.prototype.loadAsync
  TextureLoader.prototype.loadAsync=async()=>new Texture()
  let river:Water
  try{river=new Water(scene,'high')}
  finally{TextureLoader.prototype.loadAsync=load}
  await river.ready
  river.add(tile)
  const mesh=scene.getObjectByName('Harbors, rivers and lakes')!.children[0] as Mesh
  const probe=new Raycaster(new Vector3(2267,18,-601),new Vector3(0,-1,0))
  const surface=probe.intersectObject(mesh)[0]
  assert.ok(surface&&Math.abs(surface.point.y-.22)<.001)
  const camera=new PerspectiveCamera(55,16/9,.12,6400)
  camera.position.set(2118,2,-601)
  camera.lookAt(2296,2,-601)
  let mirrorY=Infinity
  const renderer={shadowMap:{autoUpdate:true},getRenderTarget:()=>null,setRenderTarget(){},
    render(_:Scene,view:PerspectiveCamera){mirrorY=view.position.y}}
  river.update(1/60,new Vector3(2118,.225,-601),camera,renderer as unknown as WebGLRenderer,false)
  assert.ok(Math.abs(mirrorY+1.56)<.001)
  river.dispose()
}))

test('Planing into a raised bulkhead flows into a wall run and a vault without a height snap',()=>disk(async()=>{
  for(const [x,z,dx,dz] of [[-3826,3457,0,1],[2267,-601,1,0],[1944,-601,-1,0]]){
    await loadTerrain(x,z)
    const world=new SpatialIndex()
    const tile=elevateTile(await loadTile(Math.floor(x/512),Math.floor(z/512)))
    world.add(tile)
    const cuts=coastAt(x,z)
    assert.ok(cuts&&cuts.walls.length>0&&cuts.dry.length>0)
    const walls=world.query(x,z,25).filter(b=>b.anchorable===false)
    assert.ok(walls.some(b=>b.height>3))
    for(const hz of [30,60,120]){
      const m=new Motion(world),f=new Vector3(dx,0,dz)
      m.teleport(new Vector3(x,world.floor(x,z),z),f)
      m.setVelocity(f.clone().multiplyScalar(14.5))
      const modes=new Set<string>()
      let dry=false
      for(let i=0;i<hz*2.5;i++){
        const h=m.pos.y
        m.update(1/hz,{move:f,forward:f})
        assert.ok(Math.abs(m.pos.y-h)<22/hz, 'discontinuous water exit at '+hz+' Hz')
        modes.add(m.mode)
        if(!world.water(m.pos.x,m.pos.z))dry=true
        if(dry&&modes.has('vault'))break
      }
      assert.ok(dry&&modes.has('skim')&&modes.has('wallrun')&&modes.has('vault'))
    }
    world.remove(tile)
    assert.equal(world.query(x,z,25).length,0)
  }
}))

test('A damaged or absent tidal mesh raises a loading error',async()=>{
  const previous=globalThis.fetch
  try{
    globalThis.fetch=async()=>new Response('missing',{status:404})
    await assert.rejects(loadCoast(0,0),/Missing tidal shoreline/)
    globalThis.fetch=async()=>new Response(new Uint8Array([0,1,2,3]))
    await assert.rejects(loadCoast(0,0))
  }finally{globalThis.fetch=previous}
})
