import { describe, expect, it } from 'vitest'
import { adjacentTargets, describeThreat, floorPalette, getFocusTiles } from './floor-visual.js'

const board = () => Array.from({ length: 15 }, () => Array<number>(15).fill(0))

describe('two-floor visual samples', () => {
  it('marks the MT25 entrance only when the MT18 scripted portal is present', () => {
    const map = board()
    map[14][1] = 420
    map[13][13] = 11105
    expect(getFocusTiles('MT18', map)).toEqual([])
    map[13][13] = 420
    expect(getFocusTiles('MT18', map)).toEqual([{ x: 13, y: 13, kind: 'portal' }])
    expect(getFocusTiles('MT17', map)).toEqual([])
  })

  it('highlights only visible rewards, switches, and bosses in the mirror tower room', () => {
    const map = board()
    map[4][7] = 398
    map[13][1] = 423
    expect(getFocusTiles('JX1', map).map((tile) => tile.kind)).toEqual(['switch', 'boss'])
    map[4][7] = 0
    map[4][3] = 496
    map[0][7] = 367
    expect(getFocusTiles('JX1', map).map((tile) => tile.kind)).toEqual([
      'switch',
      'reward',
      'portal',
    ])
    expect(floorPalette('MT18')).not.toEqual(floorPalette('JX1'))
    expect(floorPalette('JX2')).toBeUndefined()
  })

  it('distinguishes a damage estimate from an unwinnable or harmless fight', () => {
    expect(describeThreat({ outcome: 'victory', damage: 21 }).text).toContain('21 HP')
    expect(describeThreat({ outcome: 'victory', damage: 0 }).tone).toBe('safe')
    expect(describeThreat({ outcome: 'victory', damage: 0 }, true).tone).toBe('danger')
    expect(describeThreat({ outcome: 'defeat', damage: 300 }).tone).toBe('danger')
    expect(describeThreat({ outcome: 'defeat', damage: 300, cannotDamage: true }).tone).toBe(
      'blocked'
    )
    expect(adjacentTargets({ x: 1, y: 2 }, 'down').find((point) => point.facing)).toEqual({
      x: 1,
      y: 3,
      facing: true,
    })
  })
})
