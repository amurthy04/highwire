import type {Vector3} from 'three'
import type {Site} from './batch'

/** Shared lifecycle for the streamed landmarks and their motion geometry. */
export interface LandmarkModel {
  site:Site
  prepare?:(distance:number)=>Promise<void>
  update?:(time:number,p?:Vector3)=>void
  dispose?:()=>void
}

export {surveyedTowers} from './manhattan/profiles'
export {empire} from './manhattan/empire'
export {chrysler} from './manhattan/chrysler'
export {oneWorldTrade} from './manhattan/trade'
