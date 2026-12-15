import { describe, expect, it } from 'vitest'
import {
  MAX_CRATERS,
  computeRelativeBearingRad,
  createDynamicTerrainState,
  sampleBaseDuneHeight,
  sampleCrestFactor,
  sampleDuneHeight,
  sampleDuneNormal,
  sampleRenderedDuneHeight,
  TERRAIN_GRID,
  terrainAnchor,
  wrapAngle,
} from './duneMath'

const DEG = Math.PI / 180

describe('wrapAngle', () => {
  it('keeps angles already in range', () => {
    expect(wrapAngle(0)).toBeCloseTo(0)
    expect(wrapAngle(1.2)).toBeCloseTo(1.2)
    expect(wrapAngle(-3)).toBeCloseTo(-3)
  })

  it('wraps large positive and negative angles into -PI..PI', () => {
    expect(wrapAngle(Math.PI * 2 + 0.5)).toBeCloseTo(0.5)
    expect(wrapAngle(-Math.PI * 2 - 0.5)).toBeCloseTo(-0.5)
    expect(wrapAngle(Math.PI * 7)).toBeCloseTo(-Math.PI)
    for (let a = -20; a <= 20; a += 0.37) {
      const w = wrapAngle(a)
      expect(w).toBeGreaterThanOrEqual(-Math.PI)
      expect(w).toBeLessThan(Math.PI)
      expect(Math.cos(w)).toBeCloseTo(Math.cos(a))
      expect(Math.sin(w)).toBeCloseTo(Math.sin(a))
    }
  })
})

describe('computeRelativeBearingRad', () => {
  // With yaw = 0 the camera looks along -Z, so +X is to the right.
  it('is zero straight ahead', () => {
    expect(computeRelativeBearingRad(0, -10, 0)).toBeCloseTo(0)
  })

  it('is positive to the right and negative to the left', () => {
    expect(computeRelativeBearingRad(10, 0, 0)).toBeCloseTo(90 * DEG)
    expect(computeRelativeBearingRad(-10, 0, 0)).toBeCloseTo(-90 * DEG)
  })

  it('is +-PI directly behind', () => {
    expect(Math.abs(computeRelativeBearingRad(0, 10, 0))).toBeCloseTo(Math.PI)
  })

  it('rotates with the camera yaw', () => {
    // Camera forward is (-sin(yaw), -cos(yaw)); a target along it is dead ahead
    for (const yaw of [0.3, 1.7, -2.4]) {
      expect(computeRelativeBearingRad(-Math.sin(yaw) * 50, -Math.cos(yaw) * 50, yaw)).toBeCloseTo(0)
    }
  })
})

describe('dune height field', () => {
  it('is deterministic and finite', () => {
    for (const [x, z] of [[0, 0], [123.4, -567.8], [-2000, 1500]]) {
      const h = sampleBaseDuneHeight(x, z)
      expect(Number.isFinite(h)).toBe(true)
      expect(sampleBaseDuneHeight(x, z)).toBe(h)
    }
  })

  it('has no dynamic displacement in a fresh terrain state', () => {
    const state = createDynamicTerrainState()
    for (const [x, z] of [[0, 0], [40, -90], [-300, 220]]) {
      expect(sampleDuneHeight(x, z, state)).toBeCloseTo(sampleBaseDuneHeight(x, z), 5)
    }
  })

  it('digs a crater where one is placed', () => {
    const state = createDynamicTerrainState()
    const before = sampleDuneHeight(50, 50, state)
    const c = state.craters[0]
    Object.assign(c, { x: 50, z: 50, dirX: 1, dirZ: 0, length: 20, radius: 15, depth: 8 })
    expect(state.craters.length).toBe(MAX_CRATERS)
    expect(sampleDuneHeight(50, 50, state)).toBeLessThan(before - 1)
  })

  it('returns unit-length, upward-facing normals', () => {
    for (const [x, z] of [[0, 0], [77, 13], [-410, 95]]) {
      const n = sampleDuneNormal(x, z)
      expect(n.length()).toBeCloseTo(1, 5)
      expect(n.y).toBeGreaterThan(0)
    }
  })

  it('keeps the crest factor in 0..1', () => {
    for (let i = 0; i < 50; i++) {
      const f = sampleCrestFactor(i * 37.1 - 900, i * -21.7 + 400)
      expect(f).toBeGreaterThanOrEqual(0)
      expect(f).toBeLessThanOrEqual(1)
    }
  })
})

describe('sampleRenderedDuneHeight', () => {
  const ax = terrainAnchor(37.3)
  const az = terrainAnchor(-12.9)
  const step = 2 / TERRAIN_GRID.segments

  it('matches the exact dunes at a mesh vertex', () => {
    // The vertex 3 cells from the middle of the grid on each axis
    const g = (TERRAIN_GRID.segments / 2 + 3) * step - 1
    const offset = g * (TERRAIN_GRID.near + TERRAIN_GRID.far * Math.pow(Math.abs(g), TERRAIN_GRID.power))
    expect(sampleRenderedDuneHeight(ax + offset, az + offset, ax, az)).toBeCloseTo(
      sampleDuneHeight(ax + offset, az + offset),
      4
    )
  })

  it('stays within a few centimetres of the exact dunes near the player', () => {
    for (let i = 0; i < 40; i++) {
      const x = ax + (i * 0.73) % 9 - 4.5
      const z = az + (i * 1.31) % 9 - 4.5
      expect(Math.abs(sampleRenderedDuneHeight(x, z, ax, az) - sampleDuneHeight(x, z))).toBeLessThan(0.15)
    }
  })
})
