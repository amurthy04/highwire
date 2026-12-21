// All map geometry uses global game metres. +X east, +Z south, +Y up.
// A tile owns [tx * size, (tx+1) * size) × [tz * size, (tz+1) * size).
export const DETAIL_SIZE = 512
export const DISTANT_SIZE = 2048
export type GeoLOD = 'detail' | 'distant'

export function project(lon: number, lat: number) {
  return { x: (lon + 73.9857) * 84400, z: (40.7484 - lat) * 111111 }
}
export function unproject(x: number, z: number) {
  return { lon: x / 84400 - 73.9857, lat: 40.7484 - z / 111111 }
}

export interface GeoPolygon {
  // Flat [x0, z0, x1, z1, ...], no closing duplicate. Traversal is CCW
  // in the numerical X,Z plane for outer rings and CW for holes.
  points: number[]
  // Starting VERTEX indices of inner rings in points, like earcut.
  // Example: holes[0] === 4 means an 8-number outer boundary.
  holes?: number[]
}

export type BuildingKind =
  | 'residential' | 'apartments' | 'office' | 'commercial'
  | 'industrial' | 'institutional' | 'garage' | 'church' | 'other'
export type WallMaterial = 'brick' | 'stone' | 'glass' | 'concrete' | 'metal' | 'wood'
export type RoofShape = 'flat' | 'gabled' | 'hipped' | 'pyramidal' | 'dome'

export interface Building extends GeoPolygon {
  /** NYC OTI building footprint identifier, for matching CityGML surfaces. */
  doittId?: number
  /** Optional runtime roof samples, one Y value per footprint vertex. */
  roofY?: number[]
  /** A mapped 3D part of an articulated building, grouped by parentId. */
  part?: boolean
  parentId?: number
  /** Indices of the original 512 m tile, also present at distant LOD. */
  ownerX?: number
  ownerZ?: number
  /** Runtime terrain samples added by the world loader. */
  ground?: number
  minGround?: number
  /** Stable numeric seed shared across levels of detail. */
  id: number
  /** Absolute roof height over Y=0 in metres, including any base. */
  height: number
  /** Absolute lower Y. Most buildings start at 0. */
  base: number
  kind: BuildingKind
  material?: WallMaterial
  roof?: RoofShape
  /** Construction year where known. */
  year?: number
}

export type RoadKind =
  | 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary'
  | 'residential' | 'service' | 'trail' | 'rail'

export interface Road {
  id: number
  points: number[]
  kind: RoadKind
  /** Total carriageway width, metres. */
  width: number
  /** Total across all directions. */
  lanes: number
  /** If true the vertex order is the direction of travel. */
  oneWay: boolean
  bridge: boolean
  tunnel: boolean
}

export type AreaKind = 'water' | 'park' | 'woods' | 'field' | 'sand' | 'industrial' | 'parking'
export interface GeoArea extends GeoPolygon {
  kind: AreaKind
}

export interface GeoTile {
  tx: number
  tz: number
  lod: GeoLOD
  size: number
  /** Unclipped. A building belongs to the tile of its centre. */
  buildings: Building[]
  /** Clipped to tile edges. Distant tiles carry major roads only. */
  roads: Road[]
  /** Clipped to tile edges. Includes ocean and inland waters. */
  areas: GeoArea[]
  /** Flat [x0,z0,x1,z1,...] for mapped tree locations in detail tiles. */
  trees: number[]
}
