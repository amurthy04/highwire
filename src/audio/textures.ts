// Small, original source layers under the field recordings. Each texture is
// rendered once at first use and shared by all instances of the same family.
// All oscillators are below 10 kHz and the long stereo beds stay at native rate.
const contacts={valve:.118,grip:.176,clutch:.093,pluck:.221,rim:.386,grit:.25,spray:.27,
  sleeve:.198,fold:.235,leafGust:.372,leaves:.253,twig:.072}
export type Contact=keyof typeof contacts
export const isContact=(name:string):name is Contact=>Object.hasOwn(contacts,name)
export type Texture=Contact|'spool'|'engine'|'diesel'|'rubber'|'steam'|'rotors'|'reactor'|'crickets'|'line'|'wing'
const hz=24000
const tau=2*Math.PI
const sizes:Record<Texture,number>={
  ...contacts,spool:1.67,
  engine:1.65,line:2.07,diesel:1.88,rubber:2.3,wing:2.43,steam:2.36,
  rotors:1.8,reactor:2.3,crickets:5.7,
}
export const textureNames=Object.keys(sizes) as Texture[]

/** A damped resonance driven by real-valued excitation. Bandwidth controls
 * ring-down independently from pitch so a pipe can rattle over the tire noise. */
function ring(input:Float32Array,out:Float32Array,f:number,bw:number,gain:number) {
  const decay=Math.exp(-Math.PI*bw/hz)
  const c1=2*decay*Math.cos(tau*f/hz),c2=decay*decay
  const drive=gain*(1-decay)
  let n1=0,n2=0
  for(let i=0;i<input.length;i++) {
    const next=input[i]+c1*n1-c2*n2
    out[i]+=(next-n2)*drive
    n2=n1
    n1=next
  }
}

