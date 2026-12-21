import { Group, Mesh } from 'three'
import { ZERO } from './forge'
import type { Rig } from './skeleton'
import { hood, mask, rollMask } from './mask'
import { mountCloak } from './royal-cloak'
import { armPlate, gauntlet, palm, digits, thigh, shin, boot } from './regalia'
import { belt, medallion, shell } from './mantle'
import { articulate } from './hand'
import { tabard, tailor } from './tabard'
import { clamp } from '../actors'

interface Limb {
  s: number
  arm: Mesh
  elbow: Mesh
  wrist: Mesh
  fingers: Mesh
  leg: Mesh
  knee: Mesh
  foot: Mesh
  grip: ReturnType<typeof articulate>
  drape: ReturnType<typeof tailor>
}

function limb(rig: Rig, torso: Group, hips: Group, s: number): Limb {
  const mirror = rig.node(torso, ZERO, s < 0)
  const clasp = rig.part(mirror, s>0?'Signet':'Disc', [.207,.322,.205], b=>medallion(b,s>0))
  // The armor support hull includes both castings.
  clasp.name = 'doom/Disc'
  clasp.rotation.set(-.24,.37,.044)
  const arm = rig.part(mirror, 'Pauldron', [.308,.326,0], armPlate)
  const elbow = rig.part(arm, 'Gauntlet', [0,-.375,0], gauntlet)
  const wrist = rig.part(elbow, 'Palm', [0,-.348,0], palm)
  const fingers = rig.part(wrist, 'Fingers', [0,-.097,0], digits)
  rig.emitter(wrist, [-.068,-.06,0], 'palm', .108)
  const lower = rig.node(hips, ZERO, s < 0)
  const leg = rig.part(lower, 'Thigh', [.126,-.218,0], thigh)
  const knee = rig.part(leg, 'Greave', [0,-.491,0], shin)
  const foot = rig.part(knee, 'Boot', [0,-.482,0], boot)
  rig.emitter(foot, [0,-.184,-.029], 'jet', .067)
  const panel = rig.part(lower, 'Tabard', ZERO, tabard)
  return { s, arm, elbow, wrist, fingers, leg, knee, foot,
    grip:articulate(rig,fingers), drape:tailor(rig,panel,s) }
}

