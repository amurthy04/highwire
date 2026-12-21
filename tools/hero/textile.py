"""Bake a seam-continuous fabric and relief pattern in bind-pose space.

Nothing is painted in screen space. The mask, tailored panels, raised
filaments, woven emblems and stitch lines move with the character.
"""
import time

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
from folds import gathers

from geometry import W, H, SUIT, GLOVE, MASK, LENS, FRAME, SOLE, clamp, smooth, unit, pi
from rig_source import WORK


def periodic(q):
    return abs(q - np.rint(q))


def segment(x, y, start, end, r1, r2=None):
    """Signed distance from a variable-width stroke."""
    a, b = start
    c, d = end
    t = clamp(((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2))
    r = r1 if r2 is None else r1 + t*(r2-r1)
    return np.sqrt((x-a-(c-a)*t)**2+(y-b-(d-b)*t)**2)-r


def mark(x, y, rear):
    """Distance field for the two embroidered marks in the reference suit."""
    if rear:
        emblem = np.minimum(np.hypot(x, (y+.018)*.73)-.036, np.hypot(x, (y-.043)*.87)-.021)
        strokes = [
            [(0, .039, .012), (.052, .091, .009), (.086, .142, .0007)],
            [(0, .021, .011), (.074, .058, .010), (.125, .113, .0007)],
            [(0, .009, .012), (.081, .004, .009), (.109, -.035, .006), (.124, -.094, .0007)],
            [(0, .005, .011), (.059, -.028, .009), (.072, -.070, .007), (.070, -.136, .0007)],
        ]
    else:
        emblem = np.minimum(np.hypot(x, (y+.005)*.55)-.0095, np.hypot(x, y-.019)-.0055)
        strokes = [
            [(0, .013, .004), (.012, .032, .0028), (.018, .059, .002), (.030, .071, .0006)],
            [(0, .009, .0035), (.026, .029, .0032), (.042, .047, .002), (.061, .056, .0005)],
            [(0, .006, .0036), (.044, .015, .0031), (.054, -.006, .0023), (.061, -.053, .0005)],
            [(0, .003, .0038), (.030, -.012, .003), (.035, -.036, .0024), (.034, -.077, .0005)],
        ]
    for line in strokes:
        for a, b in zip(line, line[1:]):
            emblem = np.minimum(emblem, segment(x, y, a[:2], b[:2], a[2], b[2]))
    return emblem


def lattice(u, v, dx=.035, dy=.038, sag=.15):
    """Spacing in metres, with a curved transverse line per cell."""
    phase = periodic(u)
    arc = (1 - (2*phase-1)**2) * sag
    return np.minimum(phase*dx, periodic(v+arc)*dy)


class Cloth:
    def __init__(self, p, n, u, v):
        self.p, self.n = p, n
        self.x, self.y, self.z = p.T
        self.u, self.v = u, v
        self.rgb = np.zeros_like(p)
        self.rough = np.zeros(len(p), dtype=np.float32)
        self.metal = np.zeros_like(self.rough)
        self.height = np.zeros_like(self.rough)
        self.shade = np.ones_like(self.rough)
        self.fiber = np.ones_like(self.rough)

    def paint(self, alpha, rgb=None, rough=None, metal=None, height=None, fiber=None):
        if rgb is not None:
            self.rgb += (np.array(rgb, dtype='float32') - self.rgb)*np.asarray(alpha)[..., None]
        if rough is not None:
            self.rough += (rough-self.rough)*alpha
        if metal is not None:
            self.metal += (metal-self.metal)*alpha
        if height is not None:
            self.height += (height-self.height)*alpha
        if fiber is not None:
            self.fiber += (fiber-self.fiber)*alpha

    def scarlet(self, m=1):
        self.paint(m, [176, 25, 34], .706, .011, .38)

    def blue(self):
        self.paint(1, [18, 63, 132], .683, .022, .22)

    def line(self, d, radius=.00127, mask=1):
        # Tightly embroidered gunmetal filament with an oblique bevel.
        # The lit ridge is distinct from the darker contact shadow.
        radius *= .71
        foot = smooth(radius+.00073,radius-.00007,d)*mask
        core = smooth(radius+.00034,radius-.00031,d)*mask
        self.shade *= 1-.20*foot
        self.paint(core,[42,35,42],.388,.334,None,.07)
        self.height += .91*mask*smooth(radius+.00048, radius-.00065, d)
        self.shade *= 1+.15*smooth(radius*.53,0,d)*mask

    def seam(self, d, width=.0011, dark=.82):
        d = abs(d)
        a = smooth(width+.0008, width-.0004, d)
        self.shade *= 1-.29*smooth(width+.0021, width, d)
        self.paint(a*dark, [13, 18, 32], .45, .09, .02)
        self.height += .17*np.exp(-((d-width-.0012)/.00078)**2)
        self.shade *= 1-.25*np.exp(-((d-width-.0021)/.00043)**2)

    def stitch(self, dist, along):
        # Two rows of short, staggered overlock stitches along the piping.
        groove = np.exp(-((dist-.0037)/.00059)**2)
        seam = np.exp(-((dist-.0048)/.00061)**2)
        thread = 1-smooth(.25,.45,periodic(along/.0038))
        self.shade *= 1-.31*groove+.19*thread*seam
        self.height += .23*thread*seam-.18*groove

    def body(self):
        x, y, z = abs(self.x), self.y, self.z
        self.blue()
        # Local frames of the arm, torso and boot in the unposed suit.
        ax = (x-.2311)*.651+(1.4642-y)*.759
        ar = (x-.2311)*.759+(y-1.4642)*.651
        bx = (x-.401)*.468+(1.2663-y)*.493-(z+.0005)*.733
        br = (x-.401)*.736+(y-1.2663)*.677
        bt = (x-.401)*.496+(1.2663-y)*.536+(z+.0005)*.678
        mix = smooth(.213, .317, ax)
        radial = ar*(1-mix)+br*mix
        around_arm = np.arctan2(z*(1-mix)+bt*mix, radial)
        along_arm = ax*(1-mix)+(bx+.261)*mix
        arm = (x>.206) & (y>.905) & (ax>.001)
        around_torso = np.arctan2(x, -z-.003)
        front = z<-.002
        shoulder = (y-1.482) + np.minimum(x*.156, .04)
        chest_width = np.interp(y, [.97, 1.064, 1.15, 1.219, 1.33, 1.393, 1.46, 1.51],
                                [.094, .079, .065, .066, .094, .171, .204, .22])
        torso = np.maximum(np.where(front, chest_width-x, -.25), shoulder)
        belt_y = 1.095+.014*np.sin(around_torso)**2-.012*np.cos(around_torso)
        belt = .0345-abs(y-belt_y)
        torso = np.maximum(belt, np.minimum(torso, y-belt_y))
        stripe = radial - .015 + .007*np.cos(around_arm*2)
        glove = (along_arm-.309) + np.cos(around_arm)*.016
        sleeve = np.maximum(stripe, glove)
        join = smooth(.183, .247, x)*smooth(.001,.063,ax)*smooth(.87,.957,y)
        boundary = join*sleeve + (1-join)*torso
        boot_angle = np.arctan2(x-.192, -z-.004)
        boot = .391-y+.012*np.cos(boot_angle)+.011*np.cos(boot_angle*2)
        boundary = np.maximum(boot, boundary)
        crimson = smooth(-.0006, .0006, boundary)
        self.scarlet(crimson)
        # Arched filaments are measured in metres for stable detail through
        # the shoulder, gauntlet and across the changing calf circumference.
        u = around_torso*12/pi
        u -= .37*np.sin(around_torso)*np.exp(-((y-1.38)/.132)**2)
        v = (y-1.019-.020*np.sin(around_torso)**2-.077*x)/.0395
        torso_web = lattice(u, v, .036, .0395)
        # Switch to a 16-gore collar above the foundation course. The
        # avatar's shoulder taper would compress the chest pattern at the
        # base of the throat. Continue across the mask's lower UV island.
        band = y-1.521+.009*np.cos(around_torso)
        collar = lattice(around_torso*8/pi,band/.041,.027,.041,.073)
        torso_web = np.where(band>0,collar,torso_web)
        torso_web = np.minimum(torso_web,abs(band))
        d = torso_web
        fine = smooth(.307, .484, along_arm)
        arm_web = lattice(around_arm*6/pi, (along_arm-.009)/.034, .037-.016*fine, .034, -.16)
        d = np.where(arm, arm_web, d)
        knee_web = lattice(boot_angle*6/pi, (y-.04)/.035, .027, .035)
        toe_web = lattice((x-.210)/.027, (z+.154)/.035, .027, .035)
        d = np.where(y<.50, np.where((y<.103)&(z<-.061), toe_web, knee_web), d)
        self.line(d,.00110,mask=crimson)
        self.seam(boundary, .00093)
        self.stitch(boundary,x*.86+y+z*.93)
        # Stretch-gusset running from the armpit into the obliques.
        gusset = np.minimum((1.341-y), y-belt_y-.021)
        gusset = np.minimum(gusset, (.41-abs(around_torso-1.5+.26*(y-1.155)))*.14)
        gusset = np.where((x<.203)&(boundary<-.0028),gusset,-1)
        panel = smooth(-.0005,.0008,gusset)
        self.paint(panel,[19,45,87],.724,.01,.06,.89)
        self.seam(gusset,.00068,.68)
        self.stitch(gusset,y)
        pitch = np.cos((.48*x+y+.17*z)*1260)
        self.height += .105*panel*pitch
        self.shade *= 1+.073*panel*pitch
        self.seam(np.where((y>1.324)&(x>.182), np.maximum(.206-x,.001-ax), 1), .00084, .52)
        # Blue compression panels have inset flat-lock seams, not overlapping
        # hard plates. Keep the back clean around the larger woven emblem.
        self.stitch(-boundary,y+z+x*.843)
        # Elastic side panels change both weave direction and reflectance.
        leg_x = np.interp(y,[.096,.34,.555,.663,.812,.977],[.208,.184,.148,.127,.110,.101])
        leg_z = np.interp(y,[.096,.34,.555,.663,.812,.977],[.003,.021,-.005,-.014,-.018,-.005])
        theta = np.arctan2(x-leg_x,leg_z-z)
        radial = np.interp(y,[.11,.32,.56,.78,.98],[.045,.061,.070,.094,.093])
        panel = np.minimum(boot*-.94,belt_y-y-.032)
        front_path = .816+.546*smooth(.574,.767,y)-.449*smooth(.799,1.03,y)
        rear_path = 2.226+.471*smooth(.585,.756,y)-.415*smooth(.812,1.064,y)
        outer = np.minimum((theta-front_path)*radial,(rear_path-theta)*radial)
        edge = np.minimum(outer,panel)
        insert = smooth(.00012,.0031,edge)
        self.paint(insert,[16,46,91],.712,.008,.13,.908)
        self.seam(edge,.00092,.62)
        self.stitch(edge,y)
        self.stitch(-edge,y)
        # Broad relief is built into the skin. The normal map carries the
        # fine compression edge and the albedo carries occlusion in its trough.
        pleat, occlusion = gathers(self.p)
        self.height += pleat*358.0
        self.shade *= 1+occlusion*.391
        self.rough += occlusion*.107
        # A thin bright glint on the raised seam next to each panel.
        self.height += .51*np.exp(-((abs(edge)-.0022)/.00091)**2)
        self.shade *= 1+.14*np.exp(-((abs(edge)-.0027)/.00096)**2)
        # Anatomical micro-relief in the normal map, retained by the mip chain.
        for angle, h, w, length, amount in [
            (.124,.806,.283,.133,1.9), (.512,.751,.165,.135,-1.3),
            (1.042,.777,.325,.145,1.83),(1.581,.752,.173,.121,-1.3),
            (2.087,.765,.392,.11,1.77), (2.654,.748,.227,.124,-1.1),
            (1.042,.462,.357,.070,1.66), (2.198,.399,.32,.091,1.93),
            (1.639,.398,.167,.083,-1.55), (2.783,.407,.163,.061,-1.3),
            (.115,.555,.401,.027,1.76), (3.11,.551,.592,.023,-1.2),
        ]:
            field = np.exp(-((theta-angle)/w)**2-((y-h)/length)**2)
            self.height += amount*field
            self.shade *= 1+(.047 if amount>0 else -.093)*field
        # The triceps sweep and the bony elbow ridge are still visible
        # through the sleeve. Compression around the wrist is narrower.
        for angle, h, w, length, amount in [
            (.797,.118,.44,.075, 2.4),(1.48,.132,.17,.070,-1.8),
            (2.08,.148,.35,.066,2.9),(2.61,.182,.24,.072,-1.6),
            (1.36,.255,.42,.032,2.3),(.98,.293,.37,.021,-1.7),
            (1.43,.357,.33,.072,2.1),(.87,.374,.17,.068,-1.2),
            (-1.12,.159,.41,.059,1.9), (-1.33,.239,.61,.017,-1.6),
        ]:
            field = np.exp(-((around_arm-angle)/w)**2-((along_arm-h)/length)**2)*arm
            self.height += amount*field
            self.shade *= 1+(.055 if amount>0 else -.111)*field
        # Subtle abrasion where surfaces take repeated weight.
        knees = np.exp(-((y-.552)/.043)**2-((theta-.225)/.81)**2)
        elbows = np.exp(-((along_arm-.254)/.033)**2-((around_arm-1.31)/.78)**2)*arm
        scuff = knees + elbows
        self.rgb += np.array([10.,9.,7.],dtype='float32')*scuff[:,None]
        self.rough += .10*scuff
        self.shade *= 1-.112*np.exp(-((x-.042)/.014)**2-((y-1.37)/.137)**2)*(z>.035)
        self.shade *= 1-.141*np.exp(-((y-1.334-.486*(x-.09))/.022)**2-((x-.14)/.071)**2)*(z>.043)
        self.shade *= 1-.127*np.exp(-((x-.087-.44*(y-1.213))/.012)**2-((y-1.26)/.083)**2)*(z>.034)
        self.shade *= 1-.125*np.exp(-((y-1.321-.09*x)/.014)**2-((x-.099)/.091)**2)*(z<-.056)
        self.shade *= 1-.115*np.exp(-((y-.436)/.072)**2-((x-.178)/.012)**2)*(z>.027)
        self.shade *= 1-.13*smooth(.053, .0, abs(y-1.034))*smooth(.035, .125, x)
        self.shade *= 1-.171*np.exp(-((x-.189)/.030)**2-((y-1.335)/.065)**2)
        self.shade *= 1-.173*np.exp(-((x-.017)/.021)**2-((y-1.256)/.175)**2)*(z>0)
        for back in [True, False]:
            sel = (x<.148) & (y>1.14) & (y<1.48) & ((z>.034) if back else (z<-.047))
            emblem = np.ones(len(y), dtype='float32')
            emblem[sel] = mark(x[sel], y[sel]-(1.318 if back else 1.371), back)
            edge = smooth(.00195, -.00026, emblem)
            self.shade *= 1-.36*edge*(1-smooth(.0002, -.0012, emblem))
            self.paint(edge, [25, 16, 28], .32, .22, .67, .06)
            self.paint(smooth(.00048, -.00028, emblem),
                       [192, 25, 35] if back else [19, 20, 27], .462, .193, 1.38, .24)
            # Couple the embroidered border to the underlying garment.
            self.height += .33*np.exp(-((emblem+.0014)/.001)**2)
            inner = smooth(-.001,-.0033,emblem)
            rib = np.sin(1910*(x+.454*y))
            self.shade *= 1+.125*inner*rib-.31*np.exp(-((emblem-.00166)/.00148)**2)
            self.height += .131*inner*rib
            self.stitch(-emblem*.91,x+y)

    def gloves(self):
        self.scarlet()
        ax = abs(self.x)-.5288
        ay, az = self.y-1.1317, self.z+.2011
        along = .318*ax-.574*ay-.751*az
        a = ax*.293+ay*.825-az*.484
        b = ax*.901-ay*.066+az*.429
        angle = np.arctan2(b, a)
        d = lattice(angle*5/pi, along/.026, .022, .026, -.16)
        bend = lattice((b+.01)/.018, along/.021, .018, .021, -.065)
        self.line(np.where(along<.098, d, bend), .00096)
        self.seam(along-.028, .00052, .35)

    def mask(self):
        self.scarlet()
        x, y, z = self.x, self.y, self.z
        rel = unit(np.stack([x/.093, (y-1.701)/.125, (z+.038)/.107], axis=1))
        angle = np.arctan2(rel[:, 0], rel[:, 1])
        radius = np.arccos(np.clip(-rel[:, 2], -1, 1))
        # Front and rear hubs are small open rings. There is no singularity
        # or printed star in the middle of the nose.
        a = angle*6/pi
        ring = (radius-.067)/(pi-.134)*12
        span = smooth(0,.75,ring)*smooth(12,11.25,ring)
        d = lattice(a, ring, np.maximum(.006,.053*np.sin(radius)), .026, .113*span)
        d = np.where((ring<0)|(ring>12),.026*np.minimum(abs(ring),abs(ring-12)),d)
        collar = (self.v-18)/650
        torso = np.arctan2(abs(x), -z-.003)
        # A short bound edge replaces the dense overlapping rings just
        # under the mandible. Spokes terminate at the piping.
        throat = periodic(torso*8/pi)*.027
        d = np.where(collar>.91,throat,d)
        fade = 1-smooth(.004,.001,abs(collar-.91)*.273)
        self.line(d, .00095,fade)
        self.seam((collar-.91)*.273,.00075,.64)
        # Paired darts over the jaw and side seam behind the ear.
        az = np.arctan2(abs(x),-.038-z)
        edge = (az-2.83-.13*smooth(1.711,1.615,y))*.080
        side = np.where((y<1.780)&(collar<.91),edge,1)
        self.seam(side,.00042,.205)
        self.stitch(abs(side),y)
        # Extra folds form along, never straight across, the jaw.
        jaw = np.exp(-((y-1.614-.018*az)/.013)**2)*smooth(.26,.78,az)*smooth(2.13,1.7,az)
        fold = np.sin((y-.018*az)*659+1.3*np.cos(az*5))*jaw
        self.height += .197*fold
        self.shade *= 1+.062*fold
        self.shade *= 1-.17*np.exp(-((y-1.596)/.021)**2)*smooth(.032, -.047, z)
        self.height += .39*np.sin(y*282+np.cos(angle*6)*1.7)*smooth(1.627, 1.594, y)
        # Subtle tension along the jaw and temples. No drawn face features.
        self.height += .04*np.sin(y*503+x*119)*smooth(.087,.061,abs(x))*smooth(1.65,1.606,y)

    def dark(self):
        self.paint(1, [24, 26, 32], .299, .32, .40, .033)

    def lens(self):
        self.paint(1, [220, 228, 234], .224, .073, .15, .06)
        # The anti-aliased microperforations are evaluated once in the shader.
        self.shade *= 1-.14*smooth(1.711, 1.683, self.y)

    def sole(self):
        self.paint(1, [35, 27, 34], .64, .015, .10, .21)
        a = periodic((self.z-abs(abs(self.x)-.209)*.305)/.019)
        grip = smooth(.08, .17, a)
        self.height += 1.4*grip
        self.shade *= .55 + .45*grip

    def finish(self):
        u, v = self.u, self.v
        twill = (np.sin(1.958*(u+.44*v))*np.sin(2.19*(v-.23*u))).astype('float32')
        ribs = (np.sin(1.25*(u+v))*.5+.5).astype('float32')
        noise = np.random.default_rng(44).normal(0, .9, len(u)).astype('float32')
        self.shade *= 1+self.fiber*(.065*twill+.053*(ribs-.5)+.018*noise)
        self.rough += self.fiber*(.017*twill+.04*(ribs-.5)+.027*noise)
        self.height += self.fiber*(.061*twill+.024*noise+.031*(ribs-.5))
        # Raised groups of yarn form a subtle diamond pattern. Its scale is
        # deliberately coarser than the reactive thread texture in the shader.
        p = periodic((u+.55*v)/9.28)
        q = periodic((v-.55*u)/9.28)
        lintel = np.maximum(p,q)
        grain = np.exp(-(lintel/.29)**2)
        strip = np.exp(-((lintel-.434)/.066)**2)
        mottling = (np.sin(.293*u+.119*v)*np.sin(.213*v-.031*u)
                    + .54*np.cos(u*.142+v*.083)*np.sin(v*.137-u*.037)
                    + .43*np.cos(u*.079-v*.054)*np.sin(v*.061+u*.034))
        self.shade *= 1+self.fiber*(.069*(grain-.24)-.062*(strip-.197)+.027*mottling)
        self.rough += self.fiber*(-.095*grain+.076*strip+.039*mottling)
        self.height += self.fiber*(.085*grain-.034*strip+.051*mottling)
        rgb = self.rgb * self.shade[:, None]
        return np.column_stack([rgb, self.rough, self.metal, self.height])


def raster(part):
    """Interpolate bind-pose coordinates at texel centres of one UV island."""
    lo = np.maximum(0, np.floor(part.uv.min(0)-1)).astype(int)
    hi = np.minimum([W,H], np.ceil(part.uv.max(0)+1)).astype(int)
    field = np.empty((hi[1]-lo[1], hi[0]-lo[0], 6), dtype=np.float32)
    field[:, :, 0] = np.nan
    data = np.concatenate([part.p, part.n], axis=1)
    uv = part.uv - lo - .5
    for tri in part.f:
        a, b, c = uv[tri]
        e, f = b-a, c-a
        det = e[0]*f[1] - e[1]*f[0]
        if abs(det)<1e-6:
            continue
        x0 = int(np.ceil(min(a[0], b[0], c[0])))
        x1 = int(np.floor(max(a[0], b[0], c[0]))) + 1
        y0 = int(np.ceil(min(a[1], b[1], c[1])))
        y1 = int(np.floor(max(a[1], b[1], c[1]))) + 1
        x = np.arange(x0, x1)[None, :]-a[0]
        y = np.arange(y0, y1)[:, None]-a[1]
        u = (x*f[1]-y*f[0])/det
        v = (y*e[0]-x*e[1])/det
        mask = (u>=-1e-6)&(v>=-1e-6)&(u+v<=1.000001)
        p, q, r = data[tri]
        field[y0:y1, x0:x1][mask] = p + u[mask][:, None]*(q-p)+v[mask][:, None]*(r-p)
    y, x = np.where(np.isfinite(field[:, :, 0]))
    values = field[y, x]
    return y+lo[1], x+lo[0], values


def bake(parts):
    start = time.perf_counter()
    packed = np.zeros((H, W, 6), dtype=np.float32)
    mask = np.zeros((H, W), dtype=bool)
    for part in parts:
        if part.tag in (FRAME, LENS, SOLE) and part.name.endswith('.L'):
            continue
        y, x, field = raster(part)
        print('  ', part.name, len(x), 'texels', round(time.perf_counter()-start, 2), 's', flush=True)
        for offset in range(0, len(x), 280000):
            r = slice(offset, offset+280000)
            mat = Cloth(field[r, :3], field[r, 3:], x[r], y[r])
            {SUIT:mat.body, GLOVE:mat.gloves, MASK:mat.mask, LENS:mat.lens,
             FRAME:mat.dark, SOLE:mat.sole}[part.tag]()
            packed[y[r], x[r]] = mat.finish()
        mask[y, x] = True
    # Dilate all charts together. Seam colours survive bilinear and mip filters.
    idx = distance_transform_edt(~mask, return_distances=False, return_indices=True)
    packed[~mask] = packed[idx[0][~mask], idx[1][~mask]]
    rgb = packed[:, :, :3]
    orm = np.stack([np.ones_like(mask), packed[:, :, 3], packed[:, :, 4]], axis=2)*255
    height = packed[:, :, 5]
    dy, dx = np.gradient(gaussian_filter(height, .36))
    n = unit(np.stack([-1.86*dx, 1.86*dy, np.ones_like(dx)], axis=2))
    n = 127.5+127.5*n
    # Avoid texel noise bleeding through otherwise unused areas of the file.
    outside = distance_transform_edt(~mask)>14
    rgb[outside] = [62, 23, 49]
    orm[outside] = [255, 115, 36]
    n[outside] = [128, 128, 255]
    atlas = [Image.fromarray(np.clip(t, 0, 255).astype('uint8')) for t in [rgb, n, orm]]
    atlas[-1] = atlas[-1].resize((W//2, H//2), Image.Resampling.LANCZOS)
    for image, name in zip(atlas, ['color', 'normal', 'orm']):
        image.save(WORK/(name+'.png'), compress_level=1)
    return atlas
