"""Builds public/models/rider.glb: the desert walker, in parts that match the
pivots in src/player/character.ts (names are '<pivot>_<part>').

Pivots: hips, torso, head, pack, hip (right leg), knee (right shin/boot),
shoulder (right upper arm), elbow (right forearm/glove), cloak, scarf.
The left limbs are mirrored in code. Cloak and scarf hang from y=0 downward,
because the game animates them per vertex.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import common as C  # noqa: E402
from textures import build_all  # noqa: E402

TAU = math.pi * 2
SUIT = C.hex_color('#4a3e34')
SUIT_RIB = C.hex_color('#5c4d40')
LEATHER = C.hex_color('#6e4a30')
LEATHER_DARK = C.hex_color('#3a281c')
LINEN = C.hex_color('#c09c6c')
LINEN_DARK = C.hex_color('#8a6946')
SCARF = C.hex_color('#8f432a')
SCARF_DARK = C.hex_color('#5e2b1b')
BRASS = C.hex_color('#b08a52')
LENS = C.hex_color('#1c3440')

# Rest-pose world offsets of each pivot (for assembling the AO bake)
PIVOTS = {
    'hips': (0, 0.94, 0), 'torso': (0, 1.06, 0), 'head': (0, 1.62, 0), 'pack': (0, 1.34, -0.19),
    'hip': (0.125, 0.90, 0), 'knee': (0.125, 0.47, 0), 'shoulder': (0.25, 1.50, 0), 'elbow': (0.25, 1.20, 0),
    'cloak': (0, 1.54, -0.15), 'scarf': (0.11, 1.55, -0.11),
}


def n3(x, y, z, f=1.0, seed=0.0):
    return C.noise.noise(C.Vector((x * f + seed * 13.1, y * f, z * f)))


def tube(name, y0, y1, prof, color, nu=20, nv=20, uv=(4, 4), cap=True):
    """Tube running from y0 down to y1 with elliptic sections.

    prof(t) -> (rx, rz, cx, cz) at t in [0, 1]. Rounded, closed ends when cap.
    color(theta, t, y) -> sRGB.
    """
    def fn(u, v):
        theta = u * TAU
        t = v
        rx, rz, cx, cz = prof(t)
        k = 1.0
        if cap:
            k = math.sin(math.pi * min(1.0, t / 0.06) * 0.5) * math.sin(math.pi * min(1.0, (1 - t) / 0.06) * 0.5)
            k = max(k, 0.0) ** 0.5
        y = y0 + (y1 - y0) * t
        x = cx + math.sin(theta) * rx * k
        z = cz + math.cos(theta) * rz * k
        return (x, y, z), color(theta, t, y)

    def outward(c):
        t = max(0.0, min(1.0, (c.y - y0) / (y1 - y0)))
        _, _, cx, cz = prof(t)
        return (c.x - cx, 0, c.z - cz)

    return C.grid_object(name, nu, nv, fn, True, uv, outward=outward)


def blob(name, center, radii, color, exps=(0.8, 0.8), deform=None, nu=24, nv=16, uv=(3, 3)):
    """Rounded box / superellipsoid. deform(x, y, z) -> (x, y, z)."""
    cx, cy, cz = center
    rx, ry, rz = radii
    e1, e2 = exps

    def sgnpow(a, p):
        return math.copysign(abs(a) ** p, a)

    def fn(u, v):
        phi = (v - 0.5) * math.pi
        th = u * TAU
        cp = sgnpow(math.cos(phi), e1)
        x = rx * cp * sgnpow(math.cos(th), e2)
        y = ry * sgnpow(math.sin(phi), e1)
        z = rz * cp * sgnpow(math.sin(th), e2)
        if deform:
            x, y, z = deform(x, y, z)
        p = (cx + x, cy + y, cz + z)
        return p, color(p)

    return C.grid_object(name, nu, nv, fn, True, uv, outward=lambda c: (c.x - cx, c.y - cy, c.z - cz))


def sheet(name, width, length, color, nu, nv, uv, fold, hem):
    """Hanging cloth: top edge at y=0, x in [-w/2, w/2], hanging to -length."""
    def fn(u, v):
        x = (u - 0.5) * width
        t = v
        y = -length * t
        y -= hem(u) * C.smoothstep(0.85, 1.0, t)
        z = fold(u, t)
        return (x, y, z), color(u, t)

    obj = C.grid_object(name, nu, nv, fn, False, uv, outward=lambda c: (0, 0, -1))
    return obj


def wrinkle(y, centre, width, amp=0.004, freq=170.0):
    """Horizontal fabric folds bunched around a joint."""
    env = math.exp(-((y - centre) / width) ** 2)
    return amp * env * math.sin(y * freq + 2 * n3(y, 0, 0, 30.0))


def stillsuit_color(theta, t, y, base=SUIT, seam=SUIT_RIB):
    s = 0.5 + 0.5 * math.sin(theta * 3 + 0.4)
    col = C.mix(base, seam, max(0.0, s - 0.85) * 4)
    return C.mix(col, C.hex_color('#4a4038'), 0.25 * (0.5 + 0.5 * n3(math.cos(theta), y, math.sin(theta), 4.0)))


def build_parts():
    parts = []

    # ---------------- legs (right side) ----------------
    def thigh_prof(t):
        y = 0.07 - 0.54 * t
        r = 0.098 - 0.036 * t + 0.01 * math.sin(math.pi * t) + wrinkle(y, -0.45, 0.05) + wrinkle(y, 0.02, 0.05, 0.003)
        return r, r * 0.95, 0.0, 0.014 * math.sin(math.pi * t)

    def thigh_col(theta, t, y):
        col = stillsuit_color(theta, t, y)
        strap = math.exp(-((t - 0.42) / 0.035) ** 2)
        return C.mix(col, LEATHER, strap)

    parts.append(tube('hip_thigh', 0.07, -0.47, thigh_prof, thigh_col, 22, 22, (3, 5)))
    # Thigh pouch
    parts.append(blob('hip_pouch', (0.085, -0.2, 0.0), (0.03, 0.06, 0.05), lambda p: LEATHER, (0.4, 0.4), nu=16, nv=10))

    def shin_prof(t):
        y = 0.05 - 0.41 * t
        calf = math.exp(-((t - 0.3) / 0.22) ** 2)
        r = 0.062 - 0.02 * t + 0.008 * calf + wrinkle(y, 0.0, 0.05)
        return r, r * 1.05 + 0.01 * calf, 0.0, -0.01 * calf + 0.004

    def shin_col(theta, t, y):
        col = stillsuit_color(theta, t, y)
        # knee pad
        if t < 0.18 and math.cos(theta) > 0.2:
            col = LEATHER_DARK
        return col

    parts.append(tube('knee_shin', 0.05, -0.36, shin_prof, shin_col, 20, 18, (3, 4)))

    def boot_deform(x, y, z):
        # Foot extends forward, heel back, toe tapers and lifts slightly
        z = z * 1.0 + 0.045
        if z > 0.06:
            y += (z - 0.06) * 0.25 * (1 if y > 0 else 0)
        return x * (1 - max(0.0, z - 0.1) * 1.2), y, z

    def boot_col(p):
        sole = 1 - C.smoothstep(-0.452, -0.44, p[1])
        return C.mix(LEATHER, LEATHER_DARK, sole * 0.9 + 0.2 * (0.5 + 0.5 * n3(*p, 20.0)))

    parts.append(blob('knee_boot', (0.0, -0.425, 0.0), (0.058, 0.05, 0.13), boot_col, (0.45, 0.6), boot_deform, 28, 16))

    def cuff_prof(t):
        r = 0.076 + 0.004 * math.sin(t * TAU * 3)
        return r, r * 1.08, 0.0, 0.005

    parts.append(tube('knee_cuff', -0.28, -0.4, cuff_prof, lambda th, t, y: C.mix(LEATHER, LEATHER_DARK, 0.3 * t), 20, 8, (3, 1)))

    # ---------------- arms (right side) ----------------
    def upper_prof(t):
        y = 0.06 - 0.37 * t
        delt = math.exp(-((t - 0.12) / 0.15) ** 2)
        bicep = math.exp(-((t - 0.5) / 0.2) ** 2)
        r = 0.05 + 0.014 * delt + 0.006 * bicep - 0.006 * t + wrinkle(y, -0.3, 0.04)
        return r, r * 0.95, 0.0, 0.006 * bicep

    parts.append(tube('shoulder_upper', 0.06, -0.31, upper_prof, stillsuit_color, 18, 16, (2, 3)))

    def pad_deform(x, y, z):
        return x, y - (x * x) * 2.5, z

    parts.append(blob('shoulder_pad', (0.012, 0.015, 0.0), (0.085, 0.04, 0.085),
                      lambda p: C.mix(LEATHER, LEATHER_DARK, 0.4 + 0.4 * n3(*p, 25.0)), (0.5, 0.7), pad_deform, 20, 12))

    def fore_prof(t):
        y = 0.04 - 0.29 * t
        r = 0.05 - 0.016 * t + 0.007 * math.exp(-((t - 0.25) / 0.2) ** 2) + wrinkle(y, 0.0, 0.04)
        return r, r * 0.88, 0.0, 0.0

    def fore_col(theta, t, y):
        col = stillsuit_color(theta, t, y)
        bracer = C.smoothstep(0.35, 0.45, t)
        return C.mix(col, LEATHER, bracer)

    parts.append(tube('elbow_fore', 0.04, -0.25, fore_prof, fore_col, 18, 16, (2, 3)))

    def hand_deform(x, y, z):
        # Curled fingers: bend the lower half forward
        if y < 0:
            z += (y * y) * 4.0
        return x, y, z

    parts.append(blob('elbow_glove', (0.0, -0.3, 0.01), (0.034, 0.065, 0.045),
                      lambda p: C.mix(LEATHER_DARK, LEATHER, 0.3), (0.6, 0.6), hand_deform, 18, 14))

    # ---------------- pelvis ----------------
    parts.append(blob('hips_pelvis', (0, 0.0, 0.0), (0.175, 0.12, 0.125), lambda p: SUIT, (0.75, 0.7), nu=26, nv=16))

    def belt_prof(t):
        return 0.19, 0.14, 0.0, 0.0

    parts.append(tube('hips_belt', 0.055, 0.005, belt_prof, lambda th, t, y: C.mix(LEATHER, LEATHER_DARK, 0.2 + 0.3 * t), 32, 4, (6, 1), cap=False))
    for side in (-1, 1):
        parts.append(blob(f'hips_pouch{side}', (side * 0.16, 0.0, 0.07), (0.04, 0.05, 0.035),
                          lambda p: C.mix(LEATHER, LEATHER_DARK, 0.35), (0.35, 0.4), nu=14, nv=10))
    parts.append(blob('hips_buckle', (0.0, 0.03, 0.142), (0.032, 0.024, 0.01), lambda p: BRASS, (0.3, 0.3), nu=12, nv=8))

    # ---------------- torso ----------------
    def chest_prof(t):
        y = -0.02 + 0.6 * t
        # V-shaped torso: narrow waist, broad chest and shoulders, then the neck
        rx = 0.15 + 0.08 * C.smoothstep(0.08, 0.36, y) - 0.15 * C.smoothstep(0.44, 0.56, y)
        rz = 0.108 + 0.035 * C.smoothstep(0.12, 0.3, y) - 0.03 * C.smoothstep(0.36, 0.46, y) - 0.05 * C.smoothstep(0.46, 0.56, y)
        rx += wrinkle(y, 0.06, 0.05, 0.004, 150)
        return rx, rz, 0.0, 0.016 * C.smoothstep(0.15, 0.32, y) * (1 - C.smoothstep(0.42, 0.5, y))

    def chest_col(theta, t, y):
        col = stillsuit_color(theta, t, y)
        # stillsuit ribbing on the belly
        if y < 0.22:
            col = C.mix(col, SUIT_RIB, (0.5 + 0.5 * math.sin(y * 140)) * 0.6)
        # crossed harness straps over the chest and back
        x = math.sin(theta)
        d1 = abs(x - (y - 0.28) * 1.6)
        d2 = abs(x + (y - 0.28) * 1.6)
        strap = max(math.exp(-(d1 / 0.09) ** 2), math.exp(-(d2 / 0.09) ** 2)) * C.smoothstep(0.08, 0.14, y) * (1 - C.smoothstep(0.46, 0.5, y))
        return C.mix(col, LEATHER, strap)

    parts.append(tube('torso_chest', -0.02, 0.58, chest_prof, chest_col, 32, 30, (5, 5)))

    def mantle_fold(theta, t):
        return 0.012 * math.sin(theta * 9 + t * 2) * t

    def mantle_fn(u, v):
        theta = u * TAU
        t = v
        y = 0.56 - 0.2 * t
        r = 0.1 + 0.2 * t ** 0.8
        r += mantle_fold(theta, t) + 0.008 * n3(math.cos(theta), t, math.sin(theta), 3.0)
        rz = r * 0.82
        col = C.mix(LINEN, LINEN_DARK, 0.25 + 0.5 * (0.5 + 0.5 * math.sin(theta * 9 + t * 2)) * t)
        return (math.sin(theta) * r, y, math.cos(theta) * rz - 0.015), col

    parts.append(C.grid_object('torso_mantle', 40, 10, mantle_fn, True, (6, 2), outward=lambda c: (c.x, 0.4, c.z)))

    # ---------------- pack ----------------
    parts.append(blob('pack_body', (0, 0, -0.01), (0.14, 0.18, 0.075),
                      lambda p: C.mix(C.hex_color('#6a5641'), C.hex_color('#4a3a2b'), 0.4 + 0.4 * n3(*p, 12.0)), (0.3, 0.35), nu=24, nv=16))
    parts.append(blob('pack_flap', (0, 0.12, -0.012), (0.145, 0.07, 0.082),
                      lambda p: C.mix(LEATHER, LEATHER_DARK, 0.3), (0.35, 0.4), nu=20, nv=10))

    def roll_fn(u, v):
        th = u * TAU
        x = (v - 0.5) * 0.36
        r = 0.055 * (1 - 0.15 * (abs(v - 0.5) * 2) ** 6)
        band = math.exp(-((abs(v - 0.5) - 0.3) / 0.03) ** 2)
        r += band * 0.004
        col = C.mix(C.hex_color('#7d6a52'), LEATHER_DARK, band)
        return (x, 0.21 + math.sin(th) * r, -0.02 + math.cos(th) * r), col

    parts.append(C.grid_object('pack_roll', 20, 12, roll_fn, True, (2, 3), outward=lambda c: (0, c.y - 0.21, c.z + 0.02)))
    for side in (-1, 1):
        def can_prof(t):
            return 0.042, 0.042, side * 0.15, -0.02
        parts.append(tube(f'pack_can{side}', 0.15, -0.15, can_prof,
                          lambda th, t, y: C.mix(BRASS, C.hex_color('#6e5534'), 0.15 + 0.6 * (abs(t - 0.5) > 0.42)), 16, 8, (1, 1)))

    # ---------------- head ----------------
    parts.append(blob('head_skull', (0, 0.0, 0.0), (0.112, 0.135, 0.122), lambda p: C.hex_color('#3a2c24'), (0.9, 0.9), nu=20, nv=14))

    def hood_fn(u, v):
        th = u * TAU
        phi = math.pi * 0.5 - v * math.pi
        d = (math.sin(th) * math.cos(phi), math.sin(phi), math.cos(th) * math.cos(phi))
        r = 0.158 + 0.008 * math.sin(th * 6 + phi * 4) * (1 - abs(d[1])) + 0.004 * n3(*d, 5.0)
        # Face opening: sink the surface behind the face, leaving a rolled lip
        fwd = math.acos(max(-1.0, min(1.0, d[2] * 0.96 + d[1] * 0.28)))
        r = r + (0.09 - r) * C.smoothstep(0.62, 0.42, fwd) + 0.01 * math.exp(-((fwd - 0.64) / 0.06) ** 2)
        x, y, z = d[0] * r, d[1] * r * 1.06 + 0.012, d[2] * r * 1.05 - 0.02
        # Drape down the back and sides onto the shoulders
        if y < -0.02:
            back = C.smoothstep(0.05, -0.12, z)
            y -= (y + 0.02) * 0.9 * (0.4 + 0.6 * back)
            x *= 1 + 0.25 * back
            z -= 0.03 * back
        col = C.mix(LINEN, LINEN_DARK, 0.3 + 0.4 * (0.5 + 0.5 * math.sin(th * 6 + phi * 4)))
        col = C.mix(col, LINEN_DARK, C.smoothstep(0.8, 0.6, fwd) * 0.5)
        return (x, y, z), col

    parts.append(C.grid_object('head_hood', 40, 24, hood_fn, True, (4, 3), outward=lambda c: (c.x, c.y - 0.01, c.z + 0.02)))

    def wrap_prof(t):
        r = 0.122 + 0.006 * math.sin(t * TAU * 2)
        return r * 0.98, r, 0.0, 0.01

    parts.append(tube('head_wrap', -0.02, -0.14, wrap_prof, lambda th, t, y: C.mix(SCARF, SCARF_DARK, 0.35 + 0.4 * (0.5 + 0.5 * math.sin(th * 5 + t * 6))), 28, 10, (4, 1), cap=False))
    for side in (-1, 1):
        parts.append(blob(f'head_lens{side}', (side * 0.045, 0.02, 0.112), (0.034, 0.026, 0.016), lambda p: LENS, (0.4, 0.5), nu=16, nv=10))
        parts.append(blob(f'head_rim{side}', (side * 0.045, 0.02, 0.104), (0.04, 0.032, 0.014), lambda p: BRASS, (0.4, 0.5), nu=16, nv=10))

    def strap_prof(t):
        return 0.13, 0.13, 0.0, -0.004

    parts.append(tube('head_strap', 0.032, 0.008, strap_prof, lambda th, t, y: LEATHER_DARK, 28, 2, (4, 1), cap=False))

    # ---------------- cloak & scarf (hanging sheets) ----------------
    def cloak_fold(u, t):
        return -0.018 * math.cos(u * TAU * 3.5) * (0.3 + t) - 0.01 * n3(u * 3, t * 3, 0, 1.0)

    def cloak_hem(u):
        return 0.04 * (0.5 + 0.5 * n3(u * 9, 0, 0, 1.0, 2.0))

    def cloak_col(u, t):
        col = C.mix(LINEN, LINEN_DARK, 0.15 + 0.5 * t ** 2 + 0.25 * (0.5 + 0.5 * math.cos(u * TAU * 3.5)))
        return C.mix(col, C.hex_color('#d8bf94'), max(0.0, n3(u * 4, t * 4, 1, 1.0)) * 0.3)

    parts.append(sheet('cloak_cloth', 0.56, 1.08, cloak_col, 12, 16, (4, 7), cloak_fold, cloak_hem))

    def scarf_col(u, t):
        return C.mix(SCARF, SCARF_DARK, 0.2 + 0.4 * abs(u - 0.5) * 2 + 0.3 * t)

    parts.append(sheet('scarf_cloth', 0.13, 1.25, scarf_col, 3, 16, (1, 8), lambda u, t: 0.006 * math.sin(u * math.pi), lambda u: 0.03 * abs(u - 0.5)))
    return parts


MATERIAL_OF = {
    'pouch': 'leather', 'boot': 'leather', 'cuff': 'leather', 'pad': 'leather', 'glove': 'leather', 'belt': 'leather',
    'pouch-1': 'leather', 'pouch1': 'leather', 'flap': 'leather', 'strap': 'leather', 'body': 'canvas', 'roll': 'canvas',
    'buckle': 'metal', 'can-1': 'metal', 'can1': 'metal', 'rim-1': 'metal', 'rim1': 'metal',
    'lens-1': 'lens', 'lens1': 'lens',
    'mantle': 'cloth', 'hood': 'cloth', 'wrap': 'cloth', 'cloth': 'cloth',
}
# Fused into one skinned body mesh (the rest stay separate, rigidly skinned to a bone)
BODY_KEYS = {'thigh', 'shin', 'upper', 'fore', 'pelvis', 'chest', 'skull'}
LIMB_PIVOTS = ('hip', 'knee', 'shoulder', 'elbow')
# Bone per pivot; the right side is +X (as in character.ts: buildLeg(1) / buildArm(1))
BONES = [
    ('hips', None, (0, 0.94, 0), (0, 1.06, 0)),
    ('torso', 'hips', (0, 1.06, 0), (0, 1.62, 0)),
    ('head', 'torso', (0, 1.62, 0), (0, 1.82, 0)),
    ('hip_R', 'hips', (0.125, 0.9, 0), (0.125, 0.47, 0)),
    ('knee_R', 'hip_R', (0.125, 0.47, 0), (0.125, 0.03, 0)),
    ('shoulder_R', 'torso', (0.25, 1.5, 0), (0.25, 1.2, 0)),
    ('elbow_R', 'shoulder_R', (0.25, 1.2, 0), (0.25, 0.9, 0)),
    ('hip_L', 'hips', (-0.125, 0.9, 0), (-0.125, 0.47, 0)),
    ('knee_L', 'hip_L', (-0.125, 0.47, 0), (-0.125, 0.03, 0)),
    ('shoulder_L', 'torso', (-0.25, 1.5, 0), (-0.25, 1.2, 0)),
    ('elbow_L', 'shoulder_L', (-0.25, 1.2, 0), (-0.25, 0.9, 0)),
]


def bone_for(pivot, side):
    if pivot in LIMB_PIVOTS:
        return f"{pivot}_{'R' if side > 0 else 'L'}"
    return {'pack': 'torso'}.get(pivot, pivot)


def place(obj, pivot, side):
    """Move a part from its pivot frame into the rest pose (mirrored for the left)."""
    bpy = C.bpy
    px, py, pz = PIVOTS[pivot]
    obj.location = (px * side, py, pz)
    obj.scale = (side, 1, 1)
    C.set_active(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if side < 0:
        bm = C.bmesh.new()
        bm.from_mesh(obj.data)
        C.bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        bm.to_mesh(obj.data)
        bm.free()


def build_armature():
    bpy = C.bpy
    arm_data = bpy.data.armatures.new('RiderSkeleton')
    arm = bpy.data.objects.new('RiderSkeleton', arm_data)
    bpy.context.scene.collection.objects.link(arm)
    C.set_active(arm)
    bpy.ops.object.mode_set(mode='EDIT')
    made = {}
    for name, parent, head, tail in BONES:
        b = arm_data.edit_bones.new(name)
        b.head = head
        b.tail = tail
        if parent:
            b.parent = made[parent]
        made[name] = b
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def fuse_body(sources):
    """Voxel-remesh the overlapping body parts into one seamless surface."""
    bpy = C.bpy
    for o in bpy.context.scene.objects:
        o.select_set(o in sources)
    bpy.context.view_layer.objects.active = sources[0]
    bpy.ops.object.join()
    src = sources[0]
    src.name = 'BodySource'
    body_mesh = src.data.copy()
    body = bpy.data.objects.new('body', body_mesh)
    bpy.context.scene.collection.objects.link(body)
    for a in list(body_mesh.color_attributes):
        body_mesh.color_attributes.remove(a)
    rm = body.modifiers.new('remesh', 'REMESH')
    rm.mode = 'VOXEL'
    rm.voxel_size = 0.0075
    rm.adaptivity = 0.0
    dec = body.modifiers.new('decimate', 'DECIMATE')
    dec.ratio = 0.075
    C.set_active(body)
    bpy.ops.object.modifier_apply(modifier='remesh')
    bpy.ops.object.modifier_apply(modifier='decimate')
    sm = body.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
    sm.iterations = 4
    sm.use_only_smooth = True
    bpy.ops.object.modifier_apply(modifier='smooth')
    body.data.color_attributes.new('Albedo', 'FLOAT_COLOR', 'CORNER')
    body.data.uv_layers.new(name='UVMap')
    dt = body.modifiers.new('transfer', 'DATA_TRANSFER')
    dt.object = src
    dt.use_loop_data = True
    dt.data_types_loops = {'COLOR_CORNER', 'UV'}
    dt.loop_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vcol_loop_select_src = 'ALL'
    dt.layers_vcol_loop_select_dst = 'NAME'
    dt.layers_uv_select_src = 'ALL'
    dt.layers_uv_select_dst = 'NAME'
    bpy.ops.object.modifier_apply(modifier='transfer')
    for p in body.data.polygons:
        p.use_smooth = True
    bpy.data.objects.remove(src)
    body.data.validate()
    return body


def skin_rigid(obj, arm, bone):
    vg = obj.vertex_groups.new(name=bone)
    vg.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    mod = obj.modifiers.new('armature', 'ARMATURE')
    mod.object = arm
    obj.parent = arm


def main():
    bpy = C.bpy
    C.reset_scene()
    _, cloth_n = build_all()
    mats = {
        'body': C.make_material('RiderBody', 0.7, 0.0, cloth_n, 0.55),
        'leather': C.make_material('RiderLeather', 0.58, 0.0, cloth_n, 0.25),
        'canvas': C.make_material('RiderCanvas', 0.9, 0.0, cloth_n, 0.8),
        'metal': C.make_material('RiderMetal', 0.35, 0.85),
        'lens': C.make_material('RiderLens', 0.08, 0.3),
        'cloth': C.make_material('RiderCloth', 0.95, 0.0, cloth_n, 0.9, double_sided=True),
    }
    parts = build_parts()

    body_src = []
    gear = []  # (object, bone)
    sheets = []
    for o in parts:
        pivot, key = o.name.split('_', 1)
        if pivot in ('cloak', 'scarf'):
            sheets.append(o)
            continue
        sides = (-1, 1) if pivot in LIMB_PIVOTS else (1,)  # copy the left side before the right is moved
        for side in sides:
            obj = o if side > 0 else o.copy()
            if side < 0:
                obj.data = o.data.copy()
                obj.name = o.name + '_L'
                bpy.context.scene.collection.objects.link(obj)
            place(obj, pivot, side)
            if key in BODY_KEYS:
                body_src.append(obj)
            else:
                gear.append((obj, bone_for(pivot, side)))

    body = fuse_body(body_src)
    # Cloak and scarf sit in the rest pose only while baking
    for sh in sheets:
        sh.location = PIVOTS[sh.name.split('_')[0]]
    everything = [body, *[g for g, _ in gear], *sheets]
    C.bake_ao_into_color(body, 0.75, 0.1, occluders=everything)
    for g, _ in gear:
        C.bake_ao_into_color(g, 0.65, 0.08, occluders=everything)
    for sh in sheets:
        C.bake_ao_into_color(sh, 0.5, 0.1, occluders=everything)
        sh.location = (0, 0, 0)

    arm = build_armature()
    C.assign(body, mats['body'])
    C.set_active(arm)
    body.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for g, bone in gear:
        C.assign(g, mats[MATERIAL_OF[g.name.split('_', 1)[1].removesuffix('_L')]])
        skin_rigid(g, arm, bone)
    for sh in sheets:
        C.assign(sh, mats['cloth'])

    groups = {vg.name for vg in body.vertex_groups}
    print('body groups:', sorted(groups))
    meshes = [body, *[g for g, _ in gear], *sheets]
    print('rider triangles:', C.tri_count(meshes), 'body:', C.tri_count([body]))
    C.export_glb(os.path.join(C.BUILD_DIR, 'rider.raw.glb'), [arm, *meshes])


if __name__ == '__main__':
    main()
