"""Read back the complete map pyramid and summarize released coverage."""
from __future__ import annotations

import argparse
from collections import Counter
import gzip
from pathlib import Path

import cv2
import orjson

from build import DEFAULT_OUT, STATS, UINT, save
from maps import high_level
from wire import region_index

cv2.setNumThreads(1)


def check_atlas(path, quick=False):
    raw = gzip.decompress((path/'map/index.bin').read_bytes())
    assert raw[:4] == b'HWM1'
    keys = set()
    counts = Counter()
    for code, in UINT.iter_unpack(raw[4:]):
        level = code >> 20
        z = code >> 10 & 1023
        x = code & 1023
        assert level<=10 and x<2**level and z<2**level, (level,x,z)
        key = level,x,z
        assert key not in keys, key
        keys.add(key)
        file = path/f'map/{level}/{x}_{z}.webp'
        assert file.is_file(), file
        if not quick:
            image = cv2.imread(str(file))
            assert image is not None and image.shape == (512,512,3), file
        counts[str(level)] += 1
    for level,x,z in keys:
        if level:
            assert (level-1,x//2,z//2) in keys, (level,x,z)
    for gx,gz in region_index(path):
        if not (-128<=gx<128 and -128<=gz<128):
            continue
        assert (7,(gx+128)//2,(gz+128)//2) in keys, (gx,gz)
        level = high_level(gx,gz)
        if level > 7:
            span = 1 << (level-8)
            for i in range(span):
                for j in range(span):
                    assert (level,(gx+128)*span+i,(gz+128)*span+j) in keys, (gx,gz,level,i,j)
    assert len(keys) == len(list((path/'map').glob('*/*.webp')))
    return dict(counts)


def audit(path, qa, quick):
    assert not list(path.rglob('*.partial'))
    tables = region_index(path)
    for lod, mask in [('d',1),('s',2)]:
        files = {p.name for p in (path/lod).glob('*.bin')}
        required = {f'{gx}_{gz}.bin' for (gx,gz),flags in tables.items() if flags & mask}
        assert files == required,(lod,len(files-required),len(required-files))
    maps = check_atlas(path,quick)
    print('Atlas levels',maps,flush=True)
    q = orjson.loads(qa.read_bytes())
    assert q['errors']=={} and q['regions']==len(tables)
    q.pop('errors')
    q.pop('examples')
    sources = Counter()
    for item in orjson.loads(STATS.read_bytes()).values():
        sources.update(item)
    base = {k:sources[k] for k in ('osm','oti_photo','oti_manual','ms')}
    height = {k:sources[k] for k in ('oti_height','osm_height','osm_levels','osm_part','ml_height','inferred')}
    clouds = {}
    for file in sorted(Path('lidar').glob('*-stats.json')):
        clouds[file.name.split('-stats')[0]] = orjson.loads(file.read_bytes())
    names = {name:len(orjson.loads(gzip.decompress((path/f'{name}.bin').read_bytes())))
             for name in ('places','streets')}
    assert sum(site['patches'] for site in clouds.values()) == q['detail']['surveyedPatches']
    result = dict(**q,sourceOutlines=base,baseHeights=height,pointClouds=clouds,
                  gazetteer=names,atlas=maps)
    print(result,flush=True)
    save(path/'statistics.json',orjson.dumps(result,option=orjson.OPT_INDENT_2)+b'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=DEFAULT_OUT)
    parser.add_argument('--qa',type=Path,default=Path('qa.json'))
    parser.add_argument('--quick',action='store_true',help='Skip WebP pixel decoding')
    args = parser.parse_args()
    audit(args.out,args.qa,args.quick)
