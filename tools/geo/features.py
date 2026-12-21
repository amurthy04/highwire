"""Map source attributes and reconcile the three footprint layers."""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass

import numpy as np
import orjson
import shapely as sh

HEIGHT = re.compile(r"^\s*(\d+(?:[.,]\d+)?)\s*(.*)")
NAMES = {
    1: 'house residential bungalow detached semidetached_house terrace cabin farmhouse static_caravan',
    2: 'apartments hotel dormitory hostel condominium serviced_apartments',
    3: 'office skyscraper government',
    4: 'commercial retail shop supermarket mall kiosk restaurant cinema theatre',
    5: 'industrial warehouse manufacture factory barn stable greenhouse hangar storage_tank',
    6: 'school college university hospital civic public townhall museum kindergarten library sports_hall',
    7: 'garage garages carport parking shed hut service outbuilding',
    8: 'religious church synagogue chapel temple mosque cathedral monastery',
}
KINDS = {key: k for k, names in NAMES.items() for key in names.split()}
MATERIALS = {'brick': 1, 'bricks': 1, 'stone': 2, 'sandstone': 2, 'limestone': 2,
             'granite': 2, 'glass': 3, 'glass_panels': 3, 'concrete': 4, 'plaster': 4,
             'metal': 5, 'steel': 5, 'wood': 6, 'timber': 6, 'wood_panels': 6}
ROOFS = {'flat': 1, 'gabled': 2, 'gable': 2, 'hipped': 3, 'half-hipped': 3,
         'pyramidal': 4, 'pyramid': 4, 'dome': 5, 'onion': 5}


def number(value):
    if not value:
        return 0.
    m = HEIGHT.match(value)
    if not m:
        return 0.
    n = float(m[1].replace(',', '.'))
    suffix = m[2].lower()
    if suffix.startswith(("'", 'ft', 'feet', 'foot', '′')):
        return .3048 * n
    if suffix.startswith('cm'):
        return .01 * n
    return n


def parts(rows: list, geom_type=3):
    """Unpack WKB and multiparts, keeping attributes aligned."""
    if not rows:
        return [], np.array([], dtype=object)
    geoms = sh.from_wkb([row[2] for row in rows])
    if geom_type == 3:
        invalid = ~sh.is_valid(geoms)
        if invalid.any():
            geoms[invalid] = sh.buffer(geoms[invalid], 0)
    geoms, source = sh.get_parts(geoms, return_index=True)
    keep = (sh.get_type_id(geoms) == geom_type) & ~sh.is_empty(geoms)
    if geom_type == 3:
        keep &= sh.area(geoms) > 1
    return [rows[i][:2] for i in source[keep]], geoms[keep]


@dataclass(slots=True)
class Building:
    fid: int
    kind: int = 0
    height: float = 0
    base: float = 0
    material: int = 0
    roof: int = 0
    year: int = 0
    parent: int = 0
    doitt: int = 0
    height_source: str = ''
    complex: bool = False
    source: str = 'osm'

    def inherit(self, parent):
        if not self.kind:
            self.kind = parent.kind
        if not self.material:
            self.material = parent.material
        if not self.year:
            self.year = parent.year

    def finalize(self, area):
        # Preserve reported heights first. Only use storey/area priors for
        # features lacking both survey data and image-derived heights.
        if not 1.8 <= self.height <= 590:
            self.height_source = 'inferred'
            self.height = {1: 7.6, 2: 15, 3: 17, 4: 8.4, 5: 9, 6: 13, 7: 3.8, 8: 16}.get(
                self.kind, 3.5 if area < 48 else 7.5 if area < 320 else 10.6)
        if self.height < self.base + .2:
            self.base = 0
        if not self.kind and not self.parent:
            if area < 75 and self.height < 4.8:
                self.kind = 7
            elif area < 280 and self.height < 13:
                self.kind = 1
            elif area > 2500 and self.height <= 14:
                self.kind = 5
        if not 1500 <= self.year <= 2100:
            self.year = 0


