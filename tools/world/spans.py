"""Inspect surveyed suspension bridge alignments in Geofabrik state extracts."""
from pathlib import Path
import json,sys,osmium
bridges=['Brooklyn Bridge','Manhattan Bridge','George Washington Bridge','Williamsburg Bridge','Queensboro Bridge','Verrazzano-Narrows Bridge', 'Tappan Zee Bridge', 'Mario M. Cuomo Bridge','Bayonne Bridge','Bear Mountain Bridge','Delaware Memorial Bridge','Rainbow Bridge']
features=[]
for src in sys.argv[1:]:
    for w in osmium.FileProcessor(src).with_locations('flex_mem').with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('bridge')):
        name=w.tags.get('name','')
        if not any(b in name for b in bridges): continue
        pts=[(n.lon,n.lat) for n in w.nodes if n.location.valid()]
        if len(pts)>1: features.append(dict(id=w.id,name=name,pts=pts,highway=w.tags.get('highway'),railway=w.tags.get('railway'),bridge=w.tags.get('bridge'),lanes=w.tags.get('lanes')))
Path('work/bridges.json').write_text(json.dumps(features))
