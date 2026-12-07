// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState } from '@modern-mota/core'
import { loadGame, saveGame } from './save.js'

describe('save persistence boundaries', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('does not persist transient modal or battle state', () => {
    const state = createInitialState('MT0', 6, 6)
    state.ui.modal = '未完成的对话'
    state.ui.floorMsg = '临时提示'
    state.battle = {
      enemyId: 'slime',
      enemyHp: 1,
      turns: 1,
      outcome: 'victory',
    }

    expect(saveGame(0, state)).toBe(true)
    expect(loadGame(0)?.data.ui).toMatchObject({ modal: null, floorMsg: null })
    expect(loadGame(0)?.data.battle).toBeNull()
  })

  it('migrates an old save with an open modal into a recoverable state', () => {
    const state = createInitialState('MT1', 7, 13)
    state.ui.modal = '旧版存档中的对话'
    localStorage.setItem(
      'modern-mota-save-0',
      JSON.stringify({ id: 0, timestamp: 1, floorId: 'MT1', heroLevel: 1, data: state })
    )

    expect(loadGame(0)?.data.ui.modal).toBeNull()
    expect(loadGame(0)?.data.battle).toBeNull()
  })

  it.each([
    ['I362', 'aura'],
    ['I361', 'armor'],
    ['I352', 'artifact'],
    ['I357', 'artifact'],
    ['I358', 'artifact'],
  ] as const)(
    'migrates legacy accessory %s to %s without double-applying its stats',
    (id, slot) => {
      const state = createInitialState('MT28', 10, 10)
      state.hero.equipment = { weapon: 'sword5', accessory: id }
      state.hero.atk = 450
      state.hero.def = 500
      state.values['item:I361'] = 1
      localStorage.setItem('modern-mota-save-0', JSON.stringify({ version: 2, data: state }))

      const loaded = loadGame(0)?.data
      expect(loaded?.hero.equipment).toEqual({ weapon: 'sword5', [slot]: id })
      expect(loaded?.hero).toMatchObject({ atk: 450, def: 500 })
      expect(loaded?.values['item:I361']).toBe(1)
      expect(saveGame(0, loaded!)).toBe(true)
      expect(loadGame(0)?.data.hero).toEqual(loaded?.hero)
    }
  )

  it('restores earned gates from the bad auto-event coordinate without editing the raw save', () => {
    const state = createInitialState('MT18', 14, 1)
    state.flags = {
      '__autoEvent:MT3:7,12:0': true,
      '__autoEvent:MT17:12,10:0': true,
      '__autoEvent:MT18:13,13:1': true,
    }
    state.tileOverrides = {
      MT3: { '13,13': { map: 0, hidden: false }, '3,13': { map: 0, hidden: false } },
      MT17: { '13,9': { map: 0, hidden: false } },
      MT18: { '14,1': { map: 'A420', hidden: false }, '1,14': { map: 'A420', hidden: false } },
    }
    const raw = JSON.stringify({ version: 3, data: state })
    localStorage.setItem('modern-mota-save-0', raw)
    const migrated = loadGame(0)?.data
    expect(migrated?.tileOverrides).toEqual({
      MT3: { '7,12': { map: 0, hidden: false }, '3,13': { map: 0, hidden: false } },
      MT17: { '12,10': { map: 0, hidden: false }, '13,9': { map: 0, hidden: false } },
      MT18: { '13,13': { map: 'A420', hidden: false }, '1,14': { map: 'A420', hidden: false } },
    })
    expect(migrated?.hero).toEqual(state.hero)
    expect(migrated?.flags).toEqual(state.flags)
    expect(localStorage.getItem('modern-mota-save-0')).toBe(raw)
    expect(saveGame(0, migrated!)).toBe(true)
    expect(loadGame(0)?.data.tileOverrides).toEqual(migrated?.tileOverrides)
  })

  it('does not unlock unfinished gates or override an already-written target', () => {
    const state = createInitialState('MT3', 1, 1)
    state.flags['__autoEvent:MT18:13,13:1'] = true
    state.tileOverrides = { MT18: { '13,13': { map: 0, hidden: true } } }
    localStorage.setItem('modern-mota-save-0', JSON.stringify({ version: 3, data: state }))
    expect(loadGame(0)?.data.tileOverrides).toEqual(state.tileOverrides)
  })

  it('backfills mana fields when loading a pre-skill save', () => {
    const state = createInitialState('MT1', 7, 13)
    const { mana: _mana, manaMax: _manaMax, ...legacyHero } = state.hero
    localStorage.setItem(
      'modern-mota-save-0',
      JSON.stringify({
        id: 0,
        timestamp: 1,
        floorId: 'MT1',
        heroLevel: 1,
        data: { ...state, hero: legacyHero },
      })
    )

    expect(loadGame(0)?.data.hero.mana).toBe(10)
    expect(loadGame(0)?.data.hero.manaMax).toBe(10)
  })
})
