"""Tension creases in the fabric, evaluated on geometry and at each texel.

Each crease is drawn on the surface unwrap of a body part. A gathered seam
makes a broad rounded ridge and a narrow occluded fold. Long compression
folds converge on bent joints instead of wrapping as rings around them.
"""
import numpy as np


def smooth(a, b, x):
    u = np.clip((x-a)/(b-a), 0, 1)
    return u*u*(3-2*u)


def gathers(p):
    """Return displacement in metres and the associated colour contrast."""
    X, y, z = p.T
    x = abs(X)
    side = np.sign(X)
    height = np.zeros_like(x)
    shadow = np.zeros_like(x)

    def crease(world, along, across, amount, length, width, lean, curv, intensity, mask=1):
        # along controls the tail of the crease. across is positive on its lip.
        # A tight crease lies on the concave side with a broader return fold.
        u = along/length
        v = (across + u*(lean + curv*u))/width
        valid = (abs(v)<4)&(abs(u)<2.5)
        if not np.any(valid):
            return
        target = world[valid]
        t = u[valid]
        v = v[valid] / (.80 + .22*np.cos(t*2.16))
        ridge = np.exp(-v*v-t*t)
        narrow = np.exp(-((v+1.19)*1.55)**2-t*t)
        side = np.exp(-((v-1.82)*.85)**2-t*t)
        if np.ndim(mask):
            mask = mask[valid]
        height[target] += amount*mask*(ridge - .63*narrow - .19*side)
        shadow[target] += intensity*mask*(.09*ridge - .36*narrow - .078*side)

    def limbs(world, angle, along, rows):
        for h, az, extent, tilt, bow, width, depth, contrast in rows:
            # Arc distance wraps around the limb even for creases on its rear.
            a = 2*np.sin((angle-az)*.5)
            q = along - h + .0035*side[world]*np.sin(angle*2.0+h*53)
            crease(world, a, q, depth*.001, extent, width, tilt, bow, contrast)

    lower = np.flatnonzero((y>.063)&(y<1.055))
    if len(lower):
        h = y[lower]
        leg_x = np.interp(h,[.096,.34,.555,.663,.812,.977],[.208,.184,.148,.127,.110,.101])
        leg_z = np.interp(h,[.096,.34,.555,.663,.812,.977],[.003,.021,-.005,-.014,-.018,-.005])
        # Average positions along the shank and femur, measured on the suit.
        theta = np.arctan2(x[lower]-leg_x, leg_z-z[lower])
        limbs(lower, theta, h, [
            # heel and ankle
            (.110, 1.36,.67, .018, .002, .0060, 3.8, .97),
            (.119, -.88,.59,-.013, .002, .0057, 3.2, .9),
            (.136, 2.32,.79,-.014, .007, .0078, 4.1,1.06),
            (.143,  .51,.88, .009,-.006, .0051, 3.0, .94),
            (.156, 2.30,.70, .025, .004, .0077, 2.6, .68),
            (.165,-1.94,.83,-.012,-.003, .0053, 2.3, .65),
            (.189, 1.96,.68, .029,-.005, .0058, 1.5, .64),
            # turned boot cuff over the muscle of the calf
            (.365, 1.72,.55, .014, .001, .0056, 1.8, .58),
            (.384, 1.05,.89, .011, .003, .0046, 2.8, .7),
            (.389,-1.45,.68,-.019, .001, .0057, 2.4, .71),
            (.407, 2.05,.72,-.013, .006, .0055, 1.7, .64),
            # upper calf, compressed hollow behind the knee
            (.466, 1.67,.46,-.029, .002, .0091, 2.8, .74),
            (.481, 2.43,.92,-.016, .012, .0089, 4.7,1.03),
            (.505, 2.25,.95, .023, .004, .0081, 4.6,1.01),
            (.515, 1.27,.69, .019, .002, .0059, 3.7,.97),
            (.529, 2.67,.99,-.011, .004, .0065, 3.4,1.18),
            (.546,-2.77,.97,-.012,-.007, .0090, 3.7, .99),
            (.559, 2.00,.65,-.017, .002, .0057, 3.4,1.04),
            (.572,-1.82,.97, .024,-.002, .0079, 3.6, .91),
            (.587, 1.65,.74, .021,-.008, .0092, 4.9,1.05),
            (.592,  .54,.57,-.006,-.008, .0064, 2.8, .94),
            (.608, 1.92,.71, .037, .010, .0061, 3.1, .81),
            (.620, 1.04,.58, .029,-.004, .0062, 2.3, .76),
            (.645,-.943,.48,-.028,-.003, .0081, 2.1, .73),
            (.661, 2.31,.59, .049,-.008, .0077, 2.8, .67),
            # upper thigh and compression at the hip
            (.801, 1.02,.80,-.034, .006, .0092, 2.1, .61),
            (.836, 2.47,.71,-.027,-.007, .0071, 2.2, .70),
            (.860, 1.38,.71, .038, .001, .0099, 3.6, .81),
            (.883, 1.10,.81,-.021, .004, .0069, 3.6, .94),
            (.892, -.18,.71,-.042, .001, .0077, 3.4, .88),
            (.916, 1.12,.98, .034,-.011, .0098, 4.5,1.13),
            (.948, .903,.66,-.027, .010, .0064, 3.9, .96),
            (.962, 1.37,.57, .027, .003, .0078, 3.1, .79),
            (.998, 2.05,.65,-.021, .005, .0075, 2.0, .63),
        ])
    arms = np.flatnonzero((x>.19)&(y>.953))
    if len(arms):
        # Parallel-transport a local frame along the curved sleeve.
        ax = (x[arms]-.2311)*.651+(1.4642-y[arms])*.759
        ar = (x[arms]-.2311)*.759+(y[arms]-1.4642)*.651
        bx = (x[arms]-.401)*.468+(1.2663-y[arms])*.493-(z[arms]+.0005)*.733
        br = (x[arms]-.401)*.736+(y[arms]-1.2663)*.677
        bt = (x[arms]-.401)*.496+(1.2663-y[arms])*.536+(z[arms]+.0005)*.678
        w = smooth(.21,.317,ax)
        across = np.arctan2(z[arms]*(1-w)+bt*w,ar*(1-w)+br*w)
        along = ax*(1-w)+(bx+.261)*w
        limbs(arms,across,along,[
            (.050, 2.31,.54, .019,-.003, .0071, 3.0,.75),
            (.084, 2.46,.71,-.021, .006, .0081, 3.3,.84),
            (.105,  .86,.59, .028,-.005, .0061, 2.6,.70),
            (.108,-2.21,.53,-.018,-.002, .0049, 1.9,.61),
            (.181, 1.64,.61, .027,-.003, .0072, 2.2,.68),
            (.197,  .58,.63, .016, .004, .0064, 2.4,.74),
            (.215,-1.03,.95,-.016, .002, .0087, 4.2,1.04),
            (.221, 1.82,.81,-.028, .007, .0086, 3.3,.91),
            (.237,  .64,.77, .011, .007, .0060, 3.2,.81),
            (.252,-1.27,.83,-.012, .002, .0062, 3.9,1.02),
            (.263, 1.83,.77,-.021,-.003, .0060, 2.7,.71),
            (.276,  .82,.58,-.008, .001, .0058, 3.6,.92),
            (.289,-1.56,.89, .017,-.002, .0068, 3.5,1.13),
            (.305,  .53,.89,-.025,-.003, .0070, 2.9,.95),
            (.316, 1.66,.57,-.026, .002, .0063, 2.6,.78),
            (.364,-.730,.71,-.021, .006, .0057, 1.7,.63),
            (.441,  .74,.61, .019,-.003, .0055, 1.4,.63),
            (.470, 1.52,.78,-.012, .004, .0052, 1.9,.76),
            (.498,  .91,.95, .013, .002, .0044, 2.9,.87),
            (.512,-1.77,.89,-.012,-.001, .0056, 3.1,.88),
        ])

    torso = np.flatnonzero((x<.232)&(y>.93))
    if len(torso):
        around = np.arctan2(x[torso],-z[torso])
        a = x[torso]
        h = y[torso]
        # Long gather line up from the hip into the obliques. Smaller, broken
        # secondary wrinkles above and below the waistband.
        limbs(torso,around,h,[
            (1.020,1.42,.63, .034, .004, .0095, 3.4, .92),
            (1.036,2.33,.54, .018, .004, .0054, 2.7, .83),
            (1.048,1.20,.69, .021,-.005, .0079, 3.7, .97),
            (1.060,2.12,.60,-.027, .002, .0062, 2.6, .74),
            (1.108,1.77,.64,-.012, .003, .0096, 1.7, .63),
            (1.132, .72,.73,-.023, .003, .0065, 2.8, .82),
            (1.150,2.36,.56, .021,-.006, .0070, 2.9, .76),
            (1.159,1.58,.63,-.027,-.007, .0080, 4.3,1.13),
            (1.186,1.47,.57, .041, .004, .0100, 4.6,1.03),
            (1.215,2.01,.51, .052,-.001, .0058, 2.9, .87),
            (1.229,1.41,.61,-.022, .006, .0073, 2.1, .77),
            (1.272,1.77,.39, .038, .001, .0069, 2.4, .81),
            (1.332,1.99,.39,-.042, .003, .0082, 2.7, .89),
            (1.369,1.88,.38,-.031, .005, .0062, 3.4, .82),
            (1.465,2.01,.38,-.012, .008, .0058, 3.2, .87),
        ])
        back = smooth(.01, .075, z[torso])
        front = smooth(-.01, -.086, z[torso])
        for cx, cy, slope, length, width, depth in [
            (.119,1.099, .28,.068,.0058,.0018),
            (.069,1.120,-.41,.050,.0045,.0017),
            (.102,1.172, .70,.067,.0064,.0026),
            (.088,1.209, .22,.055,.0056,.0019),
            (.141,1.352, .53,.049,.0056,.0038),
            (.124,1.402, .66,.062,.0077,.0022),
            (.085,1.471,-.61,.046,.0074,.0023),
            (.117,1.482, .44,.051,.0046,.0017),
            (.073,1.502,-.27,.043,.0084,.0022),
        ]:
            crease(torso,a-cx,h-cy,depth,length,width,slope*length,.004,.94,back)
        for cx, cy, slope in [(.066,1.149,.41),(.053,1.213,-.23),(.080,1.323,-.29),(.155,1.357,.65)]:
            crease(torso,a-cx,h-cy,.0029,.062,.0073,slope*.062,.006,.93,front)
    return height.clip(-.0038,.0056),shadow.clip(-.49,.16)
