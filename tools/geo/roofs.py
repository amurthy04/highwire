"""Fit a conservative set of coherent 3D roof planes to USGS flight returns.

Roof dimensions are metres above a locally sampled ground reference. Uncertain
measurements, tree crowns and footprints absent at flight time keep the base
layer. Both detail and skyline receive measured heights. Detail also receives
the fitted full-resolution roof surfaces and shared IDs for ridge seams.
"""
from __future__ import annotations

import argparse
import gzip
import math
import struct
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import orjson
import shapely as sh

from build import BUILDING, COUNT, DEFAULT_OUT, DETAIL, REGION, SHORT, UINT, compressed, save
from wire import cells, region_index
from campuses import SPECIAL

cv2.setNumThreads(1)
BASE = Path('lidar')


@dataclass(slots=True)
class Plane:
    x: float
    z: float
    y: float

    def __call__(self, xy):
        return self.y + self.x*xy[:, 0] + self.z*xy[:, 1]


def horizontal(y):
    return Plane(0, 0, y)


def coefficients(u, origin, rise, intercept):
    slope = u * rise
    return Plane(*slope, intercept - np.dot(origin, slope))


def robust_fit(A, b):
    """Trim gross outliers without tilting a plane towards an isolated return."""
    use = np.ones(len(b), bool)
    for _ in range(3):
        v, _, rank, _ = np.linalg.lstsq(A[use], b[use], rcond=None)
        if rank < A.shape[1]:
            return None
        d = np.abs(A @ v - b)
        use = d < max(.37, 2.2*np.median(d))
        if use.sum() < 5:
            return None
    err = np.mean(np.minimum(d, 2.5))
    return v, err, np.mean(d < .78)


def basis(poly):
    rect = sh.get_coordinates(sh.oriented_envelope(poly))[:4]
    if len(rect) != 4:
        return None
    center = rect.mean(axis=0)
    ax = (rect[1:3] - rect[:2]).copy()
    r = np.linalg.norm(ax, axis=1)
    if min(r) < 2:
        return None
    ax /= r[:, None]
    if r[0] > r[1]:
        ax, r = ax[::-1], r[::-1]
    return center, ax, r / 2


def boundaries(poly, patch):
    raw = sh.intersection(poly, patch, grid_size=1/16)
    return [p for p in sh.get_parts(raw) if p.geom_type == 'Polygon' and p.area > 1.5]


def fit_gable(poly, xy, h, system, baseline):
    center, axes, half = system
    if half[0] < 2.5 or half[1] > 70:
        return None
    coverage = poly.area / (4*half[0]*half[1])
    if coverage < .48:
        return None
    coords = (xy-center) @ axes.T
    candidates = []
    for side in (0, 1):
        if side and half[1] > 1.38*half[0]:
            continue
        cuts = [0., -.12*half[side], .12*half[side]]
        for cut in cuts:
            distance = np.abs(coords[:, side] - cut)
            A = np.column_stack((np.ones(len(h)), -distance))
            solution = robust_fit(A, h)
            if solution is None:
                continue
            (peak, rise), error, ratio = solution
            if .16 < rise < 1.45 and ratio >= .67 and rise*half[side] > 1.05:
                candidates.append((error, side, cut, peak, rise))
    if coverage > .76 and half[0] >= 3.5:
        distance = np.min(half - np.abs(coords), axis=1)
        A = np.column_stack((np.ones(len(h)), distance))
        result = robust_fit(A, h)
        if result is not None:
            (base, rise), error, ratio = result
            if .16 < rise < 1.36 and ratio > .68 and rise*half[0] > 1.25:
                candidates.append((error + .08, 2, 0., base + rise*half[0], rise))
    if not candidates:
        return None
    error, side, cut, peak, rise = min(candidates)
    if error > .72*baseline or peak > np.percentile(h, 98)+1.8:
        return None
    output = []
    if side < 2:
        u, v = axes[side], axes[1-side]
        ridge = center + u*cut
        left, right = ridge - v*(half[1-side]+2), ridge + v*(half[1-side]+2)
        for sign in (1, -1):
            out = u*sign*(half[side]*2 + 2)
            mask = sh.Polygon([left, right, right+out, left+out])
            plane = coefficients(u*sign, ridge, -rise, peak)
            for g in boundaries(poly, mask):
                output.append((g, plane))
        return 'gable', output
    width, length = half
    u, v = axes
    a, b = center - v*(length-width), center + v*(length-width)
    for sign in (1, -1):
        v0 = center + v*sign*(length+2)
        end = b if sign > 0 else a
        mask = sh.Polygon([end, v0-u*(width+2), v0+u*(width+2)])
        plane = coefficients(v*sign, end, -rise, peak)
        for g in boundaries(poly, mask):
            output.append((g, plane))
        r = u*sign*(width+2)
        mask = sh.Polygon([a, b, b+r+v*(width+2), a+r-v*(width+2)])
        plane = coefficients(u*sign, center, -rise, peak)
        for g in boundaries(poly, mask):
            output.append((g, plane))
    return 'hip', output


