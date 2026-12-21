import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Mesh,Ray,Vector3} from 'three'
import {gripContact,suffix} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {pullRelease} from '../../src/motion/cast'
import {avenue,block,city,north,still} from '../motion/fixtures'
import {attribute,primitive} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

test('Each shot leaves the cuff, clears the skinned glove and seats between the fingers after impact',()=>{
  const skin=makeProbe(),ray=new Ray(),hit=new Vector3()
  // Include the whole cuff and thumb, even at the A-pose's inboard edge.
  const xyz=attribute(primitive.attributes.POSITION),indices=attribute(primitive.indices)
  const points=new Map<number,Vector3>(),faces:Vector3[]=[]
  for(let i=0;i<xyz.length/3;i++)if(Math.abs(xyz[3*i])>.43)points.set(i,new Vector3())
  for(let i=0;i<indices.length;i+=3){
    const a=points.get(indices[i]),b=points.get(indices[i+1]),c=points.get(indices[i+2])
    if(a&&b&&c)faces.push(a,b,c)
  }
  try{
    for(const kind of ['swing','zip','charge']){
      const m=new Motion(kind==='zip'?city([block(729,-56,-68,112,12,280)]):avenue(36,149,22))
      const {player,mesh,joint}=probe(),shots=new Set<number>(),caught=new Set<number>()
      m.teleport(new Vector3(0,37,0),north)
      m.setVelocity(new Vector3(0,-9,-30))
      m.level=2
      try{
        for(let k=0;k<90&&caught.size<2;k++){
          for(let j=0;j<2;j++)m.update(1/120,{forward:north,move:kind==='swing'?north:still,
            swing:kind==='swing',switchWeb:k===30&&kind==='swing',zip:kind==='zip',boost:kind==='charge'})
          player.update(1/60,m)
          for(const line of m.anchors){
            const side=line.side,key=suffix(side)
            if(line.age<=(line.windup??0)||caught.has(side))continue
            const firing=line.age<line.flight!
            const closed=line.age>=line.flight!+.11
            const start=player.wrist(side,ray.origin)
            ray.direction.subVectors(line.point,start).normalize()
            const outlet=player.root.getObjectByName(side===1?'Valve R':'Valve L')!
            const feed=player.root.getObjectByName(side===1?'Silk feed R':'Silk feed L')
            assert.ok(feed instanceof Mesh)
            if(firing){
              assert.ok(outlet.getWorldPosition(hit).distanceTo(start)<1e-6)
              assert.ok(!feed.visible)
              shots.add(side)
            }else if(closed){
              const grip=joint('finger3-1'+key).lerp(joint('finger3-2'+key),gripContact)
              assert.ok(start.distanceTo(grip)<1e-6)
              assert.ok(feed.visible)
              caught.add(side)
            }
            // Copy the limited, blended joints, including post-pose aim corrections.
            for(const bone of mesh.skeleton.bones)skin.rig.at(bone.name).local.copy(bone.quaternion)
            skin.update()
            for(const [i,v] of points)v.copy(skin.transform(i)).applyMatrix4(mesh.parent!.matrixWorld)
            if(feed.visible){
              // The last ring must meet the free cable even while the
              // palm turns. Average the 12 sides of each fluted ring.
              const pos=feed.geometry.getAttribute('position')
              const center=(i:number)=>{
                const c=new Vector3()
                for(let j=i;j<i+12;j++)c.add(hit.fromBufferAttribute(pos,j))
                return c.multiplyScalar(1/12).applyMatrix4(feed.matrixWorld)
              }
              const segment=new Ray(center(0)),previous=new Vector3()
              assert.ok(segment.origin.distanceTo(outlet.getWorldPosition(hit))<1e-6)
              assert.ok(center(pos.count-12).distanceTo(start)<1e-6)
              for(let j=12;j<pos.count;j+=12){
                const end=center(j),length=end.distanceTo(segment.origin)
                segment.direction.subVectors(end,segment.origin).normalize()
                if(j>12)assert.ok(previous.angleTo(segment.direction)<.5,'kink in the silk feed')
                previous.copy(segment.direction)
                for(let i=0;i<faces.length;i+=3){
                  if(!segment.intersectTriangle(faces[i],faces[i+1],faces[i+2],false,hit))continue
                  if(hit.distanceTo(segment.origin)<=length)
                    assert.ok(hit.distanceTo(start)<.015,'silk cut through the glove before the pinch')
                }
                segment.origin.copy(end)
              }
              // Before the pinch, the joint between the feed and the
              // free span is exposed and must not double back on itself.
              if(start.distanceTo(center(0))<.09)
                assert.ok(previous.angleTo(ray.direction)<.3,'kink where the feed joins the free web')
            }
            for(let i=0;i<faces.length;i+=3){
              if(!ray.intersectTriangle(faces[i],faces[i+1],faces[i+2],false,hit))continue
              // During the catch the thumb crosses the line first. Once
              // closed the glove hides only a few mm at the pinch.
              const d=hit.distanceTo(start)
              const allowance=firing?0:.01
              assert.ok(d>.25||d<allowance,kind+' glove on web at '+d+' m')
            }
          }
        }
        assert.equal(shots.size,2,kind)
        assert.equal(caught.size,2,kind)
      }finally{player.dispose()}
    }
  }finally{skin.palette.depth.dispose()}
})

test('Both lines stay in the closed hands when the wall approach changes the body pose',()=>{
  for(const hz of [24,120]){
    const m=new Motion(city([block(729,-56,-68,112,12,280)]))
    m.teleport(new Vector3(0,52,0),north)
    m.setVelocity(new Vector3(0,-16,-18))
    const {player,joint}=probe(),dt=1/hz,slices=120/hz
    let loaded=false,retracted=false
    try{
      for(let i=0;i<2*hz;i++){
        for(let j=0;j<slices;j++)m.update(dt/slices,{forward:north,move:still,zip:i*dt>=.321})
        player.update(dt,m)
        if(m.mode!=='zip'||(m.wallArrival??Infinity)>.236)continue
        for(const line of m.anchors){
          if(m.phase<=pullRelease(line.age,m.phase,line.flight!)){
            const id=suffix(line.side)
            const grip=joint('finger3-1'+id).lerp(joint('finger3-2'+id),gripContact)
            assert.ok(player.wrist(line.side,new Vector3()).distanceTo(grip)<1e-6)
            loaded=true
          }
          if(m.phase>=.98){
            const feed=player.root.getObjectByName(line.side===1?'Silk feed R':'Silk feed L')!
            assert.ok(!feed.visible)
            retracted=true
          }
        }
      }
      assert.ok(loaded)
      if(hz===120)assert.ok(retracted)
    }finally{player.dispose()}
  }
})
