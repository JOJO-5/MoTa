import { describe, expect, it } from 'vitest'
import { createInitialState } from '../state/store.js'
import { getFlyDestinations, resolveItemUse } from './item-use.js'

const maps = {
  '0': { cls: 'terrains', id: 'ground' },
  '1': { cls: 'animates', id: 'yellowWall', canBreak: true },
  '4': { cls: 'animates', id: 'star' },
  '10010': { cls: 'tileset', id: 'X10010' },
  '5': { cls: 'animates', id: 'lava' },
  '6': { cls: 'animates', id: 'ice' },
  '81': { cls: 'animates', id: 'yellowDoor' },
  '201': { cls: 'enemys', id: 'greenSlime' },
  '202': { cls: 'enemys', id: 'boss' },
}

function context(map: number[][]) {
  const state = createInitialState('MT0', 1, 1)
  state.direction = 'right'
  return { state, map, maps, enemys: { greenSlime: {}, boss: { notBomb: true } } }
}

function specialContext(floorId: string, map: number[][]) {
  const result = context(map)
  result.state.floorId = floorId
  result.state.flags.pzf = 1
  return result
}

describe('usable legacy items', () => {
  it('uses a pickaxe on the breakable tile in front of the hero', () => {
    expect(
      resolveItemUse(
        'pickaxe',
        context([
          [0, 0, 0],
          [0, 0, 1],
          [0, 0, 0],
        ])
      )
    ).toEqual({
      ok: true,
      consume: true,
      message: '破墙镐使用成功',
      effect: { type: 'clear-tiles', tiles: [{ x: 2, y: 1 }] },
    })
  })

  it('keeps a pickaxe when there is no breakable tile ahead', () => {
    expect(
      resolveItemUse(
        'pickaxe',
        context([
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ])
      )
    ).toMatchObject({
      ok: false,
      consume: false,
      message: '前方没有可以破坏的墙',
    })
  })

  it('allows special mode to break star tiles on MT11 through MT20', () => {
    expect(
      resolveItemUse(
        'pickaxe',
        specialContext('MT11', [
          [0, 0, 0],
          [0, 0, 4],
          [0, 0, 0],
        ])
      )
    ).toMatchObject({ ok: true, consume: true })
  })

  it('allows special mode to break tileset walls on MT10 and MT26', () => {
    expect(
      resolveItemUse(
        'pickaxe',
        specialContext('MT10', [
          [0, 0, 0],
          [0, 0, 10010],
          [0, 0, 0],
        ])
      )
    ).toMatchObject({ ok: true, consume: true })
  })

  it('bombs adjacent ordinary enemies but preserves protected enemies', () => {
    expect(
      resolveItemUse(
        'bomb',
        context([
          [0, 201, 0],
          [0, 0, 202],
          [0, 201, 0],
        ])
      )
    ).toMatchObject({
      ok: true,
      consume: true,
      effect: {
        type: 'clear-tiles',
        tiles: [
          { x: 1, y: 0 },
          { x: 1, y: 2 },
        ],
      },
    })
  })

  it('opens the monster mirror without consuming it', () => {
    expect(resolveItemUse('book', context([[0]]))).toEqual({
      ok: true,
      consume: false,
      message: '打开心镜',
      effect: { type: 'show-enemy-guide' },
    })
  })

  it('clears poison with an antidote and consumes one bottle', () => {
    const state = context([[0]]).state
    state.flags.poison = true
    expect(resolveItemUse('poisonWine', { ...context([[0]]), state })).toEqual({
      ok: true,
      consume: true,
      message: '抗毒剂使用成功',
      effect: { type: 'clear-flags', flags: ['poison'] },
    })
  })

  it('flies to the center-symmetric empty tile only', () => {
    const state = context([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]).state
    state.position = { x: 0, y: 0 }
    expect(
      resolveItemUse('centerFly', {
        ...context([
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ]),
        state,
      })
    ).toEqual({
      ok: true,
      consume: true,
      message: '圆转飞行器使用成功',
      effect: { type: 'teleport', position: { x: 2, y: 2 } },
    })
  })

  it('supports stat-based consumables instead of leaving them inert', () => {
    const state = context([[0]]).state
    state.hero.hp = 200
    expect(resolveItemUse('superPotion', { ...context([[0]]), state })).toMatchObject({
      ok: true,
      consume: true,
      effect: { type: 'hero-patch', hero: { hp: 400 } },
    })
  })

  it('uses one life wand charge to restore health without exceeding max HP', () => {
    const state = context([[0]]).state
    state.hero.hp = 950
    state.hero.hpMax = 1000
    expect(resolveItemUse('lifeWand', { ...context([[0]]), state })).toMatchObject({
      ok: true,
      consume: true,
      effect: { type: 'hero-patch', hero: { hp: 1000 } },
    })
  })

  it('toggles double slash and spends five mana only when enabling it', () => {
    const state = context([[0]]).state
    state.hero.mana = 5
    const enabled = resolveItemUse('skill1', { ...context([[0]]), state })
    expect(enabled).toMatchObject({
      ok: true,
      consume: false,
      effect: {
        type: 'hero-patch',
        hero: { mana: 0 },
        flags: { skill: 1, skillName: '二倍斩' },
      },
    })

    state.flags.skill = 1
    const disabled = resolveItemUse('skill1', { ...context([[0]]), state })
    expect(disabled).toMatchObject({
      ok: true,
      consume: false,
      effect: { type: 'hero-patch', flags: { skill: 0, skillName: '无' } },
    })
  })

  it('refuses to enable double slash when mana is below five', () => {
    const state = context([[0]]).state
    state.hero.mana = 4
    expect(resolveItemUse('skill1', { ...context([[0]]), state })).toMatchObject({
      ok: false,
      consume: false,
      message: '魔力不足，无法开启二倍斩',
    })
  })

  it('applies the fire wand route and removes a sacrificed defense wand', () => {
    const state = context([[0]]).state
    state.hero.atk = 100
    state.hero.def = 100
    state.hero.equipment = { artifact: 'I358', armor: 'I361', aura: 'I362' }
    expect(resolveItemUse('I359', { ...context([[0]]), state })).toMatchObject({
      ok: true,
      consume: true,
      effect: {
        type: 'hero-patch',
        hero: { atk: 120, def: 80, equipment: { armor: 'I361', aura: 'I362' } },
        flags: { 寒冰杖路线: 0, 赤炎杖路线: 1 },
        removeItems: ['I358'],
      },
    })
  })

  it('subtracts the sacrificed attack wand while preserving the cold wand bonus', () => {
    const state = context([[0]]).state
    state.hero.atk = 100
    state.hero.def = 80
    state.hero.equipment = { artifact: 'I357', aura: 'I362' }
    expect(resolveItemUse('I360', { ...context([[0]]), state })).toMatchObject({
      ok: true,
      effect: {
        type: 'hero-patch',
        hero: { atk: 80, def: 120, equipment: { aura: 'I362' } },
        removeItems: ['I357'],
      },
    })
  })

  it('keeps the teleport wand and selects the staircase based on travel direction', () => {
    const source = context([[0]])
    source.state.visitedFloors = ['MT0', 'MT1']
    const travel = {
      ...source,
      floorIds: ['MT0', 'MT1'],
      floors: {
        MT0: { map: [[0]], canFlyFrom: true, canFlyTo: true },
        MT1: { map: [[0]], canFlyFrom: true, canFlyTo: true },
      },
    }
    expect(resolveItemUse('fly', { ...travel, targetFloorId: 'MT1' })).toMatchObject({
      ok: true,
      consume: false,
      effect: { type: 'change-floor', floorId: 'MT1', direction: 'up' },
    })
    travel.state.floorId = 'MT1'
    expect(resolveItemUse('fly', { ...travel, targetFloorId: 'MT0' })).toMatchObject({
      ok: true,
      consume: false,
      effect: { type: 'change-floor', floorId: 'MT0', direction: 'down' },
    })
  })

  it('rejects teleport from a sealed floor or to unvisited and disallowed floors', () => {
    const source = context([[0]])
    source.state.visitedFloors = ['MT0', 'MT2']
    const travel = {
      ...source,
      floorIds: ['MT0', 'MT1', 'MT2'],
      floors: {
        MT0: { map: [[0]], canFlyFrom: true, canFlyTo: true },
        MT1: { map: [[0]], canFlyFrom: true, canFlyTo: true },
        MT2: { map: [[0]], canFlyFrom: false, canFlyTo: false },
      },
    }
    for (const targetFloorId of ['MT0', 'MT1', 'MT2']) {
      expect(resolveItemUse('fly', { ...travel, targetFloorId })).toMatchObject({
        ok: false,
        consume: false,
      })
    }
    travel.state.floorId = 'MT2'
    expect(resolveItemUse('fly', { ...travel, targetFloorId: 'MT0' })).toMatchObject({
      ok: false,
      consume: false,
      message: '当前楼层禁止传送离开',
    })
  })

  it('permits a reusable fly after an exit switch, without unlocking entry or unvisited floors', () => {
    const source = specialContext('SM6', [[0]])
    source.state.visitedFloors = ['JX9', 'SM6', 'Dark1']
    const travel = {
      ...source,
      floorIds: ['JX9', 'JX10', 'SM6', 'Dark1'],
      floors: {
        JX9: { map: [[0]], canFlyFrom: true, canFlyTo: true },
        JX10: { map: [[0]], canFlyFrom: true, canFlyTo: true },
        SM6: { map: [[0]], canFlyFrom: false, canFlyTo: false },
        Dark1: { map: [[0]], canFlyFrom: false, canFlyTo: false },
      },
    }
    expect(getFlyDestinations(travel)).toEqual([])
    expect(resolveItemUse('fly', { ...travel, targetFloorId: 'JX9' })).toMatchObject({
      ok: false,
      message: '当前楼层禁止传送离开',
    })

    source.state.floorProperties.SM6 = { canFlyFrom: true }
    expect(getFlyDestinations(travel)).toEqual(['JX9'])
    expect(resolveItemUse('fly', { ...travel, targetFloorId: 'JX9' })).toMatchObject({
      ok: true,
      consume: false,
      effect: { type: 'change-floor', floorId: 'JX9', direction: 'down' },
    })
    source.state.floorId = 'JX9'
    expect(getFlyDestinations(travel)).toEqual([])
    source.state.floorId = 'Dark1'
    expect(getFlyDestinations(travel)).toEqual([])
  })

  it('honors explicit false and true destination overrides on visited floors', () => {
    const source = context([[0]])
    source.state.visitedFloors = ['MT0', 'MT1', 'MT2']
    const travel = {
      ...source,
      floorIds: ['MT0', 'MT1', 'MT2'],
      floors: {
        MT0: { map: [[0]], canFlyFrom: true },
        MT1: { map: [[0]], canFlyTo: true },
        MT2: { map: [[0]], canFlyTo: false },
      },
    }
    source.state.floorProperties = {
      MT1: { canFlyTo: false },
      MT2: { canFlyTo: true },
    }
    expect(getFlyDestinations(travel)).toEqual(['MT2'])
    source.state.floorProperties.MT0 = { canFlyFrom: false }
    expect(getFlyDestinations(travel)).toEqual([])
    expect(resolveItemUse('fly', { ...travel, targetFloorId: 'MT2' })).toMatchObject({
      ok: false,
      message: '当前楼层禁止传送离开',
    })
  })

  it('clears every breakable wall with an earthquake scroll', () => {
    expect(
      resolveItemUse(
        'earthquake',
        context([
          [0, 1, 0],
          [1, 0, 1],
          [0, 1, 0],
        ])
      )
    ).toMatchObject({
      ok: true,
      consume: true,
      effect: {
        type: 'clear-tiles',
        tiles: [
          { x: 1, y: 0 },
          { x: 0, y: 1 },
          { x: 2, y: 1 },
          { x: 1, y: 2 },
        ],
      },
    })
  })

  it('jumps two empty cells in the facing direction', () => {
    expect(
      resolveItemUse(
        'jumpShoes',
        context([
          [0, 0, 0, 0],
          [0, 0, 0, 0],
          [0, 0, 0, 0],
        ])
      )
    ).toMatchObject({
      ok: true,
      consume: true,
      effect: { type: 'teleport', position: { x: 3, y: 1 } },
    })
  })

  it('keeps jump shoes when the landing cell is outside the map', () => {
    const state = context([[0, 0, 0]]).state
    state.position = { x: 2, y: 0 }
    expect(resolveItemUse('jumpShoes', { ...context([[0, 0, 0]]), state })).toMatchObject({
      ok: false,
      consume: false,
    })
  })

  it('uses the next floor when an up-floor item has a safe matching cell', () => {
    const state = context([[0, 0, 0]]).state
    state.position = { x: 1, y: 0 }
    const result = resolveItemUse('upFly', {
      ...context([[0, 0, 0]]),
      state,
      floorIds: ['MT0', 'MT1'],
      floors: { MT1: { map: [[0, 0, 0]] } },
    })
    expect(result).toMatchObject({
      ok: true,
      consume: true,
      effect: { type: 'change-floor', direction: 'up' },
    })
  })
})