/** Adapted from the user's uploaded Doctor Doom references. All mesh parts are authored here. */
export function buildSovereign(rig: Rig) {
  const root = rig.root
  const torso = rig.node(root)
  const hips = rig.node(root)
  rig.part(torso, 'Brigandine', ZERO, shell)
  rig.part(hips, 'Belt', ZERO, belt)
  const head = rig.node(torso, [0,.468,.023])
  rig.part(head, 'Mask', ZERO, mask, rollMask)
  rig.part(head, 'Hood', ZERO, hood)
  head.scale.set(.92,.94,.96)
  const limbs = [-1,1].map(s => limb(rig, torso, hips, s))
  const cloak = mountCloak(rig, torso, hips, limbs)
  for (const s of [-1,1]) rig.emitter(head, [s*.045,.157,.143], 'eye', .028)

  // Limit angular velocity as cast shapes change, e.g. a web interruption
  // immediately after an overhead attack. Keep contact poses frame-rate stable.
  const joints=limbs.flatMap(m=>[m.arm,m.elbow,m.wrist,m.fingers,m.leg,m.knee,m.foot])
  const previous=joints.map(j=>j.quaternion.clone())
  const grip=[0,0]
  let posed=false, flight=0
  rig.animate = (e,dt) => {
    const t = e.elapsed
    const attacking = e.behavior === 'attack'
    const finale = e.behavior === 'finisher'
    const collapse = finale ? clamp((e.age - 1.22) / .58) : 0
    const captured = finale ? clamp(e.age * 2) : 0
    const command = attacking ? 1 : e.charge*e.charge*(3-2*e.charge)
    const flinch = Math.sin(e.recoil * Math.PI * .8) + collapse
    const rush = e.threat === 'ram' && attacking ? Math.sin(clamp(e.age/.51)*Math.PI) : 0
    const stun = e.behavior === 'stunned' ? clamp(e.stun * 2) : 0
    const breath = Math.sin(t * 1.96)
    const dominant = e.pattern % 2 ? -1 : 1
    const dual = e.threat === 'wave' || e.threat === 'rift' || e.threat === 'summon'
    const handCast = attacking ? Math.sin(clamp(e.age * 3) * Math.PI) : 0
    const overhead=e.threat==='lightning'||e.threat==='summon'
    const brace=e.threat==='ram' ? command : 0
    const sweep=e.threat==='wave'?command : 0
    const drift = .024*Math.sin(.93*t)
    const step = .106*Math.sin(.83*t)-.088
    const forward = Math.sin(e.yaw)*(e.velocity.x+e.push.x)+Math.cos(e.yaw)*(e.velocity.z+e.push.z)
    flight += (clamp(forward*.096+1.1*rush,-.86,1)-flight)*(1-Math.exp(-dt*6.8))
    const impact = clamp((e.impactOffset.x*Math.cos(e.yaw)-e.impactOffset.z*Math.sin(e.yaw))*3,-1,1)*flinch
    // Weight shifts before the dominant hand releases. A struck shoulder
    // rolls away while the hips continue to carry the previous heading.
    const load = .094*Math.sin(command*Math.PI)
    torso.rotation.set(.019+.016*breath-.143*flinch+.214*stun+.436*rush+.19*captured+.117*flight-load,
      .082+.054*Math.sin(.7*t)-dominant*(command*.201+.11*handCast)+.153*impact,
      e.bank*.4+drift+collapse*.42+.083*impact)
    torso.position.y=.006*breath-collapse*.42-.13*load
    torso.position.z=-.069*flinch
    hips.rotation.set(.022+.184*rush+.047*flight,-.058-.042*Math.sin(.7*t)+.052*command*dominant,e.bank*.31)
    hips.position.y=-collapse*.39
    head.rotation.set(.049-.68*e.pitch+.013*breath+.176*stun-.102*flinch-.062*command-.06*flight,
      -.77*torso.rotation.y-.055*impact,-.32*torso.rotation.z+.014*Math.sin(1.28*t))

    for(let i=0;i<limbs.length;i++){
      const m=limbs[i],s=m.s
      const active=s===dominant||dual ? command : command*.3
      const reach=s===dominant||dual ? handCast : 0
      const rest=(1-active)*(1-captured)
      const counter=.045*Math.sin(t*1.35+s)
      m.arm.rotation.set(-.106+.185*s*rest-(overhead?1.85:.8)*active-.48*reach+.033*breath+
        .126*stun-.36*captured+.56*brace+.41*sweep+.123*flight,
        -.045+.237*active+.087*s*rest, .207+counter+(dual?.8:.19)*active+.36*captured+.07*stun)
      m.elbow.rotation.set(-.511+.214*s*rest-.036*breath-(overhead?.224:.67)*active+.671*reach+
        .223*stun-.562*captured-.228*brace,
        -.123+.11*active,-.054-.158*active+.037*s*rest)
      m.wrist.rotation.set(-.096+.065*active+.044*s*rest,
        .196+1.27*active+.144*captured-.86*brace-.19*s*rest,-.046+.158*active)
      m.fingers.rotation.z=-.04-.475*(1-active)-.114*captured-.047*breath-.57*brace
      const curl=clamp(.535+.137*s*rest-.46*active-.15*stun+.857*brace+.215*captured)
      grip[i]=posed?grip[i]+(curl-grip[i])*(1-Math.exp(-dt*16)):curl
      m.grip(grip[i],t+s,active)
      m.leg.rotation.set(-.173-.197*s+step*s-.089*command-.134*rush-(s>0?.181:0)*captured+.17*flight,
        .088+.039*s,.118+.012*breath+.066*command+.031*s)
      m.knee.rotation.set(.347+.062*s-step*.59*s+.088*command+.373*rush+.29*collapse+.132*flight,0,-.025)
      m.foot.rotation.set(.133+.049*s-.032*breath+.24*collapse+.08*flight,.055-.022*s,.023*s)
    }
    for(let i=0;i<joints.length;i++){
      const q=joints[i].quaternion
      if(posed)q.copy(previous[i].rotateTowards(q,dt*(attacking?15:10)))
      previous[i].copy(q)
    }
    posed=true
    for(let i=0;i<limbs.length;i++){
      const m=limbs[i]
      m.drape(m.leg,limbs[1-i].leg,t,flight,dt)
    }
    rig.finish.fade.value = clamp((collapse - .27)*1.48)
    cloak(e,dt)
  }
}
