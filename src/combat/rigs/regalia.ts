/** Pressed, overlapping pieces cut to the curvature of each limb. Dimensions in metres. */
import { BLACK, IRON, TUNGSTEN, ZERO, TAU, cloth, leather, lamp, metal, shade } from './forge'
import type { Finish, Forge, Point } from './forge'

const OIL = metal(0x4f5c65,.392)
const HIGHLIGHT = metal(0xaaa9a1,.317)
const ALLOY = metal(0x737c83,.328)
const TRIM = metal(0xad834c,.418)
const OXIDE = metal(0x614631,.46)
const UNDER = leather(0x171b1c)
const STRAP = leather(0x34251c)
const SOLE = leather(0x141517,.69)
const FIELD = lamp(0x64ff9d,2.1)
const MAIL = { ...metal(0x495257,.52), grain:5 }
const LINEN = { ...cloth(0x716547,.82), grain:6 }

type Rail = [height:number,halfWidth:number,spine:number,side:number,upturn?:number,offset?:number]

/** A fluted defense including the curled returns. Concentrate samples at the
 * sides where the steel folds under. Both the ridge and the chamfer are geometry. */
function press(b:Forge, rows:Rail[], mid:Finish, edge:Finish, ridge=.008, width=18) {
  const point = (u:number, j:number):Point => {
    const [y,w,d,z,h=0,x=0] = rows[j]
    const k = 2*u-1
    const r = Math.sin(k*1.48)
    const s = Math.abs(r)
    const f = Math.max(0,(s-.93)/.07)
    const fold = ridge * (1-Math.min(1,s*7)) * Math.min(1,j,rows.length-1-j)
    return [x+w*r, y+h*r*r, d+(z-d)*(s**1.57)+fold-.004*f*f]
  }
  b.grid(width,rows.length-1,(u,_v,_i,j)=>point(u,j),(u,v,i,j)=>{
    if (i===0 || i===width || v===0 || v===1) return shade(edge,.42)
    if (i===1 || i===width-1 || j===1 || j===rows.length-2) return edge
    return shade(mid,1-.12*Math.abs(2*u-1))
  })
  return point
}

function stud(b:Forge,p:Point,angle:number,r=.0048,mat=TRIM) {
  b.at(p,[0,angle,0],()=>b.rod([0,0,-.002],[0,0,.003],r,mat,7,r*.76))
}

export function thigh(b: Forge) {
  b.loft([
    [-.503,.08,.076],[-.444,.088,.087],[-.35,.097,.101],
    [-.212,.109,.12],[-.094,.118,.114],[.02,.102,.101],
  ],UNDER,18,.93)
  b.loft([[-.423,.098,.1],[-.408,.106,.106],[-.317,.115,.118],[-.15,.122,.128]],
    MAIL,18,.95)
  for(const y of [-.411,-.373]) b.at([0,y,0],[.026,0,-.108],()=>{
    b.loft([[-.012,.102,.103],[-.009,.112,.113],[.009,.114,.114],[.013,.106,.106]],STRAP,16,.91)
  })
  b.oval([0,-.491,0],[.093,.102,.105],IRON,12)
  b.rod([.074,-.487,0],[.107,-.487,0],.066,OIL,12,.057)
  b.rod([.106,-.487,0],[.112,-.487,0],.041,TUNGSTEN,12,.038)
  b.rod([.111,-.487,0],[.116,-.487,0],.013,OXIDE,8)
}

