"""Tileable detail normal maps (numpy), shared by the worm and the rider.

Small (512 / 256 px) and seamless, so they repeat across big surfaces without
costing much download.
"""
import os

import numpy as np
from PIL import Image

from common import BUILD_DIR


def _fbm(size, beta, rng):
    """Periodic fractal noise via FFT filtering (wraps seamlessly)."""
    white = rng.standard_normal((size, size))
    f = np.fft.fftfreq(size)
    fx, fy = np.meshgrid(f, f)
    k = np.sqrt(fx * fx + fy * fy)
    k[0, 0] = 1.0
    spec = np.fft.fft2(white) / (k ** beta)
    spec[0, 0] = 0
    out = np.real(np.fft.ifft2(spec))
    return (out - out.mean()) / (out.std() + 1e-9)


def _voronoi(size, count, rng, stretch=(1.0, 1.0)):
    """Periodic F1/F2 cell distances."""
    pts = rng.random((count, 2))
    ys, xs = np.mgrid[0:size, 0:size] / size
    f1 = np.full((size, size), 9.0)
    f2 = np.full((size, size), 9.0)
    for px, py in pts:
        dx = np.abs(xs - px)
        dy = np.abs(ys - py)
        dx = np.minimum(dx, 1 - dx) * stretch[0]
        dy = np.minimum(dy, 1 - dy) * stretch[1]
        d = np.sqrt(dx * dx + dy * dy)
        f2 = np.where(d < f1, f1, np.minimum(f2, d))
        f1 = np.minimum(f1, d)
    return f1, f2


def _to_normal(height, strength):
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    # OpenGL / glTF convention: +Y up in texture space (image rows go down)
    n = np.stack([-dx * strength, dy * strength, np.ones_like(height)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return ((n * 0.5 + 0.5) * 255).astype(np.uint8)


def chitin_normal(path, size=512, seed=3):
    """Crusty armour: cracked plates, pitting and growth striations."""
    rng = np.random.default_rng(seed)
    f1, f2 = _voronoi(size, 46, rng, stretch=(1.0, 1.6))
    cracks = np.clip((f2 - f1) * 30.0, 0, 1)  # 0 at crack lines
    plates = np.sqrt(cracks)
    big = _fbm(size, 1.6, rng)
    fine = _fbm(size, 0.9, rng)
    ys = np.mgrid[0:size, 0:size][0] / size
    striation = np.sin(ys * np.pi * 2 * 24 + big * 1.4) * 0.5 + 0.5
    pits = np.clip(_fbm(size, 0.5, rng) - 1.7, 0, None)
    height = plates * 1.0 + big * 0.35 + fine * 0.12 + striation * 0.18 - pits * 0.8
    Image.fromarray(_to_normal(height, 3.2)).save(path)


def cloth_normal(path, size=256, seed=7):
    """Coarse woven linen with soft creases."""
    rng = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:size, 0:size] / size
    threads = 48
    warp = np.sin(xs * np.pi * 2 * threads) * 0.5 + 0.5
    weft = np.sin(ys * np.pi * 2 * threads) * 0.5 + 0.5
    checker = (np.floor(xs * threads) + np.floor(ys * threads)) % 2
    weave = np.where(checker > 0, warp, weft)
    creases = _fbm(size, 1.8, rng)
    slub = _fbm(size, 0.7, rng)
    height = weave * 0.55 + creases * 0.5 + slub * 0.08
    Image.fromarray(_to_normal(height, 2.4)).save(path)


def sand_ripple_normal(path, size=512, seed=11):
    """Wind ripples for the dunes: gentle windward slope, steep lee face,
    crests that bend, split and fade, plus loose grains. Ripples run across X."""
    rng = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:size, 0:size] / size
    warp = _fbm(size, 2.4, rng) * 0.55 + _fbm(size, 1.6, rng) * 0.12
    ripples = 16
    phase = xs * ripples + warp + ys * 0.0
    f = phase - np.floor(phase)
    crest = 0.78
    h = np.where(f < crest, f / crest, (1 - f) / (1 - crest))
    h = h * h * (3 - 2 * h)
    strength = np.clip(0.65 + _fbm(size, 1.8, rng) * 0.35, 0.15, 1.0)
    grains = _fbm(size, 0.6, rng) * 0.012
    height = h * strength * 0.5 + grains
    img = Image.fromarray(_to_normal(height, 7.0))
    img.save(path, quality=82)


