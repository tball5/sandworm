"""Builds public/models/worm.glb: body segment, joint, tail, head cowl, gullet,
gum ring, jaw petal and tooth. Run: python build_worm.py (with the `bpy` package).

Frames match src/entities/sandWorm.ts:
- Segment, joint and tail are in unit space (radius 1, one segment = 1 along +Z),
  instanced with scale (radius, radius, SEGMENT_SPACING).
- Cowl, gullet and gum are in head-segment metres.
- Petal is in its pivot frame (X radial out, Y tangential, Z forward).
- Tooth has its base at the origin and its tip along +Y.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import common as C  # noqa: E402
from textures import build_all  # noqa: E402

S = 4.35  # SEGMENT_SPACING
HR = 10.6 * 1.08  # head radius
TAU = math.pi * 2

ARMOR_TOP = C.hex_color('#9a7c5b')
ARMOR_DEEP = C.hex_color('#46331f')
GROOVE = C.hex_color('#261b14')
KEEL = C.hex_color('#bfa27c')
LIP = C.hex_color('#b89b74')
TUCK = C.hex_color('#33251c')
FLESH = C.hex_color('#6a382c')
FLESH_DARK = C.hex_color('#3e1c15')


def catmull(points, v):
    """Smoothly interpolate a list of tuples at v in [0, 1]."""
    n = len(points) - 1
    x = v * n
    i = min(int(x), n - 1)
    t = x - i
    p0 = points[max(i - 1, 0)]
    p1 = points[i]
    p2 = points[i + 1]
    p3 = points[min(i + 2, n)]
    out = []
    for k in range(len(p1)):
        a, b, c, d = p0[k], p1[k], p2[k], p3[k]
        out.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3))
    return out


def armor_detail(theta, z, plates, body_w, keel_every=2, keel_h=0.07, seed=0.0):
    """Radial offset and colour for armoured plating at angle theta."""
    f = (theta / TAU * plates) % 1.0
    d = min(f, 1 - f)
    groove = math.exp(-(d / 0.03) ** 2)
    plate_idx = int(theta / TAU * plates) % plates
    keel = 0.0
    if plate_idx % keel_every == 0:
        keel = math.exp(-((f - 0.5) / 0.05) ** 2)
    crust = C.ring_noise(theta, z, 3.0, 1, seed) * 0.6 + C.ring_noise(theta, z, 9.0, 1, seed + 3) * 0.3
    # Each plate gets its own weathering tint
    plate_tint = C.noise.noise(C.Vector((plate_idx * 1.7 + seed, 0.3, 0.0)))
    growth = math.sin(z * math.pi * 16 + crust * 2) * 0.5 + 0.5
    dr = (-0.05 * groove + 0.025 * math.sin(math.pi * f) + keel * keel_h + 0.014 * crust + 0.006 * growth) * body_w
    shade = 0.5 + 0.5 * C.ring_noise(theta, z, 2.0, 1, seed + 9)
    col = C.mix(ARMOR_DEEP, ARMOR_TOP, 0.15 + 0.55 * shade + 0.15 * growth + 0.25 * plate_tint)
    # Worn, sun-bleached plate crowns; dirt packed into the low spots
    col = C.mix(col, LIP, max(0.0, math.sin(math.pi * f) - 0.6) * 0.6 * body_w)
    col = C.mix(col, KEEL, keel * 0.75 * body_w)
    col = C.mix(col, GROOVE, groove * 0.85 * body_w)
    return dr, col


def dome(name, z, radius, facing, bulge, inner, outer, nu=30, nv=5):
    """A domed cap closing a tube end, facing +Z (facing=1) or -Z (facing=-1)."""
    def fn(u, v):
        theta = u * TAU
        r = radius * max(v, 0.02)
        ripple = 0.5 + 0.5 * math.sin(v * math.pi * 5 + C.ring_noise(theta, v, 3.0, 1, 2.0))
        zz = z + facing * bulge * (1 - v * v)
        col = C.mix(inner, outer, C.smoothstep(0.2, 1.0, v) * 0.7 + 0.3 * ripple * v)
        return (math.cos(theta) * r, math.sin(theta) * r, zz), col

    return C.grid_object(name, nu, nv, fn, True, (4, 1), outward=lambda c: (0, 0, facing))


def join_into(target, others):
    bpy = C.bpy
    for o in bpy.context.scene.objects:
        o.select_set(o is target or o in others)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
    return target


def build_segment():
    prof = [
        (-0.47, 0.84), (-0.55, 0.95), (-0.54, 1.07), (-0.46, 1.09), (-0.36, 1.065),
        (-0.15, 1.045), (0.1, 1.025), (0.32, 1.0), (0.45, 0.965), (0.53, 0.92), (0.57, 0.86),
    ]

    def fn(u, v):
        theta = u * TAU
        z, r = catmull(prof, v)
        body_w = C.smoothstep(-0.5, -0.38, z) * (1 - C.smoothstep(0.36, 0.5, z))
        keel_h = 0.11 * (0.3 + 0.7 * C.smoothstep(0.42, -0.42, z))
        dr, col = armor_detail(theta, z, 10, body_w, 2, keel_h)
        lip = C.smoothstep(-0.38, -0.5, z) * (1 - C.smoothstep(-0.53, -0.56, z) * 0.0)
        dr += 0.025 * C.ring_noise(theta, 0.0, 6.0, 1, 4.0) * lip
        col = C.mix(col, LIP, lip * 0.55)
        tuck = 1 - C.smoothstep(0.02, 0.1, v) + C.smoothstep(0.9, 0.98, v)
        col = C.mix(col, TUCK, min(1.0, tuck))
        rr = r + dr
        return (math.cos(theta) * rr, math.sin(theta) * rr, z), col

    seg = C.grid_object('WormSegment', 60, 26, fn, True, (10, 1), outward=lambda c: (c.x, c.y, 0))
    # Solid ends: when the next segment is hidden under the sand, you see flesh, not a hollow tube
    rear = dome('SegRear', -0.44, 0.9, -1, 0.06, FLESH_DARK, FLESH)
    front = dome('SegFront', 0.5, 0.9, 1, 0.05, FLESH_DARK, FLESH)
    return join_into(seg, [rear, front])


def build_joint():
    def fn(u, v):
        theta = u * TAU
        z = -0.64 + 0.3 * v
        r = 0.86 + 0.025 * math.sin(v * math.pi * 6) + 0.015 * C.ring_noise(theta, z, 5.0, 1, 2.0)
        col = C.mix(FLESH_DARK, C.hex_color('#4f2c22'), 0.5 + 0.5 * math.sin(v * math.pi * 6))
        return (math.cos(theta) * r, math.sin(theta) * r, z), col

    return C.grid_object('WormJoint', 40, 8, fn, True, (6, 0.5), outward=lambda c: (c.x, c.y, 0))


def build_tail():
    prof = [(-0.4, 0.94), (-0.7, 0.86), (-0.82, 0.8), (-1.1, 0.66), (-1.22, 0.58), (-1.5, 0.42), (-1.6, 0.34),
            (-1.85, 0.2), (-2.1, 0.08), (-2.25, 0.01)]

    def fn(u, v):
        theta = u * TAU
        z, r = catmull(prof, v)
        dr, col = armor_detail(theta, z, 8, 1.0, 2, 0.05 * (1 - v), 7.0)
        col = C.mix(col, ARMOR_DEEP, v * 0.6)
        rr = max(0.0, r + dr * (1 - v * 0.8))
        return (math.cos(theta) * rr, math.sin(theta) * rr, z), col

    return C.grid_object('WormTail', 48, 30, fn, True, (6, 2), outward=lambda c: (c.x, c.y, 0))


def build_cowl():
    prof = [
        (-0.66 * S, 0.88 * HR), (-0.6 * S, 1.0 * HR), (-0.3 * S, 1.035 * HR), (0.2 * S, 1.08 * HR),
        (0.65 * S, 1.13 * HR), (0.95 * S, 1.17 * HR), (1.07 * S, 1.14 * HR), (1.12 * S, 1.05 * HR),
        (1.04 * S, 0.97 * HR), (0.6 * S, 0.94 * HR),
    ]
    petal_offset = 0.5 / 10  # plate grooves fall between the jaw petals

    def fn(u, v):
        theta = u * TAU
        z, r = catmull(prof, v)
        zn = z / S
        body_w = C.smoothstep(-0.62, -0.45, zn) * (1 - C.smoothstep(0.95, 1.08, zn))
        dr, col = armor_detail((theta + petal_offset * TAU) % TAU, zn, 10, body_w, 1, 0.09, 11.0)
        rim = C.smoothstep(0.9, 1.06, zn) * (1 - C.smoothstep(0.82, 0.9, v))
        col = C.mix(col, LIP, rim * 0.5)
        inner = C.smoothstep(0.8, 0.9, v)
        col = C.mix(col, FLESH, inner)
        tuck = 1 - C.smoothstep(0.0, 0.08, v)
        col = C.mix(col, TUCK, tuck)
        rr = r + dr * HR
        return (math.cos(theta) * rr, math.sin(theta) * rr, z), col

    cowl = C.grid_object('WormCowl', 120, 44, fn, True, (14, 3), outward=None)
    back = dome('CowlBack', -0.58 * S, 0.92 * HR, -1, 0.5, FLESH_DARK, FLESH)
    return join_into(cowl, [back])


def build_gullet():
    def fn(u, v):
        theta = u * TAU
        z = 1.0 * S - v * 4.8 * S
        r = (0.95 - 0.67 * v) * HR
        rib = (0.5 + 0.5 * math.cos(v * math.pi * 16)) ** 4
        fold = 0.5 + 0.5 * math.cos(theta * 14 + C.ring_noise(theta, v, 3.0, 1, 5.0))
        r *= 1 - 0.05 * rib - 0.05 * fold
        col = C.mix(FLESH, C.hex_color('#120807'), C.smoothstep(0.0, 0.55, v))
        col = C.mix(col, FLESH_DARK, fold * 0.4)
        return (math.cos(theta) * r, math.sin(theta) * r, z), col

    gul = C.grid_object('WormGullet', 64, 34, fn, True, (8, 6), outward=lambda c: (-c.x, -c.y, 0))
    # Close the far end of the throat (facing back up the throat, toward the mouth)
    end = dome('GulletEnd', -3.75 * S, 0.3 * HR, 1, -0.4, C.hex_color('#070303'), C.hex_color('#160a08'))
    return join_into(gul, [end])


def build_gum():
    R = 0.96 * HR
    rr = 0.16 * HR
    zc = 0.95 * S

    def fn(u, v):
        theta = u * TAU
        phi = v * TAU
        wr = rr * (1 + 0.1 * math.sin(theta * 44) * (0.5 + 0.5 * math.cos(phi)) + 0.08 * C.ring_noise(theta, v, 5.0, 1, 8.0))
        x = (R + wr * math.cos(phi)) * math.cos(theta)
        y = (R + wr * math.cos(phi)) * math.sin(theta)
        z = zc + wr * math.sin(phi)
        crease = 0.5 + 0.5 * math.sin(theta * 44)
        col = C.mix(FLESH, FLESH_DARK, (1 - crease) * 0.6)
        return (x, y, z), col

    def outward(c):
        ang = math.atan2(c.y, c.x)
        return (c.x - math.cos(ang) * R, c.y - math.sin(ang) * R, c.z - zc)

    return C.grid_object('WormGum', 120, 14, fn, False, (20, 1), outward=outward) if False else \
        C.grid_object('WormGum', 120, 14, lambda u, v: fn(u, v), True, (20, 1), outward=outward)


def build_petal():
    L = 1.08 * HR

    def frame(t):
        z = -0.15 * HR + L * t
        w = 0.4 * HR * (1 - t ** 1.7) * (0.85 + 0.15 * math.sin(math.pi * t)) + 0.012 * HR
        h = 0.11 * HR * (1 - 0.72 * t) + 0.004 * HR
        xc = -0.24 * HR * t * t
        return z, w, h, xc

    def fn(u, v):
        phi = u * TAU
        t = v
        z, w, h, xc = frame(t)
        cp = math.cos(phi)
        sp = math.sin(phi)
        outer = max(cp, 0.0)
        rib = (0.5 + 0.5 * math.cos(sp * math.pi * 5)) * outer * (1 - t)
        edge = abs(sp) ** 6
        y = w * sp * (1 + 0.05 * math.sin(t * math.pi * 16) * edge)
        x = xc + h * cp + 0.025 * HR * rib + 0.012 * HR * C.ring_noise(phi, t, 4.0, 1, 3.0) * outer
        col = C.mix(ARMOR_DEEP, ARMOR_TOP, 0.4 + 0.4 * rib + 0.2 * (1 - t))
        col = C.mix(col, C.hex_color('#3f2f23'), C.smoothstep(0.6, 1.0, t) * 0.6)
        col = C.mix(col, FLESH, C.smoothstep(0.1, -0.25, cp))
        return (x, y, z), col

    def outward(c):
        t = max(0.0, min(1.0, (c.z + 0.15 * HR) / L))
        _, _, _, xc = frame(t)
        return (c.x - xc, c.y, 0)

    return C.grid_object('WormPetal', 28, 26, fn, True, (2, 3), outward=outward)


def build_tooth():
    def fn(u, v):
        phi = u * TAU
        t = v
        r = 0.62 * (1 - t) ** 0.8 + 0.015
        r *= 1 + 0.35 * (1 - C.smoothstep(0.0, 0.14, t))
        y = 5.2 * t
        zc = -1.1 * t * t
        x = r * math.cos(phi)
        z = zc + r * 0.8 * math.sin(phi)
        col = C.mix(C.hex_color('#5a4636'), C.hex_color('#e4d5b5'), C.smoothstep(0.08, 0.22, t))
        col = C.mix(col, C.hex_color('#f8f1e3'), C.smoothstep(0.6, 1.0, t))
        return (x, y, z), col

    def outward(c):
        t = max(0.0, min(1.0, c.y / 5.2))
        return (c.x, 0, c.z + 1.1 * t * t)

    return C.grid_object('WormTooth', 10, 12, fn, True, (1, 1), outward=outward)


def main():
    C.reset_scene()
    chitin, _ = build_all()
    armor = C.make_material('WormArmor', 0.82, 0.0, chitin, 1.0)
    flesh = C.make_material('WormFlesh', 0.5, 0.0, chitin, 0.35, double_sided=True)
    tooth_mat = C.make_material('WormTooth', 0.32, 0.0)
    joint_mat = C.make_material('WormJoint', 0.9, 0.0, chitin, 0.5)

    seg = build_segment()
    joint = build_joint()
    # Bake AO with the neighbouring segments in place so overlaps darken properly
    neighbours = []
    for dz in (-1.0, 1.0):
        n = seg.copy()
        n.location = (0, 0, dz)
        C.bpy.context.scene.collection.objects.link(n)
        neighbours.append(n)
    C.bake_ao_into_color(seg, 0.8, 0.35, occluders=[joint, *neighbours])
    C.bake_ao_into_color(joint, 0.7, 0.35, occluders=[seg, *neighbours])
    for n in neighbours:
        C.bpy.data.objects.remove(n)

    tail = build_tail()
    C.bake_ao_into_color(tail, 0.7, 0.4)
    cowl = build_cowl()
    gullet = build_gullet()
    gum = build_gum()
    C.bake_ao_into_color(cowl, 0.8, 4.0, occluders=[gum, gullet])
    C.finish_colors(gullet)
    C.bake_ao_into_color(gum, 0.6, 2.0, occluders=[cowl])
    petal = build_petal()
    C.bake_ao_into_color(petal, 0.6, 1.5)
    tooth = build_tooth()
    C.finish_colors(tooth)

    for o, m in ((seg, armor), (tail, armor), (cowl, armor), (petal, armor), (joint, joint_mat),
                 (gullet, flesh), (gum, flesh), (tooth, tooth_mat)):
        C.assign(o, m)
    C.smooth_by_angle(seg, 60)
    C.smooth_by_angle(cowl, 60)
    objs = [seg, joint, tail, cowl, gullet, gum, petal, tooth]
    print('worm triangles:', {o.name: C.tri_count([o]) for o in objs})
    C.export_glb(os.path.join(C.BUILD_DIR, 'worm.raw.glb'), objs)


if __name__ == '__main__':
    main()