export function shin(b: Forge) {
  // Leather gaiter and a dark steel calf shell. The extensor ridge falls
  // medial to the kneecap. Do not mirror the inside and outside edges.
  b.loft([[-.512,.065,.074],[-.405,.063,.076],[-.286,.077,.097,0,-.016],
    [-.185,.092,.108,0,-.014],[-.104,.092,.089],[0,.073,.065]],UNDER,18)
  b.loft([[-.44,.073,.081],[-.408,.077,.09],[-.36,.079,.096],[-.304,.086,.111,0,-.014],
    [-.22,.097,.123,.004,-.019],[-.163,.105,.124,.005,-.012],[-.118,.104,.105,0,-.003],[-.084,.092,.093]],
    OIL,20,.91)
  for(const [y,w,d] of [[-.326,.091,.111],[-.172,.11,.129]]) {
    b.at([0,y,-.016],[-.07,0,.078],()=>{
      b.loft([[-.017,w-.004,d-.005],[-.015,w+.003,d+.003],[.013,w+.003,d+.003],[.016,w-.003,d-.004]],
        STRAP,16,.91,.915,TAU-1.83)
      b.at([w,.001,.015],[0,1.43,0],()=>{
        b.box(ZERO,[.052,.039,.01],OXIDE,.004)
        b.rod([-.007,0,.005],[-.007,0,.009],.007,TRIM,9)
      })
    })
  }
  const shinPlate=press(b,[
    [-.453,.017,.083,.08,.004,-.009],[-.443,.05,.098,.073,.014,-.009],
    [-.412,.063,.103,.065,.025,-.009],[-.346,.071,.108,.058,.009,-.008],
    [-.304,.077,.112,.064,.004,-.006],[-.215,.092,.12,.065,.003,-.003],
    [-.157,.099,.121,.064,.004],[-.117,.097,.118,.056,.009],
    [-.109,.092,.114,.049,.007],[-.106,.09,.109,.046,.006],
  ],ALLOY,TUNGSTEN,.009,20)
  // Sliding lower knee lame and a crowned kneecap with a relieved outer wing.
  press(b,[
    [-.165,.025,.134,.117,.007],[-.157,.07,.141,.092,.012],
    [-.144,.092,.141,.069,.014],[-.119,.107,.132,.043,.005],
    [-.101,.106,.126,.022,.004],[-.074,.097,.114,.01],
  ],OIL,HIGHLIGHT,.004)
  const crown=press(b,[
    [-.127,.017,.144,.138,.007],[-.122,.056,.147,.114,.015],
    [-.107,.093,.149,.079,.028],[-.062,.107,.15,.034,.018,.004],
    [-.022,.114,.151,.016,.008,.009],[.007,.113,.148,.003,-.005,.01],
    [.039,.106,.141,.013,-.009,.005],[.068,.095,.132,.04,-.017,.001],
    [.081,.079,.124,.066,-.014],[.084,.056,.115,.074,-.009],
  ],ALLOY,HIGHLIGHT,.011,22)
  for(const s of [-1,1]){
    b.cable([1,2,3,4,5,6,7,8].map(j=>crown(.5+s*.293,j)),.0031,OIL,5,12)
    stud(b,crown(.5+s*.219,6),s*.83,.0058)
    stud(b,crown(.5+s*.217,3),s*.85,.0052)
    for(const j of [2,4,6]) stud(b,shinPlate(.5+s*.268,j),s*.74,.004,OXIDE)
  }
  for(let i=0;i<3;i++) {
    const y=-.411-i*.026
    b.loft([[y-.024,.073,.084],[y-.019,.082,.093],[y+.003,.078,.089],[y+.009,.074,.088]],i===0?OXIDE:OIL,18)
  }
  b.rod([.062,-.476,0],[.088,-.476,0],.049,OIL,12,.034)
  b.rod([.086,-.476,0],[.094,-.476,0],.019,ALLOY,10,.015)
}

export function boot(b:Forge) {
  // A low leather last, overlaid with flexible overlapping sabaton lames.
  b.loft([[-.13,.079,.113,0,-.006],[-.087,.079,.105,0,-.009],
    [-.049,.074,.095,0,-.009],[.016,.07,.088,0,-.004]],UNDER,18,.83)
  b.loft([[-.172,.079,.159,0,.063],[-.167,.088,.168,0,.061],[-.146,.089,.171,0,.06],
    [-.136,.088,.169,0,.06]],SOLE,24,.71)
  b.loft([[-.145,.084,.17,0,.061],[-.132,.091,.172,0,.06],[-.111,.089,.172,0,.061],
    [-.092,.086,.17,0,.061],[-.078,.08,.159,0,.057],[-.067,.062,.117,0,.04],
    [-.056,.028,.078,0,.025]],OIL,24,.72)
  b.loft([[-.141,.09,.171,0,.062],[-.135,.092,.173,0,.061],[-.131,.091,.172,0,.061]],IRON,24,.7)
  for(let i=0;i<4;i++){
    // Return both edges into the leather last. Trace the superelliptic
    // narrowing of the toe so a moving foot has no exposed plate corners.
    b.grid(22,8,(u,v)=>{
      const a=(.5-u)*Math.PI,side=Math.sin(a),dome=Math.cos(a)
      const z=.035+.043*i+.062*v-.012*side*side
      const t=Math.abs(z-.061)/.173
      const width=.092*Math.max(.025,1-t**2.8)**.36
      const raised=.143-.023*i-v*(.024-.004*i)+.004*Math.sin(v*Math.PI)
      const lip=.009*Math.max(0,1-8*(1-v))
      return [side*width*(.918+.192*dome),-.125+(raised-lip)*dome**.82,z]
    },(u,v)=>v===1||u===0||u===1?IRON:v>.82?HIGHLIGHT:ALLOY)
  }
  for(let i=0;i<5;i++) {
    const z=.066+i*.031
    b.rod([-.069,-.171,z],[.069,-.171,z],.0065,SOLE,5)
  }
  b.rod([0,-.147,-.029],[0,-.176,-.029],.056,IRON,15)
  b.rod([0,-.175,-.029],[0,-.179,-.029],.036,FIELD,15)
}

