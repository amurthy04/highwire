"""Extract NY/NJ sources into independent, spatially indexed SQLite staging files.

Shapely handles all coordinate transforms and clips in bounded batches. No GIS
server or runtime network access is needed by the game.
"""
from __future__ import annotations

import argparse
import gzip
import math
import sqlite3
import time
from collections import Counter
from pathlib import Path

import numpy as np
import orjson
import osmium
import shapely as sh

from fetch import OSM_SNAPSHOT, bounds, quad_box

REGION = 4096
OFFSET = np.array([-73.9857, 40.7484])
SCALE = np.array([84400, -111111])
OSM_KEYS = ('highway', 'railway', 'building', 'building:part', 'natural', 'landuse',
            'leisure', 'amenity', 'waterway', 'water', 'landcover')
B_TAGS = ('building', 'building:part', 'height', 'min_height', 'roof:height', 'building:levels',
          'building:min_level', 'building:material', 'roof:shape', 'building:use',
          'start_date', 'amenity', 'shop', 'office', 'name')
ROADS = {'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link',
         'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'residential',
         'living_street', 'unclassified', 'service', 'road', 'pedestrian', 'cycleway',
         'footway', 'path', 'bridleway', 'track', 'steps'}
R_TAGS = ('highway', 'railway', 'width', 'lanes', 'oneway', 'junction', 'bridge', 'tunnel',
          'layer', 'service', 'footway', 'cycleway')
AREA_MAP = {
    'natural': {
        'water': 'water', 'bay': 'water', 'wood': 'woods', 'scrub': 'woods', 'heath': 'park',
        'grassland': 'field', 'beach': 'sand', 'sand': 'sand', 'wetland': 'field',
    },
    'landuse': {
        'forest': 'woods', 'reservoir': 'water', 'basin': 'water', 'grass': 'park',
        'recreation_ground': 'park', 'cemetery': 'park', 'village_green': 'park',
        'meadow': 'field', 'farmland': 'field', 'orchard': 'field', 'farmyard': 'field',
        'vineyard': 'field', 'plant_nursery': 'field', 'allotments': 'field',
        'industrial': 'industrial', 'quarry': 'industrial', 'railway': 'industrial',
    },
    'landcover': {'grass': 'park', 'trees': 'woods', 'wood': 'woods'},
    'leisure': {
        'park': 'park', 'garden': 'park', 'pitch': 'field', 'golf_course': 'park',
        'playground': 'park', 'recreation_ground': 'park', 'swimming_pool': 'water',
    },
    'waterway': {'riverbank': 'water', 'dock': 'water'},
    'amenity': {'parking': 'parking'},
}
AREA_CODES = {'water': 'w', 'woods': 'f', 'field': 'g', 'park': 'p',
              'sand': 's', 'industrial': 'i', 'parking': 'l'}


def project(a):
    return (a - OFFSET) * SCALE


def region_id(x, z):
    return x + z * 2048


def region_coords(k):
    z = (k + 1024) // 2048
    return k - z * 2048, z


def area_kind(t):
    for tag, values in AREA_MAP.items():
        v = t.get(tag)
        if v in values:
            return AREA_CODES[values[v]]
    return None


class Stage:
    """Write a stream of WKBs; the spatial index is a key per 4km region.

    Roads, land and water are clipped while buildings are copied uncut to
    every intersecting region. Final assignment happens after matching/fusion.
    """
    def __init__(self, path):
        self.path = Path(path)
        self.temp = self.path.with_suffix('.partial')
        self.db = sqlite3.connect(self.temp)
        self.db.executescript('''
        PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA temp_store=FILE;
        PRAGMA cache_size=-128000; DROP TABLE IF EXISTS data;
        CREATE TABLE data(k INTEGER, kind TEXT, fid INTEGER, tags BLOB, geom BLOB);
        ''')
        self.counts = Counter()
        self.start_time = time.monotonic()
        self.previous = 0
        self.n = 0
        self.batch = []

    def insert(self, kind, oid, tags, wkb):
        self.batch.append((kind, oid, tags, wkb))
        if len(self.batch) >= 12000:
            self.flush()

    def flush(self):
        if not self.batch:
            return
        kinds, ids, tags, wg = zip(*self.batch)
        self.batch.clear()
        self.write(kinds, ids, tags, sh.from_wkb(wg, on_invalid='ignore'))

    def write(self, kinds, ids, tags, geoms):
        # Avoid costly WKB conversion for ordinary points and short roads.
        geoms = sh.transform(geoms, project)
        boxes = sh.bounds(geoms)
        ok = np.isfinite(boxes).all(axis=1)
        # Pad building bounds for robust joins across region edges.
        bul = np.isin(kinds, ['b', 'd', 'm'])
        boxes[bul] += [-2, -2, 2, 2]
        boxes[~ok] = 0
        sectors = np.floor(boxes / REGION).astype(np.int32)
        single = (sectors[:, 0] == sectors[:, 2]) & (sectors[:, 1] == sectors[:, 3])
        keys = region_id(sectors[:, 0], sectors[:, 1]).tolist()
        wkb = sh.to_wkb(geoms)
        rows = [(keys[i], kinds[i], int(ids[i]), tags[i], wkb[i]) for i in np.where(ok & single)[0]]
        for i in np.where(ok & ~single)[0]:
            a, b, c, d = sectors[i].tolist()
            g = geoms[i]
            for gz in range(b, d+1):
                for gx in range(a, c+1):
                    if bul[i]:
                        clipped = wkb[i]
                    else:
                        piece = sh.clip_by_rect(g, gx*REGION, gz*REGION, (gx+1)*REGION, (gz+1)*REGION)
                        if piece.is_empty:
                            continue
                        clipped = piece.wkb
                    rows.append((region_id(gx, gz), kinds[i], int(ids[i]), tags[i], clipped))
        self.db.executemany('INSERT INTO data VALUES (?,?,?,?,?)', rows)
        self.counts.update(kinds)
        self.n += len(kinds)
        if self.n // 250000 > self.previous:
            self.previous = self.n // 250000
            print(self.path, self.n, round(time.monotonic() - self.start_time), 's', self.counts, flush=True)
            self.db.commit()

    def finish(self):
        self.flush()
        self.db.executescript('CREATE INDEX k_data ON data(k); ANALYZE;')
        self.db.close()
        self.temp.replace(self.path)
        print(self.path, self.n, 'done', round(time.monotonic() - self.start_time), 's', self.counts, flush=True)


