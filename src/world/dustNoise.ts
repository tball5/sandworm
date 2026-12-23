import * as THREE from 'three'

const SIZE = 256
/** Noise cells across one repeat of the texture */
const CELLS = 16

let texture: THREE.DataTexture | null = null

/**
 * Repeating cloud noise for airborne sand and dust, worked out once here so the shaders
 * read it instead of computing it: puffs overlap many deep, so every step counts.
 * r: billowy density, gb: its slope (0.5 = flat), a: a single smooth octave.
 * Shared by every user, so nobody disposes it.
 */
export function dustNoiseTexture(): THREE.DataTexture {
  if (texture) return texture
  const octave = (period: number) => {
    const grid = Float32Array.from({ length: period * period }, () => Math.random())
    return (u: number, v: number) => {
      const x = u * period
      const y = v * period
      const x0 = Math.floor(x) % period
      const y0 = Math.floor(y) % period
      const x1 = (x0 + 1) % period
      const y1 = (y0 + 1) % period
      let fx = x - Math.floor(x)
      let fy = y - Math.floor(y)
      fx = fx * fx * (3 - 2 * fx)
      fy = fy * fy * (3 - 2 * fy)
      const top = grid[y0 * period + x0] * (1 - fx) + grid[y0 * period + x1] * fx
      const bottom = grid[y1 * period + x0] * (1 - fx) + grid[y1 * period + x1] * fx
      return top * (1 - fy) + bottom * fy
    }
  }
  const broad = octave(CELLS)
  const mid = octave(Math.round(CELLS * 2.1))
  const fine = octave(Math.round(CELLS * 4.7))
  const data = new Uint8Array(SIZE * SIZE * 4)
  const reach = 0.35 / CELLS
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = (x + 0.5) / SIZE
      const v = (y + 0.5) / SIZE
      const b = broad(u, v)
      const i = (y * SIZE + x) * 4
      data[i] = 255 * (b * 0.55 + mid(u, v) * 0.29 + fine(u, v) * 0.16)
      data[i + 1] = 255 * (0.5 + 0.5 * (broad(u + reach, v) - b))
      data[i + 2] = 255 * (0.5 + 0.5 * (broad(u, v + reach) - b))
      data[i + 3] = 255 * b
    }
  }
  texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

/** Texture coordinates per noise cell */
export const DUST_NOISE_SCALE = (1 / CELLS).toFixed(5)
