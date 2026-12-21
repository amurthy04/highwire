import {project} from '../geo'
import type {EnemyKind} from '../combat/types'
import {CAMPUS,type Spot} from './places'

export interface Mission extends Spot {
  title:string
  detail:string
  action:string
  foes?:EnemyKind[]
  altitude?:number
  trail?:{x:number,z:number}[]
  bonus:number
}

export const CHAPTERS:Mission[]=[
  {
    title:'Open Circuit',name:'Park Avenue',area:'Midtown',x:426,z:-204,altitude:147,
    action:'Intercept the two sentries',foes:['sentry','sentry'],bonus:50,
    detail:'Two maintenance drones just cut the lights on Park Avenue. One of them is still broadcasting a distress call from the rail yard.'
  },
  {
    title:'Third Rail',name:'Hudson Yards',area:'West Side',...project(-74.00465,40.75445),
    action:'Stop Switchback at the rail yard',foes:['switchback'],bonus:55,
    detail:'A rescue machine is pulling live track out of the ground. Its coils need a moment to cool after each magnetic charge.'
  },
  {
    title:'Open Channel',...CAMPUS[3],x:-937,z:1887,action:'Trace the signal through the Village',
    trail:[{x:-1028,z:1785},{x:-1127,z:1671},{x:-1174,z:1569},{x:-1239,z:1417}],bonus:95,
    detail:'Someone on the NYU radio team captured the drones’ handshake. Follow the relay signals from Washington Square to the last live transmitter.'
  },
  {
    title:'Other Side',name:'Exchange Place',area:'Jersey City',...project(-74.0339,40.7164),
    action:'Protect the Hudson waterfront',foes:['sentry','sentry','sentry'],bonus:70,
    detail:'The signal runs straight under the Hudson. Three sentries have locked onto the evacuation ferries at Exchange Place.'
  },
  {
    title:'The Flock',...CAMPUS[0],x:-56867,z:44369,action:'Ground Murmuration at Princeton',
    foes:['murmuration'],bonus:65,
    detail:'A swarm has cut the Princeton campus off from the outside world. Pull its central drone out of formation to break the link.'
  },
  {
    title:'Ghost Frequency',...CAMPUS[1],x:-210992,z:-188813,action:'Reconnect the Cornell receivers',
    trail:[{x:-210949,z:-188924},{x:-210821,z:-188961},{x:-210736,z:-188869},{x:-210617,z:-188779}],bonus:120,
    detail:'A research team in Ithaca can reverse the stolen data stream. Follow their receivers across the Arts Quad and bring the network back online.'
  },
  {
    title:'Storm Watch',...CAMPUS[2],...project(-73.9620,40.8076),
    action:'Take down Tempest above Columbia',foes:['tempest'],bonus:80,
    detail:'The last instrument is over Columbia. It draws lightning down to street level before sending the charge south to the harbor.'
  },
  {
    title:'Zero Hour',name:'Liberty State Park',area:'New York Harbor',x:-4833,z:4801,dx:.938,dz:-.346,
    action:'Break Doctor Doom’s shield',foes:['doom'],bonus:180,
    detail:'Victor von Doom is using the grounded grid to power his armor. Strike between spells, shatter the barrier and stop the blackout before he reaches Manhattan.'
  }
]

export const LEVELS=[
  {xp:0,name:'Web-slinger',ability:'Swing, zip into a fight, snare a target and release an electric pulse.'},
  {xp:100,name:'Splitline',ability:'Charge between two walls for a double launch. Web snares can catch two targets.'},
  {xp:300,name:'Overdrive',ability:'Launch more often, glide faster and start aerial strikes from farther away.'},
  {xp:580,name:'Capacitor',ability:'A pulse now protects you for two seconds while your suit discharges.'},
  {xp:900,name:'Feedback',ability:'Completing a combo brings your web snare and pulse back faster.'},
  {xp:1300,name:'Second wind',ability:'A perfect dodge restores health as well as opening a counterattack.'},
  {xp:1800,name:'Full charge',ability:'Gain extra suit energy on airborne hits and on each completed flip.'},
  {xp:2500,name:'Skyline',ability:'Your kinetic launch recharges faster during free flight.'}
]

/** Time trials are opt-in. Checkpoints sweep the full segment between ticks. */
const run=(title:string,name:string,area:string,route:number[][]):Mission=>{
  const [first,...trail]=route.map(([lng,lat])=>project(lng,lat))
  return {...first,title,name,area,trail,action:'Cross the next gate',detail:'Hit every gate in order. Your best time stays on this device.',bonus:85}
}
export const TRIALS:Mission[]=[
  run('Crosstown','Fifth Avenue','Manhattan',[[-73.9815,40.761],[-73.9801,40.7588],[-73.98191,40.7567],[-73.9836,40.7545],[-73.98565,40.7516],[-73.987,40.749],[-73.98973,40.7467]]),
  run('East River Run','Brooklyn Bridge','Brooklyn',[[-73.9886,40.7019],[-73.99141,40.70305],[-73.99445,40.70464],[-73.9973,40.7063],[-74.00005,40.7078],[-74.0019,40.7091],[-74.0052,40.7107]]),
  run('Hudson Crossing','Pier 25','Lower Manhattan',[[-74.01295,40.721],[-74.0162,40.7202],[-74.0199,40.7195],[-74.02455,40.7189],[-74.02786,40.7181],[-74.03134,40.71763],[-74.0351,40.7165]]),
  run('Jersey Shore','Boardwalk','Atlantic City',[[-74.43161,39.352],[-74.42865,39.3537],[-74.42581,39.3556],[-74.422,39.3576],[-74.418,39.3584],[-74.4146,39.3601]]),
  run('Thin Air','High Peaks','Adirondacks',[[-73.92355,44.1125],[-73.91921,44.1143],[-73.91455,44.1156],[-73.91,44.11841],[-73.90427,44.11901],[-73.89911,44.12132]]),
]
export const stageGate=(mission:Mission,step:number)=>{
  const p=step>0?mission.trail?.[step-1]:null
  return p?{...mission,...p}:mission
}
