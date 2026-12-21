"""Check topology on the final quantized geometry in both levels of detail."""
from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path

import numpy as np
import orjson
import shapely as sh

from build import DEFAULT_OUT
from wire import read_cells, region_index


def inspect(path, gx, gz, lod, samples):
    rings = []
    offsets = [0]
    identities = []
    for tile in read_cells(path,gx,gz,lod):
        def append(coords, holes, key):
            if holes is None:
                rings.append(coords)
            else:
                rings.extend(np.split(coords, holes))
            offsets.append(len(rings))
            identities.append((tile.x,tile.z,key))
        for b in tile.buildings:
            append(b.points,b.holes,b.uid)
        for kind, xy, holes in tile.areas:
            append(xy,holes,kind)
    if not rings:
        return {}
    xy = np.concatenate(rings)
    lo = np.cumsum([0]+[len(r) for r in rings])
    geoms = sh.from_ragged_array(sh.GeometryType.POLYGON, xy, (lo,np.asarray(offsets)))
    parts = sh.get_rings(geoms)
    outer = np.zeros(len(parts),dtype=bool)
    outer[offsets[:-1]] = True
    bad = np.flatnonzero(sh.is_ccw(parts) != outer)
    errors = ~sh.is_valid(geoms)
    errors[np.searchsorted(offsets,bad,side='right')-1] = True
    result = Counter()
    for i in np.flatnonzero(errors):
        x,z,uid = identities[i]
        category = ('building' if uid>6 else 'area') + ' ' + sh.is_valid_reason(geoms[i]).split('[')[0]
        result[category] += 1
        if len(samples) < 15:
            samples.append((gx,gz,lod,x,z,uid,category))
    return dict(result)


def scan(path, out):
    errors = Counter()
    regions = {}
    samples = []
    for i, ((gx,gz),f) in enumerate(region_index(path).items()):
        for lod,flag in [('d',1),('s',2)]:
            if not f & flag:
                continue
            stats = inspect(path,gx,gz,lod,samples)
            if stats:
                regions[f'{gx},{gz},{lod}'] = stats
                errors.update({lod+' '+k:v for k,v in stats.items()})
        if i % 1000 == 999:
            print(i+1,len(regions),errors,flush=True)
    print(len(regions),errors,samples,flush=True)
    if out:
        out.write_bytes(orjson.dumps(regions))
    return not errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--atlas', type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    raise SystemExit(0 if scan(args.atlas,args.out) else 1)
