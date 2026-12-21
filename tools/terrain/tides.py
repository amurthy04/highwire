"""Hydroflatten the tidal coastline without changing grade on land.

Run from the project root with Python 3.10+, numpy and shapely 2.1+.
Use python tools/terrain/tides.py PATH_TO_OCEAN_DB after building elevation.
The OSM ocean polygon source is produced by tools/geo/ocean.py. This keeps
lakes, reservoirs and nontidal rivers at their own elevations.

Each gzip patch contains little-endian uint16 blocks. A block starts with
its local 2 km tile ID, then counts of removed DEM faces, remaining dry
triangles and bank segments. Geometry uses 1/16 m tile-local coordinates.
Coastline data © OpenStreetMap contributors, ODbL.
"""
import argparse, gzip, json, sqlite3, time
from pathlib import Path
import numpy as np
import shapely as sh

SPAN=2048
GRID=64
COUNT=SPAN//GRID
PAD=16
STEP=16

def field(file):
    grid=np.frombuffer(gzip.decompress(file.read_bytes()),dtype='<i2').reshape(289,289)
    return np.cumsum(grid,axis=1)[PAD:-PAD,PAD:-PAD]

def triangles():
    j,i=np.mgrid[:COUNT,:COUNT]
    a=np.column_stack([i.ravel(),j.ravel()]) * GRID
    b=a+[GRID,0]
    c=a+[0,GRID]
    d=a+[GRID,GRID]
    return np.stack([np.stack([a,c,b],axis=1),np.stack([b,c,d],axis=1)],axis=1).reshape(-1,3,2)

def positive(field):
    a=field[:-1,:-1];b=field[:-1,1:];c=field[1:,:-1];d=field[1:,1:]
    return np.stack([a+b+c,b+c+d],axis=2).ravel()>0

def polygon_parts(geoms):
    parts=sh.get_parts(geoms)
    while np.any(sh.get_type_id(parts)>3):
        parts=sh.get_parts(parts)
    return parts[sh.get_type_id(parts)==3]

def split_mesh(origin,ocean,dem):
    # Isolate only triangles containing raised terrain that intersects sea.
    raised=np.where(positive(dem))[0]
    if not len(raised):return
    x,z=origin
    poly=sh.box(x,z,x+SPAN,z+SPAN)
    if not sh.intersects(ocean,poly):return
    wet=sh.intersection(ocean,poly)
    if sh.area(wet)<.001:return
    sh.prepare(wet)
    src=triangles()[raised]+origin
    tri=sh.polygons(src)
    candidate=sh.intersects(wet,tri)&~sh.touches(wet,tri)
    cut=raised[candidate]
    if not len(cut):return
    tri=tri[candidate]
    # Keep only the dry part of the original DEM faces. Build wall segments
    # along actual shore edges, dropping artificial seams at region borders.
    coast=sh.intersection(tri,sh.boundary(wet))
    lines=sh.get_parts(sh.get_parts(coast))
    lines=lines[sh.get_type_id(lines)==1]
    points,source=sh.get_coordinates(lines,return_index=True)
    walls=np.empty((0,2,2),dtype=np.int32)
    if len(points):
        pairs=np.flatnonzero(source[:-1]==source[1:])
        walls=np.stack([points[pairs],points[pairs+1]],axis=1)-origin
        inside=~np.any(np.all(walls<1e-5,axis=1)|np.all(walls>SPAN-1e-5,axis=1),axis=1)
        walls=walls[inside]
    mixed=~sh.covers(wet,tri)
    dry=polygon_parts(sh.difference(tri[mixed],wet))
    dry=dry[sh.area(dry)>1e-4]
    if len(dry):
        dry=sh.get_coordinates(sh.get_parts(sh.constrained_delaunay_triangles(dry))).reshape(-1,4,2)[:,:3,:]-origin
    else:dry=np.empty((0,3,2))
    v=np.rint(dry*STEP).astype('i8')
    ab=v[:,1]-v[:,0];ac=v[:,2]-v[:,0]
    det=ab[:,0]*ac[:,1]-ab[:,1]*ac[:,0]
    v[det>0]=v[det>0,::-1]
    dry=v[det!=0]
    walls=np.rint(walls*STEP).astype('i8')
    walls=walls[np.any(walls[:,1]!=walls[:,0],axis=1)]
    if not (len(cut)<65536 and len(dry)<65536 and len(walls)<65536):raise ValueError(origin)
    return np.concatenate([[len(cut),len(dry),len(walls)],cut,dry.ravel(),walls.ravel()]).astype('<u2')

def run():
    parser=argparse.ArgumentParser()
    parser.add_argument('ocean',type=Path)
    parser.add_argument('--dest',type=Path,default=Path('public/elevation/tides'))
    parser.add_argument('--catalog',type=Path,default=Path('src/coast-index.json'))
    args=parser.parse_args()
    db=sqlite3.connect(args.ocean.resolve().as_uri()+'?mode=ro',uri=True)
    sectors={int(r[0]) for r in db.execute('select distinct k from data')}
    dem=Path('public/elevation')
    args.dest.mkdir(parents=True,exist_ok=True)
    manifest={}
    start=time.monotonic()
    for name in json.loads((dem/'index.json').read_text()):
        tx,tz=map(int,name.split('_'))
        blocks=[(tx*4+i,tz*4+j) for j in range(4) for i in range(4) if (tx*4+i)+(tz*4+j)*2048 in sectors]
        if not blocks: continue
        h=field(dem/(name+'.ewt'))
        raw=[]
        for sx,sz in blocks:
            geom=sh.from_wkb([b for (b,) in db.execute('select geom from data where k=?',(sx+2048*sz,))])
            ocean=sh.union_all(sh.make_valid(geom),grid_size=.0625)
            ocean=sh.union_all(polygon_parts(ocean))
            sh.prepare(ocean)
            for j in range(2):
                for i in range(2):
                    x=sx*2+i;z=sz*2+j
                    ix=(x-tx*8)*COUNT;iz=(z-tz*8)*COUNT
                    datum=split_mesh((x*SPAN,z*SPAN),ocean,h[iz:iz+COUNT+1,ix:ix+COUNT+1])
                    if datum is not None:
                        raw.extend([np.array([(x-tx*8)+8*(z-tz*8)],dtype='<u2'),datum])
        if not raw: continue
        data=gzip.compress(np.concatenate(raw).tobytes(),7,mtime=0)
        (args.dest/(name+'.tide')).write_bytes(data)
        manifest[name]=len(data)
        print(name,round(time.monotonic()-start,2),len(raw)//2,len(data),flush=True)
    print('total',len(manifest),sum(manifest.values()))
    args.catalog.write_text(json.dumps(list(manifest),separators=(',',':')))
if __name__=='__main__':run()