export function armPlate(b:Forge) {
  b.loft([[-.381,.073,.078],[-.317,.089,.084],[-.246,.103,.096],
    [-.202,.107,.097],[-.149,.101,.09],[-.072,.089,.081],[.014,.06,.069]],MAIL,22)
  // Binding cloth follows a skewed winding over the mail rather than
  // concentric rigid collars. Gather it at the inner elbow.
  b.grid(36,12,(u,v)=>{
    const a=TAU*u
    const hem=.007*Math.cos(3*a+v)+.014*Math.sin(a-.68)
    const rumple=.003*Math.cos(18*v+.7*Math.sin(4*a))+.0016*Math.sin(30*v+3*a)
    const radius=.111+.004*Math.sin(Math.PI*v)+rumple
    return [Math.sin(a)*radius,-.254+v*.071+hem,Math.cos(a)*(radius-.006)]
  },(u,v)=>shade(LINEN,.79+.14*Math.cos(18*v+.7*Math.sin(4*TAU*u))+.16*v),true)
  for(let n=0;n<2;n++) {
    const y=-.304+n*.035
    b.at([0,y,0],[.059,0,-.087],()=>{
      b.loft([[-.014,.092+n*.008,.083+n*.01],[-.012,.104+n*.005,.098+n*.004],
        [.013,.106+n*.005,.099+n*.004],[.016,.1+n*.005,.096+n*.004]],n?STRAP:IRON,18,.94)
      stud(b,[.057,.001,.083],.58,.0054,n?TRIM:ALLOY)
    })
  }
  for (let i=0;i<2;i++) {
    const r=.133-.006*i, y=-.107-i*.047
    b.loft([
      [y,r-.008,r-.007,.021,0],[y+.003,r+.003,r+.002,.021,0],
      [y+.01,r+.007,r+.003,.021,0],[y+.024,r+.005,r+.003,.021,0],
      [y+.067,r-.002,r-.009,.019,0],[y+.105,r-.024,r-.026,.014,0],
    ],i?OIL:TUNGSTEN,22,.92)
    b.loft([[y+.004,r+.004,r+.003,.021,0],[y+.009,r+.008,r+.005,.021,0]],i?ALLOY:HIGHLIGHT,22,.92)
    stud(b,[.092,y+.026,.116-.011*i],.56,.0066)
  }
  // The domed pauldron tapers to a rolled, raised outer wing.
  b.loft([[-.068,.141,.14,.023],[-.036,.151,.149,.022],[-.015,.151,.148,.02],
    [.022,.142,.14,.019],[.054,.123,.124,.016],[.077,.1,.102,.013],
    [.097,.067,.076,.009],[.108,.03,.038,.007],[.11,.003,.003,.006]],ALLOY,28,.945)
  b.loft([[-.07,.14,.138,.023],[-.065,.149,.145,.023],[-.054,.151,.149,.022],
    [-.034,.154,.153,.022],[-.028,.152,.15,.022]],OIL,26,.945)
  b.loft([[-.039,.154,.153,.022],[-.034,.155,.154,.022],[-.031,.154,.153,.022]],HIGHLIGHT,26,.945)
  for(const s of [-1,1]){
    const ridge:Point[]=[[.039,.104,.021*s],[.088,.084,.043*s],[.127,.048,.068*s],
      [.152,.006,.076*s],[.152,-.031,.078*s],[.146,-.055,.08*s]]
    b.cable(ridge,.0056,OIL,6,13)
    b.cable(ridge.map(([x,y,z]):Point=>[x-.008,y,z+s*.008]),.0024,HIGHLIGHT,5,13)
  }
  for(let i=0;i<9;i++){
    const a=(i-1)*.34
    const x=.022+.154*Math.sin(a),z=.154*Math.cos(a)
    if (i===2||i===4||i===6) b.at([x,-.041,z],[0,a,0],()=>{
      b.box(ZERO,[.015,.052,.009],OIL,.002)
      stud(b,[0,.009,.005],0,.0044)
    })
    else stud(b,[x,-.05,z],a,.0049,i%3===0?OXIDE:HIGHLIGHT)
  }
  b.oval([0,-.376,0],[.085,.088,.084],BLACK,12)
  b.rod([.057,-.375,0],[.099,-.375,0],.072,OIL,14,.06)
  b.rod([.096,-.375,0],[.107,-.375,0],.048,ALLOY,14,.037)
  b.rod([.106,-.375,0],[.112,-.375,0],.018,OXIDE,9)
}

