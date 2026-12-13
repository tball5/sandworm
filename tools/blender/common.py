"""Shared helpers for the Blender build scripts (run with Blender's Python, `bpy`).

Geometry is authored directly in three.js axes (Y up, +Z forward) and exported
with `export_yup=False`, so what is built here is exactly what the game loads.
"""
import math
import os

import bpy  # noqa: I001  (bpy must load before bmesh/mathutils)
import bmesh
from mathutils import Vector, noise

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models'))
BUILD_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), 'build'))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 64
    world = bpy.data.worlds.new('World')
    scene.world = world


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def ring_noise(angle, z, freq, period, seed=0.0):
    """Noise that wraps cleanly around a ring: `period` repeats per turn."""
    a = angle * period
    return noise.noise(Vector((math.cos(a) * freq, math.sin(a) * freq, z * freq + seed * 17.3)))


def fbm3(p, octaves=4, lacunarity=2.0, gain=0.5):
    total = 0.0
    amp = 1.0
    freq = 1.0
    for _ in range(octaves):
        total += noise.noise(Vector((p[0] * freq, p[1] * freq, p[2] * freq))) * amp
        amp *= gain
        freq *= lacunarity
    return total


def grid_object(name, nu, nv, fn, closed_u=True, uv_repeat=(1.0, 1.0), outward=None):
    """Build a (u, v) parametric surface.

    fn(u, v) -> ((x, y, z), (r, g, b) sRGB). u wraps around when closed_u.
    outward(center) -> direction the faces should face (used to fix winding).
    """
    bm = bmesh.new()
    cols_u = nu if closed_u else nu + 1
    verts = []
    colors = []
    for j in range(nv + 1):
        v = j / nv
        for i in range(cols_u):
            u = i / nu
            p, c = fn(u, v)
            verts.append(bm.verts.new(p))
            colors.append(c)
    bm.verts.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    col_layer = bm.loops.layers.float_color.new('Albedo')
    faces = []
    for j in range(nv):
        for i in range(nu):
            i1 = (i + 1) % cols_u if closed_u else i + 1
            a = j * cols_u + i
            b = j * cols_u + i1
            c = (j + 1) * cols_u + i1
            d = (j + 1) * cols_u + i
            f = bm.faces.new((verts[a], verts[b], verts[c], verts[d]))
            uvs = [(i / nu, j / nv), ((i + 1) / nu, j / nv), ((i + 1) / nu, (j + 1) / nv), (i / nu, (j + 1) / nv)]
            for loop, uv, idx in zip(f.loops, uvs, (a, b, c, d)):
                loop[uv_layer].uv = (uv[0] * uv_repeat[0], uv[1] * uv_repeat[1])
                col = colors[idx]
                loop[col_layer] = (srgb_to_linear(col[0]), srgb_to_linear(col[1]), srgb_to_linear(col[2]), 1.0)
            faces.append(f)
    if outward is not None:
        bm.normal_update()
        score = 0.0
        for f in faces:
            score += f.normal.dot(Vector(outward(f.calc_center_median())))
        if score < 0:
            bmesh.ops.reverse_faces(bm, faces=faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def set_active(obj):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def smooth_by_angle(obj, degrees=50):
    set_active(obj)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(degrees))


def bake_ao_into_color(obj, strength=0.75, distance=1.0, occluders=()):
    """Bake ambient occlusion and multiply it into the Albedo colours -> 'Col'."""
    mesh = obj.data
    ao = mesh.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER')
    mesh.color_attributes.active_color = ao
    scene = bpy.context.scene
    scene.render.bake.target = 'VERTEX_COLORS'
    bpy.data.worlds['World'].light_settings.distance = distance
    for o in bpy.context.scene.objects:
        o.hide_render = not (o is obj or o in occluders)
    set_active(obj)
    if not mesh.materials:
        mesh.materials.append(bpy.data.materials.new(obj.name + '_bake'))
    bpy.ops.object.bake(type='AO')
    for o in bpy.context.scene.objects:
        o.hide_render = False
    albedo = mesh.color_attributes['Albedo']
    out = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for k in range(len(out.data)):
        occ = ao.data[k].color[0]
        f = 1.0 - strength * (1.0 - occ)
        a = albedo.data[k].color
        out.data[k].color = (a[0] * f, a[1] * f, a[2] * f, 1.0)
    mesh.color_attributes.remove(mesh.color_attributes['AO'])
    mesh.color_attributes.remove(mesh.color_attributes['Albedo'])
    mesh.color_attributes.active_color = mesh.color_attributes['Col']


def finish_colors(obj):
    """Use the Albedo colours as-is (no AO bake)."""
    mesh = obj.data
    mesh.color_attributes['Albedo'].name = 'Col'
    mesh.color_attributes.active_color = mesh.color_attributes['Col']


def make_material(name, roughness, metallic=0.0, normal_image=None, normal_strength=1.0, double_sided=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True if bpy.app.version < (5, 0, 0) else mat.use_nodes
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    if normal_image:
        img = bpy.data.images.load(normal_image, check_existing=True)
        img.colorspace_settings.name = 'Non-Color'
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = img
        nmap = nodes.new('ShaderNodeNormalMap')
        nmap.inputs['Strength'].default_value = normal_strength
        links.new(tex.outputs['Color'], nmap.inputs['Color'])
        links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    mat.use_backface_culling = not double_sided
    return mat


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def export_glb(path, objects):
    for o in bpy.context.scene.objects:
        o.select_set(o in objects)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_yup=False,
        export_apply=True,
        export_vertex_color='NAME',
        export_vertex_color_name='Col',
        export_all_vertex_colors=False,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_image_format='AUTO',
        export_extras=False,
        export_animations=False,
        export_skins=True,
        export_leaf_bone=False,
        export_def_bones=False,
    )


def tri_count(objs):
    total = 0
    for o in objs:
        for p in o.data.polygons:
            total += len(p.vertices) - 2
    return total
