"""Prepare local roof profiles and exposed wall edges for the campus meshes.

The game and its traversal collision surfaces share these geometry samples.
The source profiles are in the public geodata package under the ODbL.
"""
from __future__ import annotations

import math
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import orjson
import shapely as sh

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'tools/geo'))
from build import DEFAULT_OUT
from campuses import Shell, SPECIAL
from wire import read_cells

# World origin, numerical XZ angle and part IDs in the dated database.
SITES = {
    'nassau': (-56854,44409.4,-19.35,[1921646593]),
    'chapel': (-56656,44395,-24.8,[1921646595]),
    'firestone': (-56692.7,44351.8,-19.3,[1921646594]),
    'blair': (-56990.6,44539.4,24.,[1921646629,1921646630]),
    'holder': (-57080.8,44401.1,-21.25,[1921646693,1921646694]),
    'cleveland': (-57302.7,45313.1,-21.8,[1904934954]),
    'mcgraw': (-210944.5,-188796.5,-1.1,[1280376922]),
    'uris': (-210960,-188816,-1.1,[1280376929]),
    'sage': (-210790,-188612,-2.3,[1280376924]),
}


@dataclass
class Surface:
    shape: sh.Polygon
    base: float
    linear: np.ndarray
    wire: dict

    def y(self, at):
        return self.linear[:2] @ at + self.linear[2]


def profile(shape, coords, levels, base):
    lengths = sh.get_num_coordinates(sh.get_rings(shape))-1
    holes = np.cumsum(lengths)[:-1].astype(int)
    q = np.column_stack((coords,levels))
    linear = np.linalg.lstsq(np.column_stack((coords,np.ones(len(q)))), levels, rcond=None)[0]
    data = dict(p=q.round(3).ravel().tolist())
    if len(holes):
        data['holes'] = holes.tolist()
    if base:
        data['base'] = base
    return Surface(shape,base,linear,data)


def sensible(key, b, poly):
    if b.uid in SPECIAL:
        return SPECIAL[b.uid][1](poly)
    raise ValueError(f'No survey for {key}')


def surfaces(key,site):
    x,z,angle,ids = site
    model = Shell(sh.Polygon(),x,z,angle)
    groups = {(uid>>24)-128 << 8 | ((uid>>16)&255) for uid in ids}
    found = set()
    result = []
    for group in groups:
        gx,gz = group >> 8, (group&255)-128
        for tile in read_cells(DEFAULT_OUT,gx,gz,buildings_only=True):
            for b in tile.buildings:
                if b.uid not in ids:
                    continue
                found.add(b.uid)
                if b.roof is not None:
                    xy = model.local(b.points)
                    rings = np.split(xy,b.holes) if b.holes is not None else [xy]
                    result.append(profile(sh.Polygon(rings[0],rings[1:]),xy,b.roof,b.base))
                else:
                    rings = np.split(b.points,b.holes) if b.holes is not None else [b.points]
                    poly = sh.Polygon(rings[0],rings[1:])
                    for shape, plane, base in sensible(key,b,poly):
                        shape = sh.orient_polygons(shape)
                        verts = np.vstack([sh.get_coordinates(r)[:-1] for r in sh.get_rings(shape)])
                        g = sh.transform(shape,model.local)
                        result.append(profile(g,model.local(verts),plane(verts),base))
    if found != set(ids):
        raise ValueError(f'Data snapshot mismatch for {key}, expected {ids}, found {found}')
    return result


def facades(profiles):
    # Node edges against all patch corners. Test just outside each directed
    # segment to suppress buried walls and retain the two sides of Blair Arch.
    vertices = np.vstack([sh.get_coordinates(section.shape) for section in profiles])
    shapes = np.array([p.shape for p in profiles])
    sh.prepare(shapes)
    allwalls = []
    for p in profiles:
        for ring in sh.get_rings(p.shape):
            xy = sh.get_coordinates(ring)
            for a,b in zip(xy[:-1],xy[1:]):
                delta = b-a
                length = np.linalg.norm(delta)
                if length < .05:
                    continue
                along = delta/length
                out = np.array([along[1],-along[0]])
                dist = (vertices-a) @ along
                valid = (np.abs((vertices-a)@out)<.085) & (dist>.10) & (dist<length-.10)
                points = np.unique(np.r_[0.,dist[valid],length])
                for left,right in zip(points,points[1:]):
                    if right-left < .034:
                        continue
                    v,w = a+along*left, a+along*right
                    sample = (v+w)*.5 + out*.143
                    other = np.flatnonzero(sh.contains_xy(shapes,*sample))
                    upper = np.array([p.y(v),p.y(w)])
                    base = p.base if p.base>.05 else -10.
                    lower = np.full(2,base)
                    def wall(lo,hi):
                        if np.max(hi-lo) > .08:
                            allwalls.append(np.r_[v,w,np.minimum(lo,hi),hi].round(3).tolist())
                    if len(other):
                        adjacent = profiles[other[0]]
                        if adjacent.base > p.base:
                            wall(lower,np.minimum(upper,adjacent.base))
                        lower = np.maximum(lower,[adjacent.y(v),adjacent.y(w)])
                    wall(lower,upper)
    return allwalls


if __name__ == '__main__':
    data = {}
    for name,site in SITES.items():
        x,z,angle,ids = site
        profiles = surfaces(name,site)
        walls = facades(profiles)
        print(name,len(profiles),'roofs,',len(walls),'walls')
        data[name] = dict(x=x,z=z,angle=angle,ids=ids,roofs=[s.wire for s in profiles],walls=walls)
    path = ROOT/'src/world/landmarks/campus/survey.json'
    path.write_bytes(orjson.dumps(data)+b'\n')
