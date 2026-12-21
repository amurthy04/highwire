"""Survey-guided roof breaks for landmark structures on complex campus lots.

These buildings contain multiple unrelated roof planes under one mapped OSM
outline. The local axes, step positions, roof pitches and tower platform
heights below were measured from 1 m profiles of the 3DEP returns. The game
adds the finer architectural details separately. Positive Z runs south.
"""
from __future__ import annotations

import math
import numpy as np
import shapely as sh


class Shell:
    """Partition a footprint by measured plane boundaries on a 1/16 m grid."""
    def __init__(self, footprint, x, z, angle):
        a = math.radians(angle)
        self.axes = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]])
        self.center = np.array([x, z])
        self.left = footprint
        self.output = []

    def points(self, coords):
        return np.array(coords) @ self.axes + self.center

    def local(self, xy):
        return (xy - self.center) @ self.axes.T

    def take(self, shape, height, base=0):
        if self.left.is_empty:
            return
        if shape is None:
            pieces = self.left
            self.left = sh.Polygon()
        else:
            pieces = sh.intersection(self.left, shape, grid_size=1/16)
            self.left = sh.difference(self.left, shape, grid_size=1/16)
        if callable(height):
            def plane(xy):
                uv = self.local(xy)
                return height(uv[:,0], uv[:,1])
        else:
            def plane(xy):
                return np.full(len(xy), height)
        for p in sh.get_parts(pieces):
            if p.geom_type == 'Polygon' and p.area > .65:
                self.output.append((p, plane, base))

    def patch(self, points, height, base=0):
        self.take(sh.Polygon(self.points(points)), height, base)

    def rect(self, u0, v0, u1, v1, height, base=0):
        self.patch([(u0,v0),(u1,v0),(u1,v1),(u0,v1)], height, base)

    def gable(self, axis, cut, peak, slope, bounds=(-200,-200,200,200)):
        x0, z0, x1, z1 = bounds
        def level(x,z):
            return peak - slope*np.abs((x,z)[axis]-cut)
        if axis == 0:
            self.rect(x0,z0,cut,z1,level)
            self.rect(cut,z0,x1,z1,level)
        else:
            self.rect(x0,z0,x1,cut,level)
            self.rect(x0,cut,x1,z1,level)


def nassau(poly):
    p = Shell(poly,-56854,44409.4,-19.35)
    # The central octagonal cupola drum lies above two intersecting ridges.
    angles = np.arange(8) * np.pi / 4 + np.pi / 8
    p.patch(np.column_stack((np.cos(angles),np.sin(angles)))*2.85, 25)
    for side in (-1,1):
        p.patch([(-.27,0),(-.27+side*8,7.3),(-.27+side*8,30),(-.27,30)],
                lambda x,z: 13.3-.30*np.abs(x+.27))
    p.gable(1,0,13.3,.32)
    return p.output


def chapel(poly):
    p = Shell(poly,-56656,44395,-24.8)
    p.rect(.6,-18,4.6,-11.8,33.2)
    p.rect(16,-18,20,-12,29.4)
    p.rect(-42,-17,3.3,-7.7,14.0)
    p.rect(19.7,-18,28,-8.6,15.0)
    p.rect(19.7,8.4,26,16,15.6)
    # The nave is slightly higher than the transepts. Their intersection
    # forms four valleys, each with shared endpoint elevations.
    for side in (-1,1):
        for end in (-1,1):
            a = .45+end*(1.55/.94)
            b = .45+end*((1.55+8*.79)/.94)
            x = 11.7 + side*8
            p.patch([(11.7,a),(x,b),(x,end*19),(11.7,end*19)],
                    lambda u,v: 30.45-.79*np.abs(u-11.7))
    p.gable(1,.45,32,.94)
    return p.output


def firestone(poly):
    p = Shell(poly,-56692.7,44351.8,-19.3)
    p.rect(-4.2,-5.5,4.2,5.5,32.0)
    p.rect(-16,-34,2.4,5.7,19.8)
    p.rect(21.2,-33,38,-22,19.9)
    p.rect(-21,-55,-3.5,-4,16.4)
    p.rect(-21,-38,42,-14,16.3)
    p.rect(-21,-16,11,-3,15.9)
    p.rect(36,.4,51,15,15.6)
    p.rect(-52,-22,-18,-4,12.4)
    p.rect(-5,-10,14,21,12.1)
    p.rect(-6,-49,24,-34,8.2)
    p.rect(10,-32,65,-5,8.5)
    p.rect(-19,-92,54,-85,6.5)
    p.rect(-19,-85,65,-57,2.3)
    p.take(None,4.4)
    return p.output


def blair(poly, east):
    # The arch spans two OSM building outlines. Its axis follows mapped
    # pedestrian way 428106197 through the building, including overhead space.
    arch = Shell(poly,-56990.6,44539.4,24.0)
    arch.rect(-2.9,-12,2.9,12,19.6,6.8)
    arch.rect(-8,-7.7,8,7.7,19.6)
    p = Shell(arch.left,-56994,44537,-20.9)
    if east:
        p.gable(1,39,12.7,.54,(7,33,38,55))
        p.gable(0,9,12,.44,(-4,-10,24,42))
        p.take(None,10.3)
    else:
        p.rect(-79,-30,-72,-23.5,19.4)
        p.gable(0,-80,11.7,.66,(-92,-31,-71,-5))
        p.gable(1,-.1,11.8,.65)
    return arch.output + p.output


