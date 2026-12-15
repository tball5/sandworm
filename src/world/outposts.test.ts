import { describe, expect, it } from 'vitest'
import { createDynamicTerrainState, sampleDuneHeight } from './duneMath'
import { OUTPOST_CELL, createGround, nearestOutpost, outpostForCell, outpostsNear, rockHeightAt } from './outposts'

describe('outpost placement', () => {
  it('puts the starting outpost at the origin', () => {
    const o = outpostForCell(0, 0)
    expect(o.x).toBe(0)
    expect(o.z).toBe(0)
    expect(nearestOutpost(3, -4).id).toBe(o.id)
  })

  it('is deterministic and stays inside its cell', () => {
    for (const [ix, iz] of [[1, 0], [-3, 2], [7, -9]]) {
      const a = outpostForCell(ix, iz)
      const b = outpostForCell(ix, iz)
      expect(a).toEqual(b)
      expect(Math.floor(a.x / OUTPOST_CELL)).toBe(ix)
      expect(Math.floor(a.z / OUTPOST_CELL)).toBe(iz)
    }
  })

  it('sits the flat top above the sand', () => {
    for (const [ix, iz] of [[0, 0], [2, 1], [-4, -4]]) {
      const o = outpostForCell(ix, iz)
      expect(o.top).toBeGreaterThan(sampleDuneHeight(o.x, o.z) + 3)
    }
  })

  it('finds every outpost within range', () => {
    const near = outpostsNear(0, 0, OUTPOST_CELL * 2)
    expect(near.length).toBeGreaterThan(3)
    for (const o of near) expect(Math.hypot(o.x, o.z)).toBeLessThanOrEqual(OUTPOST_CELL * 2)
  })
})

describe('ground query', () => {
  const ground = createGround(createDynamicTerrainState())
  const o = outpostForCell(0, 0)

  it('is flat rock on top of an outpost', () => {
    expect(ground.isRock(o.x + 2, o.z - 3)).toBe(true)
    expect(Math.abs(ground.height(o.x + 2, o.z - 3) - o.top)).toBeLessThan(0.25)
  })

  it('slopes from the rim down to the sand', () => {
    const rimX = o.x + o.radius
    const midX = o.x + o.radius + o.rampWidth * 0.5
    expect(ground.height(midX, o.z)).toBeLessThan(ground.height(rimX, o.z))
  })

  it('is plain sand away from outposts', () => {
    const x = o.x + o.radius + o.rampWidth + 40
    expect(ground.isRock(x, o.z)).toBe(false)
    expect(rockHeightAt(x, o.z, 0)).toBe(-Infinity)
    // Follows the drawn sand mesh, which is within a few centimetres of the exact dunes
    ground.setAnchor(x, o.z)
    expect(Math.abs(ground.height(x, o.z) - sampleDuneHeight(x, o.z))).toBeLessThan(0.15)
  })
})
