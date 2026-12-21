import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
export default async function(p, shot){
 const name=process.env.PFX||'contact'
 const snap=+(process.env.FOCUS||0)
 const records=[]
 if(process.env.PERCH){
   await p.evaluate(()=>{const g=window.highwire;g.film.reset();for(let i=0;i<2;i++)g.tick(1/60,true)})
   await shot(name+'-perch')
 }
 await p.keyboard.down('Shift')
 const sample=async (start,end)=>p.evaluate(([start,end])=>{
   const g=window.highwire,m=g.motion,V=m.pos.constructor
   const capture=[]
   for(let f=start;f<=end;f++){
     g.tick(1/60,false)
     const a=m.anchors[0]
     if(!a)continue
     const mesh=g.hero.mesh
     const hand=g.hero.wrist(a.side,new V()),other=g.hero.wrist(-a.side,new V())
     const axis=a.point.clone().sub(hand).normalize()
     const get=(s,i)=>new V().setFromMatrixPosition(mesh.skeleton.getBoneByName('finger'+i+'-1'+(s===1?'_R':'_L')).matrixWorld).applyMatrix4(mesh.matrixWorld)
     const origin=(a.side===1?g.lines.right:g.lines.left).mesh.position.distanceTo(hand)
     const distances=pt=>{
      const gap=pt.clone().sub(hand),along=gap.dot(axis),radial=gap.addScaledVector(axis,-along).length()
      return [radial,along].map(v=>Math.round(v*1000))
     }
     const [free,lead]=[-a.side,a.side].map(s=>get(s,3))
     const [away,up]=distances(free)
     capture.push({frame:f,side:a.side,age:+a.age.toFixed(3),mode:m.mode,tension:+a.tension.toFixed(3),speed:Math.round(m.vel.length()*3.6),
       clock:{...g.hero.clock},relativeAnchor:a.point.clone().sub(m.pos).toArray(),anchorLength:a.length,velocity:m.vel.toArray(),forward:m.forward.toArray(),origin,away,up,freeWrist:distances(other),leadKnuckle:distances(lead),knuckles:Math.round(free.distanceTo(lead)*1000)})
   }
   return capture
 },[start,end])
 if(snap){
  records.push(...await sample(1,snap))
  await p.evaluate(()=>{const g=window.highwire;g.film.reset();g.draw(1/60);g.draw(1/60)})
  await shot(name+'-catch')
 }
 records.push(...await sample(snap+1,222))
 await p.keyboard.up('Shift')
 await writeFile('work/'+name+'-grip.json',JSON.stringify(records,null,2))
 console.log('Web samples',records.length,'Max wrist to rendered cable error, m',Math.max(...records.map(r=>r.origin)))
 console.log('Closest second hand, mm',records.filter(r=>r.age>.35).sort((a,b)=>a.away-b.away)[0])
 assert.ok(records.length>45)
 assert.ok(records.every(r=>r.origin<.002))
}
