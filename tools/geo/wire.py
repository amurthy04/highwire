"""Offline reader for the same packed files decoded by src/geo/codec.ts."""
from __future__ import annotations

import gzip
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from build import BUILDING, COUNT, DETAIL, DISTANT, INDEX, REGION, ROAD, SHORT, UINT


def region_index(src: Path):
    raw = gzip.decompress((src / 'index.bin').read_bytes())
    assert raw[:4] == b'HWI1'
    return {(x, z): flags for x, z, flags in INDEX.iter_unpack(raw[4:])}


def polygon(data, pos):
    size, = SHORT.unpack_from(data, pos)
    pos += 2
    holes = None
    if size & 0x8000:
        size &= 0x7fff
        n, = SHORT.unpack_from(data, pos)
        pos += 2
        holes = np.frombuffer(data, dtype='<u2', count=n, offset=pos)
        pos += n*2
    coords = np.frombuffer(data, dtype='<i2', count=size*2, offset=pos).reshape((-1, 2))
    return coords, holes, pos + 4*size


@dataclass(slots=True)
class Roof:
    uid: int
    height: float
    base: float
    year: int
    spec: int
    parent: int
    doitt: int
    points: np.ndarray
    holes: np.ndarray | None
    offset: int
    roof: np.ndarray | None = None


@dataclass(slots=True)
class Cell:
    x: int
    z: int
    size: int
    buildings: list
    roads: list
    areas: list


def cells(data, gx, gz, skip=None, buildings_only=False):
    detail = data[:4] == b'HWD1'
    assert detail or data[:4] == b'HWS1'
    size = DETAIL if detail else DISTANT
    side = REGION // size
    scale = 16 if detail else 4
    for slot in range(side**2):
        x = gx*REGION + (slot % side)*size
        z = gz*REGION + (slot // side)*size
        if skip and skip(x, z, size):
            continue
        pos, = UINT.unpack_from(data, 4+slot*4)
        end, = UINT.unpack_from(data, 8+slot*4)
        if pos == end:
            continue
        counts = COUNT.unpack_from(data, pos)
        pos += 8
        origin = np.array([x, z])
        cell = Cell(x, z, size, [], [], [])
        for _ in range(counts[0]):
            start = pos
            uid, height, base, year, spec = BUILDING.unpack_from(data, pos)
            pos += BUILDING.size
            parent = doitt = 0
            if spec & 0x4000:
                parent, = UINT.unpack_from(data, pos)
                pos += 4
            if spec & 0x8000:
                doitt, = UINT.unpack_from(data, pos)
                pos += 4
            coords, holes, pos = polygon(data, pos)
            roof = None
            if ((spec >> 7) & 7) == 7:
                roof = np.frombuffer(data, dtype='<u2', count=len(coords), offset=pos) / 10
                pos += len(coords)*2
            cell.buildings.append(Roof(uid, height/10, base/10, year, spec, parent, doitt,
                                       origin+coords/scale, holes, start, roof))
        if not buildings_only:
            for _ in range(counts[1]):
                way, flags, lanes, width = ROAD.unpack_from(data, pos)
                pos += ROAD.size
                n, = SHORT.unpack_from(data, pos)
                pos += 2
                a = np.frombuffer(data, dtype='<i2', count=n*2, offset=pos).reshape((-1,2))
                pos += 4*n
                cell.roads.append((flags, width/10, origin+a/scale))
            for _ in range(counts[2]):
                kind = data[pos]
                coords, holes, pos = polygon(data, pos+1)
                cell.areas.append((kind, origin+coords/scale, holes))
            pos += counts[3]*4
            if pos != end:
                raise ValueError(f'Packed tile length mismatch at {x}, {z}')
        yield cell


def read_cells(src, gx, gz, lod='d', **kwargs):
    data = gzip.decompress((src / lod / f'{gx}_{gz}.bin').read_bytes())
    yield from cells(data, gx, gz, **kwargs)
