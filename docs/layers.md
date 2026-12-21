# Archived design notes from the earlier build
See src/environment.ts for shared values. The renderer uses THREE.ACESFilmicToneMapping and exposure from that file, shadowMap.type = THREE.PCFSoftShadowMap, a daylight environment map, sun tracks the player in snapped increments (shadows disabled on low). Default season early autumn, lush green and changing to gold. Palette is cinematic, rich color and contrast. Camera vertical FOV ~55, near 0.12 m, far 6500 m. All geometry in global coordinates. Direct scene rendering with postprocess. y=0 ground. Hero feet y=0.14, road y=0.04, sidewalks y=0.12, water surface y=0.22, bridges y>=0.38. Share bridge logic with me.

Please implement and export your class in src/city/index.ts (City) and src/street/index.ts (Street). Both must have:
- constructor(scene: THREE.Scene, quality: Quality)
- optional ready: Promise<void> for shared textures etc
- add(tile: GeoTile): void // can enqueue refinement work
- remove(tile: GeoTile): void
- update(dt:number, position: THREE.Vector3, camera:THREE.PerspectiveCamera): void
- dispose(): void
I supply tiles from src/geo, default ring ~1 km detail tiles, ~4km distant. Distant tiles are active even when fully covered by detail tiles. Please handle avoiding overlap (e.g. control visibility by distance based on detail tile presence by splitting distant geometry to 512 cells, or shader masks). Street can choose not to render distant except major roads/areas. Water is a separate layer rendered by me. Keep CPU costs low during add. Budget ~200k visible triangles on medium per layer, ~400k on high. Minimize draw calls and vertex shader costs. More is okay depending on measured performance. Avoid waste. Low setting is for mobile and software rendering and optional. Streaming shader LOD or distance culling may be based on player position. Please coordinate if anything needs to change.
