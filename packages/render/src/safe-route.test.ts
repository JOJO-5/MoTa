import { describe, expect, it } from 'vitest'
import { createInitialState } from '@modern-mota/core'
import {
  planSafeRoute,
  routeStepStillMatches,
  summarizeRouteDangers,
  type RouteContext,
} from './safe-route.js'

function context(map: number[][]): RouteContext {
  return {
    floor: { floorId: 'TEST', map, events: {}, cannotMove: {}, changeFloor: {} },
    state: createInitialState('TEST', 0, 1),
    maps: {
      1: { cls: 'terrains', id: 'sWallB' },
      2: { cls: 'animates', id: 'lavaNet', script: 'lava' },
      3: { cls: 'enemys', id: 'slime' },
      4: { cls: 'items', id: 'redPotion' },
      5: {
        cls: 'animates',
        id: 'yellowDoor',
        trigger: 'openDoor',
        name: '黄门',
        doorInfo: { keys: { yellowKey: 1 } },
      },
      6: { cls: 'animates', id: 'IceNet', script: 'ice' },
    },
    enemies: { slime: { name: '史莱姆' } },
  }
}
const start = { x: 0, y: 1 }

describe('safe point-to-point routes', () => {
  it('takes a longer clean route to a potion and never cuts through an intermediate stair', () => {
    const ctx = context([
      [0, 0, 0, 0],
      [0, 2, 0, 4],
      [0, 0, 0, 0],
    ])
    ctx.floor.changeFloor['1,0'] = { floorId: 'OTHER', time: 0 }
    const path = planSafeRoute(start, { x: 3, y: 1 }, ctx)!
    expect(path.length).toBe(5)
    expect(path[0].direction).toBe('down')
    expect(summarizeRouteDangers(path)).toEqual([])
  })

  it('warns about unavoidable damage, a monster and door cost, without traversing a closed door', () => {
    const ctx = context([
      [1, 1, 1, 1, 1],
      [0, 2, 3, 5, 4],
      [1, 1, 1, 1, 1],
    ])
    expect(planSafeRoute(start, { x: 4, y: 1 }, ctx)).toBeNull()
    expect(summarizeRouteDangers(planSafeRoute(start, { x: 3, y: 1 }, ctx)!)).toEqual([
      '熔岩：损失 50 HP',
      '可能触发战斗：史莱姆',
      '开启黄门：消耗黄钥匙×1',
    ])
  })

  it('still avoids extra risks on the way to a target that itself needs confirmation', () => {
    const ctx = context([
      [0, 0, 0, 0],
      [0, 2, 0, 5],
      [0, 0, 0, 0],
    ])
    expect(summarizeRouteDangers(planSafeRoute(start, { x: 3, y: 1 }, ctx)!)).toEqual([
      '开启黄门：消耗黄钥匙×1',
    ])
  })

  it('does not ask again for a selected monster, but warns about other risks en route', () => {
    const adjacent = context([
      [1, 1, 1],
      [0, 3, 1],
    ])
    adjacent.state.flags.poison = true
    const attack = planSafeRoute(start, { x: 1, y: 1 }, adjacent)!
    expect(summarizeRouteDangers(attack, true)).toEqual([])
    expect(summarizeRouteDangers(attack, false)).toContain('可能触发战斗：史莱姆')

    const clear = context([
      [1, 1, 1],
      [0, 0, 3],
    ])
    expect(summarizeRouteDangers(planSafeRoute(start, { x: 2, y: 1 }, clear)!, true)).toEqual([])

    const risky = context([
      [1, 1, 1],
      [0, 2, 3],
    ])
    expect(summarizeRouteDangers(planSafeRoute(start, { x: 2, y: 1 }, risky)!, true)).toEqual([
      '熔岩：损失 50 HP',
    ])
  })

  it('accounts for amulet protection; stops on a newly risky next cell', () => {
    const ctx = context([
      [1, 1, 1],
      [0, 6, 4],
      [1, 1, 1],
    ])
    ctx.state.hero.items.push('amulet')
    const plan = planSafeRoute(start, { x: 2, y: 1 }, ctx)!
    expect(summarizeRouteDangers(plan)).toEqual([])
    expect(routeStepStillMatches(plan[0], ctx)).toBe(true)
    ctx.state.hero.items = []
    expect(routeStepStillMatches(plan[0], ctx)).toBe(false)
  })

  it('avoids live hostile auras and does not reveal disabled events', () => {
    const ctx = context([
      [0, 0, 0, 0],
      [0, 0, 0, 4],
      [1, 3, 1, 1],
    ])
    ctx.floor.events['1,0'] = { enable: false, data: [{ type: 'tip', text: '隐藏事件' }] } as never
    ctx.enemies.slime = { name: '史莱姆', special: [15], zone: 100, range: 1 }
    const plan = planSafeRoute(start, { x: 3, y: 1 }, ctx)!
    expect(plan).toHaveLength(5)
    expect(summarizeRouteDangers(plan)).toEqual([])
  })
})
