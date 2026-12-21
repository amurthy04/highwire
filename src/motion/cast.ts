/** The compressed web cartridge has a valve delay and a length-dependent payout.
 * Use the same timing for line geometry, hand closure, sound and controller. */
export function castTime(metres:number){
  return Math.min(.179,.053+Math.max(0,metres)*.00071)
}
/** A catch starts by turning the shoulders. The hand initially swings
 * further from the aim as the elbow comes round, so the middle of that
 * turn still needs almost the full time before the valve can open. */
export function diveWindup(reach:number){
  const ready=Math.max(0,Math.min(1,(reach-.59)/.33))
  return .132*(1-ready*ready*(3-2*ready))
}

/** A wrist at rest has to travel from below the hip to the line of
 * sight before the valve opens. The long fall starts with both sleeves
 * in the slipstream. Its shoulder roll therefore needs a longer lead. */
export function castWindup(mode:string,vy:number,reach:number,side?:-1|1){
  // The left arm sweeps out and behind the rim during a vault.
  // Let it come past the ear before feeding out the next line.
  if(mode==='vault'&&side===-1)return .224
  if(mode==='dive'&&vy< -8)return diveWindup(reach)
  if(mode==='fall'&&vy< -14)return .197
  if(mode==='trick')return .171
  return .114
}

/** Normalised time the two strands leave the gloves on a point pull.
 * Longer pulls keep the hands loaded until the final approach. Short
 * moves still need enough time to open the hands and plant the feet. */
export function pullRelease(age:number,phase:number,flight:number){
  if(phase<=0||age<=flight)return 1
  const duration=age/phase,active=Math.max(0,duration-flight)
  const t=Math.max(0,Math.min(1,(active-.345)/1.22))
  return 1-active*(.27-.09*t*t*(3-2*t))/duration
}
export function loadPulse(age:number,length:number,pull:number,flight=castTime(length)){
  const t=age-flight
  return t<0||t>.33?0:Math.min(1,pull+.19)*Math.sin(23*t)*Math.exp(-11*t)*2.08
}
