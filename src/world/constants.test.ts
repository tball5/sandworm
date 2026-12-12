import { describe, expect, it } from 'vitest'
import { RIDE_TUNING, WORM_TUNING } from './constants'

// Guards against tuning edits that would break the game loop's assumptions.
describe('gameplay tuning', () => {
  it('orders ride speeds rein < cruise < spur', () => {
    expect(RIDE_TUNING.reinSpeed).toBeLessThan(RIDE_TUNING.cruiseSpeed)
    expect(RIDE_TUNING.cruiseSpeed).toBeLessThan(RIDE_TUNING.spurSpeed)
    expect(RIDE_TUNING.reinDrain).toBeLessThan(1)
    expect(RIDE_TUNING.spurDrain).toBeGreaterThan(1)
  })

  it('lets a sprinting player catch a stunned worm', () => {
    const playerSprint = 12.6 // character.ts sprint speed
    expect(WORM_TUNING.stunSpeedStart).toBeLessThan(playerSprint)
    expect(WORM_TUNING.stunDuration).toBeGreaterThan(5)
  })

  it('accelerates when closing on the pump', () => {
    expect(WORM_TUNING.approachSpeedClose).toBeGreaterThan(WORM_TUNING.approachSpeed)
    expect(WORM_TUNING.approachSpeed).toBeGreaterThan(WORM_TUNING.patrolSpeed)
  })
})
