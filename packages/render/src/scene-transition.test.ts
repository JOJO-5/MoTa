// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInitialState, dispatch, eventMachine, getRuntimeMap, State } from '@modern-mota/core'
import { GameScene } from './scene-transition.js'

vi.mock('phaser', () => ({
  default: { Scene: class {} },
}))

describe('GameScene floor events', () => {
  beforeEach(() => {
    eventMachine.stop()
    dispatch({ type: 'LOAD_STATE', state: createInitialState('MT1', 7, 6) })
  })

  it('does not retrigger a departed NPC event after its tile is hidden', () => {
    dispatch({
      type: 'SET_TILE_OVERRIDE',
      floorId: 'MT1',
      x: 7,
      y: 7,
      override: { hidden: true },
    })
    const scene = new GameScene() as unknown as {
      currentFloor: { floorId: string; events: Record<string, unknown[]> }
      triggerEventsAtPosition: (x: number, y: number) => boolean
    }
    scene.currentFloor = {
      floorId: 'MT1',
      events: { '7,7': ['已经离开的 NPC 不应再次说话'] },
    }

    expect(scene.triggerEventsAtPosition(7, 7)).toBe(false)
    expect(State.ui.modal).toBeNull()
    expect(eventMachine.getState()).toBe('idle')
  })

  it('activates the SM1 red crystal only after the guard event shows it', () => {
    dispatch({ type: 'LOAD_STATE', state: createInitialState('SM1', 4, 3) })
    const scene = new GameScene() as unknown as {
      currentFloor: Record<string, unknown>
      triggerEventsAtPosition: (x: number, y: number) => boolean
      runAutoEvents: () => void
    }
    scene.currentFloor = JSON.parse(
      readFileSync(resolve(__dirname, '../../../content/mota-2014/floors/SM1.json'), 'utf8')
    ) as Record<string, unknown>

    dispatch({ type: 'SET_FLAG', name: '星光杖魔法', value: 0 })
    expect(scene.triggerEventsAtPosition(4, 2)).toBe(false)
    dispatch({ type: 'SET_FLAG', name: '神秘1机关1', value: 4 })
    scene.runAutoEvents()
    expect(State.tileOverrides.SM1['4,2']?.eventEnabled).toBe(true)
    expect(scene.triggerEventsAtPosition(4, 2)).toBe(true)
    expect(State.flags['星光杖魔法']).toBe(1)
    expect(scene.triggerEventsAtPosition(4, 2)).toBe(false)
  })

  it('runs the SM1 reward auto-event after the last crystal without a reload', () => {
    dispatch({ type: 'LOAD_STATE', state: createInitialState('SM1', 8, 3) })
    const scene = new GameScene() as unknown as {
      currentFloor: Record<string, unknown>
      triggerEventsAtPosition: (x: number, y: number) => boolean
      runAutoEvents: () => void
    }
    scene.currentFloor = JSON.parse(
      readFileSync(resolve(__dirname, '../../../content/mota-2014/floors/SM1.json'), 'utf8')
    ) as Record<string, unknown>
    dispatch({ type: 'SET_FLAG', name: '星光杖魔法', value: 2 })
    dispatch({ type: 'SET_FLAG', name: '神秘1机关2', value: 4 })
    scene.runAutoEvents()
    expect(scene.triggerEventsAtPosition(8, 2)).toBe(true)
    expect(State.flags['星光杖魔法']).toBe(3)
    expect(State.flags['__autoEvent:SM1:0,1:0']).toBe(true)
    expect(eventMachine.getState()).toBe('waiting')
    eventMachine.resume()
    expect(State.tileOverrides.SM1['7,7']).toMatchObject({ map: 'I352', hidden: false })
  })

  it('restores a shown legacy event from a save but not a mere map override', () => {
    const scene = new GameScene() as unknown as {
      currentFloor: Record<string, unknown>
      triggerEventsAtPosition: (x: number, y: number) => boolean
    }
    scene.currentFloor = {
      floorId: 'MT1',
      events: { '7,7': { enable: false, data: [{ type: 'setFlag', name: 'shownEvent', value: true }] } },
    }
    dispatch({ type: 'SET_TILE_OVERRIDE', floorId: 'MT1', x: 7, y: 7, override: { map: 0, hidden: false } })
    expect(scene.triggerEventsAtPosition(7, 7)).toBe(false)
    dispatch({ type: 'CLEAR_TILE_OVERRIDE', floorId: 'MT1', x: 7, y: 7 })
    dispatch({ type: 'SET_TILE_OVERRIDE', floorId: 'MT1', x: 7, y: 7, override: { hidden: false, opacity: 1 } })
    expect(scene.triggerEventsAtPosition(7, 7)).toBe(true)
    expect(State.flags.shownEvent).toBe(true)
  })

  it.each([2, 8, 12])('opens the MT17 gate at %i,10 instead of the hero cell', (gateX) => {
    dispatch({ type: 'LOAD_STATE', state: createInitialState('MT17', gateX, 9) })
    const flag = `door_MT17_${gateX}_10`
    dispatch({ type: 'SET_FLAG', name: flag, value: 5 })
    const scene = new GameScene() as unknown as {
      currentFloor: Record<string, unknown>
      runAutoEvents: () => void
    }
    scene.currentFloor = JSON.parse(
      readFileSync(resolve(__dirname, '../../../content/mota-2014/floors/MT17.json'), 'utf8')
    ) as Record<string, unknown>

    scene.runAutoEvents()

    expect(State.position).toEqual({ x: gateX, y: 9 })
    expect(State.tileOverrides.MT17).toEqual({
      [`${gateX},10`]: { map: 0, hidden: false },
    })
    expect(State.flags[`__autoEvent:MT17:${gateX},10:0`]).toBe(true)
    expect(State.flags[flag]).not.toBe(5)
  })

  it('keeps explicit locations and regular tile event locations unchanged', () => {
    const scene = new GameScene() as unknown as {
      currentFloor: Record<string, unknown>
      runAutoEvents: () => void
      triggerEventsAtPosition: (x: number, y: number) => boolean
    }
    scene.currentFloor = {
      floorId: 'MT1',
      autoEvent: {
        '1,1': {
          0: { condition: 'true', data: [{ type: 'openDoor', loc: [2, 2] }] },
        },
        malformed: { 0: { condition: 'true', data: [{ type: 'openDoor' }] } },
      },
      events: { '4,5': [{ type: 'hide' }] },
    }

    scene.runAutoEvents()
    expect(scene.triggerEventsAtPosition(4, 5)).toBe(true)
    expect(State.tileOverrides.MT1).toEqual({
      '2,2': { map: 0, hidden: false },
      '4,5': { hidden: true },
    })
  })

  it.each([[3, 4, '镜像1奖励1', 496], [11, 4, '镜像1奖励2', 497]])(
    'keeps the reward at %s,%s out of the runtime map until all four guards are defeated',
    (x, y, flag, tile) => {
      dispatch({ type: 'LOAD_STATE', state: createInitialState('JX1', 7, 13) })
      const scene = new GameScene() as unknown as {
        currentFloor: { floorId: string; map: number[][]; events: Record<string, unknown> }
        runAutoEvents: () => void
      }
      scene.currentFloor = JSON.parse(
        readFileSync(resolve(__dirname, '../../../content/mota-2014/floors/JX1.json'), 'utf8')
      ) as typeof scene.currentFloor
      const value = () => getRuntimeMap('JX1', scene.currentFloor.map, State, null, scene.currentFloor.events)[y][x]
      dispatch({ type: 'SET_FLAG', name: flag, value: 3 })
      scene.runAutoEvents()
      expect(value()).toBe(0)
      dispatch({ type: 'SET_FLAG', name: flag, value: 4 })
      scene.runAutoEvents()
      expect(value()).toBe(tile)
    }
  )

  it('uses a Chinese door name in the successful opening message', () => {
    dispatch({ type: 'SET_POSITION', position: { x: 0, y: 0 } })
    dispatch({ type: 'SET_HERO', hero: { keys: { yellowKey: 1 } } })
    const scene = new GameScene() as unknown as {
      currentFloor: Record<string, unknown>
      tryOpenDoor: (direction: string, maps: Record<string, unknown>) => void
      rerenderTiles: () => void
    }
    scene.currentFloor = {
      floorId: 'JX1',
      map: [[0, 20]],
      bgmap: [],
      fgmap: [],
      afterOpenDoor: {},
      changeFloor: {},
      defaultGround: '',
    }
    scene.rerenderTiles = vi.fn()
    scene.tryOpenDoor('right', {
      '20': {
        cls: 'animates',
        id: 'yellowDoor',
        name: '黄门',
        trigger: 'openDoor',
        doorInfo: { keys: { yellowKey: 1 } },
      },
    })

    expect(State.ui.floorMsg).toBe('黄门已开启')
  })
  it.each([
    ['steelDoor', 'steelKey', 'bag', 0, true, 0],
    ['steelDoor', 'steelKey', 'counter', 2, true, 2],
    ['steelDoor', 'steelKey', 'none', 1, true, 0],
    ['steelDoor', 'steelKey', 'none', 0, false, 0],
    ['blueDoor', 'blueKey', 'bag', 0, false, 0],
  ] as const)(
    'opens %s only with the appropriate keys (%s, %s, %s)',
    (doorId, keyId, ownership, keyCount, opens, remainingKeys) => {
      dispatch({ type: 'LOAD_STATE', state: createInitialState('SM6', 0, 0) })
      if (ownership === 'bag') {
        dispatch({ type: 'SET_HERO', hero: { items: ['MagicKey'] } })
      } else if (ownership === 'counter') {
        dispatch({ type: 'SET_VALUE', name: 'item:MagicKey', value: 1 })
      }
      dispatch({ type: 'SET_HERO', hero: { keys: { [keyId]: keyCount } } })
      const beforeItems = [...State.hero.items]
      const beforeMagicCount = State.values['item:MagicKey']
      const scene = new GameScene() as unknown as {
        currentFloor: Record<string, unknown>
        tryOpenDoor: (direction: string, maps: Record<string, unknown>) => void
        rerenderTiles: () => void
      }
      scene.currentFloor = {
        floorId: 'SM6',
        map: [[0, 32]],
        afterOpenDoor: {},
        changeFloor: {},
      }
      scene.rerenderTiles = vi.fn()
      scene.tryOpenDoor('right', {
        '32': {
          cls: 'animates',
          id: doorId,
          trigger: 'openDoor',
          doorInfo: { keys: { [keyId]: 1 } },
        },
      })
      expect(State.tileOverrides.SM6?.['1,0']?.map === 0).toBe(opens)
      expect(State.hero.keys[keyId]).toBe(remainingKeys)
      expect(State.hero.items).toEqual(beforeItems)
      expect(State.values['item:MagicKey']).toBe(beforeMagicCount)
      expect(scene.rerenderTiles).toHaveBeenCalledTimes(opens ? 1 : 0)
    }
  )
})