def osm_building(fid, raw):
    t = orjson.loads(raw)
    p = t.get('building:part', 'no') != 'no'
    kind = KINDS.get(t.get('building:use'), 0) or KINDS.get(t.get('building'), 0)
    if not kind:
        kind = KINDS.get(t.get('amenity'), 0) or (3 if 'office' in t else 4 if 'shop' in t else 0)
    height = number(t.get('height'))
    levels = number(t.get('building:levels'))
    lo = number(t.get('building:min_level'))
    base = number(t.get('min_height'))
    source = 'osm_height'
    if height < 1 or height > 590:
        if 0 < levels < 140:
            height = (3.65 if kind in {3, 4, 6} else 3.1) * levels + number(t.get('roof:height'))
            source = 'osm_levels'
        else:
            height = 0
            source = ''
    if not base and lo > 0:
        base = height * lo / levels if levels > lo and height else lo * 3.1
    if not 0 <= base < 550:
        base = 0
    year = int(number(t.get('start_date')))
    return Building(fid=fid, kind=kind, height=height, height_source=source, base=base,
                    material=MATERIALS.get(t.get('building:material'), 0),
                    roof=ROOFS.get(t.get('roof:shape'), 0), year=year,
                    parent=fid if p else 0)


def assemble_parts(buildings, geoms):
    """Replace 2D outline wrappers with their mapped 3D stepped sections."""
    keep = np.ones(len(buildings), dtype=bool)
    is_part = np.array([bool(b.parent) for b in buildings], dtype=bool)
    fragments = np.flatnonzero(is_part)
    whole = np.flatnonzero(~is_part)
    if not len(fragments) or not len(whole):
        return keep
    area = sh.area(geoms)
    parts_to_whole = sh.STRtree(geoms[whole]).query(sh.point_on_surface(geoms[fragments]), predicate='within')
    roots = {}
    for p, i in zip(*parts_to_whole):
        child, idx = fragments[p], whole[i]
        if area[idx] * 1.4 < area[child]:
            continue
        if child not in roots or area[idx] < area[roots[child]]:
            roots[child] = idx
    groups = defaultdict(list)
    for child, root in roots.items():
        parent = buildings[root]
        part = buildings[child]
        part.parent = parent.fid
        part.inherit(parent)
        parent.complex = True
        if part.height or part.base:
            groups[root].append(child)
        else:
            keep[child] = False
    for idx, group in groups.items():
        parent = buildings[idx]
        pieces = [buildings[j] for j in group]
        if all(p.base > 0 for p in pieces):
            # A rooftop extension above a building with no mapped podium.
            parent.height = min(p.base for p in pieces)
            parent.height_source = 'osm_part'
            parent.parent = parent.fid
        elif sum(area[j] for j in group) > .58 * area[idx]:
            # The outer OSM outline is not another 3D solid.
            keep[idx] = False
        else:
            if parent.height and parent.height >= max(p.height for p in pieces):
                parent.height = min([parent.height] + [p.height for p in pieces if p.base == 0 and p.height])
            parent.parent = parent.fid
    return keep


