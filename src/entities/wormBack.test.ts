import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { type BackRing, fallbackProfile, measureRing, ringTopAt } from './wormBack'

const ring = (matrix = new THREE.Matrix4(), roll = 0): BackRing => ({ matrix, radius: 10, length: 4, roll })

/** A round ring of radius 1 with one 1.2-radius ridge along the top (+Y) */
function ridgedRing() {
  const geo = new THREE.CylinderGeometry(1, 1, 1.2, 72, 12, true).rotateX(Math.PI / 2).toNonIndexed()
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(Math.atan2(pos.getX(i), pos.getY(i))) < 0.05) pos.setXY(i, pos.getX(i) * 1.2, pos.getY(i) * 1.2)
  }
  return measureRing(geo)
}

describe('worm back surface', () => {
  it('finds the top of a level ring', () => {
    expect(ringTopAt(ring(), fallbackProfile, 0, 0)).toBeCloseTo(11.8, 2)
  })

  it('measures ridges from the mesh, and follows the ring when it rolls', () => {
    const profile = ridgedRing()
    expect(ringTopAt(ring(), profile, 0, 0)).toBeCloseTo(12, 1)
    expect(ringTopAt(ring(), profile, 3, 0)).toBeCloseTo(Math.sqrt(100 - 9), 1)
    // Turned armour takes the ridge off the top
    expect(ringTopAt(ring(new THREE.Matrix4(), 0.4), profile, 0, 0)).toBeCloseTo(10, 1)
  })

  it('follows a ring tilted over a dune', () => {
    const tilt = new THREE.Matrix4().makeRotationX(0.3).setPosition(5, 20, 7)
    // Straight above the centre of a tilted cylinder: radius / cos(tilt)
    expect(ringTopAt(ring(tilt), fallbackProfile, 5, 7.0)).toBe(-Infinity) // beyond this short ring's end
    const long = { ...ring(tilt), length: 20 }
    expect(ringTopAt(long, fallbackProfile, 5, 7)).toBeCloseTo(20 + 11.8 / Math.cos(0.3), 1)
  })

  it('reports nothing off the end or off the side', () => {
    expect(ringTopAt(ring(), fallbackProfile, 0, 5)).toBe(-Infinity)
    expect(ringTopAt(ring(), fallbackProfile, 30, 0)).toBe(-Infinity)
  })
})
