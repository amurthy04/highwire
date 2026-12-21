import type {Quality} from '../environment'
import type {Weather} from '../engine/sky'
import {DEFAULT_SOUND,type SoundSettings} from '../audio/types'
import {CHAPTERS,LEVELS} from './story'
import type {Spot} from './places'

export interface Settings {
  sound:SoundSettings; weather:Weather; quality:Quality|'cinematic'|'auto'
  adaptiveHud:boolean; automaticDisplay:boolean; manualSwing:boolean; haptics:boolean; swingToggle:boolean; swapMouse:boolean; tilt:boolean; shake:boolean; blur:boolean; focus:boolean; invert:boolean; captions:boolean; hints:boolean
  sensitivity:number; fov:number; exposure:number; resolution:number; difficulty:'friendly'|'hero'|'relentless'
}
export interface RecordBook {
  version:1; xp:number; chapter:number; chapterStep:number; distance:number; time:number; lifetime:number
  swingCount:number; highestSpeed:number; tricks:number; perfect:number; combo:number; defeats:number
  greetings:number; points:number[]; cleared:string[]; times:Record<string,number>; location:Spot|null
  tracked:Spot|null; settings:Settings
}
export const freshSettings=():Settings=>({
  sound:{...DEFAULT_SOUND},weather:'cycle',quality:'auto',
  adaptiveHud:true,automaticDisplay:true,manualSwing:false,haptics:true,swingToggle:false,swapMouse:false,tilt:true,shake:true,blur:true,focus:true,invert:false,captions:true,hints:true,
  sensitivity:1,fov:62,exposure:1,resolution:1,difficulty:'hero'
})
export function fresh():RecordBook {
  return {version:1,xp:0,chapter:0,chapterStep:0,distance:0,time:0,lifetime:0,swingCount:0,
    highestSpeed:0,tricks:0,perfect:0,combo:0,defeats:0,greetings:0,points:[],cleared:[],times:{},
    location:null,tracked:null,settings:freshSettings()}
}
const key='highwire.nynj.save.1'
export const levelOf=(xp:number)=>Math.max(1,LEVELS.filter(e=>xp>=e.xp).length)
export const thresholds=(xp:number)=>{
  const lvl=levelOf(xp),base=LEVELS[lvl-1].xp,cap=LEVELS[lvl]?.xp
  return {lvl,next:cap,xp,progress:cap?(xp-base)/(cap-base):1}
}
const spotOk=(s:Spot|null)=>s===null||s&&typeof s.name==='string'&&typeof s.area==='string'
 &&Number.isFinite(s.x)&&Number.isFinite(s.z)&&Math.abs(s.x)<524288&&Math.abs(s.z)<524288

export function restore():RecordBook {
  const raw=fresh()
  try{
    const data:RecordBook=JSON.parse(localStorage.getItem(key)||'null')
    if(!data||data.version!==1)return raw
    for(const k of Object.keys(raw) as (keyof RecordBook)[]){
      if(typeof raw[k]==='number'&&(!Number.isFinite(data[k])||Number(data[k])<0))return raw
    }
    if(!Array.isArray(data.points)||!Array.isArray(data.cleared)||!data.times)return raw
    if(!spotOk(data.location)||!spotOk(data.tracked))return raw
    if(!Number.isInteger(data.chapter)||data.chapter>CHAPTERS.length)return raw
    if(!Number.isInteger(data.chapterStep)||data.chapterStep>(CHAPTERS[data.chapter]?.trail?.length??0))data.chapterStep=0
    const settings={...raw.settings,...data.settings,sound:{...DEFAULT_SOUND,...data.settings?.sound}}
    return {...raw,...data,settings}
  }catch{return raw}
}
export function store(data:RecordBook) {
  try {localStorage.setItem(key,JSON.stringify(data));return true}
  catch{return false}
}