def tag_bytes(t, keys):
    return orjson.dumps({k: v for k in keys if (v := t.get(k)) is not None})


def extract_osm(path, out):
    stage = Stage(out)
    f = osmium.geom.WKBFactory()
    reader = (osmium.FileProcessor(path, thread_pool=osmium.io.ThreadPool(2))
              .with_locations('sparse_mem_array').with_areas()
              .with_filter(osmium.filter.KeyFilter(*OSM_KEYS)))
    errors = 0
    for obj in reader:
        try:
            t = obj.tags
            if obj.is_node():
                if t.get('natural') == 'tree':
                    stage.insert('t', obj.id, b'', bytes.fromhex(f.create_point(obj)))
            elif obj.is_way():
                road = t.get('highway')
                if road in ROADS or t.get('railway') in ('rail', 'light_rail', 'tram'):
                    if t.get('area') == 'yes' or t.get('location') == 'underground':
                        continue
                    if t.get('footway') in ('sidewalk', 'crossing'):
                        continue
                    stage.insert('r', obj.id, tag_bytes(t, R_TAGS), bytes.fromhex(f.create_linestring(obj)))
                elif t.get('waterway') in ('river', 'canal', 'stream') and not t.get('tunnel'):
                    stage.insert('c', obj.id, tag_bytes(t, ('waterway', 'width')),
                                 bytes.fromhex(f.create_linestring(obj)))
            elif obj.is_area():
                if t.get('building') or t.get('building:part'):
                    if t.get('building') in {'no', 'roof', 'ruins', 'demolished'}:
                        continue
                    if t.get('location') == 'underground':
                        continue
                    stage.insert('b', obj.id, tag_bytes(t, B_TAGS), bytes.fromhex(f.create_multipolygon(obj)))
                elif (kind := area_kind(t)):
                    stage.insert(kind, obj.id, b'', bytes.fromhex(f.create_multipolygon(obj)))
        except (RuntimeError, osmium.InvalidLocationError, ValueError):
            errors += 1
    print('Unusable/incomplete OSM elements:', errors)
    stage.finish()


def extract_city():
    stage = Stage('nyc.db')
    for p in sorted(Path('nyc').glob('*.json.gz')):
        data = orjson.loads(gzip.open(p).read())
        n = len(data)
        geoms = sh.from_geojson([orjson.dumps(b['the_geom']) for b in data], on_invalid='ignore')
        ids = [int(b['doitt_id']) for b in data]
        tags = [orjson.dumps((round(float(b.get('height_roof', 0)) * .3048, 1),
                              int(b.get('construction_year', 0)), int(b['feature_code']),
                              b.get('geom_source') == 'Photogrammetric')) for b in data]
        stage.write(['d'] * n, ids, tags, geoms)
    stage.finish()


def extract_trees():
    stage = Stage('trees.db')
    for p in sorted(Path('trees').glob('*.json.gz')):
        data = orjson.loads(gzip.open(p).read())
        geoms = sh.from_wkt([r.get('geometry') for r in data], on_invalid='ignore')
        n = len(data)
        stage.write(['t'] * n, [int(r['objectid']) for r in data], [b''] * n, geoms)
    stage.finish()


def extract_ms():
    stage = Stage('ms.db')
    extent = bounds()
    sh.prepare(extent)
    n_heights = 0
    for path in sorted(Path('ms').glob('*.jsonl.gz')):
        q = path.stem.split('.')[0]
        needs_clip = not sh.contains(extent, quad_box(q))
        # Stable per-feature IDs are scoped to a source quadkey and row.
        prefix = int(q, 4) * (1 << 24)
        with gzip.open(path, 'rb') as f:
            offset = 0
            while lines := f.readlines(6*1024*1024):
                data = [orjson.loads(s) for s in lines]
                geoms = sh.from_geojson(lines, on_invalid='ignore')
                heights = np.array([r['properties'].get('height') or -1 for r in data])
                scores = np.array([r['properties'].get('confidence') or -1 for r in data])
                take = (scores < 0) | (scores >= 0.55)
                if needs_clip:
                    take &= sh.contains(extent, sh.centroid(geoms))
                indices = np.where(take)[0]
                n_heights += int(np.sum(heights[indices] > 0))
                tags = [str(max(-1, round(h*10))).encode() for h in heights[indices].tolist()]
                stage.write(['m'] * len(indices), indices + offset + prefix, tags, geoms[indices])
                offset += len(lines)
    print('MS heights available:', n_heights)
    stage.finish()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', nargs='+', choices=['new-york', 'new-jersey', 'nyc', 'trees', 'ms'])
    parser.add_argument('--snapshot', default=OSM_SNAPSHOT)
    args = parser.parse_args()
    for source in args.sources:
        if source == 'nyc':
            extract_city()
        elif source == 'trees':
            extract_trees()
        elif source == 'ms':
            extract_ms()
        else:
            extract_osm(f'{source}-{args.snapshot}.osm.pbf', f'{source}.db')
