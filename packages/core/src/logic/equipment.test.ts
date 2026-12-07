import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, dispatch, gameStore, grantItem, State } from '../index.js'

const items = {
  I361: { cls: 'equips', equip: { type: 3, value: { def: 90 } } },
  I362: { cls: 'equips', equip: { type: 2, value: { atk: 100 } } },
  I357: { cls: 'equips', equip: { type: 4, value: { atk: 20 } } },
  I358: { cls: 'equips', equip: { type: 4, value: { def: 20 } } },
  sword1: { cls: 'equips', equip: { type: 0, value: { atk: 8 } } },
  shield1: { cls: 'equips', equip: { type: 1, value: { def: 19 } } },
}

describe('legacy equipment slots', () => {
  beforeEach(() => gameStore.setState({ state: createInitialState('MT0', 6, 6) }))

  it.each([
    ['I361', 'I362'],
    ['I362', 'I361'],
  ] as const)(
    'keeps %s and %s equipped alongside the three other legacy slots',
    (first, second) => {
      for (const id of ['sword1', 'shield1', first, second, 'I357'] as const) grantItem(id, items)
      expect(State.hero.equipment).toEqual({
        weapon: 'sword1',
        shield: 'shield1',
        aura: 'I362',
        armor: 'I361',
        artifact: 'I357',
      })
      expect(State.hero).toMatchObject({ atk: 138, def: 119 })
      grantItem('I358', items)
      grantItem('I358', items)
      expect(State.hero.equipment).toMatchObject({ aura: 'I362', armor: 'I361', artifact: 'I358' })
      expect(State.hero).toMatchObject({ atk: 118, def: 139 })
    }
  )

  it('does not inflate stats when swapping an artifact from a legacy accessory save', () => {
    dispatch({ type: 'SET_HERO', hero: { atk: 30, equipment: { accessory: 'I357' } } })
    grantItem('I358', items)
    expect(State.hero.equipment).toEqual({ artifact: 'I358' })
    expect(State.hero).toMatchObject({ atk: 10, def: 30 })
  })
})
