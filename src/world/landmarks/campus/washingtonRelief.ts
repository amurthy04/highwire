import {Color, Euler, Quaternion, SphereGeometry, Vector3} from 'three'
import type {Details} from '../batch'
import type {P} from './fabric'

// Fixed architectural relief, modeled in local marble coordinates. All of
// the profiles and poses below are interpretations of the two carved groups.
// Nothing is rigged and no faces are reconstructed from photographs.
const bone=0xefe9dd, ash=0xd2c9bb, chalk=0xf5f1e8, pit=0x9b9181
const sides=[-1,1]
const tint=new Color(),q=new Quaternion(),axis=new Vector3(),up=new Vector3(0,1,0),p=new Vector3()
const n=new Vector3(),v=new Vector3(),a=new Vector3(),b=new Vector3()
type Row=[height:number,x:number,width:number,depth:number,radius:number,flute?:number]

export function* fixedRelief(g:Details,depth:number){
  const ball=new SphereGeometry(1,9,6)
  const arc=(center:number,base:number,scale:number,side:number,offset:number,main:boolean)=>{
    // Face the avenue. The three figures share woodcut-like chiselled facets
    // but their weights fall on opposite feet and the cloaks fold separately.
    const pos=(x:number,y:number,d:number):P=>[center+scale*side*x,base+scale*y,-depth-offset-scale*d]
    const oval=(x:number,y:number,d:number,w:number,h:number,z:number,color:number,lean=0)=>{
      q.setFromEuler(new Euler(0,0,side*lean))
      g.emit(ball,p.set(...pos(x,y,d)),q,w*scale,h*scale,z*scale,color)
    }
    const bar=(from:P,to:P,size:number,color:number,steps=5)=>{
      g.beam(pos(...from),pos(...to),size*scale,color,steps)
    }
    const limb=(from:P,to:P,r:number,d:number,color:number)=>{
      a.set(...pos(...from));b.set(...pos(...to))
      axis.subVectors(b,a)
      const l=axis.length()
      q.setFromUnitVectors(up,axis.normalize())
      g.emit(ball,p.addVectors(a,b).multiplyScalar(.5),q,r*scale,l*.573,d*scale,color)
    }
    const section=(rows:Row[],steps:number,color:number)=>{
      const index=g.size
      for(let j=0;j<rows.length;j++){
        const [y,x,w,d,r,gather=0]=rows[j]
        for(let i=0;i<steps;i++){
          const phi=i*2*Math.PI/steps
          const c=Math.cos(phi),s=Math.sin(phi)
          const edge=9*phi-.96*y+.39*Math.sin(y*1.7)
          const flute=gather*(.73*Math.sin(edge)+.26*Math.cos(2*edge+.321))
          const u=x+(w+flute)*s*side,z=d+(r+flute)*c
          const ao=.893+.115*Math.max(0,c)+1.58*flute
          tint.setHex(color).multiplyScalar(ao)
          g.p.push(...pos(u,y,z));g.n.push(0,0,0);g.c.push(tint.r,tint.g,tint.b)
          if(j){
            const k=index+j*steps+i,t=index+j*steps+(i+1)%steps
            g.ix.push(k-steps,k,t,k-steps,t,t-steps)
          }
        }
      }
      // Central differences follow both the pleats and the flare of the coat.
      for(let j=0;j<rows.length;j++)for(let i=0;i<steps;i++){
        const k=index+j*steps+i
        const left=k+(i?-1:steps-1),right=k+(i===steps-1?1-steps:1)
        const lo=j?k-steps:k,hi=j===rows.length-1?k:k+steps
        v.fromArray(g.p,3*right).sub(p.fromArray(g.p,3*left))
        n.fromArray(g.p,3*hi).sub(p.fromArray(g.p,3*lo)).cross(v).normalize()
        g.n[3*k]=n.x;g.n[3*k+1]=n.y;g.n[3*k+2]=n.z
      }
    }
    // In stone the hair, facial planes and neck are one block. Shallow
    // recesses pick up side light without painting artificial black eyes.
    const head=(x:number,d:number)=>{
      section([
        [3.639,x,.132,d,.146],[3.83,x,.169,d,.165],
        [3.862,x+.02,.114,d+.073,.147],
        [3.931,x+.022,.182,d+.044,.197],
        [4.111,x+.013,.233,d+.007,.232],
        [4.251,x,.22,d,.212],[4.316,x,.227,d,.224],
        [4.412,x-.014,.211,d,.197],[4.498,x-.014,.139,d,.115],[4.532,x,.011,d,.011]
      ],main?16:10,bone)
      oval(x-.013,4.357,d-.063,.254,.212,.224,ash,.125)
      if(!main)return
      for(const s of sides){
        oval(x+.23*s,4.111,d+.011,.049,.083,.045,bone)
        oval(x+.086*s,4.208,d+.203,.071,.027,.032,ash,-s*.07)
        oval(x+.087*s,4.247,d+.202,.092,.043,.049,chalk,.036-s*.127)
        oval(x+.111*s,4.121,d+.182,.088,.072,.052,bone,s*.33)
        for(let k=0;k<3;k++){
          oval(x+s*(.19+.021*k),4.365-.041*k,d+.073-.082*k,.073,.121,.087,k===0?bone:ash,-s*.3)
        }
      }
      oval(x+.018,4.166,d+.217,.045,.112,.055,chalk,-.042)
      oval(x+.025,4.107,d+.257,.056,.047,.049,bone)
      oval(x+.029,4.031,d+.225,.083,.021,.035,ash)
      oval(x+.029,4.003,d+.223,.063,.012,.024,pit)
      oval(x+.027,3.936,d+.177,.117,.079,.085,bone,.04)
      oval(x+.011,4.452,d+.121,.177,.061,.105,bone,.217)
    }

    if(!main){
      // Companion reliefs flank the tall centre figure. The lower bodies
      // disappear into diagonal folds with flame-shaped crests.
      section([
        [.018,0,.503,.112,.341,.052],[.134,.051,.619,.157,.409,.054],
        [.58,.029,.544,.157,.424,.072],[1.35,-.047,.501,.195,.383,.061],
        [2.014,-.114,.443,.176,.351,.064],[2.574,.015,.372,.174,.285,.031],
        [2.754,.033,.387,.161,.31,.029],[3.098,.05,.47,.166,.361,.035],
        [3.389,.079,.536,.15,.325,.037],[3.586,.124,.417,.171,.28,.024],
        [3.688,.131,.176,.157,.172,.013],[3.831,.145,.131,.155,.147]
      ],20,ash)
      head(.138,.174)
      limb([.471,3.521,.195],[.619,2.809,.264],.141,.152,bone)
      limb([.617,2.817,.261],[.307,2.401,.584],.128,.12,bone)
      oval(.281,2.372,.601,.107,.151,.086,ash,.183)
      for(let j=0;j<3;j++){
        bar([.371,3.611-.06*j,.315],[-.282,3.012-.11*j,.497],.079,softTone(j))
      }
      section([
        [4.31,.136,.284,.157,.264],[4.435,.113,.285,.121,.274],
        [4.663,.037,.149,.064,.134],[4.744,-.145,.028,.015,.049],
      ],10,ash)
      return
    }
    // Bunched cloak behind the breeches. The two piers differ in stance,
    // lapels, arm placement and the object held in the lowered hand.
    const cloak=side<0
    section([
      [.062,.051,.593,-.185,.297,.041],[.237,.111,.773,-.157,.331,.067],
      [.821,.091,.712,-.197,.296,.075],[1.164,.067,.773,-.124,.346,.063],
      [1.611,-.036,.711,-.079,.281,.058],[2.272,-.066,.538,-.076,.297,.043],
      [2.651,.033,.522,-.04,.289,.041],[3.282,.091,.617,-.083,.312,.033],
      [3.622,.082,.69,-.044,.293,.029],[3.737,.067,.313,-.052,.216,.011]
    ],22,0xc7bcac)
    for(const s of sides){
      const x=s*(s<0?.305:.257),z=s<0?.366:.147,k=.218*s
      oval(x+.034*s,.122,z+.165,.178,.126,.345,ash)
      section([
        [.087,x,.151,z,.176],[.23,x,.125,z,.121],[.389,x,.113,z,.132],
        [.715,x,.152,z,.158],[.894,x,.161,z,.162],
        [.982,x,.193,z,.187],[1.126,x,.191,z,.193],[1.153,x,.162,z,.172],
        [1.241,x,.164,z,.163],[1.326,x,.207,z,.206,.019],
        [1.659,k,.214,z*.82,.219,.014],[2.036,k,.239,z*.68,.237,.018],
        [2.249,k,.208,z*.68,.205],
      ],12,warmTone(s))
      section([[.972,x,.193,z,.193],[1.01,x,.2,z,.196],[1.025,x,.19,z,.177]],12,shadeTone(s))
      oval(x,1.241,z+.111,.13,.113,.086,bone)
      for(let j=0;j<3;j++)bar([x-.084,.54+.143*j,z+.091],[x+.086,.563+.143*j,z+.111],.025,ash,4)
    }
    section([
      [1.83,0,.399,.127,.284],[2.046,-.01,.488,.143,.346],
      [2.357,-.018,.471,.136,.366],[2.55,.026,.402,.13,.335],
      [2.776,.047,.409,.124,.348],[3.024,.041,.486,.112,.427],
      [3.41,.016,.591,.113,.408],[3.572,.02,.576,.108,.342],
      [3.728,.043,.244,.071,.19],
    ],18,ash)
    for(const s of sides){
      // Lapels, long coat tails and ridges of gathered cloth.
      section([
        [1.164,.578*s,.197,-.033,.321,.015],[1.617,.443*s,.216,.057,.348,.023],
        [2.323,.298*s,.253,.09,.324,.011],[2.626,.287*s,.217,.182,.274,.016],
        [3.076,.331*s,.219,.195,.292,.014],[3.542,.318*s,.281,.153,.262,.011],
        [3.681,.211*s,.12,.126,.147]
      ],12,bone)
      const y0=3.59
      bar([.246*s,y0+.073,.359],[.35*s,y0-.179,.481],.126,chalk)
      bar([.35*s,y0-.179,.481],[.107*s,2.839,.532],.109,chalk)
      for(let j=0;j<5;j++)oval(s*(.249-.028*j),3.348-.184*j,.501,.044,.043,.042,lightTone(j))
    }
    head(.029,.146)
    oval(.025,3.698,.293,.259,.097,.174,chalk)
    oval(.057,3.499,.438,.145,.239,.086,bone,-.094)
    bar([.526,3.52,.371],[.057,3.083,.542],.134,lightTone(0))
    bar([.057,3.083,.542],[-.418,2.639,.423],.134,bone)
    oval(.037,2.551,.49,.13,.087,.042,ash)
    const hand:P=cloak?[.133,2.83,.568]:[.359,2.604,.529]
    limb([.522,3.493,.15],[.728,2.863,.302],.187,.191,bone)
    limb([.749,2.866,.322],hand,.152,.143,ash)
    oval(...hand,.172,.109,.128,bone,.2)
    limb([-.497,3.51,.136],[-.617,2.84,.197],.192,.209,bone)
    limb([-.621,2.84,.19],[-.662,2.273,.401],.147,.161,ash)
    oval(-.665,2.176,.41,.118,.158,.127,bone,-.065)
    if(cloak){
      bar([-.616,2.351,.514],[-.79,1.817,.547],.144,chalk,10)
      bar([-.629,2.253,.532],[-.644,2.191,.536],.154,ash,8)
    } else {
      bar([-.717,2.303,.431],[-.774,.134,.492],.077,ash,7)
      bar([-.889,2.062,.442],[-.535,2.087,.444],.092,bone)
      for(const s of sides){
        oval(.519*s,3.542,.159,.222,.093,.252,ash)
        for(let i=0;i<6;i++){
          const x=s*(.576+.108*Math.cos(.52*i))
          bar([x,3.521,.332],[x+.033*s,3.367,.364],.039,bone,4)
        }
      }
    }
  }
  try{
    for(const sign of sides){
      const x=sign*6.856
      for(const flank of sides){
        arc(x+flank*.811,3.264,.952,flank,.153,false)
        yield
      }
      arc(x,3.245,1.069,sign,.666,true)
      yield
    }
  }finally{ball.dispose()}
}

const softTone=(j:number)=>j%2?0xd7ccb9:bone
const warmTone=(s:number)=>s<0?0xe7ded2:0xded3c3
const shadeTone=(s:number)=>s<0?0xc6baab:0xb1a694
const lightTone=(j:number)=>j%2?0xebdfd0:chalk
