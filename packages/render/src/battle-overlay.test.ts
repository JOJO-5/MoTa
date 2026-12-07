// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, dispatch, gameStore } from '@modern-mota/core'
import { BattleOverlay, BATTLE_TIMING } from './battle-overlay.js'
import { setQuickBattle } from './battle-preference.js'

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

describe('battle feedback', () => {
  it('shows real before/after HP in the three phases without changing the result', () => {
    vi.useFakeTimers()
    const host = document.createElement('div')
    const overlay = new BattleOverlay(host)
    const state = createInitialState('MT1', 6, 6)
    state.hero.hp = 1600
    dispatch({ type: 'LOAD_STATE', state })
    dispatch({
      type: 'SET_BATTLE',
      battle: {
        enemyId: 'skeleton',
        enemyHp: 0,
        enemyHpMax: 50,
        turns: 4,
        heroHpBefore: 2000,
        heroHpAfter: 1600,
        outcome: 'victory',
      },
    })
    overlay.update(gameStore.getState().state.battle, state.hero)
    expect(host.querySelector('.mota-battle__fighter--hero small')?.textContent).toBe('生命 2,000')
    expect(host.querySelector('.mota-battle__result')?.textContent).toBe('')
    vi.advanceTimersByTime(BATTLE_TIMING.normal.hit)
    expect(host.querySelector('.mota-battle')?.getAttribute('data-phase')).toBe('hit')
    expect(host.querySelector('.mota-battle__fighter--hero small')?.textContent).toBe('生命 1,600')
    expect(host.querySelector('.mota-battle__impact b')?.textContent).toBe('−400 HP')
    vi.advanceTimersByTime(BATTLE_TIMING.normal.result - BATTLE_TIMING.normal.hit)
    expect(host.querySelector('.mota-battle__result')?.textContent).toBe('战斗胜利')
    vi.advanceTimersByTime(BATTLE_TIMING.normal.finish - BATTLE_TIMING.normal.result)
    expect(overlay.isPresenting).toBe(false)
    expect(gameStore.getState().state.battle).toBeNull()
    expect(gameStore.getState().state.hero.hp).toBe(1600)
    overlay.destroy()
  })

  it('quick mode presents the result immediately and does not clear a newer battle', () => {
    vi.useFakeTimers()
    setQuickBattle(true)
    const host = document.createElement('div')
    const overlay = new BattleOverlay(host)
    const state = createInitialState('MT1', 6, 6)
    const snapshot = { enemyId: 'E398', enemyHp: 0, turns: 1 }
    dispatch({ type: 'LOAD_STATE', state })
    dispatch({ type: 'SET_BATTLE', battle: snapshot })
    overlay.update(gameStore.getState().state.battle, state.hero)
    expect(host.querySelector('.mota-battle')?.getAttribute('data-mode')).toBe('quick')
    expect(host.querySelector('.mota-battle')?.getAttribute('data-phase')).toBe('result')
    expect(host.querySelector('.mota-battle__quick-damage')?.textContent).toBe('无伤')
    dispatch({ type: 'SET_BATTLE', battle: { ...snapshot, enemyId: 'redSlime' } })
    vi.advanceTimersByTime(BATTLE_TIMING.quick.finish)
    expect(gameStore.getState().state.battle?.enemyId).toBe('redSlime')
    overlay.destroy()
  })
})