export function gauntlet(b:Forge) {
  b.loft([[-.354,.06,.064],[-.288,.067,.066],[-.205,.076,.078],
    [-.132,.09,.092],[-.049,.081,.078],[.007,.072,.065]],UNDER,18)
  b.loft([[-.291,.069,.072],[-.284,.075,.077],[-.224,.08,.084],
    [-.147,.094,.097],[-.091,.104,.104],[-.043,.102,.098],[-.036,.091,.086]],OIL,22,.89)
  // Outer vambrace swept over the radius, with a separate wrist cuff.
  const sleeve=press(b,[
    [-.297,.035,.071,.061,.015],[-.291,.062,.087,.042,.026],
    [-.257,.069,.092,.048,.018],[-.194,.081,.103,.048,.008],
    [-.127,.093,.115,.052,-.009],[-.083,.099,.12,.056,-.009],
    [-.062,.101,.122,.041,-.008],[-.057,.096,.11,.036,-.007],
  ],ALLOY,HIGHLIGHT,.006)
  press(b,[
    [-.242,.013,.093,.088,.003],[-.225,.017,.107,.093,.003],
    [-.121,.024,.128,.114,-.002],[-.094,.024,.129,.124,-.002],
    [-.086,.021,.116,.109,-.003],
  ],IRON,OIL,.001,8)
  b.rod([0,-.114,.13],[0,-.174,.118],.0027,FIELD,6,.002)
  for(const s of [-1,1]){
    b.cable([1,2,3,4,5,6].map(j=>sleeve(.5+s*.322,j)),.0038,OIL,5,10)
    stud(b,sleeve(.5+s*.227,5),s*.72,.0048)
    stud(b,sleeve(.5+s*.227,2),s*.63,.0045)
  }
  for(let n=0;n<3;n++){
    const y=-.294-n*.019
    b.loft([[y-.012,.063,.064],[y-.007,.071,.073],[y,.073,.073],[y+.009,.069,.07]],
      n===0?OXIDE:n===1?OIL:ALLOY,16,.97)
  }
}

export function palm(b: Forge) {
  b.loft([[-.112,.027,.061],[-.089,.035,.068],[-.038,.038,.064],[-.009,.038,.055],[.014,.031,.047]],
    UNDER,16,.78)
  b.at([.018,0,0],[0,Math.PI*.5,0],()=>{
    press(b,[
      [-.109,.041,.015,.01,.005],[-.104,.059,.028,.006,.009],
      [-.086,.067,.034,.005,.002],[-.046,.067,.04,.007,-.003],
      [-.018,.054,.043,.011,-.004],[-.008,.041,.039,.02,-.003],
    ],ALLOY,TUNGSTEN,.004,12)
    for(const s of [-1,1])stud(b,[s*.032,-.059,.031],s*.31,.0038,OXIDE)
  })
  b.rod([-.029,-.059,0],[-.039,-.059,0],.041,OIL,16,.038)
  b.rod([-.038,-.059,0],[-.043,-.059,0],.028,FIELD,16,.021)
  b.rod([-.008,-.021,.039],[-.048,-.052,.075],.027,OIL,10,.021)
  b.oval([-.048,-.052,.075],[.022,.022,.021],UNDER,9)
  b.rod([-.048,-.052,.075],[-.079,-.092,.062],.021,ALLOY,9,.016)
  b.oval([-.079,-.092,.062],[.016,.016,.015],TUNGSTEN,9)
}

/** Resting lengths of each digit, little finger first. */
export const lengths = [.081,.097,.105,.096]
export function digits(b: Forge) {
  for(let i=0;i<4;i++){
    const z=(i-1.5)*.032
    const length=lengths[i]
    b.oval([.005,0,z],[.021,.023,.016],ALLOY,9)
    for(let j=0;j<3;j++){
      const root=length*[.046,.447,.745][j]
      const end=length*[.422,.729,.99][j]
      const radius=[.0156,.0147,.013][j]
      b.rod([0,-root,z],[0,-end,z],radius,j===1?OIL:ALLOY,8,radius*.91)
      b.oval([0,-end,z],[radius*.89,radius*.91,radius*.92],j===2?TUNGSTEN:UNDER,7)
    }
  }
}
