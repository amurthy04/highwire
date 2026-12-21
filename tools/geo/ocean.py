"""Extract Atlantic, bay, estuary and river polygons from OSM's coastline."""
from pathlib import Path

import numpy as np
import pyogrio
import shapely as sh

from stage import OFFSET, REGION, SCALE, Stage

# The estuarine Hudson is part of the OpenStreetMap ocean polygon. Include
# adjacent coast outside the two states so the water doesn't end at the border.
# Snap the offshore cutoff to whole game regions. A partial region would
# incorrectly render an abrupt, straight strip of dry land in the Atlantic.
limits = np.array([[-75.98,42.86],[-71.25,38.38]])
world = (limits - OFFSET) * SCALE
world[0] = np.floor(world[0]/REGION)*REGION + 1e-7
world[1] = np.ceil(world[1]/REGION)*REGION - 1e-7
west, north = world[0]/SCALE + OFFSET
east, south = world[1]/SCALE + OFFSET
extent = (west, south, east, north)
file = '/vsizip/' + str(Path('water.zip').resolve()) + '/water-polygons-split-4326/water_polygons.shp'
_, _, raw, _ = pyogrio.raw.read(file, columns=[], bbox=extent)
coast = sh.clip_by_rect(sh.from_wkb(raw), *extent)
coast = coast[~sh.is_empty(coast)]
out = Stage('ocean.db')
n = len(coast)
print('Ocean components:', n, 'vertices:', sh.get_num_coordinates(coast).sum())
out.write(['w'] * n, np.arange(n), [b''] * n, coast)
out.finish()
