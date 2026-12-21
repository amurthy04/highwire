import { BLACK, CHROME, GAP, IRON, STEEL, TUNGSTEN, ZERO, lamp, paint } from './forge'
import type { Forge } from './forge'
import type { Rig } from './skeleton'
import { bolt, duct, optic, rotor } from './hardware'
import { clamp } from '../actors'

const SHELL = paint(0xbac5c9)
const BEACON = 0xff4324
const RED = lamp(BEACON,2.3)
const ALERT = paint(0x9e2e1b)

function body(b: Forge) {
  b.loft([
    [-.196,.162,.195],[-.159,.256,.239],[.006,.293,.275],
    [.119,.289,.251],[.183,.237,.215],[.22,.167,.175],
  ], IRON,16,.68)
  b.plate([[-.276,.087],[-.189,.192],[-.064,.216],[.064,.216],[.189,.192],
    [.276,.087],[.198,.064],[0,.126],[-.198,.064]],.254,.442,SHELL,.012)
  b.plate([[-.137,.196],[-.07,.225],[.07,.225],[.137,.196],[.082,.152],[-.082,.152]],
    .267,.487,ALERT,.006)
  b.plate([[-.222,-.115],[-.136,-.196],[.136,-.196],[.222,-.115],[.126,-.121],[0,-.147],[-.126,-.121]],
    .256,.408,TUNGSTEN,.01)
  optic(b,[0,-.012,.275],.151,BEACON,false)
  for(const s of [-1,1]) b.at(ZERO,ZERO,()=>{
    b.plate([[.16,.049],[.241,.064],[.261,.017],[.213,-.103],[.154,-.076]],
      .267,.225,STEEL,.008)
    b.rod([.205,.008,.267],[.205,.008,.293],.044,BLACK,8,.035)
    b.rod([.205,.008,.293],[.205,.008,.302],.022,RED,8)
    bolt(b,[.2,-.063,.268],.011)
    b.rod([.214,.011,-.047],[.483,.026,-.035],.083,IRON,8,.067)
    b.rod([.321,.022,-.041],[.392,.024,-.037],.092,TUNGSTEN,8,.087)
    b.rod([.219,.135,-.142],[.237,.33,-.214],.019,BLACK,7,.009)
    b.rod([.237,.33,-.214],[.241,.369,-.222],.01,RED,6)
    b.rod([.18,-.096,-.054],[.23,-.261,.035],.024,CHROME,8)
    b.rod([.23,-.261,-.073],[.23,-.261,.139],.021,BLACK,7)
    b.plate([[.124,.065],[.348,.205],[.397,.204],[.315,.032],[.137,-.037]],-.18,.074,SHELL,.009)
  },[s,1,1])
  b.rod([0,-.167,.101],[0,-.196,.101],.089,GAP,12)
  b.rod([0,-.196,.101],[0,-.21,.101],.054,RED,12)
  b.box([0,.046,-.25],[.29,.112,.08],BLACK,.012)
  for (let i=-2;i<=2;i++) b.rod([i*.047,.014,-.298],[i*.047,.081,-.298],.009,i?TUNGSTEN:RED,6)
}

export function buildSentry(rig: Rig) {
  const frame = rig.part(rig.root, 'Sensor', ZERO, body)
  const fans = [-1,1].map(s=>{
    const pod = rig.part(frame, 'Intake', [s*.614,.036,-.069], b=>{
      duct(b,.287,SHELL,BEACON,false)
      for(const side of [-1,1]) b.rod([0,0,-.045],[side*.231,0,-.055],.0165,IRON,7)
    })
    const fan = rig.part(pod,'Impeller',ZERO,b=>rotor(b,.287,7,BEACON))
    rig.emitter(pod,[0,0,-.09],'jet',.063)
    return {pod,fan,s}
  })
  rig.emitter(frame,[0,-.012,.322],'eye',.124)
  // Outermost rotor blades detach first, then the ducts, then the sensor.
  rig.breakable.push(fans[0].fan,fans[1].fan,fans[0].pod,fans[1].pod,frame)
  rig.animate = e=>{
    const t=e.elapsed
    const firing=e.behavior==='attack'?1-clamp(e.age*4):0
    // Let the fist meet the sensor before the chassis pitches and drops.
    // Vertical knockback rotates the nose through the direction of the hit.
    const stun=e.behavior==='stunned'?Math.min(clamp(e.age/.17)**2,clamp(e.stun*2.7)):0
    const recoil=e.recoil
    frame.position.y=.037*Math.sin(5.6*t)+.032*e.charge-.12*stun
    frame.rotation.set(.11-e.pitch-(.19+.23*clamp(e.push.y/11,-1,1))*recoil+.36*stun-.26*firing,
      .041*Math.sin(4.2*t), e.bank+.071*Math.sin(3.1*t)+recoil*.21+stun*.64)
    for(const {pod,fan,s} of fans){
      pod.rotation.set(-1.27 + .24*e.charge + s*.057*Math.sin(t*4),s*.13,0)
      fan.rotation.z=t*s*(stun?.8:33)
    }
  }
}
