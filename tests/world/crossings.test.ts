import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh, Vector3 } from 'three'
import { alongSpan, BRIDGES, mainBridge, removeBridgeFootprints, spanGrade, type Span } from '../../src/bridges'
import { emptyTile } from '../../src/geo/codec'
import { raycast, surfaceHeight } from '../../src/motion'
import { streamedCrossing } from '../../src/world/landmarks/crossings'
import { SpatialIndex } from '../../src/world/spatial'

const point=(b:Span,u:number,v:number,h:number)=>{
  const q=alongSpan(b,u,v)
  return new Vector3(q.x,h,q.z)
}

test('Every bridge has a continuous sloped roadway, an open channel and unique elevated geometry',()=>{
  const ids=new Set<number>()
  for(const b of BRIDGES){
    const index=new SpatialIndex()
    const item=streamedCrossing(b)
    const {site}=item
    try{
      assert.equal(site.root.children.length,1)
      const surface=(site.root.children[0] as Mesh).geometry
      const vertices=surface.getAttribute('position')
      assert.ok(surface.getIndex()!.count/3<12000)
      assert.ok(vertices.count>2500)
      assert.ok(vertices.array.every(Number.isFinite))
      assert.ok(surface.getIndex()!.array.every(n=>n<vertices.count))
      for(const shape of site.forms) {
        assert.ok(!ids.has(shape.id))
        ids.add(shape.id)
        assert.ok(shape.height>shape.base,b.name+' has an inverted object')
        if(shape.roofY){
          assert.ok(shape.roofY.every(y=>y>shape.base&&y<=shape.height+.00001))
          assert.equal(shape.roofY.length,shape.points.length/2)
        }
        const p=shape.points
        let area=0
        for(let j=0,k=p.length-2;j<p.length;k=j,j+=2){
          area+=p[k]*p[j+1]-p[k+1]*p[j]
        }
        assert.ok(area>0,b.name+' winding must be CCW')
      }
      index.register(item,site.forms)
      const road=b.width*.22
      for(let j=-24;j<=24;j++){
        const u=b.length*.475*j/24
        const p=alongSpan(b,u,road)
        const h=spanGrade(b,u)
        const collision=surfaceHeight(index,p.x,p.z,h+.35)
        assert.ok(Math.abs(h-collision)<.011,b.name+' road profile differs at '+u)
        assert.ok(Math.abs(h-mainBridge(p.x,p.z,b.ux,b.uz))<.001)
        assert.equal(mainBridge(p.x,p.z,-b.uz,b.ux),0)
      }
      const h=b.deck
      const surfaceHit=raycast(index,point(b,0,road,h+4.2),point(b,0,road,h-15))
      assert.ok(surfaceHit&&Math.abs(surfaceHit.point.y-h)<.02)
      assert.equal(raycast(index,point(b,0,-b.width,h-15),point(b,0,b.width,h-15),.42),null)
      const throughDeck=raycast(index,point(b,0,road,h-16),point(b,0,road,h+1))
      assert.ok(throughDeck&&throughDeck.point.y<h-1)
      const foot=point(b,0,road,h)
      index.unregister(item)
      assert.equal(index.query(foot.x,foot.z,80).length,0)
    } finally {item.dispose?.();site.dispose()}
  }
})

test('Brooklyn promenade passes through the tower and the Gothic piers remain solid',()=>{
  const b=BRIDGES.find(c=>c.kind==='stone')!
  const index=new SpatialIndex()
  const model=streamedCrossing(b)
  index.register(model,model.site.forms)
  try{
    for(const direction of [-1,1]){
      const x=b.main*.5*direction,h=spanGrade(b,x)
      const cross=(v:number,dy:number)=>raycast(index,point(b,x-15,v,h+dy),point(b,x+15,v,h+dy),.41)
      assert.equal(cross(0,3),null)
      assert.equal(cross(-7,3),null)
      assert.equal(cross(7,3),null)
      assert.ok(cross(2.45,3))
      assert.ok(cross(7,40))
      const p=alongSpan(b,x)
      assert.ok(Math.abs(surfaceHeight(index,p.x,p.z,h+3.1)-h-1.38)<.01)
      assert.ok(surfaceHeight(index,p.x,p.z)>b.peak-.2)
    }
  }finally{index.unregister(model);model.dispose?.();model.site.dispose()}
})

test('Bridge tower overrides preserve unrelated mapped buildings',()=>{
  const tile=emptyTile(-2,9,'detail')
  const building={id:2139162773,kind:'other' as const,base:0,height:83,points:[-1,0,0,1,1,0]}
  tile.buildings.push(building,{...building,id:442})
  const result=removeBridgeFootprints(tile)
  assert.deepEqual(result.buildings.map(b=>b.id),[442])
  assert.equal(tile.buildings.length,2)
})
