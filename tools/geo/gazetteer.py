"""Build a searchable street and landmark index without a geocoding service.

Municipal labels come from 2025 Census TIGER/Line place and county-subdivision
boundaries. OSM provides the street names, sights and local place names.
"""
from __future__ import annotations

import argparse
import gzip
import math
from collections import defaultdict
from pathlib import Path

import numpy as np
import orjson
import osmium
import pyogrio
import shapely as sh

from build import DEFAULT_OUT, compressed, save
from features import number
from fetch import download
from stage import OSM_SNAPSHOT, project

PLACES = ('city', 'town', 'village', 'borough', 'suburb', 'quarter', 'neighbourhood', 'hamlet',
          'locality', 'island', 'square')
ROAD_TYPES = frozenset(('motorway', 'trunk', 'primary', 'secondary', 'tertiary',
                        'unclassified', 'residential', 'pedestrian', 'living_street'))
RANK = ['city', 'town', 'village', 'borough', 'university', 'landmark', 'neighborhood', 'hamlet',
        'airport', 'museum', 'attraction', 'park', 'college', 'library', 'stadium', 'station',
        'bridge', 'hospital', 'peak', 'beach', 'lighthouse', 'lake', 'island', 'square',
        'locality', 'school', 'street']


def classify(tags, is_way, is_node):
    place = tags.get('place')
    if place in PLACES:
        return 'neighborhood' if place in {'neighbourhood', 'quarter', 'suburb'} else place
    if is_way and tags.get('highway') in ROAD_TYPES:
        return 'street'
    if is_way and not is_node:
        if tags.get('bridge') == 'yes':
            return 'bridge'
        return
    amenity = tags.get('amenity')
    if amenity in {'university', 'college', 'library', 'hospital', 'school'}:
        return amenity
    if tags.get('tourism') in {'museum', 'attraction', 'zoo', 'aquarium'}:
        return 'museum' if tags.get('tourism') == 'museum' else 'attraction'
    if tags.get('leisure') in {'park', 'stadium'}:
        return tags.get('leisure')
    if tags.get('aeroway') == 'aerodrome':
        return 'airport'
    if tags.get('railway') == 'station' or tags.get('public_transport') == 'station':
        return 'station'
    if tags.get('man_made') in {'bridge', 'lighthouse'}:
        return tags.get('man_made')
    if tags.get('natural') in {'beach', 'peak'}:
        return tags.get('natural')
    if tags.get('water') in {'lake', 'reservoir'}:
        return 'lake'
    if (tags.get('historic') in {'castle', 'fort', 'monument', 'memorial'} or
        tags.get('building') in {'stadium', 'cathedral', 'university', 'museum', 'train_station'} or
        number(tags.get('height')) >= 65 or number(tags.get('building:levels')) >= 20):
        return 'landmark'


def write_rows(batch, out):
    if not batch:
        return
    shapes = sh.transform(sh.from_wkb([x[2] for x in batch], on_invalid='ignore'), project)
    points = sh.point_on_surface(shapes)
    kinds = np.asarray([r[1] for r in batch])
    lines = sh.get_type_id(shapes) == 1
    points[lines] = sh.line_interpolate_point(shapes[lines], .5, normalized=True)
    keep = (sh.is_valid(points) & ~sh.is_empty(points) &
            ((kinds != 'park') | (sh.area(shapes) >= 2000) | (sh.get_type_id(shapes) == 0)))
    lengths = sh.length(shapes[keep])
    coords = np.rint(sh.get_coordinates(points[keep])).astype(int).tolist()
    for i, (x, z), length in zip(np.flatnonzero(keep), coords, lengths.tolist()):
        name, kind, _ = batch[i]
        out.write(orjson.dumps([name, kind, x, z, round(length)]) + b'\n')
    batch.clear()


