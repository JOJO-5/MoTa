import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, dispatch, gameStore } from '../state/store.js'
import { getRuntimeLayer, getRuntimeMap, getHiddenTiles, type TileLayer } from './floor-state.js'

describe('runtime floor state', () => {
  beforeEach(() => {
    dispatch({ type: 'RESET' })
  })

  it('applies tile overrides without mutating source map data', () => {
    const sourceMap = [
      [10001, 0],
      [0, 10002],
    ]

    dispatch({ type: 'SET_TILE_OVERRIDE', floorId: 'MT0', x: 0, y: 0, override: { map: 0 } })
    dispatch({ type: 'SET_TILE_OVERRIDE', floorId: 'MT0', x: 1, y: 1, override: { map: 10003 } })

    expect(getRuntimeMap('MT0', sourceMap, gameStore.getState().state)).toEqual([
      [0, 0],
      [0, 10003],
    ])
    expect(sourceMap).toEqual([
      [10001, 0],
      [0, 10002],
    ])
  })

  it('clears collected map tiles without affecting other floors or decorative layers', () => {
    const sourceMap = [[218, 218, 0]]
    const state = createInitialState('MT12', 0, 0)
    state.collectedTiles = { MT12: ['0,0', '2,0'] }
    state.tileOverrides = { MT12: { '2,0': { map: 'redPriest', hidden: false } } }
    const maps = { '218': { id: 'redPriest', cls: 'enemys' } }

    expect(getRuntimeMap('MT12', sourceMap, state, maps)).toEqual([[0, 218, 0]])
    expect(getRuntimeMap('MT10', sourceMap, state, maps)).toEqual(sourceMap)
    expect(getRuntimeLayer('MT12', 'bgmap', [[12, 13, 14]], state)).toEqual([[12, 13, 14]])
    expect(sourceMap).toEqual([[218, 218, 0]])
  })

  it('exposes a scripted reward placed on a defeated monster tile', () => {
    const map = [[446, 446]]
    const maps = { '353': { id: 'I353', cls: 'items' } }
    for (const x of [0, 1]) dispatch({ type: 'COLLECT_TILE', floorId: 'JX4', x, y: 0 })
    dispatch({
      type: 'SET_TILE_OVERRIDE',
      floorId: 'JX4',
      x: 0,
      y: 0,
      override: { map: 'I353', hidden: false },
    })
    const state = gameStore.getState().state
    expect(state.collectedTiles.JX4).toEqual(['1,0'])
    expect(getRuntimeMap('JX4', map, state, maps)).toEqual([[353, 0]])
  })

  it('supports hidden tiles and background/foreground layers', () => {
    const state = createInitialState('MT0', 0, 0)
    state.tileOverrides = {
      MT0: {
        '1,1': { hidden: true },
        '0,1': { bgmap: 12 },
        '1,0': { fgmap: 13 },
      },
    }

    const layer: TileLayer = 'bgmap'
    expect(
      getRuntimeLayer(
        'MT0',
        layer,
        [
          [0, 0],
          [0, 0],
        ],
        state
      )
    ).toEqual([
      [0, 0],
      [12, 0],
    ])
    expect(getHiddenTiles('MT0', state)).toEqual(new Set(['1,1']))
    expect(
      getRuntimeLayer(
        'MT0',
        'fgmap',
        [
          [0, 0],
          [0, 0],
        ],
        state
      )
    ).toEqual([
      [0, 13],
      [0, 0],
    ])
  })
})
