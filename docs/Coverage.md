# Highwire world coverage

Highwire combines a regional street and building map of New York and New Jersey with local surveys. The level of detail depends on the source, its date, the graphics setting and the camera distance. A searchable location may have mapped streets, an estimated skyline and generated ground cover. Gaps and changes since the surveys can affect any individual address.

## What the map contains

| Layer | Source data in this build | What the game adds |
| --- | --- | --- |
| Streets and places | OpenStreetMap extracts, Census boundaries, 49,954 place records and 328,481 street records | Road widths where missing, junctions, markings, traffic, pedestrians, parked vehicles and signs |
| Buildings | 9,376,922 source outlines from OpenStreetMap, NYC OTI and Microsoft | Missing heights and roof shapes, facade materials, windows, ornament, room views and shop fronts |
| Land | 818 Mapzen Skadi elevation tiles resampled to a 64 m grid | Smoothed slopes, fit to structures and roads, and generated ground cover |
| Vegetation and water | Mapped land use, waterways, coastline and NYC Parks tree locations | Tree shapes, supplementary planting, bank geometry and moving water |
| Map display | 10,841 rendered map tiles at several zoom levels | Simplified outlines and labels, with Natural Earth data for context beyond the game region |

The [geographic build statistics](../public/geo/statistics.json) count 4,601,689 OpenStreetMap outlines, 1,077,071 municipal outlines and 3,698,162 machine-detected footprints. The [source notes](../public/geo/credits.txt) record dates and licenses. An outline can represent part of a structure. The distant view repeats a simplified selection.

**Most initial heights are estimates.** The base map uses 6,614,732 machine-estimated heights and 1,398,041 other inferences. The remaining values come from NYC height records (1,075,981), OpenStreetMap heights (241,202), floor counts (46,842) and building parts (124). Later surveys and landmark models refine selected buildings. Neither footprint nor height data establishes the appearance of a facade.

All dimensions below use [game coordinates](../src/geo/types.ts). The projection fixes the metres per degree around Midtown, so distance and area estimates become less accurate farther north or south.

## USGS laser surveys

The U.S. Geological Survey’s 3D Elevation Program (3DEP) provides airborne lidar data. The [study records](../public/geo/statistics.json) list **273,080,473 usable laser returns across 12 windows**. The rectangles total 272.63 km² on the game grid. They cover parts of the places named below and can extend beyond city limits. They include open land, water and gaps in the samples.

The [roof fitter](../tools/geo/roofs.py) updated **91,277 building records**. Of these, 61,762 received a height alone and 29,515 received fitted roof geometry. A single roof may have several planes, so the detailed map contains 46,982 patches. The [game decoder](../src/geo/codec.ts) reads those patches under 29,515 distinct feature IDs. The table counts each such ID once in the fitted column.

| Study area | Window in metres | Laser returns | Height only | Fitted IDs | Roof patches |
| --- | ---: | ---: | ---: | ---: | ---: |
| Albany, NY | 4,608 × 4,608 | 20,599,399 | 7,683 | 4,527 | 6,530 |
| Buffalo, NY | 5,632 × 5,632 | 15,666,139 | 8,101 | 3,759 | 6,639 |
| Cornell and Ithaca, NY | 4,608 × 3,584 | 22,241,177 | 1,075 | 986 | 1,821 |
| Rochester, NY | 5,120 × 4,608 | 26,198,493 | 11,072 | 4,419 | 7,812 |
| Syracuse, NY | 4,608 × 4,608 | 31,942,718 | 7,415 | 3,790 | 6,624 |
| Atlantic City, NJ | 6,144 × 3,584 | 17,238,686 | 3,689 | 2,555 | 3,928 |
| Camden, NJ | 4,096 × 4,096 | 11,007,595 | 3,771 | 2,692 | 3,263 |
| Jersey City and Hoboken, NJ | 4,608 × 7,680 | 31,820,949 | 1,210 | 1,238 | 1,319 |
| New Brunswick, NJ | 4,608 × 4,096 | 5,259,506 | 1,422 | 1,128 | 2,117 |
| Newark, NJ | 5,632 × 5,632 | 30,125,129 | 403 | 502 | 698 |
| Princeton, NJ | 4,096 × 3,584 | 46,928,910 | 2,152 | 1,158 | 2,206 |
| Trenton, NJ | 4,608 × 4,096 | 14,051,772 | 13,769 | 2,761 | 4,025 |
| **Total** | | **273,080,473** | **61,762** | **29,515** | **46,982** |