export function texture(name:Texture) {
  const n=Math.round(hz*sizes[name])
  const loop=!isContact(name)
  const cross=loop?Math.round(hz*.18):0
  const count=n+cross
  const x=new Float32Array(count)
  const y=new Float32Array(count)
  let seed=Math.imul(0x195d12,count+name.charCodeAt(0))
  function r(){return ((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296}
  const noise=()=>2*r()-1
  const between=(a:number,b:number)=>a+(b-a)*r()

  if(name==='valve'){
    // The existing airborne jet peaks well after the wrist fires. Start with
    // the much shorter valve pop and a pair of escaping pressure pulses.
    let phase=0
    for(let i=0;i<n;i++){
      const t=i/hz
      const pressure=Math.exp(-t*67)
      phase+=tau/hz*(112+221*pressure)
      const burst=Math.exp(-Math.abs(t-.004)*234)+.54*Math.exp(-Math.abs(t-.018)*97)
      x[i]=noise()*burst
      y[i]=.33*Math.sin(phase)*pressure+.54*(i===123?1:0)
    }
    ring(x,y,467,268,1.4)
    ring(x,y,1243,834,.84)
    ring(x,y,2781,1190,.51)
    ring(x,y,5940,2160,.36)
  } else if(name==='sleeve'||name==='fold'){
    // A short run of fabric across a seam, then a handful of creases
    // snapping flat. Gathering a knee has a heavier, slower second stroke.
    const fold=name==='fold'
    let friction=0
    for(let i=0;i<n;i++){
      const t=i/n
      friction+=.024*(noise()-friction)
      const glide=Math.exp(-((t-.27)**2)*46)+(fold?.91:.42)*Math.exp(-((t-.61)**2)*76)
      x[i]=glide*noise()*(.18+2.4*Math.abs(friction))
    }
    for(let j=0;j<41;j++){
      const start=Math.floor(n*(.05+.69*r()**1.5))
      const width=Math.floor(hz*between(.0011,.012))
      const stress=between(.24,1.4)
      for(let i=0;i<width;i++)x[start+i]+=stress*noise()*(1-i/width)**2
    }
    ring(x,y,fold?144:235,157,1.21)
    ring(x,y,fold?491:714,438,.74)
    ring(x,y,1452,1032,fold?.38:.47)
    ring(x,y,3510,2420,fold?.23:.34)
    ring(x,y,6730,2540,.088)
  } else if(name==='leafGust'||name==='leaves'){
    // A wake rolls through several sprays of leaves. Give each spray its
    // own arrival, intensity and run of papery little sliding contacts.
    // On a brush the leaf edges catch much closer together, ahead of the air.
    const gust=name==='leafGust'
    let pressure=0
    for(let i=0;i<n;i++){
      const t=i/hz
      pressure+=.0017*(noise()-pressure)
      const swell=(1-Math.exp(-t*(gust?68:211)))*Math.exp(-t*(gust?8:14))
      x[i]=noise()*swell*(.53+12*Math.abs(pressure))
    }
    ring(x,y,253,217,gust?1.34:.37)
    ring(x,y,703,522,gust?.68:.39)
    ring(x,y,1670,1210,gust?.27:.32)
    x.fill(0)
    for(let j=0;j<(gust?37:23);j++){
      const start=(gust?.012:.002)+r()**1.6*(gust?.279:.178)
      const power=between(.29,.94)*Math.exp(-start*(gust?5:9))
      const leaves=7+Math.floor(r()*12)
      for(let k=0;k<leaves;k++){
        const offset=Math.floor(hz*(start+r()**2*(gust?.046:.023)))
        const width=Math.floor(hz*between(.0016,gust?.019:.011))
        const level=power*between(.24,1)*(gust?.44:1)
        for(let i=0;i<width;i++){
          const u=i/width
          x[offset+i]+=noise()*level*u*(1-u)**2*6.75
        }
      }
    }
    ring(x,y,1250,739,gust?.25:.43)
    ring(x,y,2730,1760,gust?.24:.51)
    ring(x,y,4860,2380,gust?.17:.33)
    ring(x,y,7910,2640,gust?.08:.19)
  } else if(name==='twig'){
    // A dry tip bends, fibres give in quick succession, then two lighter
    // ticks as the surrounding stems spring back.
    for(const [t,level] of [[.002,.39],[.008,1],[.011,.69],[.024,.3],[.043,.19]]){
      const start=Math.floor(t*hz)
      for(let i=0;i<168;i++)x[start+i]+=level*noise()*(1-i/168)**4
    }
    ring(x,y,607,126,1.12)
    ring(x,y,1327,207,1.07)
    ring(x,y,2401,304,.68)
    ring(x,y,4320,921,.37)
    ring(x,y,6930,1670,.17)
  } else if(name==='clutch'){
    // Pawl hitting a tooth, bouncing, then seating against the housing.
    for(const [start,amount] of [[31,1],[209,.37],[471,.73]]){
      for(let j=0;j<126;j++)x[start+j]+=amount*noise()*(1-j/126)**3
    }
    ring(x,y,362,41,1.43)
    ring(x,y,803,65,.9)
    ring(x,y,1691,96,.63)
    ring(x,y,3137,188,.36)
    ring(x,y,5416,380,.16)
  } else if(name==='grip'||name==='spool'){
    // Stick-slip motion. A glove closing on loose fibres makes a cluster
    // of short uneven strokes. The spool gives them a common rotation rate.
    const glove=name==='grip'
    let tooth=0,slip=0
    for(let i=0;i<count;i++){
      const t=i/hz
      const load=glove?Math.exp(-t*27)+.67*Math.exp(-Math.abs(t-.052)*67):
        .76+.12*Math.sin(tau*7.1*t)+.08*Math.sin(tau*13.8*t)
      if(i>=tooth){
        tooth+=hz*(glove?between(.00026,.0053):between(.00532,.00596))
        slip=between(.24,1.12)
      }
      x[i]=load*(.076*noise()+slip*(.56+noise()))
      slip*=glove?.966:.922
    }
    ring(x,y,glove?192:291,glove?113:72,1.14)
    ring(x,y,glove?560:737,glove?267:93,.64)
    ring(x,y,glove?1157:1482,glove?378:235,.46)
    ring(x,y,2470,970,.24)
    ring(x,y,4979,1963,.092)
  } else if(name==='pluck'){
    // A freed, still stretched end recoils. The partials fall together
    // as tension drops, with the smaller strands damping fastest.
    let phase=0
    for(let i=0;i<n;i++){
      const t=i/hz,taut=Math.exp(-t*14)
      phase+=tau/hz*(96+221*taut)
      y[i]=taut*(.45*Math.sin(phase)+taut*(.31*Math.sin(phase*2.027)+
        taut*.18*Math.sin(phase*3.087)))
      x[i]=noise()*(Math.exp(-t*59)+.6*Math.exp(-Math.abs(t-.037)*73))
    }
    ring(x,y,786,413,1.12)
    ring(x,y,2380,1320,.68)
    ring(x,y,4770,2248,.31)
  } else if(name==='rim'){
    // A rubber sole briefly excites the inharmonic modes of a hollow rail.
    for(let i=0;i<250;i++)x[i]=noise()*(1-i/250)**2
    ring(x,y,187,10,.73)
    ring(x,y,473,5,2.41)
    ring(x,y,894,7,1.51)
    ring(x,y,1380,12,.93)
    ring(x,y,2740,22,.63)
    ring(x,y,4560,58,.23)
  } else if(name==='line'||name==='wing'){
    // Wind excites a family of narrow transverse modes in a stretched line
    // and a much broader, less regular flutter in a loose trailing edge.
    const wing=name==='wing'
    let gust=0,flutter=0
    for(let i=0;i<count;i++){
      gust+=.00039*(noise()-gust)
      flutter+=.005*(noise()-flutter)
      const pressure=(.45+17*Math.abs(gust))*(.72+Math.abs(flutter)*(wing?9:3))
      x[i]=noise()*pressure
    }
    if(wing){
      for(let k=0;k<31;k++) {
        const start=Math.floor((count-1700)*r())
        const v=between(.62,1.5)
        for(let i=0;i<965;i++)x[start+i]+=noise()*v*(1-i/965)**3
      }
      ring(x,y,162,141,.99)
      ring(x,y,421,371,.54)
      ring(x,y,1174,790,.39)
      ring(x,y,3390,1920,.21)
    } else {
      ring(x,y,127,17,.92)
      ring(x,y,251,26,.71)
      ring(x,y,382,33,.48)
      ring(x,y,627,71,.31)
      ring(x,y,1039,226,.15)
      ring(x,y,2260,1390,.057)
    }
  } else if(name==='engine'||name==='diesel'){
    const diesel=name==='diesel'
    // Inline four/six firing order. The starter cycle, exhaust, intake and
    // valve train get distinct excitation, with correlated cylinder imbalance.
    const cylinder=diesel?[1,.75,.81,.67,.85,.71]:[1,.65,.81,.69]
    const firing=diesel?51:62
    let t=0,pulse=0
    for(let j=0;t<count;j++) {
      const duration=Math.round(hz/firing*(1+.012*noise()+.019*Math.sin(j*.21)))
      const level=cylinder[j%cylinder.length]*between(.92,1.07)
      for(let k=0;k<duration&&t<count;k++,t++) {
        pulse+=.34*((k<14?1:k<46?-.29:0)-pulse)
        const valve=k>=82&&k<94?.46:0
        x[t]=level*(pulse*(1+.29*noise())+valve*noise()+.033*noise())
      }
    }
    ring(x,y,diesel?62:89,76,1.2)
    ring(x,y,diesel?116:157,93,.84)
    ring(x,y,diesel?214:261,125,.44)
    ring(x,y,diesel?430:590,220,.24)
    ring(x,y,1370,530,diesel?.115:.062)
    ring(x,y,2800,1170,diesel?.041:.024)
  } else if(name==='rubber'||name==='steam'){
    const steam=name==='steam'
    let pressure=.64
    for(let i=0;i<count;i++){
      if(steam&&r()<.00028)pressure=between(.24,.88)
      pressure+=.00012*(.89-pressure)
      x[i]=noise()*pressure*(.87+.09*Math.sin(i*.0015)+.06*Math.sin(i*.0037))
    }
    if(steam){
      ring(x,y,480,184,.46)
      ring(x,y,1240,722,.47)
      ring(x,y,4430,3175,.7)
      // Intermittent ticks from a cooling exhaust.
      x.fill(0)
      for(let i=0;i<17;i++)x[Math.floor(count*r())]=between(.22,2.7)
      ring(x,y,1925,74,24)
      ring(x,y,3290,106,16)
    } else {
      ring(x,y,161,176,.79)
      ring(x,y,422,281,.59)
      ring(x,y,993,725,.51)
      ring(x,y,1850,1100,.28)
      ring(x,y,5190,3175,.14)
    }
  } else if(name==='rotors'||name==='reactor'){
    const rotor=name==='rotors'
    const rates=rotor?[137,141.4,145.8,150.2]:[46.2,69,92.4,139.1]
    // Independent blade passages produce the audible beating as rotor loads
    // vary. The lower profile is the spell, barrier and electric motor layer.
    for(const rate of rates) {
      let phase=r()
      for(let i=0;i<count;i++) {
        phase+=rate/hz*(1+.018*Math.sin(i*.00059+rate))
        if(phase>=1)phase--
        const impulse=1-Math.min(1,phase*(rotor?17:9))
        x[i]+=impulse*(1+.37*noise())+.062*noise()
      }
    }
    ring(x,y,rotor?182:67,rotor?105:31,1)
    ring(x,y,rotor?361:122,133,.47)
    ring(x,y,rotor?633:229,140,.34)
    ring(x,y,rotor?961:421,229,.26)
    ring(x,y,rotor?2700:1180,1067,rotor?.19:.1)
  } else if(name==='crickets') {
    // Clusters of short, asymmetric wing strokes. Slightly different start
    // offsets and playback rates at separate tree locations break periodicity.
    let start=hz*.21
    while(start<n-hz*.42) {
      const strokes=3+Math.floor(r()*4),f0=between(3790,4310)
      const power=between(.56,1)
      for(let j=0;j<strokes;j++){
        const len=Math.floor(hz*between(.015,.024))
        const freq=f0*between(.989,1.013)
        const level=power*(j===0?.57:j===strokes-1?.73:1)
        for(let k=0;k<len;k++){
          const t=k/len
          const envelope=Math.sin(Math.PI*t)**2
          y[start+k]+=level*envelope*(Math.sin(tau*k/hz*(freq-109*t))+.18*noise())
        }
        start+=Math.round(hz*between(.027,.036))
      }
      start+=Math.round(hz*between(.31,.89))
    }
  } else {
    // Shoe on loose ground or a thin sheet of runoff. Separate heel and toe
    // clusters with a random distribution of tiny, rapidly damped resonances.
    const spray=name==='spray'
    for(let i=0;i<(spray?109:165);i++){
      const start=Math.floor((r()**2*.11+(r()>.71?.056:0))*hz)
      const power=between(.13,.82)
      const decay=between(.91,.987)
      const freq=between(spray?680:279,spray?6700:4240)/hz*tau
      let a=power
      for(let j=0;j<619&&a>.0007;j++) {
        x[start+j]+=a*(spray?Math.sin(j*freq*(1+.00084*j))+.47*noise():noise())
        a*=decay
      }
    }
    ring(x,y,480,321,spray?.34:.74)
    ring(x,y,1490,978,.77)
    ring(x,y,3890,1690,spray?.83:.47)
    ring(x,y,7130,1776,.33)
  }

  // Remove static displacement and match average power across families.
  let dc=0,power=0,peak=0
  for(let i=0;i<count;i++){
    if(!loop)y[i]*=Math.min(1,i/28)
    dc+=.0061*(y[i]-dc)
    y[i]-=dc
  }
  for(let i=0;i<n;i++){
    if(i<cross) {
      const k=i/cross*Math.PI*.5
      y[i]=Math.sin(k)*y[i]+Math.cos(k)*y[i+n]
    }
    if(!loop)y[i]*=Math.min(1,(n-1-i)/336)
    power+=y[i]*y[i]
    peak=Math.max(peak,Math.abs(y[i]))
  }
  const rms=name==='crickets'?.043:.13
  const gain=Math.min(.87/peak,rms/Math.sqrt(power/n))
  for(let i=0;i<n;i++)y[i]*=gain
  return {data:y.subarray(0,n),hz}
}