def rock_detail(path, size=512, seed=23):
    """Weathered sandstone for the outposts: fractured blocks, cracks and pitting.
    Normal in red/green, height in blue (the shader darkens the low parts)."""
    rng = np.random.default_rng(seed)

    def bend(field, wx, wy):
        # Shift lookups by a periodic warp, so block edges are ragged and still tile
        ys, xs = np.mgrid[0:size, 0:size]
        return field[(ys + wy).astype(int) % size, (xs + wx).astype(int) % size]

    wx, wy = _fbm(size, 1.7, rng) * 9, _fbm(size, 1.7, rng) * 9
    f1, f2 = _voronoi(size, 16, rng, stretch=(1.0, 1.5))
    cracks = bend(np.clip((f2 - f1) * 26.0, 0, 1), wx, wy)
    g1, g2 = _voronoi(size, 90, rng, stretch=(1.0, 1.4))
    chips = bend(np.clip((g2 - g1) * 34.0, 0, 1), wy, wx)
    # Fine cracks only in patches; solid stone in between
    patch = np.clip(_fbm(size, 1.8, rng) * 0.9, 0, 1)
    broad = _fbm(size, 1.6, rng)
    rough = _fbm(size, 1.0, rng)
    pits = np.clip(_fbm(size, 0.7, rng) - 1.5, 0, None)
    height = np.sqrt(cracks) * 0.9 - (1 - chips) * patch * 0.6 + broad * 0.42 + rough * 0.16 - pits * 0.5
    img = _to_normal(height, 3.0)
    lo, hi = np.percentile(height, [1, 99])
    img[..., 1] = 255 - img[..., 1]  # +V up in the shader's world-space projection
    img[..., 2] = (np.clip((height - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8)
    Image.fromarray(img).save(path, quality=86)


def worm_hide(path, size=512, seed=41):
    """Old, dry hide for the worm: creases running round the body, small cracked
    scales between them, scars and pores. Normal in red/green, height in blue."""
    rng = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:size, 0:size]

    def bend(field, wx, wy):
        return field[(ys + wy).astype(int) % size, (xs + wx).astype(int) % size]

    wx, wy = _fbm(size, 1.6, rng) * 8, _fbm(size, 1.8, rng) * 12
    # Long creases across the body (cells stretched round the girth, which is X)
    a1, a2 = _voronoi(size, 34, rng, stretch=(0.45, 1.7))
    creases = bend(np.clip((a2 - a1) * 16.0, 0, 1), wx, wy)
    b1, b2 = _voronoi(size, 260, rng, stretch=(0.8, 1.2))
    scales = bend(np.clip((b2 - b1) * 42.0, 0, 1), wy * 0.6, wx * 0.6)
    broad = _fbm(size, 1.7, rng)
    rough = _fbm(size, 0.9, rng)
    pores = np.clip(_fbm(size, 0.5, rng) - 1.8, 0, None)
    height = np.sqrt(creases) * 0.85 + np.sqrt(scales) * 0.3 + broad * 0.3 + rough * 0.09 - pores * 0.35
    img = _to_normal(height, 3.0)
    lo, hi = np.percentile(height, [1, 99])
    img[..., 2] = (np.clip((height - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8)
    Image.fromarray(img).save(path, quality=80)


def build_all():
    os.makedirs(BUILD_DIR, exist_ok=True)
    chitin = os.path.join(BUILD_DIR, 'chitin_n.png')
    cloth = os.path.join(BUILD_DIR, 'cloth_n.png')
    chitin_normal(chitin)
    cloth_normal(cloth)
    return chitin, cloth


if __name__ == '__main__':
    print(build_all())