def fit_step(poly, xy, h, system, median):
    """Separate a substantial, coherent upper terrace from lower floors.

    Use axes from the building envelope rather than geographic grid lines.
    Isolated tree returns and antennas should not become extra floors.
    """
    if poly.area < 190 or len(h) < 55:
        return None
    threshold = median + max(4.5, .23*median)
    chosen = h > threshold
    if chosen.sum() < 12:
        return None
    center, axes, half = system
    candidates = xy[chosen]
    low = candidates.min(axis=0)
    px = np.rint(candidates-low).astype(np.int32)
    iw, ih = px.max(axis=0)+1
    if iw*ih > 400000:
        return None
    grid = np.zeros((ih,iw), np.uint8)
    grid[px[:, 1],px[:, 0]] = 1
    mask = cv2.morphologyEx(grid, cv2.MORPH_CLOSE, np.ones((3,3), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
    if n <= 1:
        return None
    biggest = 1 + np.argmax(stats[1:,cv2.CC_STAT_AREA])
    group = labels[px[:,1],px[:,0]] == biggest
    if group.sum() < 10:
        return None
    coords = (candidates[group] - center) @ axes.T
    lo, hi = np.percentile(coords, [2,98],axis=0)
    a, b = lo-.5
    c, d = hi+.5
    if min(c-a, d-b) < 2.3:
        return None
    window = sh.Polygon(np.array([[a,b],[c,b],[c,d],[a,d]]) @ axes + center)
    sections = boundaries(poly, window)
    if len(sections) != 1:
        return None
    upper = sections[0]
    if upper.area < 9 or upper.area > poly.area * .48:
        return None
    inside = sh.contains_xy(upper,*xy.T)
    if inside.sum() < 10 or chosen[inside].mean() < .77:
        return None
    high = np.median(h[inside])
    delta = np.abs(h[inside]-high)
    if np.median(delta) > max(1.4, .06*high):
        return None
    bottom = sh.difference(poly,upper,grid_size=1/16)
    terrace = [(p,horizontal(np.median(h[~inside]))) for p in sh.get_parts(bottom)
               if p.geom_type == 'Polygon' and p.area > 1.5]
    return 'terrace', terrace + [(upper, horizontal(high))]


def fit_profiles(poly, xy, h):
    median = np.median(h)
    err = np.mean(np.minimum(np.abs(h - median), 2.5))
    if err < .24:
        return 'flat', [(poly, horizontal(median))]
    system = basis(poly)
    if not system:
        return None
    terrace = fit_step(poly, xy, h, system, median)
    if terrace:
        return terrace
    if len(h) >= 28 and err > .42:
        roof = fit_gable(poly, xy, h, system, err)
        if roof is not None:
            return roof
    center = system[0]
    A = np.column_stack((xy-center, np.ones(len(h))))
    result = robust_fit(A,h)
    if result is None:
        return None
    v, fit_error, ratio = result
    gradient = math.hypot(*v[:2])
    if ratio >= .7 and gradient < .045:
        return 'flat', [(poly, horizontal(median))]
    if ratio >= .72 and gradient <= .6 and fit_error < .68*err:
        plane = coefficients(v[:2], center, 1, v[2])
        return 'shed', [(poly, plane)]
    return None


def encoded_patch(b, g, plane, origin, limit, scale=16, base=None):
    g = sh.orient_polygons(g)
    if not g.is_valid or g.is_empty or g.area < .6:
        return None
    rings = sh.get_rings(g)
    lengths = sh.get_num_coordinates(rings)-1
    coords = np.vstack([sh.get_coordinates(r)[:-1] for r in rings])
    if len(coords) > 300:
        return None
    levels = np.rint(plane(coords)*10)
    if levels.min() < 16 or levels.max() > limit*10 or not np.isfinite(levels).all():
        return None
    q = np.rint((coords - origin)*scale)
    if np.max(np.abs(q)) > 32767:
        return None
    spec = (b.spec & ~(7 << 7)) | (7 << 7)
    record = BUILDING.pack(b.uid, int(levels.max()), round((b.base if base is None else base)*10), b.year, spec)
    extra = b''
    if len(rings) > 1:
        extra = SHORT.pack(len(rings)-1)+np.cumsum(lengths[:-1]).astype('<u2').tobytes()
    header = SHORT.pack(len(coords) | (0x8000 if extra else 0))
    return record + header + extra + q.astype('<i2').tobytes() + levels.astype('<u2').tobytes(), levels.max()/10


class Sample:
    def __init__(self, site):
        self.site = site
        self.stats = Counter()
        self.landmark = {}
        with np.load(BASE/f'{site}.npz') as data:
            self.top = data['top']
            self.ground = data['ground']
            self.x = int(data['x'])
            self.z = int(data['z'])
            self.count = int(data['n'])
            self.source = str(data['source'])
            self.year = next((y for y in range(2026,1990,-1) if str(y) in self.source), 2015)
        self.east = self.x+self.top.shape[1]
        self.south = self.z+self.top.shape[0]

    def outside(self, x, z, size):
        return x+size <= self.x or x >= self.east or z+size <= self.z or z >= self.south

    def special(self, b, origin, detailed):
        label, method = SPECIAL[b.uid]
        if detailed:
            rings = np.split(b.points, b.holes) if b.holes is not None else [b.points]
            poly = sh.Polygon(rings[0], rings[1:])
            self.landmark[b.uid] = method(poly)
            pieces = self.landmark[b.uid]
            delta = abs(poly.area - sum(g.area for g,_,_ in pieces))
            if delta > max(3, poly.area*.01):
                raise ValueError(f'Unexpected area discrepancy for {label}: {delta}')
            self.stats['landmarks'] += 1
        if b.uid not in self.landmark:
            return None
        packed = []
        for g, plane, base in self.landmark[b.uid]:
            rounded = sh.set_precision(g, 1/16 if detailed else .25)
            for part in sh.get_parts(rounded):
                if part.geom_type != 'Polygon' or part.area < .7:
                    continue
                out = encoded_patch(b, part, plane, origin, 100., 16 if detailed else 4, base)
                if out is None:
                    raise ValueError(f'Unusable roof on {label} {part.bounds}')
                packed.append(out)
        high = max(r[1] for r in packed)
        if detailed:
            self.stats['patches'] += len(packed)
            print(label, len(packed), 'planes, top', high, flush=True)
        return high, [r[0] for r in packed]

    def fit(self, b, origin):
        if b.parent or b.doitt or b.base or (b.year and b.year > self.year+1):
            return None
        rings = np.split(b.points, b.holes) if b.holes is not None else [b.points]
        poly = sh.Polygon(rings[0], rings[1:])
        if poly.is_empty or not poly.is_valid or poly.area < 17:
            return None
        a,b0,c,d = poly.bounds
        if a<self.x+2 or b0<self.z+2 or c>self.east-2 or d>self.south-2:
            return None
        if (c-a)*(d-b0) > 250000:
            return None
        x1, z1 = max(self.x,math.floor(a)-9),max(self.z,math.floor(b0)-9)
        x2, z2 = min(self.east,math.ceil(c)+9),min(self.south,math.ceil(d)+9)
        top = self.top[z1-self.z:z2-self.z,x1-self.x:x2-self.x]
        earth = self.ground[z1-self.z:z2-self.z,x1-self.x:x2-self.x]
        zi, xi = np.ogrid[z1:z2,x1:x2]
        inside = sh.contains_xy(poly,xi+.5,zi+.5)
        nearby = earth[(earth != -32768) & ~inside]
        if len(nearby) < 8:
            return None
        ref = np.median(nearby)
        # Reject footprints with significant mapped ground in the interior.
        # They frequently correspond to new construction after the survey.
        if np.sum(inside & (earth != -32768)) > .24*inside.sum():
            return None
        iz, ix = np.where(inside & (top > ref+13))
        if len(iz) < max(14, .115*poly.area):
            return None
        h = (top[iz,ix]-ref)/10
        xy = np.column_stack((ix+x1+.5, iz+z1+.5))
        median = np.median(h)
        if not 1.8 < median < 490:
            return None
        if median < b.height*.42 and b.height > 13:
            return None
        if b.spec & 15 in (1,7) and median > max(b.height*2.0,16):
            return None
        if b.height > 42 and abs(median-b.height) > .18*b.height:
            return None
        central = np.mean(np.abs(h-median) < max(2, median*.12))
        if central < .38 and poly.area < 500:
            return None
        # Keep tiny low-coverage homes as a single measured height. More
        # elaborate geometry must earn the extra streaming/triangle cost.
        if poly.area > 50 and len(h) >= 25:
            solution = fit_profiles(poly, xy, h)
            if solution is not None:
                label, patches = solution
                size = sum(g.area for g,_ in patches)
                if len(patches) <= 8 and abs(size/poly.area-1) < .015:
                    ceiling = min(590, np.percentile(h, 99.8)+2.8)
                    packed = [encoded_patch(b, g, plane, origin, ceiling) for g,plane in patches]
                    if all(packed):
                        self.stats[label] += 1
                        self.stats['patches'] += len(packed)
                        return max(h for data,h in packed), [data for data,h in packed]
        if central > .58:
            self.stats['height'] += 1
            return round(float(np.percentile(h, 65)),1), None
        return None


def rewrite(buf, gx, gz, surface, heights, detailed):
    side = 8 if detailed else 2
    table = np.frombuffer(buf, dtype='<u4', count=side**2+1, offset=4)
    chunks = [buf[a:b] for a,b in zip(table,table[1:])]
    updated = 0
    for tile in cells(buf, gx, gz, skip=surface.outside, buildings_only=True):
        slot = ((tile.x-gx*REGION)//tile.size + side*((tile.z-gz*REGION)//tile.size))
        orig = np.array([tile.x, tile.z])
        changes = []
        extra = 0
        for b in tile.buildings:
            if b.uid in SPECIAL:
                result = surface.special(b, orig, detailed)
                if result is None:
                    continue
                height, packed = result
                if detailed:
                    heights[b.uid] = float(height)
                    surface.stats['buildings'] += 1
            elif detailed:
                result = surface.fit(b, orig)
                if result is None:
                    continue
                height, packed = result
                heights[b.uid] = float(height)
                surface.stats['buildings'] += 1
            elif b.uid in heights:
                height, packed = heights[b.uid], None
            else:
                continue
            if not packed:
                changes.append((b.offset+4, b.offset+6, SHORT.pack(round(height*10))))
            else:
                end = b.offset + BUILDING.size + 2 + len(b.points)*4
                if b.holes is not None:
                    end += 2 + 2*len(b.holes)
                changes.append((b.offset, end, b''.join(packed)))
                extra += len(packed)-1
        if not changes:
            continue
        updated += len(changes)
        start = int(table[slot])
        count, = SHORT.unpack_from(buf, start)
        data = bytearray(SHORT.pack(count + extra))
        cursor = start + 2
        for i, j, patch in changes:
            data.extend(buf[cursor:i])
            data.extend(patch)
            cursor = j
        data.extend(buf[cursor:table[slot+1]])
        chunks[slot] = bytes(data)
    if not updated:
        return None
    offset = int(table[0])
    result = buf[:4] + (offset+np.cumsum([0]+[len(c) for c in chunks])).astype('<u4').tobytes()
    result += b''.join(chunks)
    # The wire decoder checks all polygon offsets and array lengths.
    list(cells(result,gx,gz))
    return result


def apply(site, atlas=DEFAULT_OUT):
    surface = Sample(site)
    heights = {}
    region_count = 0
    backup = BASE / 'input' / site
    backup.mkdir(exist_ok=True, parents=True)
    for gx, gz in region_index(atlas):
        if surface.outside(gx*REGION, gz*REGION, REGION):
            continue
        for lod in ('d','s'):
            src = atlas/lod/f'{gx}_{gz}.bin'
            if not src.exists():
                continue
            raw = backup/f'{lod}_{gx}_{gz}.bin'
            if not raw.exists():
                save(raw, src.read_bytes())
            buf = gzip.decompress(raw.read_bytes())
            changed = rewrite(buf,gx,gz,surface,heights,lod=='d')
            if changed:
                save(src, compressed(changed))
                region_count += int(lod=='d')
    result = dict(source=surface.source, returns=surface.count,
                  bounds=[surface.x,surface.z,surface.east,surface.south],
                  regions=region_count, **surface.stats)
    save(BASE/f'{site}-stats.json', orjson.dumps(result))
    print(site, result, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sites', nargs='+')
    parser.add_argument('--atlas', type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    for site in args.sites:
        apply(site, args.atlas)
