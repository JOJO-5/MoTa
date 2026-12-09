import { describe, expect, it } from 'vitest'
import { createInitialState, dispatch, interactWithTile, moveHero, State } from '@modern-mota/core'
import {
  findMissingRouteKey,
  planSafeRoute,
  routeStepStillMatches,
  summarizeRouteDangers,
  summarizeRouteHp,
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
    items: { redPotion: { itemEffect: 'core.status.hero.hp += 25' } },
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

describe('route damage preview', () => {
  it('uses the updated HP before each consecutive pincer hit', () => {
    const ctx = context([
      [1, 3, 3, 1],
      [0, 0, 0, 0],
      [1, 3, 3, 1],
    ])
    ctx.enemies.slime = { special: [16] }
    ctx.state = { ...ctx.state, hero: { ...ctx.state.hero, hp: 200 } }
    ctx.state.enemys = { slime: ctx.enemies.slime as never }
    dispatch({ type: 'LOAD_STATE', state: ctx.state })
    const steps = planSafeRoute(start, { x: 3, y: 1 }, ctx)!
    expect(summarizeRouteHp(steps)).toContain('150 HP')
    for (const step of steps) {
      expect(routeStepStillMatches(step, { ...ctx, state: State })).toBe(true)
      expect(moveHero(step.direction, ctx.floor, ctx.maps)).toBe(true)
    }
    expect(State.hero.hp).toBe(50)
  })

  it('counts poison after entering its tile, in the same order as walking and lava', () => {
    const ctx = context([
      [1, 1, 1, 1],
      [0, 7, 2, 0],
      [1, 1, 1, 1],
    ])
    ctx.maps[7] = { cls: 'animates', id: 'poisonNet', script: 'poison' }
    ctx.state = { ...ctx.state, hero: { ...ctx.state.hero, hp: 200 } }
    dispatch({ type: 'LOAD_STATE', state: ctx.state })
    const steps = planSafeRoute(start, { x: 3, y: 1 }, ctx)!
    expect(summarizeRouteHp(steps)).toContain('70 HP')
    for (const step of steps) {
      expect(routeStepStillMatches(step, { ...ctx, state: State })).toBe(true)
      expect(moveHero(step.direction, ctx.floor, ctx.maps)).toBe(true)
      interactWithTile(ctx.floor.floorId, step.x, step.y, step.tile, ctx.maps, {}, {})
    }
    expect(State.hero.hp).toBe(130)
  })

  it('does not present a full-route total after a pickup that changes HP', () => {
    const ctx = context([
      [1, 1, 1, 1],
      [0, 2, 4, 2],
      [1, 1, 1, 1],
    ])
    const steps = planSafeRoute(start, { x: 3, y: 1 }, ctx)!
    expect(summarizeRouteHp(steps)).toContain('前 2 格预计损失 50 HP')
  })

  it('only attributes an unreachable route to one unambiguous missing key', () => {
    const ctx = context([
      [1, 1, 1],
      [0, 5, 0],
      [1, 1, 1],
    ])
    const target = { x: 2, y: 1 }
    expect(findMissingRouteKey(start, target, ctx)).toEqual(['yellowKey', 1])
    ctx.state.hero.keys.yellowKey = 1
    expect(findMissingRouteKey(start, target, ctx)).toBeNull()
    ctx.state.hero.keys.yellowKey = 0
    ctx.floor.map[1][1] = 1
    expect(findMissingRouteKey(start, target, ctx)).toBeNull()
    ctx.floor.map = [
      [0, 5, 0],
      [0, 5, 0],
      [1, 1, 1],
    ]
    expect(findMissingRouteKey(start, target, ctx)).toBeNull()
    ctx.floor.map[0][1] = 0
    expect(planSafeRoute(start, target, ctx)).not.toBeNull()
    expect(findMissingRouteKey(start, target, ctx)).toBeNull()
  })
})
