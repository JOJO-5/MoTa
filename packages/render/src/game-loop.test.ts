// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, dispatch, gameStore } from '@modern-mota/core'
import { GameLoop } from './game-loop.js'

describe('GameLoop battle presentation', () => {
  let loop: GameLoop | null = null

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    dispatch({ type: 'LOAD_STATE', state: createInitialState('MT1', 7, 7) })
    dispatch({
      type: 'SET_ENEMYS',
      enemys: {
        skeleton: {
          id: 'skeleton',
          name: '骷髅',
          hp: 50,
          atk: 70,
          def: 0,
          money: 6,
          exp: 1,
          special: [],
          priority: 0,
        },
      },
    })
    dispatch({ type: 'SET_BATTLE', battle: { enemyId: 'skeleton', enemyHp: 0, turns: 2 } })
  })

  afterEach(() => {
    vi.useRealTimers()
    loop?.stop()
    loop = null
    delete (globalThis as Record<string, unknown>).__towerData
    vi.unstubAllGlobals()
  })

  it('mounts a visible versus result instead of ending invisibly in one frame', () => {
    const host = document.createElement('div')
    loop = new GameLoop({} as never, host)

    const battle = host.querySelector('.mota-battle')
    expect(battle).not.toBeNull()
    expect(battle?.getAttribute('data-phase')).toBe('ready')
    expect(battle?.querySelector('.mota-battle__result')?.textContent).toBe('')
    expect(battle?.querySelector('.mota-battle__enemy-portrait')).not.toBeNull()
    expect(battle?.querySelector('.mota-battle__hero-portrait')).not.toBeNull()
  })

  it('presents a scripted fight even if the engine settles it before the next frame', () => {
    vi.useFakeTimers()
    const renderFrame = vi.fn()
    vi.stubGlobal('requestAnimationFrame', renderFrame)
    const host = document.createElement('div')
    dispatch({ type: 'SET_BATTLE', battle: null })
    loop = new GameLoop({} as never, host)
    dispatch({ type: 'SET_BATTLE', battle: { enemyId: 'E398', enemyHp: 0, turns: 4 } })
    dispatch({ type: 'SET_BATTLE', battle: null })

    renderFrame.mock.calls[0][0]()
    const battle = host.querySelector<HTMLElement>('.mota-battle')!
    expect(battle.dataset.mode).toBe('boss')
    expect(loop.panelBlocksBoard).toBe(true)
    expect(gameStore.getState().state.battle).toBeNull()

    renderFrame.mock.calls[1][0]()
    expect(battle.style.display).toBe('flex')
    vi.advanceTimersByTime(650)
    expect(battle.dataset.phase).toBe('result')
    vi.advanceTimersByTime(800)
    expect(loop.panelBlocksBoard).toBe(false)
  })

  it('connects inventory buttons to the active game scene', () => {
    const host = document.createElement('div')
    const useItem = vi.fn()
    ;(globalThis as Record<string, unknown>).__towerData = {
      floors: { MT1: { name: '主塔 1 层' } },
      items: {
        pickaxe: { cls: 'tools', name: '破墙镐', text: '可以破坏勇士面前的墙' },
      },
    }
    dispatch({ type: 'ADD_ITEM', itemId: 'pickaxe' })

    loop = new GameLoop({ useItem } as never, host)
    const tile = host.querySelector<HTMLButtonElement>('[data-item-select="pickaxe"]')!
    expect(tile).not.toBeNull()
    tile.click()
    expect(useItem).not.toHaveBeenCalled()
    host.querySelector<HTMLButtonElement>('[data-bag-use]')!.click()

    expect(useItem).toHaveBeenCalledWith('pickaxe')
  })
})
