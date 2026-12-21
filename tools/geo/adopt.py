"""Import complete 3DEP fits from another run of roofs.py without overwriting
other building changes. Run from a workspace containing lidar/ and
region-stats.json, then run validate.ts and audit.py to rebuild the totals.
"""
import argparse
from collections import Counter
from gzip import decompress
from hashlib import sha256
import json
from pathlib import Path
from build import DEFAULT_OUT, save
from wire import cells

def merge(cache,source,sites):
    files={}
    statistics={}
    for site in sites:
        base=cache/'input'/site
        record=cache/f'{site}-stats.json'
        summary=json.loads(record.read_bytes())
        counts=Counter()
        for backup in sorted(base.glob('*.bin')):
            lod,gx,gz=backup.stem.split('_')
            path=Path(lod)/f'{gx}_{gz}.bin'
            original=backup.read_bytes()
            patch=(source/path).read_bytes()
            dest=DEFAULT_OUT/path
            if dest.read_bytes() not in (patch,original):
                raise ValueError(f'{path} was edited outside the survey. Fit again against this revision.')
            if patch!=original:
                counts[lod]+=1
                geom=list(cells(decompress(patch),int(gx),int(gz)))
                if lod=='d':
                    old=list(cells(decompress(original),int(gx),int(gz)))
                    # Fitting splits a single gable into two or more survey
                    # facets. All facets have the same original lot ID.
                    def lots(tiles):
                        return [(c.x,c.z,list(dict.fromkeys(b.uid for b in c.buildings))) for c in tiles]
                    assert lots(geom)==lots(old),(site,path)
                    counts['shapes']+=sum(b.roof is not None for c in geom for b in c.buildings)
                if path in files and files[path]!=patch:
                    raise ValueError('Two studies changed '+str(path))
                files[path]=patch
        assert counts['d']==summary['regions'] and counts['shapes']==summary['patches'],(site,counts,summary)
        statistics[site]=record.read_bytes()
        print(site,counts,summary['source'],summary['returns'])
    for key,data in files.items():
        dest=DEFAULT_OUT/key
        if dest.read_bytes()!=data:save(dest,data)
    Path('lidar').mkdir(exist_ok=True)
    for site,content in statistics.items():
        save(Path('lidar')/(site+'-stats.json'),content)
    save(Path('survey-checksums.json'),json.dumps({str(p):sha256(b).hexdigest() for p,b in files.items()},indent=2).encode())
    print('Verified',len(files),'sectors across',len(statistics),'study windows')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('cache',type=Path)
    p.add_argument('source',type=Path)
    p.add_argument('sites',nargs='+')
    a=p.parse_args()
    merge(a.cache,a.source,a.sites)
