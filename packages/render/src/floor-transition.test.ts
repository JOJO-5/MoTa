import { describe, expect, it } from 'vitest'
import { getActiveFloorLinks, getStairPoints, resolveStairLanding } from './floor-transition.js'

describe('resolveStairLanding', () => {
  it('uses the target down stair requested by the source transition', () => {
    expect(
      resolveStairLanding({ upFloor: [13, 13], downFloor: [7, 1] }, 'downFloor', [
        [0, 0, 0],
        [0, 87, 0],
      ])
    ).toEqual([7, 1])
  })

  it('uses the target up stair requested by the source transition', () => {
    expect(
      resolveStairLanding({ upFloor: [2, 2], downFloor: [9, 9] }, 'upFloor', [[0, 0, 0]])
    ).toEqual([2, 2])
  })

  it('falls back to the first complementary stair when metadata is absent', () => {
    expect(
      resolveStairLanding({}, 'downFloor', [
        [0, 0, 0],
        [0, 88, 0],
        [0, 87, 0],
      ])
    ).toEqual([1, 1])
  })
})

describe('getStairPoints', () => {
  it('extracts visible entry points from legacy changeFloor keys', () => {
    expect(getStairPoints({ '7,2': { floorId: 'MT1' }, '13,13': { floorId: 'MT2' } })).toEqual([
      [7, 2],
      [13, 13],
    ])
  })
})

it('uses the declared fly point when the destination floor supplies one', () => {
  expect(resolveStairLanding({ flyPoint: [3, 4] }, 'flyPoint', [[88]])).toEqual([3, 4])
  expect(resolveStairLanding({}, 'flyPoint', [[88]])).toBeUndefined()
})

it('does not expose a disabled floor link until it is shown, and honors subsequent hiding', () => {
  const links = { '7,5': { floorId: 'Dark2' }, '1,1': { floorId: 'MT1' } }
  const events = { '7,5': { enable: false } }
  expect(getActiveFloorLinks(links, events, {})).toEqual({ '1,1': links['1,1'] })
  expect(getActiveFloorLinks(links, events, { '7,5': { hidden: false } })).toEqual(links)
  expect(getActiveFloorLinks(links, events, { '1,1': { hidden: true } })).toEqual({})
})
