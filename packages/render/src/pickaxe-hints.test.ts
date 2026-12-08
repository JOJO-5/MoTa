import { createInitialState } from '@modern-mota/core'
import { describe, expect, it } from 'vitest'
import { pickaxeHints } from './pickaxe-hints.js'

const maps = {
  10010: { cls: 'tileset', id: 'X10010' },
  20007: { cls: 'tileset', id: 'X20007', canBreak: true },
  4: { cls: 'animates', id: 'star' },
}

function context() {
  return {
    state: createInitialState('MT18', 1, 1),
    map: [
      [0, 10010, 0, 0],
      [4, 0, 20007, 20007],
      [0, 20007, 0, 0],
    ],
    maps,
  }
}

describe('nearby pickaxe hints', () => {
  it('shows only nearby valid targets for a player holding a pickaxe', () => {
    const c = context()
    expect(pickaxeHints(c)).toEqual([])
    c.state.values['item:pickaxe'] = 1
    c.state.direction = 'right'
    expect(pickaxeHints(c)).toEqual([
      { x: 2, y: 1, facing: true },
      { x: 1, y: 2, facing: false },
    ])
    c.state.values['item:pickaxe'] = 0
    expect(pickaxeHints(c)).toEqual([])
  })

  it('respects special-mode rules and skips hidden, faded or cleared tiles', () => {
    const c = context()
    c.state.hero.items.push('pickaxe')
    c.state.direction = 'left'
    c.state.flags.pzf = 1
    c.state.collectedTiles.MT18 = ['2,1']
    c.map[2]![1] = 0
    expect(pickaxeHints(c, { '1,0': 0 })).toEqual([{ x: 0, y: 1, facing: true }])
  })
})