The [point tile reader](../tools/geo/ept.py) and [LAS/LAZ importer](../tools/geo/las_grid.py) sample heights and classified ground returns on a 1 m grid. The original point density varies. The fitter estimates roof height above nearby ground, rejects weak or conflicting matches and retains the base map where evidence is insufficient. The return counts include ground and other surfaces. Players load the resulting building geometry.

[Campus profiles](../tools/geo/campuses.py) account for 11 of the fitted records, including separate sections of Blair Arch and Holder Hall. The [landmark models](../src/world/landmarks/campus.ts) add architectural detail to Nassau Hall, Princeton University Chapel, McGraw Tower, Uris Library and other sites.

## NYC roof geometry and landmarks

The [NYC roof index](../public/roofs/index.json) records 1,074,800 structures and 1,569,109 roof polygons processed from the 2014 CityGML survey published by the NYC Office of Technology and Innovation (NYC OTI). The [converter](../tools/world/roofs.py) distributes the polygons across 261 files, repeating records at tile boundaries.

The [loader](../src/world/roofs.ts) checks municipal IDs, construction year, footprint overlap, area and height before using those polygons in the detailed view. The processed count includes records that may fail these checks. A separate [table of 72 tower matches](../src/city/survey-links.json) links mapped building groups to municipal records. The [matching code](../src/city/surveys.ts) skips changed geometry.

- The [Manhattan landmark models](../src/world/landmarks/manhattan.ts) include the Empire State Building, Chrysler Building and One World Trade Center.
- At Columbia, [Low Memorial Library](../src/world/landmarks/campus/columbia.ts) uses the municipal plan and heights. The porch and stairs are modeled interpretations. Near NYU, the [Washington Square Arch](../src/world/landmarks/campus/washington.ts) combines the mapped footprint with an opening and ornament reconstructed from dimensions and historical references.
- The [harbor study](../tools/monuments/survey.py) references separate 2014 New Jersey laser samples for Liberty and Ellis Islands. These samples are outside the 12 study totals above. The statue, masonry and ornament are modeled interpretations. [Bridge models](../src/world/landmarks/bridgeStructure.ts) add decks, towers and cables along mapped crossings.

## Terrain and tidal shorelines

The [elevation builder](../tools/terrain/build.py) smooths the terrain onto a 64 m grid. The [shoreline tool](../tools/terrain/tides.py) clips raised terrain where it intersects [OpenStreetMap ocean and estuary polygons](../tools/geo/ocean.py). This keeps estuary water level beside sloping ground, roads and piers. Inland lakes and reservoirs retain the local terrain elevation.

The [shoreline index](../src/coast-index.json) lists **97 patch files** alongside the [818 elevation tiles](../public/elevation/index.json). Reading those files with the [coast format](../src/coast.ts) gives 1,745 affected blocks of 2,048 m per side. Only the intersecting portions change. The files mark 552,940 original terrain triangles and store 699,382 dry triangles and 583,927 bank segments. These are mesh counts. Several segments can represent one bank.

The [water reference height](../src/terrain.ts) is fixed at game zero inside the tidal cuts. The [renderer](../src/world/water.ts) offsets nearby water by 0.22 m to separate it from the terrain. The game has no tide timetable, measured water depths or flood model. Shoreline placement follows the mapped polygons, and narrow piers or banks may differ from current conditions. The [shoreline tests](../tests/world/coast.test.ts) sample Hudson and East River edges, the Central Park reservoir and Cayuga Lake.

## Photography and ground cover

### Roof colour

The [NYC Orthos 2024 catalog](../public/city/orthos/manifest.json) includes **1,174 distinct cells covering 76.94 km² of the game grid** in parts of Manhattan, Brooklyn, Queens and the Bronx. The area includes streets, water and other surfaces where the game never applies roof photography. This selection excludes Staten Island and New Jersey.

[NYC OTI’s source notes](../public/city/orthos/CREDITS.txt) date the six-inch imagery to March 14–24, 2024. The [converter](../tools/city/orthophoto.py) reprojects it, softens existing shadows and adds overlapping edges. Each cell has a 256 m core. The 367 larger images store 960 pixels across that core, about 0.27 m per pixel. The 807 smaller images store 480 pixels across it, about 0.53 m per pixel. Resampling can reduce effective detail.

[Balanced, High and Cinematic](../src/ui/menu.ts) stream these images for eligible nearby flat roofs. The [roof material](../src/city/rooftops/coating.ts) blends colour into the surface before lighting. [Building selection](../src/city/geometry.ts) excludes sloping roofs, custom models and buildings known to postdate 2024. [Performance](../src/city/rooftops/survey.ts) skips the layer. These photographs supply colour only. A building that changed between the geometry survey and the photography may show a mismatch.

