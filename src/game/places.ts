import {project,unproject,type Place} from '../geo'
import {contains,type Point2} from '../world/spatial'
import {CLIPS} from './bounds'
import {HUDSON,EAST_MOUTH,UPPER_BAY,LIBERTY_ISLAND,ELLIS_ISLAND,GOVERNORS_ISLAND} from './waterfront'
import {START} from '../world/landmarks/perch'

export interface Spot extends Point2 {
  name:string; area:string; alias?:string
  dx?:number;dz?:number
  street?:boolean
}
const place=(name:string,area:string,lng:number,lat:number,alias='',street=false):Spot=>
  ({name,area,...project(lng,lat),alias,street})

export const HOME:Spot={...START,name:'Midtown perch',area:'Murray Hill',alias:'new york city nyc start home midtown manhattan'}
export const TRADE_PLAZA=place('Lower Manhattan','Financial District',-74.01344,40.71274,'one wtc freedom tower world trade one world')
export const SYRACUSE=place('Syracuse','Onondaga County',-76.1514,43.0499)
export const CAMPUS:Spot[]=[
  {name:'Princeton University',area:'Princeton, NJ',x:-56854,z:44409.4,alias:'nassau hall mercer university'},
  {name:'Cornell University',area:'Ithaca, NY',x:-210944.5,z:-188796.5,alias:'mcgraw clock tower college town library'},
  place('Columbia University','Morningside Heights',-73.96169,40.80802,'low library university upper west side nyc'),
  place('New York University','Greenwich Village',-73.99685,40.73086,'nyu university washington square arch parks village'),
  place('Rutgers University','New Brunswick, NJ',-74.4519,40.4987,'old queens'),
  place('SUNY Buffalo','Amherst, NY',-78.7889,43.0008,'buffalo university'),
  place('Syracuse University','Syracuse, NY',-76.1367,43.0380,'crouse'),
  place('Rensselaer Polytechnic','Troy, NY',-73.67895,42.729,'rpi'),
  place('Stony Brook University','Stony Brook, NY',-73.123,40.9141,'suny suffolk'),
]
export const PICKS:Spot[]=[
  HOME,
  {x:3.6,z:-3.8,name:'Empire State Building',area:'Midtown South',alias:'esb 34th street new york'},
  place('Times Square','Theater District',-73.9851,40.75812,'broadway 7th avenue nyc'),
  TRADE_PLAZA,
  {x:874,z:-357,name:'Chrysler Building',area:'Midtown East'},
  place('Central Park','Manhattan',-73.97096,40.77405,'bethesda terrace'),
  place('Brooklyn Bridge','East River',-73.99687,40.7062),
  place('Grand Central Terminal','Midtown East',-73.9771,40.7526,'station subway train'),
  ...CAMPUS.slice(0,4),
  {x:-4965.5,z:6572,name:'Statue of Liberty',area:'Liberty Island',alias:'statue of liberty new york'},
  {x:-4542.8,z:5476.45,name:'Ellis Island',area:'New York Harbor'},
  place('Hudson Yards','West Side',-74.0017,40.754,'high line vessel'),
  place('DUMBO','Brooklyn',-73.98951,40.7032,'brooklyn waterfront'),
  place('Prospect Park','Brooklyn',-73.9701,40.66),
  place('Coney Island','Brooklyn',-73.979,40.5731,'beach'),
  place('Flushing Meadows','Queens',-73.845,40.7465,'unisphere'),
  place('Long Island City','Queens',-73.9434,40.7485,'lic'),
  place('Yankee Stadium','The Bronx',-73.9264,40.82965,'baseball'),
  place('St. George','Staten Island',-74.0733,40.6434,'ferry'),
  place('Harlem','Upper Manhattan',-73.9483,40.8079,'125th'),
  place('West Point','Hudson Highlands',-73.9613,41.3915),
  place('Jersey City','Hudson County, NJ',-74.0342,40.7173,'exchange place'),
  place('Hoboken','Hudson County, NJ',-74.0303,40.7431),
  place('Liberty State Park','Jersey City, NJ',-74.0466,40.7078,'central railroad terminal liberty island'),
  place('Newark','Essex County, NJ',-74.1697,40.7357,'prudential'),
  place('Paterson Falls','Paterson, NJ',-74.1802,40.9155,'great waterfall'),
  place('Trenton','Mercer County, NJ',-74.7649,40.2207,'statehouse capitol'),
  place('Atlantic City','Jersey Shore',-74.42847,39.358,'boardwalk'),
  place('Cape May','Jersey Shore',-74.9234,38.932,'beach shore lighthouse'),
  place('Asbury Park','Jersey Shore',-74.0011,40.2229),
  place('Batsto Village','Pine Barrens',-74.6485,39.6415,'woods forest rural south jersey'),
  place('Delaware Water Gap','Warren County, NJ',-75.1245,40.9691,'valley mountain rural'),
  place('High Point','Sussex County, NJ',-74.6702,41.3207,'mountain rural'),
  place('Montauk Point','Long Island',-71.8573,41.0709,'lighthouse hamptons'),
  place('Hempstead','Long Island',-73.6182,40.7063,'nassau'),
  place('Albany','Capital Region',-73.75715,42.65276,'state capitol plaza'),
  place('Catskill Park','Catskill Mountains',-74.4186,42.0086,'slide mountain rural forest'),
  place('Lake Placid','Adirondacks',-73.9857,44.2814,'adirondack mountains'),
  place('Mount Marcy','Adirondacks',-73.92355,44.1125,'high peak highest mountain rural'),
  place('Plattsburgh','North Country',-73.4528,44.6995),
  SYRACUSE,
  place('Ithaca','Finger Lakes',-76.497,42.439,'cayuga'),
  place('Watkins Glen','Finger Lakes',-76.874,42.377,'gorge'),
  place('Rochester','Monroe County',-77.6109,43.1579),
  place('Buffalo','Erie County',-78.8796,42.8866),
  place('Niagara Falls','Western New York',-79.062,43.0832,'rainbow bridge canada'),
  ...CAMPUS.slice(4)
]
const districts:[number,number,string][]=[
  [-73.9857,40.7484,'Midtown South'],[-73.97945,40.7513,'Murray Hill'],
  // Land on each side of the Hudson. Keep river and island names out of
  // the nearest-neighborhood search so they cannot spill onto the shore.
  [-74.0339,40.7164,'Jersey City'],[-74.036,40.71,'Jersey City'],[-74.033,40.727,'Jersey City'],
  [-74.029,40.736,'Hoboken'],[-74.024,40.751,'Hoboken'],[-74.020,40.764,'Weehawken'],
  [-74.013,40.773,'Weehawken'],[-74.005,40.785,'West New York'],[-73.996,40.797,'North Bergen'],
  [-73.983,40.816,'Edgewater'],[-73.974,40.830,'Edgewater'],[-73.966,40.851,'Fort Lee'],
  [-73.953,40.873,'Englewood Cliffs'],[-74.0162,40.7145,'Battery Park City'],[-74.017,40.708,'Battery Park City'],
  [-74.01344,40.71274,'Financial District'],[-74.0126,40.703,'Financial District'],[-74.003,40.708,'Financial District'],
  [-74.011,40.720,'Tribeca'],[-74.0086,40.733,'West Village'],[-74.0061,40.746,'Chelsea'],
  [-74.073,40.643,'Staten Island'],[-74.064,40.617,'Staten Island'],[-74.077,40.666,'Bayonne'],
  [-74.007,40.679,'Red Hook'],[-74.017,40.647,'Sunset Park'],[-74.034,40.627,'Bay Ridge'],
  // Both sides of the crossing at 34th Street. Hunters Point and Gantry
  // Plaza are part of Long Island City, across the water from Kips Bay.
  [-73.9714,40.7491,'Tudor City'],[-73.9737,40.7466,'Murray Hill'],
  [-73.9594,40.7415,'Long Island City'],[-73.9569,40.7466,'Long Island City'],
  [-73.9523,40.7518,'Long Island City'],[-73.9455,40.7586,'Long Island City'],
  [-73.9505,40.7428,'Long Island City'],[-73.9414,40.7667,'Astoria'],
  [-73.9573,40.7359,'Greenpoint'],[-73.9494,40.7308,'Greenpoint'],
  [-73.9592,40.7284,'Greenpoint'],[-73.9767,40.734,'Stuyvesant Town'],
  [-73.9678,40.7533,'Midtown East'],[-73.9629,40.7583,'Midtown East'],
  [-73.958,40.7623,'Upper East Side'],[-73.953,40.7673,'Upper East Side'],[-73.947,40.776,'Upper East Side'],
  [-73.9865,40.7523,'Midtown'],[-73.978,40.7533,'Midtown East'],[-73.981,40.748,'Murray Hill'],
  [-73.9751,40.74235,'Kips Bay'],[-73.99298,40.74427,'Chelsea'],[-73.99,40.74049,'Flatiron'],
  [-73.9929,40.7358,'Union Square'],[-73.97763,40.76574,'Central Park South'],[-73.9711,40.782,'Central Park'],
  [-73.979,40.781,'Upper West Side'],[-73.9566,40.7768,'Upper East Side'],
  [-73.956,40.812,'Morningside Heights'],[-73.942,40.814,'Harlem'],[-73.94,40.843,'Washington Heights'],
  [-73.934,40.867,'Inwood'],[-73.99552,40.7301,'Greenwich Village'],[-74.002,40.724,'SoHo'],
  [-73.986,40.726,'East Village'],[-74.01,40.71,'Financial District'],[-74.0073,40.718,'Tribeca'],
  [-73.993,40.715,'Chinatown'],[-73.9853,40.715,'Lower East Side'],[-73.991,40.758,'Theater District'],
  [-73.995,40.765,'Hell’s Kitchen'],[-74.001,40.7543,'Hudson Yards'],[-73.957,40.718,'Williamsburg'],
  [-73.9895,40.703,'DUMBO'],[-73.984,40.693,'Downtown Brooklyn'],[-73.956,40.657,'Brooklyn'],
  [-73.918,40.782,'Astoria'],[-73.94,40.75,'Long Island City'],[-73.859,40.734,'Queens'],
  [-73.908,40.85,'The Bronx'],[-74.165,40.58,'Staten Island'],[-74.031,40.7432,'Hoboken'],
  [-74.052,40.699,'Liberty State Park'],[-74.0466,40.7078,'Liberty State Park'],[-74.048,40.717,'Jersey City']
]
const local=districts.map(([lon,lat,name])=>({...project(lon,lat),name}))
// Use the same shoreline on the radar and on map pins outside the loaded scene.
function outline(points:number[]) {
  const shape={points}
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity
  for(let i=0;i<points.length;i+=2){
    x0=Math.min(x0,points[i]);x1=Math.max(x1,points[i])
    z0=Math.min(z0,points[i+1]);z1=Math.max(z1,points[i+1])
  }
  return (p:Point2)=>p.x>=x0&&p.x<=x1&&p.z>=z0&&p.z<=z1&&contains(shape,p.x,p.z)
}
const hudson=outline(HUDSON),eastMouth=outline(EAST_MOUTH),upperBay=outline(UPPER_BAY)
const liberty=outline(LIBERTY_ISLAND),ellis=outline(ELLIS_ISLAND),governors=outline(GOVERNORS_ISLAND)
// Sampled west and east banks of the two channels around Roosevelt Island.
function betweenBanks(rows:[number,number,number][]) {
  const west=rows.map(([lat,lon])=>project(lon,lat))
  const east=rows.map(([lat,,lon])=>project(lon,lat))
  return outline(west.concat(east.reverse()).flatMap(p=>[p.x,p.z]))
}
const eastRiver=betweenBanks([
  [40.706,-74.0012,-73.9729],[40.708,-73.9990,-73.9720],[40.709,-73.9956,-73.9699],
  [40.7095,-73.9846,-73.9698],[40.710,-73.9811,-73.9696],[40.7105,-73.9782,-73.9699],
  [40.712,-73.9762,-73.9688],[40.717,-73.9740,-73.9672],
  [40.720,-73.9730,-73.9653],[40.723,-73.9723,-73.9625],[40.725,-73.9718,-73.9618],
  [40.728,-73.9714,-73.9611],[40.730,-73.9718,-73.9612],[40.733,-73.9737,-73.9622],
  [40.735,-73.9732,-73.9617],[40.737,-73.9725,-73.9598],[40.738,-73.9725,-73.9585],
  [40.7383,-73.9726,-73.9620],[40.739,-73.9725,-73.9626],[40.743,-73.9717,-73.9609],
  [40.7444,-73.9709,-73.9591],[40.745,-73.9703,-73.9586],[40.746,-73.9694,-73.9590],
  [40.748,-73.9678,-73.9577],[40.749,-73.9669,-73.9561],[40.751,-73.9652,-73.9545],
  [40.758,-73.9589,-73.9486],[40.766,-73.9509,-73.9422],[40.768,-73.9491,-73.9398],
  [40.770,-73.9475,-73.9349],[40.772,-73.9455,-73.9356],[40.773,-73.9444,-73.9376],
  [40.777,-73.9421,-73.9363]
])
const roosevelt=betweenBanks([
  [40.7497,-73.9615,-73.9609],[40.752,-73.9599,-73.9579],[40.755,-73.9575,-73.9547],
  [40.758,-73.9549,-73.9519],[40.765,-73.9484,-73.9455],[40.770,-73.9444,-73.9406],
  [40.772,-73.9421,-73.9403],[40.7728,-73.9404,-73.9400]
])
const regions:PicksRegion[]=PICKS.map(p=>({...p,name:p.area.includes(',')?p.area.split(',')[0]:p.area}))
type PicksRegion=Point2&{name:string}
export function district(p:Point2) {
  if(hudson(p))return 'Hudson River'
  if(eastRiver(p)||eastMouth(p))return roosevelt(p)?'Roosevelt Island':'East River'
  if(upperBay(p)){
    if(liberty(p))return 'Liberty Island'
    if(ellis(p))return 'Ellis Island'
    if(governors(p))return 'Governors Island'
    return 'New York Harbor'
  }
  let name='',nearest=Infinity
  const list=p.x>-12900&&p.x<17600&&p.z>-16700&&p.z<19400?local:regions
  for(const s of list){
    const d=(p.x-s.x)**2+(p.z-s.z)**2
    if(d<nearest){name=s.name;nearest=d}
  }
  if(nearest<13200**2)return name
  if(inBounds(p,0))return 'New Jersey'
  const {lat,lon}=unproject(p.x,p.z)
  return lat>43.7?'North Country':lon<-77?'Western New York':lon>-73.5&&lat<41.25?'Long Island':'New York State'
}
const polygons=CLIPS.map(points=>({points}))
export function inBounds(p:Point2,region?:number) {
  if(region!=null)return !!polygons[region]&&contains(polygons[region],p.x,p.z)
  return polygons.some(poly=>contains(poly,p.x,p.z))
}
export const meters=(a:Point2,b:Point2)=>Math.hypot(a.x-b.x,a.z-b.z)
export const distance=(m:number)=>m>=999.5?(m/1000).toFixed(m>=100000?0:1)+' km':Math.ceil(Math.max(m,0))+' m'
export function describe(p:Point2){
  const {lat,lon}=unproject(p.x,p.z)
  return lat.toFixed(4)+'° N  '+Math.abs(lon).toFixed(4)+'° W'
}
export function label(p:Place):Spot {
  return {x:p.x,z:p.z,name:p.name,area:p.locality||district(p)}
}