def holder(poly, west):
    tower = Shell(poly,-57080.8,44401.1,-21.25)
    tower.rect(-4.05,-4.25,4.05,4.25,36.4)
    p = Shell(tower.left,-57082,44400,-21.25)
    if west:
        p.gable(0,-7.3,15.9,.6,(-14,-6,3,72))
        p.gable(1,3.5,13.5,.6,(-80,-6,8,9))
        p.gable(1,22.5,13.4,.6,(-68,10,0,30))
        p.take(None,11.6)
    else:
        p.rect(49,30,63,44,14.8)
        p.gable(1,3.4,13.2,.58,(1,-6,64,9))
        p.gable(1,63,13,.62,(2,56,65,73))
        p.gable(0,55,13.3,.59)
    return tower.output + p.output


def cleveland(poly):
    p = Shell(poly,-57302.7,45313.1,-21.8)
    p.rect(-5.8,-5.7,5.8,5.7,42.7)
    p.rect(-53.2,-7,-44.9,9,20.9)
    p.gable(1,.4,18.5,.68,(-90,-7,-53,9))
    p.gable(1,0,16.2,.58,(-53,-7,3,9))
    p.rect(-36,-68,-27,-52,15.9)
    p.rect(-87,-40,-79,-5,4.1)
    p.rect(-14,-70,16,-7,10.7)
    p.rect(-62,-71,-12,-49,11.4)
    p.take(None,9.4)
    return p.output


def sage(poly):
    # The west range crosses the two A20 tiles. Its mansard is quite flat
    # inside, with steeper slopes over the west elevation and the end bays.
    p = Shell(poly,-210790,-188612,-2.3)
    p.rect(-42,-3.15,-31.1,3.38,24.2)
    p.rect(21,15,43,48,5.2)
    p.rect(26,-9,42,16,4.8)
    p.rect(7,15,26,28,9.1)
    p.rect(1,-33,40,-17.9,15.8)
    p.rect(20,-22,37,-9.1,15.6)
    p.gable(0,-12.4,15.4,.24,(-19.1,-10.3,-6.4,10.4))
    for a,b,c,d,peak in [(-36.1,17.7,-22.55,26.58,18.2),(-36.9,-26.2,-25.,-19.5,18.1)]:
        # The flat walks at the two ends are behind the mansard faces.
        for edge,sign in [(b,1),(d,-1)]:
            p.patch([(a,edge),(c,edge),(c-1.49,edge+sign*1.55),(a+1.74,edge+sign*1.55)],
                    lambda u,v,edge=edge,sign=sign,h=peak:h-1.87*(1.55-(v-edge)*sign))
        p.rect(a-.16,b,a+1.74,d,lambda u,v,a=a,h=peak:h-1.7*(a+1.74-u))
        p.rect(a+1.74,b,c-1.49,d,peak)
        p.rect(c-1.49,b,c,d,lambda u,v,c=c,h=peak:h-1.91*(1.49-c+u))
    p.rect(-42,-22,-33.6,19,lambda u,v: 16.1+(u+33.6)*1.72)
    p.rect(-35,-21,-23.4,20.1,16.1)
    p.rect(-24,-21,-21.5,20.1,lambda u,v: 16.1-(u+23.4)*1.61)
    p.take(None,12.8)
    return p.output


def uris(poly):
    p = Shell(poly,-210960,-188816,-1.1)
    # Low annex roofs sit below two intersecting gables. The eastern reading
    # room has a half-hip over its three-sided bay and the west has a valley.
    p.rect(3.1,-13,23,-3.9,9.2)
    p.rect(.52,10.2,24,24,9.2)
    p.rect(-36,11.2,-14.1,25,12.6)
    p.rect(2.7,-24,11,-10.9,13.65)
    p.rect(-26,-18,-17.8,-11.5,13.5)
    p.patch([(-8,-17.5),(-22,-31.5),(6,-31.5)],lambda u,v: 20.7+.89*(v+17.5))
    p.patch([(15.,3.2),(25.,-6.8),(25.,13.2)],lambda u,v: 21.4-1.05*(u-15.))
    for sign in (-1,1):
        p.patch([(-7.8,3.1),(-7.8+sign*15,-8.9),(-7.8+sign*15,-26),(-7.8,-26)],
                lambda u,v: 20.9-.76*np.abs(u+7.8))
        p.patch([(-7.8,3.8),(-7.8+sign*7.,9.85),(-7.8+sign*7.,26),(-7.8,26)],
                lambda u,v: 20.8-1.02*np.abs(u+7.8))
    p.gable(1,3.35,21.3,1.08,(-35,-7,25,11.2))
    p.take(None,13.2)
    return p.output


def mcgraw(poly):
    # 40.8 m springing line. Laser returns stop at 50.7 m beside the peak.
    # The local mapper's 52 m height includes the finial.
    p = Shell(poly,-210944.5,-188796.5,-1.1)
    for sign in (-1,1):
        p.patch([(0,0),(5.0*sign,5.3),(5.0*sign,-5.3)],
                lambda u,v: 51.65-3.31*np.abs(u))
    p.gable(1,0,51.65,3.06)
    return p.output

SPECIAL = {
    1921646593: ('Nassau Hall', nassau),
    1921646595: ('University Chapel', chapel),
    1921646594: ('Firestone Library', firestone),
    1921646629: ('Blair Arch east', lambda p: blair(p, True)),
    1921646630: ('Blair Arch west', lambda p: blair(p, False)),
    1921646693: ('Holder Hall west', lambda p: holder(p, True)),
    1921646694: ('Holder Hall east', lambda p: holder(p, False)),
    1904934954: ('Cleveland Tower', cleveland),
    1280376922: ('McGraw Tower', mcgraw),
    1280376929: ('Uris Library', uris),
    1280376924: ('Sage Hall', sage),
}