describe('switching owned legacy equipment', () => {
  const items = {
    I357: { cls: 'equips', name: '攻击魔杖', canUseItemEffect: 'true', equip: { type: 4, value: { atk: 20 } } },
    I358: { cls: 'equips', name: '防御魔杖', canUseItemEffect: 'true', equip: { type: 4, value: { def: 20 } } },
    conditional: { cls: 'equips', canUseItemEffect: 'flag:secret', equip: { type: 4, value: { atk: 20 } } },
  }

  it('swaps an owned staff through its slot, including with legacy accessory saves', () => {
    const ctx = { ...context([[0]]), items }
    const hero = ctx.state.hero
    Object.assign(hero, { atk: 306, def: 291, equipment: { accessory: 'I358', shield: 'shield3' }, items: ['I357', 'I358'] })
    const swap = resolveItemUse('I357', ctx)
    expect(swap).toMatchObject({ ok: true, consume: false, effect: { type: 'hero-patch', hero: { atk: 326, def: 271, equipment: { artifact: 'I357', shield: 'shield3' } } } })
    if (swap.effect?.type !== 'hero-patch') throw Error('Expected equipment update')
    Object.assign(hero, swap.effect.hero)
    expect(resolveItemUse('I357', ctx)).toMatchObject({ ok: false, consume: false })
    expect(resolveItemUse('I358', ctx)).toMatchObject({ ok: true, consume: false, effect: { type: 'hero-patch', hero: { atk: 306, def: 291, equipment: { artifact: 'I358', shield: 'shield3' } } } })
    expect(hero.items).toEqual(['I357', 'I358'])
  })

  it('rejects gear not owned or with a legacy condition that is not implemented', () => {
    const ctx = { ...context([[0]]), items }
    ctx.state.hero.items = ['conditional']
    expect(resolveItemUse('I357', ctx)).toMatchObject({ ok: false, consume: false })
    expect(resolveItemUse('conditional', ctx)).toMatchObject({ ok: false, consume: false })
  })
})
