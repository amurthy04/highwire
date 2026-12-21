"""Build the game-ready compressed vector tiles and sparse region index.

The staging databases are read-only and can be reused for map generation and
local rebuilds. The final output contains no Python or server-side dependency.
"""
from __future__ import annotations

import argparse
import gzip
import math
import sqlite3
import struct
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import orjson
import shapely as sh

from features import buildings, number, parts, road
from stage import REGION, region_coords, region_id

DEFAULT_OUT = Path(__file__).resolve().parents[2] / 'public' / 'geo'
SOURCES = ('new-york', 'new-jersey', 'nyc', 'ms', 'trees', 'ocean')
AREA_CODES = ('w', 'p', 'f', 'g', 's', 'i', 'l')
DETAIL, DISTANT = 512, 2048
SHORT = struct.Struct('<H')
BUILDING = struct.Struct('<IHhHH')
ROAD = struct.Struct('<IBBH')
COUNT = struct.Struct('<4H')
UINT = struct.Struct('<I')
INDEX = struct.Struct('<hhB')
STATS = Path('region-stats.json')
BLOCK = np.arange(32)
SQUARE = sh.box(0, 0, REGION, REGION)


def open_db(name):
    db = sqlite3.connect(f'file:{name}.db?mode=ro&immutable=1', uri=True)
    db.execute('PRAGMA cache_size = -64000')
    return db


def load_rows(dbs, key):
    data = defaultdict(list)
    seen = set()
    for name, db in dbs.items():
        dedup = name in ('new-york', 'new-jersey')
        for kind, fid, tags, wkb in db.execute('SELECT kind,fid,tags,geom FROM data WHERE k=?', (key,)):
            if dedup:
                if (kind, fid) in seen:
                    continue
                seen.add((kind, fid))
            data[kind].append((fid, tags, wkb))
    return data


def save(path, blob):
    part = path.with_suffix(path.suffix + '.partial')
    part.write_bytes(blob)
    part.replace(path)


def compressed(blob):
    return gzip.compress(bytes(blob), compresslevel=6, mtime=0)


def flatten(geoms, indices, wanted=3):
    # clip_by_rect / simplify can return multipart or empty geometries.
    out, src = sh.get_parts(geoms, return_index=True)
    include = (sh.get_type_id(out) == wanted) & ~sh.is_empty(out)
    if wanted == 3:
        include &= sh.area(out) > 1.5
    else:
        include &= sh.length(out) > .3
    return out[include], indices[src[include]]