def reconcile_oti(osm, shapes, keep, oti_rows):
    """Prefer measured NYC footprints. Retain OSM towers with detailed setbacks."""
    attrs, surveys = parts(oti_rows)
    if not len(surveys):
        return [], surveys
    records = []
    for oid, tags in attrs:
        h, year, code, photogrammetric = orjson.loads(tags)
        records.append(Building(oid, 7 if code == 5110 else 0, h, year=year, doitt=oid,
                                height_source='oti_height' if h else '',
                                source='oti_photo' if photogrammetric else 'oti_manual'))
    if not len(shapes):
        return records, surveys
    # Use representative points in both directions. This also handles a row
    # of houses being recorded as a single outline in the other source.
    a, b = sh.STRtree(shapes).query(sh.point_on_surface(surveys), predicate='within')
    d, c = sh.STRtree(surveys).query(sh.point_on_surface(shapes), predicate='within')
    matches = defaultdict(set)
    for j, i in zip(np.r_[a, c], np.r_[b, d]):
        matches[j].add(i)
    active = np.ones(len(records), dtype=bool)
    areas = sh.area(shapes)
    for j, candidates in matches.items():
        if any(osm[i].parent or osm[i].complex for i in candidates):
            active[j] = False
            continue
        rec = records[j]
        best = osm[max(candidates, key=areas.__getitem__)]
        rec.inherit(best)
        rec.roof = best.roof
        if not rec.height or (best.height > 40 and best.height_source == 'osm_height' and
                              abs(best.height - rec.height) > .3 * rec.height):
            rec.height = best.height
            rec.height_source = best.height_source
        for i in candidates:
            keep[i] = False
    return [b for b, selected in zip(records, active) if selected], surveys[active]


def buildings(rows):
    attrs, shapes = parts(rows.get('b'))
    osm = [osm_building(*a) for a in attrs]
    keep = assemble_parts(osm, shapes)
    oti, surveys = reconcile_oti(osm, shapes, keep, rows.get('d'))
    records = [b for b, kept in zip(osm, keep) if kept] + oti
    known = np.r_[shapes[keep], surveys]
    ms_attrs, ms_shapes = parts(rows.get('m'))
    if len(ms_shapes):
        # Match estimates to existing footprints. Supplement missing roofs
        # from Microsoft only where they do not overlap stronger geometry.
        height_dm = np.array([int(a[1]) for a in ms_attrs])
        active = sh.area(ms_shapes) >= (32 if len(oti) else 11)
        if len(known):
            tree = sh.STRtree(known)
            ms_index, other = tree.query(ms_shapes, predicate='intersects')
            active[ms_index] = False
            for j, i in zip(ms_index, other):
                b = records[i]
                if not b.height and height_dm[j] > 18:
                    b.height = height_dm[j] / 10
                    b.height_source = 'ml_height'
        for j in np.flatnonzero(active):
            h = height_dm[j] / 10
            records.append(Building(ms_attrs[j][0], height=max(0, h),
                                    height_source='ml_height' if h >= 1.8 else '', source='ms'))
        known = np.r_[known, ms_shapes[active]]
    return records, known


# Carriageway widths exclude sidewalks and parallel parking.
ROAD_CLASS = {'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4,
              'residential': 5, 'unclassified': 5, 'road': 5, 'living_street': 5,
              'service': 6, 'track': 6}
LANE_WIDTH = (3.66, 3.56, 3.42, 3.32, 3.23, 3.1, 3.3, 2, 3.7)


def road(raw):
    t = orjson.loads(raw)
    f = t.get('highway', '')
    k = 8 if not f and t.get('railway') else ROAD_CLASS.get(f.removesuffix('_link'), 7)
    reverse = t.get('oneway') in {'-1', 'reverse'}
    one = reverse or t.get('oneway') in {'yes', 'true', '1'} or t.get('junction') == 'roundabout'
    one = one or (k == 0 and t.get('oneway') != 'no')
    bridge = t.get('bridge', 'no') not in {'no', 'false', '0'}
    tunnel = t.get('tunnel', 'no') not in {'no', 'false', '0'}
    lanes = max(0, min(12, int(number(t.get('lanes')))))
    if not lanes:
        lanes = (3, 2, 2, 2, 1, 1, 1, 1, 1)[k] if one else (4, 4, 4, 2, 2, 2, 1, 1, 1)[k]
        if f.endswith('_link'):
            lanes = 1 if one else 2
    width = number(t.get('width'))
    if not 1 <= width <= 40:
        width = LANE_WIDTH[k] * lanes
        if k <= 5:
            width += .5
            if lanes == 1:
                width = max(width, 4.3)
    flags = k | (16 if one else 0) | (32 if bridge else 0) | (64 if tunnel else 0)
    return flags, lanes, round(width * 10), reverse
