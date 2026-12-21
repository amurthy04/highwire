"""Grid native USGS 3DEP project LAS or LAZ tiles into a game survey window.

Read the source WKT projection instead of assuming Web Mercator as in EPT.
A sparse EPT grid from the same project can supply cells outside the LAZ
tiles. Source point totals count the direct LAZ tiles in that case, as EPT
would double count a subset of the very same returns.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import laspy
import numpy as np
import pyproj

from ept import WINDOWS, WORK
from stage import OFFSET, SCALE


def tile_crs(path, header):
    crs = header.parse_crs()
    if crs is None:
        # Historic Mercer County tiles carry no WKT projection record.
        if path.name.startswith('USGS_LPC_NJ_MERCERCO_2009_'):
            return pyproj.CRS.from_epsg(3424), 1200 / 3937
        raise ValueError(f'Missing CRS in {path.name}')
    return crs.to_2d(), crs.axis_info[-1].unit_conversion_factor


def merge(site, tiles, *, fill=None, output=None, source=None):
    project, lon, lat, width, depth, _ = WINDOWS[site]
    cx, cz = ((lon, lat) - OFFSET) * SCALE
    x = round((cx - width/2) / 512) * 512
    z = round((cz - depth/2) / 512) * 512
    top = np.full((depth,width), -32768, dtype=np.int16)
    earth = np.full_like(top, -32768)
    count = 0
    sources = []
    for path in tiles:
        with laspy.open(path, laz_backend=laspy.LazBackend.Lazrs) as cloud:
            crs, vertical = tile_crs(path, cloud.header)
            tr = pyproj.Transformer.from_crs(crs, 'EPSG:4326', always_xy=True)
            print(path.name, crs.name, vertical, cloud.header.point_count, flush=True)
            sources.append(path.name)
            for pts in cloud.chunk_iterator(750000):
                lon, lat = tr.transform(np.asarray(pts.x), np.asarray(pts.y))
                i = np.floor((lon-OFFSET[0])*SCALE[0]-x).astype(np.int32)
                j = np.floor((lat-OFFSET[1])*SCALE[1]-z).astype(np.int32)
                h = np.asarray(pts.z)*vertical
                cls = np.asarray(pts.classification)
                valid = ((i>=0) & (i<width) & (j>=0) & (j<depth) &
                         (h>-25) & (h<1300) & (cls != 7) & (cls != 18))
                ground = valid & (cls == 2)
                dm = np.rint(h*10).astype(np.int16)
                np.maximum.at(top, (j[valid],i[valid]), dm[valid])
                np.maximum.at(earth, (j[ground],i[ground]), dm[ground])
                count += int(valid.sum())
    if not count:
        raise ValueError('No usable returns inside the window')
    if fill:
        with np.load(fill) as base:
            if (int(base['x']), int(base['z']), base['top'].shape) != (x,z,top.shape):
                raise ValueError('Inconsistent EPT window')
            empty = top == -32768
            top[empty] = base['top'][empty]
            earth[empty] = base['ground'][empty]
            sources.append(str(base['source']))
    print(site, count, 'direct returns, ground p5/p50/p95',
          np.percentile(earth[earth != -32768],[5,50,95])/10,
          int((top != -32768).sum()), 'sampled cells', flush=True)
    dest = output or WORK/f'{site}.npz'
    temp = dest.with_suffix('.tmp.npz')
    np.savez_compressed(temp, top=top, ground=earth, x=x, z=z, n=count,
                        source=source or project, tiles=sources)
    temp.replace(dest)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('site', choices=WINDOWS)
    p.add_argument('tiles', type=Path, nargs='+')
    p.add_argument('--fill', type=Path)
    p.add_argument('--output', type=Path)
    p.add_argument('--source', help='Override project name if using another edition')
    args = p.parse_args()
    merge(args.site, args.tiles, fill=args.fill, output=args.output, source=args.source)