def names(source, target):
    if target.exists():
        return
    reader = (osmium.FileProcessor(source, thread_pool=osmium.io.ThreadPool(2))
              .with_locations('sparse_mem_array').with_areas()
              .with_filter(osmium.filter.KeyFilter('name')))
    wr = osmium.geom.WKBFactory()
    chunk = []
    with gzip.open(target.with_suffix('.part'), 'wb', compresslevel=2) as out:
        for item in reader:
            if item.is_relation():
                continue
            t = item.tags
            kind = classify(t, item.is_way(), item.is_node())
            if not kind:
                continue
            name = t.get('name:en', t['name']).strip()
            if not name or len(name) > 100:
                continue
            try:
                raw = (wr.create_point(item) if item.is_node() else wr.create_linestring(item)
                       if item.is_way() else wr.create_multipolygon(item))
                chunk.append((name, kind, bytes.fromhex(raw)))
            except (RuntimeError, osmium.InvalidLocationError):
                continue
            if len(chunk) >= 15000:
                write_rows(chunk, out)
        write_rows(chunk, out)
    target.with_suffix('.part').replace(target)
    print('Extracted', target, flush=True)


def municipalities():
    labels, shapes = [], []
    for layer in ('PLACE', 'COUSUB'):
        for fips, state in (('34', 'NJ'), ('36', 'NY')):
            path = f'tl_2025_{fips}_{layer.lower()}.zip'
            download(f'https://www2.census.gov/geo/tiger/TIGER2025/{layer}/{path}', path)
            _, _, geom, fields = pyogrio.raw.read(path, columns=['NAME'])
            g = sh.simplify(sh.transform(sh.from_wkb(geom), project), 12)
            for name, shape in zip(fields[0], g):
                if name in ('New York', 'Not defined') and layer == 'PLACE':
                    continue
                # The POINT and LINE geometries supplied by OSM are far more
                # precise than the municipal label. Locations remain untouched.
                labels.append(f'{name}, {state}')
                shapes.append(shape)
    shapes = np.array(shapes)
    sh.prepare(shapes)
    return labels, shapes, sh.STRtree(shapes)


def geocode(batches, admin):
    labels, shapes, index = admin
    for batch in batches:
        xy = np.array([[r[2], r[3]] for r in batch])
        i, j = index.query(sh.points(xy))
        valid = sh.contains_xy(shapes[j], xy[i, 0], xy[i, 1])
        out = np.full(len(batch), len(labels), int)
        np.minimum.at(out, i[valid], j[valid])
        for r, k in zip(batch, out.tolist()):
            if k < len(labels):
                yield r, labels[k]


def batches(files, batch_size=30000):
    block = []
    for source in files:
        with gzip.open(source) as f:
            for line in f:
                block.append(orjson.loads(line))
                if len(block) == batch_size:
                    yield block
                    block = []
    if block:
        yield block


def process(files, dest):
    localities = municipalities()
    places, streets = {}, defaultdict(list)
    for (name, kind, x, z, size), locality in geocode(batches(files), localities):
        if kind == 'street':
            streets[(name, locality)].append((x, z, max(1, size)))
        else:
            key = name, locality
            if key in places:
                other = places[key]
                if (RANK.index(kind), -size) >= (RANK.index(other[1]), -other[5]):
                    continue
            places[key] = name, kind, x, z, locality, size
    points = sorted(places.values(), key=lambda r: (RANK.index(r[1]), -r[5], r[0]))
    records = [r[:5] for r in points]
    save(dest / 'places.bin', compressed(orjson.dumps(records)))
    print(len(records), 'named places')
    roads = []
    for (name, locality), parts in streets.items():
        # Snap to an actual street segment near the weighted centre instead
        # of using an off-street centroid for curved roads.
        length = sum(s for x, z, s in parts)
        px = sum(x*s for x, z, s in parts) / length
        pz = sum(z*s for x, z, s in parts) / length
        x, z, _ = min(parts, key=lambda p: math.hypot(p[0]-px, p[1]-pz))
        roads.append((name, 'street', x, z, locality, length))
    roads.sort(key=lambda r: (-r[5], r[0]))
    save(dest / 'streets.bin', compressed(orjson.dumps([r[:5] for r in roads])))
    print(len(roads), 'named streets')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--snapshot', default=OSM_SNAPSHOT)
    parser.add_argument('--out', type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    files = []
    for state in ('new-york', 'new-jersey'):
        target = Path(f'{state}-{args.snapshot}-names.jsonl.gz')
        names(f'{state}-{args.snapshot}.osm.pbf', target)
        files.append(target)
    process(files, args.out)