### Ground colour

The [aerial catalog](../src/street/imageTiles.ts) uses [USDA National Agriculture Imagery Program photography](../tools/street/imagery.py) from The National Map. The [generated catalog](../src/street/coverTiles.ts) uses [mapped land cover and terrain](../tools/street/cover.py). All 990 ground images decoded at 1,024 × 1,024 pixels.

| Game resolution | Aerial files | Generated files | Cells present in both |
| --- | ---: | ---: | ---: |
| 2 m per pixel | 237 in `metro` | 32 in `local` | 28 |
| 16 m per pixel | 20 in `state` | 701 in `cover` | 8 |

The [ground renderer](../src/street/ground.ts) prefers photography within each resolution. The two resolutions can also overlap. At the lighting centers listed below, Midtown and Princeton have fine aerial tiles. Cornell and Montclair use coarse generated cover. Those examples describe the center tile only. Some coastal images contain blank offshore pixels.

## How lighting was calculated

The lighting is a **simulation of the game geometry**. Each calculation starts with a 3,072 m square sampled at one metre, including a 512 m border on every side. The input stores the top surface, a material class and the bearing of a nearby edge. A CUDA calculation samples the skyline and estimates visible sky and diffuse reflected light for a specified sun direction. No light meter or aerial camera measured these values. Simplifying a building to its top surface can hide passages and overhangs.

Each output covers a 2,048 m square at 32 unevenly spaced heights. High and Cinematic request a 512 × 512 grid per height. Balanced and Performance use the 128 × 128 version. Midtown used 256 directions and 182 radial samples. The other eleven fields used 512 directions and 246 radial samples. The renderer loads one nearby field at a time and uses a local horizon estimate outside the fields or if loading fails.

The [lighting index](../src/city/atlas.json) lists centers in game metres east and south of 40.7484° N, 73.9857° W. Negative X is west and negative Z is north. Feature counts describe rasterized building pieces supplied to the solver. They can include multiple pieces of a single building and overlap between fields.

| Field | X | Z | Input pieces |
| --- | ---: | ---: | ---: |
| midtown | 0 | -576 | 29,416 |
| princeton | -56,856 | 44,408 | 4,642 |
| cornell | -210,944 | -188,796 | 5,666 |
| columbia | 2,024 | -6,620 | 12,768 |
| village | -940 | 1,872 | 28,794 |
| financial | -2,416 | 3,920 | 9,922 |
| brooklyn | -368 | 3,920 | 15,387 |
| jersey | -4,464 | 3,248 | 4,138 |
| newark | -15,172 | 1,488 | 9,397 |
| montclair | -19,408 | -7,264 | 6,587 |
| harlem | 3,056 | -8,668 | 9,752 |
| liberty | -5,580 | 5,296 | 1,458 |

The [second lighting pass](scatter.json) covers the same twelve fields. It adds 256 × 256 × 24 samples and traces 1,024 paths per valid location with up to four diffuse reflections. It excludes the direct sky and initial direct sunlight already accounted for in the first pass. [Balanced, High and Cinematic](../src/city/irradiance.ts) stream these fields. Performance omits them. A fixed sun and simplified height fields limit the representation of moving shadows, fine overhangs and traffic. The renderer adjusts the result for weather and time of day.

The 4,608 × 4,608 masonry atlases combine generic scanned materials with projected relief and a [sky visibility calculation](facets.json) using 192 directions and 72 steps. Buildings share these materials. Window details, interior panoramas and reflections are illustrative.

## Checks and limits

The [Midtown report](../public/city/midtown-bake.json) and [regional reports](regional-bakes.json) record the lighting calculations. All 24 primary light files and 12 indirect light files matched their recorded SHA-256 hashes. All roof images decoded and matched their catalog hashes. The [roof tests](../tests/city/orthophoto.test.ts) check the selection and page loading at five destinations across the four covered boroughs.

The geographic indexes matched 11,160 detailed and 11,136 distant region files, with 6,650 sea regions marked separately. The [offline geographic check](../tools/geo/check.ts) read streets, buildings and map tiles at 18 locations from Buffalo to Montauk and Plattsburgh to Cape May. It also checked search records. File integrity and sampled locations cannot establish visual accuracy at every address or validate every route.

See [project credits](../public/credits.txt) and [geographic sources and terms](../public/geo/credits.txt) for the source records and licenses.
