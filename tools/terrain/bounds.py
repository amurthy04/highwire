"""Geofabrik regional clips used to keep the map cursor within downloaded coverage."""
from pathlib import Path
from json import dumps
paths=[]
for state in ['new-jersey','new-york']:
    xz=[]
    for line in Path('tools/terrain/'+state+'.poly').read_text().splitlines():
        p=line.split()
        if len(p)==2:
            lng,lat=map(float,p)
            xz+= [round((lng+73.9857)*84400), round((40.7484-lat)*111111)]
        elif line=='END' and xz:
            paths.append(xz)
            xz=[]
Path('src/game/bounds.ts').write_text('// Geofabrik clip extents. Generated with tools/terrain/bounds.py\nexport const CLIPS='+dumps(paths,separators=(',',':'))+'\n')
