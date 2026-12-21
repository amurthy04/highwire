/** Frame a real flight in the game's photo mode via its orbit controls. */
import {writeFile,mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
export async function approach(p) {
 const frame=Number(process.env.FRAME||139)
 const weather=process.env.WEATHER
 if(weather)await p.evaluate(w=>{const g=window.highwire;g.settings.weather=w;g.sky.set(w,true)},weather)
 await p.keyboard.down('Shift')
 if(process.env.INVERT)await p.keyboard.down('g')
 console.log('ACTOR',await p.evaluate(n=>{
   const g=window.highwire
   for(let i=0;i<n;i++)g.tick(1/60,false)
   return [g.motion.mode,g.motion.vel.length(),g.motion.pos.toArray(),g.motion.forward.toArray(),g.motion.anchors?.length]
 },frame))
 await p.keyboard.up('Shift')
 if(process.env.INVERT)await p.keyboard.up('g')
}
export async function profile(p,settings){
 return p.evaluate(a=>{
  const g=window.highwire,c=g.chase
  if(!g.photo)throw Error('Expected photo mode')
  c.beginPhoto(g.motion)
  if(!window.basePose)window.basePose=[c.targetYaw,c.targetPitch,c.targetDistance]
  const [yaw,pitch,distance]=window.basePose
  c.targetYaw=yaw+a.orbit;c.targetPitch=a.pitch;c.targetDistance=a.distance;c.photoFov=a.fov;c.photoRoll=(a.roll||0)*Math.PI/180
  c.photoPan=a.pan||0;c.photoSide=a.side||0
  g.photoAperture=a.aperture??.012
  g.photoExposure=a.exposure||1.09
  g.tick(1/60,false)
  return [c.targetYaw,c.targetPitch,c.targetDistance,g.photoAperture,g.photoExposure,g.motion.mode,c.lens.position.toArray()]
 },settings)
}
export const samples=[
 {orbit:2.55,pitch:.05,distance:3.05,fov:40,roll:6,pan:.13},
 {orbit:3.27,pitch:-.02,distance:3.24,fov:36,roll:-3,pan:.10},
 {orbit:-2.13,pitch:-.09,distance:3.55,fov:34,roll:-7,pan:.08},
 {orbit:1.25,pitch:-.31,distance:3.25,fov:39,roll:7,pan:.12},
 {orbit:-1.45,pitch:.04,distance:3.38,fov:35,roll:-7,pan:.05},
 {orbit:2.88,pitch:-.26,distance:2.57,fov:25,roll:-4,pan:.32},
]
export default async function poses(p){
 const prefix=process.env.PFX||'study',dir='work/captures'
 await mkdir(dir,{recursive:true})
 await approach(p)
 await p.keyboard.press('p')
 await p.waitForSelector('#camera-controls')
 const choices=process.env.VIEWS?JSON.parse(process.env.VIEWS):samples
 for(let i=0;i<choices.length;i++){
   console.log('ANGLE',i,await profile(p,choices[i]))
   const bytes=await p.evaluate(()=>{
      const g=window.highwire;g.film.reset();g.draw(0)
      return g.canvas.toDataURL('image/png').split(',')[1]
   })
   const img=Buffer.from(bytes,'base64')
   assert.ok(img.length>20000)
   await writeFile(dir+'/'+prefix+'-'+i+'.png',img)
 }
}