class Pack:
    def __init__(self, gx, gz, size):
        self.x = gx * REGION
        self.z = gz * REGION
        self.size = size
        self.side = REGION // size
        self.n = self.side ** 2
        self.detail = size == DETAIL
        self.scale = 16 if self.detail else 4
        self.buffers = [[bytearray() for _ in range(4)] for _ in range(self.n)]
        self.counts = [[0] * 4 for _ in range(self.n)]
        idx = np.arange(self.n)
        self.origins = np.column_stack((self.x + (idx % self.side) * size,
                                        self.z + (idx // self.side) * size))

    def encode(self):
        magic = b'HWD1' if self.detail else b'HWS1'
        content = bytearray()
        offsets = []
        header_size = (2 + self.n) * 4
        for counts, buffers in zip(self.counts, self.buffers):
            offsets.append(header_size + len(content))
            if any(counts):
                content.extend(COUNT.pack(*counts))
                for buffer in buffers:
                    content.extend(buffer)
        if not content:
            return None
        offsets.append(header_size + len(content))
        return compressed(magic + struct.pack(f'<{len(offsets)}I', *offsets) + content)

    def slot(self, x, z):
        return ((x - self.x) // self.size + self.side * ((z - self.z) // self.size)).astype(int)

    def clip(self, shapes, wanted):
        # A fast path for the majority of small features, then vector clips
        # grouped by destination tile for lines and polygons crossing an edge.
        bounds = sh.bounds(shapes)
        # A simplified line may lie *on* a region's eastern edge. Cap its
        # ownership at the last column so it cannot wrap to the next row.
        lo = np.minimum(bounds[:, :2], [self.x+REGION-1e-6,self.z+REGION-1e-6])
        hi = np.maximum(lo, bounds[:, 2:]-1e-6)
        s0 = self.slot(*lo.T)
        s1 = self.slot(*hi.T)
        same = (s0 == s1) & (s0 >= 0) & (s0 < self.n)
        result = [shapes[same]]
        refs = [np.flatnonzero(same)]
        slots = [s0[same]]
        crossing = np.flatnonzero(~same)
        if len(crossing):
            a, b, c, d = bounds[crossing].T
            for k, (x, z) in enumerate(self.origins):
                subset = crossing[(a < x+self.size) & (c > x) & (b < z+self.size) & (d > z)]
                if len(subset):
                    pieces = sh.clip_by_rect(shapes[subset], x, z, x+self.size, z+self.size)
                    pieces, src = flatten(pieces, subset, wanted)
                    result.append(pieces)
                    refs.append(src)
                    slots.append(np.full(len(pieces), k, int))
        return np.concatenate(result), np.concatenate(refs), np.concatenate(slots)

    def polygons(self, geom, refs, slots, headers, channel):
        if not len(geom):
            return
        # Validate on the exact destination grid. Simplified narrow holes and
        # slivers can reverse winding or self-intersect after rounding, even if
        # the full-precision source was valid.
        original = geom
        geom = sh.transform(geom, lambda xy: np.rint(xy*self.scale) / self.scale)
        bad = ~sh.is_valid(geom)
        if bad.any():
            clean = sh.set_precision(original[bad], 1/self.scale)
            if channel == 0:
                # Keep each 3D building under its unique ID. If a subpixel
                # connector collapses, retain the principal solid.
                for i, shape in zip(np.flatnonzero(bad),clean):
                    parts = [g for g in sh.get_parts(shape)
                             if g.geom_type == 'Polygon' and not g.is_empty]
                    geom[i] = max(parts, key=lambda g: g.area) if parts else sh.Polygon()
                keep = ~sh.is_empty(geom)
                geom, refs, slots = geom[keep], refs[keep], slots[keep]
            else:
                cleaned, ids = flatten(clean, np.flatnonzero(bad))
                geom = np.r_[geom[~bad], cleaned]
                refs = np.r_[refs[~bad], refs[ids]]
                slots = np.r_[slots[~bad], slots[ids]]
            if not len(geom):
                return
        geom = sh.orient_polygons(geom)
        rings, owners = sh.get_rings(geom, return_index=True)
        xy, memberships = sh.get_coordinates(rings, return_index=True)
        tile_per_ring = slots[owners]
        q = np.rint((xy - self.origins[tile_per_ring[memberships]]) * self.scale)
        if np.max(np.abs(q), initial=0) > 32767:
            raise ValueError(f'Polygon extent out of range in {self.x}, {self.z}')
        # Strip the repeated closing vertex and quantized adjacent duplicates.
        use = (memberships[:-1] == memberships[1:]) & np.any(q[1:] != q[:-1], axis=1)
        coords = memoryview(q[:-1][use].astype('<i2').tobytes())
        lengths = np.bincount(memberships[:-1][use], minlength=len(rings))
        offsets = np.r_[0, np.cumsum(lengths)].tolist()
        first = np.r_[0, np.cumsum(np.bincount(owners, minlength=len(geom)))].tolist()
        for i, (ref, slot) in enumerate(zip(refs.tolist(), slots.tolist())):
            lo, hi = first[i], first[i+1]
            if hi <= lo or offsets[lo+1] - offsets[lo] < 3:
                continue
            out = self.buffers[slot][channel]
            self.counts[slot][channel] += 1
            out.extend(headers[ref])
            start = offsets[lo]
            end = offsets[hi]
            if hi == lo+1:
                out.extend(SHORT.pack(end-start))
                out.extend(coords[start*4:end*4])
            else:
                spans = [(offsets[j], offsets[j+1]) for j in range(lo, hi) if offsets[j+1] - offsets[j] >= 3]
                n = sum(b - a for a, b in spans)
                out.extend(SHORT.pack(n | 0x8000))
                out.extend(SHORT.pack(len(spans)-1))
                index = 0
                for a, b in spans[:-1]:
                    index += b - a
                    out.extend(SHORT.pack(index))
                for a, b in spans:
                    out.extend(coords[a*4:b*4])

    def set_buildings(self, shapes, owners, headers):
        if not len(shapes):
            return
        # Use the full-resolution centroid for both LODs. A skyline building
        # must stay attached to the same detail tile when that tile streams in.
        slots = self.slot(owners[:, 0], owners[:, 1])
        geoms = sh.simplify(shapes, .19 if self.detail else 1.25, preserve_topology=True)
        self.polygons(geoms, np.arange(len(headers)), slots, headers, 0)

    def set_roads(self, paths, headers):
        if not len(paths):
            return
        if not self.detail:
            paths = sh.simplify(paths, 2.5, preserve_topology=False)
        paths, refs, slots = self.clip(paths, 1)
        xy, memberships = sh.get_coordinates(paths, return_index=True)
        if not len(xy):
            return
        q = np.rint((xy - self.origins[slots[memberships]]) * self.scale)
        take = np.r_[True, (memberships[1:] != memberships[:-1]) | np.any(q[1:] != q[:-1], axis=1)]
        lengths = np.bincount(memberships[take], minlength=len(paths))
        data = memoryview(q[take].astype('<i2').tobytes())
        off = 0
        for n, ref, slot in zip(lengths.tolist(), refs.tolist(), slots.tolist()):
            if n >= 2:
                buff = self.buffers[slot][1]
                self.counts[slot][1] += 1
                buff.extend(headers[ref])
                buff.extend(SHORT.pack(n))
                buff.extend(data[off*4:(off+n)*4])
            off += n

    def set_areas(self, shapes, headers):
        if not len(shapes):
            return
        shapes, refs, slots = self.clip(shapes, 3)
        if len(shapes):
            valid = sh.is_valid(shapes)
            if not valid.all():
                shapes[~valid] = sh.buffer(shapes[~valid], 0)
                shapes, src = flatten(shapes, np.arange(len(shapes)))
                refs, slots = refs[src], slots[src]
            # Simplify after clipping. Straight boundaries stay exact.
            shapes = sh.simplify(shapes, .42 if self.detail else 2.4)
            self.polygons(shapes, refs, slots, headers, 2)

    def set_trees(self, rows):
        if not rows:
            return
        trees = sh.from_wkb([r[2] for r in rows])
        xy = sh.get_coordinates(trees)
        if not len(xy):
            return
        # Local inventory and OSM sometimes describe the same living tree.
        i, j = sh.STRtree(trees).query(trees, predicate='dwithin', distance=1.5)
        keep = np.ones(len(trees), bool)
        keep[i[i < j]] = False
        xy = xy[keep]
        slots = self.slot(*xy.T)
        q = np.rint((xy - self.origins[slots]) * self.scale).astype('<i2')
        for slot in np.unique(slots):
            points = q[slots == slot]
            self.buffers[slot][3].extend(points.tobytes())
            self.counts[slot][3] = len(points)


def put_buildings(rows, local, distant, counts):
    records, shapes = buildings(rows)
    if not len(shapes):
        return
    centroids = sh.get_coordinates(sh.centroid(shapes))
    if len(centroids) != len(shapes):
        raise ValueError('Empty building centroid')
    x, z = centroids.T
    take = (x >= local.x) & (x < local.x + REGION) & (z >= local.z) & (z < local.z + REGION)
    indices = np.flatnonzero(take)
    if not len(indices):
        return
    owners = centroids[take]
    geom = shapes[take]
    areas = sh.area(geom)
    # A 256 by 256 sector grid spans 1048 km. Each ID is stable across quality
    # levels and does not collide with any other roof in the two-state world.
    gx, gz = local.x // REGION, local.z // REGION
    if not (-128 <= gx < 128 and -128 <= gz < 128) or len(indices) >= 65536:
        raise ValueError(f'Building ID range exceeded: {gx}, {gz}, {len(indices)}')
    seed = ((gx+128) << 24) | ((gz+128) << 16)
    headers = []
    visible = np.zeros(len(indices), bool)
    small_lots = {}
    for i, src in enumerate(indices.tolist()):
        b = records[src]
        area = areas[i]
        b.finalize(area)
        counts[b.source] += 1
        counts[b.height_source] += 1
        x, z = owners[i]
        spec = (b.kind | (b.material << 4) | (b.roof << 7) |
                ((math.floor(x / DETAIL) & 3) << 10) |
                ((math.floor(z / DETAIL) & 3) << 12))
        extra = b''
        if b.parent:
            counts['parts'] += 1
            spec |= 0x4000
            extra += UINT.pack(b.parent)
        if b.doitt:
            spec |= 0x8000
            extra += UINT.pack(b.doitt)
        headers.append(BUILDING.pack(seed + i + 1, round(b.height * 10), round(b.base * 10), b.year, spec) + extra)
        if b.height >= 18 or area >= 500 or b.parent or b.kind in (3, 6, 8):
            visible[i] = True
        elif area > 55:
            key = math.floor(x / 75), math.floor(z / 75)
            if key not in small_lots or areas[small_lots[key]] < area:
                small_lots[key] = i
    visible[list(small_lots.values())] = True
    local.set_buildings(geom, owners, headers)
    distant.set_buildings(geom[visible], owners[visible], [headers[j] for j in np.flatnonzero(visible)])


def put_roads(rows, local, distant):
    attrs, paths = parts(rows.get('r'), 1)
    if not len(paths):
        return
    headers, flip, major = [], [], []
    for j, (way, raw) in enumerate(attrs):
        flags, lanes, width, reverse = road(raw)
        headers.append(ROAD.pack(way, flags, lanes, width))
        if reverse:
            flip.append(j)
        if (flags & 15) <= 4 or (flags & 32):
            major.append(j)
    if flip:
        paths[flip] = sh.reverse(paths[flip])
    local.set_roads(paths, headers)
    distant.set_roads(paths[major], [headers[j] for j in major])


def put_areas(rows, local, distant):
    shapes, headers = [], []
    for j, code in enumerate(AREA_CODES):
        _, geoms = parts(rows.get(code))
        if code == 'w':
            # Coastline polygons overlap slightly at source boundaries.
            # Dissolve them and the polygonal lakes, plus named urban streams.
            attrs, lines = parts(rows.get('c'), 1)
            if len(lines):
                widths = []
                for _, tags in attrs:
                    t = orjson.loads(tags)
                    width = number(t.get('width')) or {'river': 13, 'canal': 7, 'stream': 1.7}[t['waterway']]
                    widths.append(min(40, max(1.2, width)) / 2)
                strips = sh.buffer(lines, widths, quad_segs=2, cap_style='flat')
                geoms = np.r_[geoms, sh.clip_by_rect(strips, local.x, local.z, local.x+REGION, local.z+REGION)]
            if len(geoms) > 1:
                try:
                    merged = sh.union_all(geoms, grid_size=.0625)
                except sh.errors.GEOSException:
                    merged = sh.union_all(sh.buffer(geoms, 0))
                geoms, _ = flatten(np.array([merged]), np.array([0]))
        if len(geoms):
            shapes.append(geoms)
            headers.extend([bytes([j])] * len(geoms))
    if not shapes:
        return
    combined = np.concatenate(shapes)
    local.set_areas(combined, headers)
    include = sh.area(combined) >= 35
    distant.set_areas(combined[include], [headers[i] for i in np.flatnonzero(include)])


def build_region(dbs, k, dest):
    gx, gz = region_coords(k)
    local = Pack(gx, gz, DETAIL)
    distant = Pack(gx, gz, DISTANT)
    counts = Counter()
    data = load_rows(dbs, k)
    if len(data) == 1 and 'w' in data:
        if any(sh.area(sh.from_wkb(g)) >= REGION**2 - .01 for _, _, g in data['w']):
            return {'flags': 4}
    put_buildings(data, local, distant, counts)
    put_roads(data, local, distant)
    put_areas(data, local, distant)
    local.set_trees(data.get('t'))
    flags = 0
    for pack, folder, bit in [(local, 'd', 1), (distant, 's', 2)]:
        buf = pack.encode()
        if buf:
            save(dest / folder / f'{gx}_{gz}.bin', buf)
            flags |= bit
            counts['bytes_'+folder] += len(buf)
            for label, n in zip(['buildings', 'roads', 'areas', 'trees'], np.sum(pack.counts, axis=0)):
                counts[label+'_'+folder] += int(n)
    return {'flags': flags, **counts}


def save_index(dest, stats):
    data = bytearray(b'HWI1')
    for key in sorted(stats, key=int):
        flags = stats[key]['flags']
        if flags:
            data.extend(INDEX.pack(*region_coords(int(key)), flags))
    save(dest / 'index.bin', compressed(data))
    save(STATS, orjson.dumps(stats))


def priority(k):
    gx, gz = region_coords(k)
    # Generate the core districts first so they can be reviewed independently.
    focus = [(-.5, -.5), (-1, 1), (-2, 0), (-14, 10), (-52, -48)]
    d = min(math.hypot(gx-x, gz-z) + j*.6 for j,(x,z) in enumerate(focus))
    # Include the Newark–New Brunswick corridor in early builds.
    t = min(1., max(0., ((gx+1)*-13 + (gz-.5)*10) / 269))
    route = math.hypot(gx + 1 + t*13, gz - .5 - t*10)
    return round(min(d, route+1.5), 3), gz, gx


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, default=DEFAULT_OUT)
    p.add_argument('--region', action='append', help='Force one 4km region, e.g. --region=-1,0')
    p.add_argument('--limit', type=int)
    p.add_argument('--rebuild', action='store_true')
    args = p.parse_args()
    for sub in ('d', 's'):
        (args.out / sub).mkdir(exist_ok=True, parents=True)
    dbs = {name: open_db(name) for name in SOURCES}
    stats = orjson.loads(STATS.read_bytes()) if STATS.exists() else {}
    indices = set()
    if args.region:
        for pair in args.region:
            indices.add(region_id(*map(int, pair.split(','))))
    else:
        for db in dbs.values():
            indices.update(r[0] for r in db.execute('SELECT DISTINCT k FROM data'))
        if not args.rebuild:
            indices -= set(map(int, stats))
    order = sorted(indices, key=priority)[:args.limit]
    start = time.monotonic()
    print('Building', len(order), 'regions', flush=True)
    try:
        for i, k in enumerate(order):
            result = build_region(dbs, k, args.out)
            stats[str(k)] = result
            if i < 12 or i % 100 == 99:
                print(i+1, region_coords(k), round(time.monotonic()-start, 1), 's', result, flush=True)
            if i < 12 or i % 50 == 49:
                save_index(args.out, stats)
    finally:
        save_index(args.out, stats)
    total = Counter()
    for v in stats.values():
        total.update(v)
    print('Totals', total)


if __name__ == '__main__':
    main()
