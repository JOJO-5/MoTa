import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  gameStore,
  dispatch,
  eventMachine,
  pickUpItem,
  battleEnemy,
  interactWithTile,
} from '../index.js'
import type { RawItem, RawEnemy } from './tile-interactions.js'
import { resolveItemUse } from './item-use.js'

const ITEMS: Record<string, RawItem> = {
  yellowKey: { cls: 'tools', name: '黄铜钥匙' },
  amulet: { cls: 'constants', name: '驱邪法杖' },
  redGem: { cls: 'items', name: '红宝石', itemEffect: 'atk += 1' },
  blueGem: { cls: 'items', name: '蓝宝石', itemEffect: 'def += 1' },
  redPotion: { cls: 'items', name: '红药水', itemEffect: 'hp += 25' },
  I451: { cls: 'items', name: '粉色元气瓶', itemEffect: 'hp += 500' },
  I457: { cls: 'items', name: '黄色水晶', itemEffect: 'atk += 5; def += 5;' },
  sword1: { cls: 'equips', name: '铁剑', equip: { type: 0, value: { atk: 8 } } },
  sword2: {
    cls: 'equips',
    name: '银光剑',
    itemEffect: 'atk += 18',
    equip: { type: 0, value: { atk: 26 } },
  },
  shield1: { cls: 'equips', name: '小盾牌', equip: { type: 1, value: { def: 19 } } },
}

const ENEMIES: Record<string, RawEnemy> = {
  greenSlime: { name: '绿色史莱姆', hp: 15, atk: 2, def: 0, money: 0, exp: 1 },
  wolf: { name: '恶狼', hp: 50, atk: 25, def: 0, money: 3, exp: 2 },
  dragon: { name: '巨龙', hp: 99999, atk: 999, def: 999, money: 0, exp: 0 },
  poisonSlime: {
    name: '毒史莱姆',
    hp: 1,
    atk: 0,
    def: 0,
    money: 7,
    exp: 4,
    special: [12],
  },
  curseSlime: {
    name: '诅咒史莱姆',
    hp: 1,
    atk: 0,
    def: 0,
    money: 7,
    exp: 4,
    special: [14],
  },
  regenerator: {
    name: '再生怪',
    hp: 1,
    atk: 0,
    def: 0,
    money: 0,
    exp: 0,
    special: [32],
    afterBattle: [{ type: 'setBlock', number: 'secondForm' }],
  },
}

const MAPS = {
  '21': { cls: 'items', id: 'yellowKey' },
  '201': { cls: 'enemys', id: 'greenSlime' },
  '301': { cls: 'enemy48', id: 'greenSlime' },
  '478': {
    cls: 'animates',
    id: 'IceNet',
    script: 'core.status.hero.hp -= 50',
  },
  '487': {
    cls: 'animates',
    id: 'A487',
    event: [
      { type: 'setValue', name: 'item:amulet', operator: '+=', value: '1' },
      { type: 'hide', remove: true },
    ],
  },
  '13': { cls: 'animates', id: 'weakNet', name: '衰网', script: 'triggerDebuff()' },
  '495': {
    cls: 'terrains',
    id: 'T495',
    event: [
      { type: 'tip', text: '获得 大元气瓶，生命增加4000点' },
      { type: 'setValue', name: 'status:hp', operator: '+=', value: '4000' },
      { type: 'hide', remove: true },
    ],
  },
}

describe('tile-interactions', () => {
  beforeEach(() => {
    eventMachine.stop()
    dispatch({ type: 'RESET' })
  })

  it.each(['weakWine', 'superWine'])(
    '%s restores recorded combat weakness exactly once',
    (wine) => {
      dispatch({ type: 'SET_HERO', hero: { atk: 257, def: 136 } })
      const enemy = { name: '邪气骷髅', hp: 1, atk: 0, def: 0, special: [13] }
      const state = () => gameStore.getState().state
      battleEnemy('weakSkeleton', { weakSkeleton: enemy })
      battleEnemy('weakSkeleton', { weakSkeleton: enemy })
      expect(state().hero).toMatchObject({ atk: 232, def: 123 })
      pickUpItem('redGem', ITEMS)
      dispatch({ type: 'SET_FLAG', name: 'poison', value: true })
      const result = resolveItemUse(wine, { state: state(), map: [], maps: {} })
      expect(result.ok).toBe(true)
      if (result.effect?.type !== 'clear-flags') throw new Error('Expected a debuff cure')
      for (const flag of result.effect.flags) {
        dispatch({ type: 'SET_FLAG', name: flag, value: false })
      }
      expect(state().hero).toMatchObject({ atk: 258, def: 136 })
      expect(state().flags.weak).toBe(false)
      expect(state().flags.poison).toBe(wine === 'weakWine')
      expect(state().values.__weakAtkLoss).toBeUndefined()
      expect(state().values.__weakDefLoss).toBeUndefined()
      dispatch({ type: 'SET_FLAG', name: 'weak', value: false })
      expect(state().hero).toMatchObject({ atk: 258, def: 136 })
    }
  )

  it('does not invent stats when clearing weakness without a saved combat deduction', () => {
    const current = gameStore.getState().state
    dispatch({ type: 'LOAD_STATE', state: { ...current, flags: { ...current.flags, weak: true } } })
    dispatch({ type: 'SET_FLAG', name: 'weak', value: false })
    expect(gameStore.getState().state.hero).toMatchObject({ atk: 10, def: 10 })
  })

  it('picks up a key and increments the counter', () => {
    const result = pickUpItem('yellowKey', ITEMS)
    expect(result?.consumed).toBe(true)
    expect(gameStore.getState().state.hero.keys.yellowKey).toBe(1)
  })

  it('applies gem stat bonuses', () => {
    const hpBefore = gameStore.getState().state.hero.hp
    pickUpItem('redGem', ITEMS)
    pickUpItem('blueGem', ITEMS)
    const hero = gameStore.getState().state.hero
    expect(hero.atk).toBe(11)
    expect(hero.def).toBe(11)
    expect(hero.hp).toBe(hpBefore)
  })

  it('adds potion health beyond the display baseline like the source game', () => {
    pickUpItem('redPotion', ITEMS)
    expect(gameStore.getState().state.hero.hp).toBe(1025)
  })

  it('stores Holy Water from both a map pickup and a scripted grant without doubling HP', () => {
    const water = { cls: 'tools', name: '圣灵水', itemEffect: 'core.status.hero.hp *= 2' }
    const items = { ...ITEMS, superPotion: water }
    const maps = { '56': { cls: 'items', id: 'superPotion' } }
    const hp = gameStore.getState().state.hero.hp

    expect(interactWithTile('JX11', 7, 5, 56, maps, items)?.consumed).toBe(true)
    expect(interactWithTile('JX11', 7, 5, 56, maps, items)).toBeNull()
    vi.stubGlobal('__towerData', { items })
    try {
      eventMachine.start(
        [{ type: 'setValue', name: 'item:superPotion', operator: '+=', value: '1' }],
        { floorId: 'JX11', x: 7, y: 5, eventIndex: 0, eventCount: 1 }
      )
    } finally {
      vi.unstubAllGlobals()
    }
    const state = gameStore.getState().state
    expect(state.hero.hp).toBe(hp)
    expect(state.hero.items).toContain('superPotion')
    expect(state.values['item:superPotion']).toBe(2)
  })

  it('equips weapons and shields', () => {
    pickUpItem('sword1', ITEMS)
    pickUpItem('shield1', ITEMS)
    const hero = gameStore.getState().state.hero
    expect(hero.atk).toBe(18)
    expect(hero.def).toBe(29)
    expect(hero.equipment.weapon).toBe('sword1')
    expect(hero.equipment.shield).toBe('shield1')
  })

  it('replaces an equipped weapon bonus instead of stacking cumulative values', () => {
    pickUpItem('sword1', ITEMS)
    pickUpItem('sword2', ITEMS)
    const hero = gameStore.getState().state.hero
    expect(hero.atk).toBe(36)
    expect(hero.equipment.weapon).toBe('sword2')
  })

  it('applies late-game item effects immediately instead of storing an unusable item', () => {
    pickUpItem('I451', ITEMS)
    pickUpItem('I457', ITEMS)
    const hero = gameStore.getState().state.hero
    expect(hero.hp).toBe(1500)
    expect(hero.atk).toBe(15)
    expect(hero.def).toBe(15)
    expect(hero.items).not.toContain('I451')
    expect(hero.items).not.toContain('I457')
  })

  it('wins an easy battle and grants rewards, clearing the tile', () => {
    const result = battleEnemy('wolf', ENEMIES)
    expect(result?.consumed).toBe(true)
    const hero = gameStore.getState().state.hero
    expect(hero.hp).toBeLessThan(1000)
    expect(hero.exp).toBe(2)
    expect(hero.money).toBe(3)
    expect(gameStore.getState().state.battle).toMatchObject({
      enemyId: 'wolf',
      heroHpBefore: 1000,
      heroHpAfter: hero.hp,
      outcome: 'victory',
    })
  })

  it('warns about a hopeless battle without taking HP or clearing the tile', () => {
    const result = battleEnemy('dragon', ENEMIES)

    expect(result?.consumed).toBe(false)
    expect(result?.message).toContain('无法造成有效伤害')
    expect(gameStore.getState().state.hero.hp).toBe(1000)
  })

  it('still quotes the predicted loss when an enemy can be damaged but the hero lacks HP', () => {
    dispatch({ type: 'SET_HERO', hero: { hp: 1 } })
    const result = battleEnemy('wolf', ENEMIES)
    expect(result?.consumed).toBe(false)
    expect(result?.message).toContain('预计受到 60 伤害')
  })

  it('applies poison after a victorious poison battle', () => {
    const result = battleEnemy('poisonSlime', ENEMIES)

    expect(result?.consumed).toBe(true)
    expect(gameStore.getState().state.flags.poison).toBe(true)
  })

  it('grants no money or experience after a victorious curse battle', () => {
    const result = battleEnemy('curseSlime', ENEMIES)

    expect(result?.consumed).toBe(true)
    expect(gameStore.getState().state.flags.curse).toBe(true)
    expect(gameStore.getState().state.hero.money).toBe(0)
    expect(gameStore.getState().state.hero.exp).toBe(0)
  })

  it('returns enemy after-battle actions for the scene to execute', () => {
    const result = battleEnemy('regenerator', ENEMIES)

    expect(result?.afterBattle).toEqual([{ type: 'setBlock', number: 'secondForm' }])
  })

  it('does not consume an enemy when neither side can damage the other', () => {
    const result = battleEnemy('purpleBowman', {
      ...ENEMIES,
      purpleBowman: { name: '绮鹃攼寮撶鍏?', hp: 1030, atk: 0, def: 200, money: 26, exp: 3 },
    })

    expect(result?.consumed).toBe(false)
    expect(gameStore.getState().state.hero.money).toBe(0)
    expect(gameStore.getState().state.hero.exp).toBe(0)
  })

  it('records a victorious enemy coordinate after clearing the tile', () => {
    const result = interactWithTile('MT0', 7, 4, 201, MAPS, ITEMS, ENEMIES)
    expect(result?.consumed).toBe(true)
    expect(gameStore.getState().state.collectedTiles.MT0).toContain('7,4')
  })

  it('fights and clears 48px enemies with the same rules as normal enemies', () => {
    const result = interactWithTile('JX1', 10, 3, 301, MAPS, ITEMS, ENEMIES)

    expect(result?.consumed).toBe(true)
    expect((result as { kind?: string })?.kind).toBe('enemy')
    expect(gameStore.getState().state.hero.exp).toBe(1)
    expect(gameStore.getState().state.collectedTiles.JX1).toContain('10,3')
  })

  it('runs embedded map events and lets them hide their own tile', () => {
    const result = interactWithTile('JX2', 1, 4, 495, MAPS, ITEMS, ENEMIES)

    expect(result?.consumed).toBe(true)
    expect(gameStore.getState().state.hero.hp).toBe(5000)
    expect(gameStore.getState().state.tileOverrides.JX2['1,4']).toMatchObject({ hidden: true })
    expect(result?.message).toBe('')
    expect(gameStore.getState().state.ui.floorMsg).toBe('获得 大元气瓶，生命增加4000点')
  })

  it('reports the actual item name for the JX14 scripted pickup without granting it twice', () => {
    const result = interactWithTile('JX14', 7, 7, 487, MAPS, ITEMS, ENEMIES)
    expect(result).toMatchObject({ message: '获得驱邪法杖', consumed: true })
    expect(gameStore.getState().state.values['item:amulet']).toBe(1)
    expect(interactWithTile('JX14', 7, 7, 487, MAPS, ITEMS, ENEMIES)).toBeNull()
    expect(gameStore.getState().state.hero.items.filter((id) => id === 'amulet')).toHaveLength(1)
  })

  it('applies the same non-stacking weakness from a net and restores only its own deduction', () => {
    dispatch({ type: 'SET_HERO', hero: { atk: 257, def: 136 } })
    expect(interactWithTile('JX22', 10, 8, 13, MAPS, ITEMS, ENEMIES)?.message).toBe('陷入衰弱状态')
    interactWithTile('JX22', 9, 8, 13, MAPS, ITEMS, ENEMIES)
    expect(gameStore.getState().state.hero).toMatchObject({ atk: 232, def: 123 })
    pickUpItem('redGem', ITEMS)
    dispatch({ type: 'SET_FLAG', name: 'weak', value: false })
    expect(gameStore.getState().state.hero).toMatchObject({ atk: 258, def: 136 })
  })

  it('uses the inventory name when terrain is blocked and does not inflict weakness', () => {
    pickUpItem('amulet', ITEMS)
    expect(interactWithTile('JX22', 10, 8, 13, MAPS, ITEMS, ENEMIES)?.message).toBe(
      '驱邪法杖抵消了异常状态'
    )
    expect(gameStore.getState().state.flags.weak).toBeUndefined()
    expect(gameStore.getState().state.hero).toMatchObject({ atk: 10, def: 10 })
  })

  it('applies scripted cold-water damage when the hero has no amulet', () => {
    const result = interactWithTile('JX10', 7, 3, 478, MAPS, ITEMS, ENEMIES)

    expect(result?.consumed).toBe(false)
    expect(gameStore.getState().state.hero.hp).toBe(950)
  })

  it('increments a key and records its coordinate after pickup', () => {
    const result = interactWithTile('MT0', 3, 8, 21, MAPS, ITEMS, ENEMIES)
    expect(result?.consumed).toBe(true)
    expect(gameStore.getState().state.hero.keys.yellowKey).toBe(1)
    expect(gameStore.getState().state.collectedTiles.MT0).toContain('3,8')

    expect(interactWithTile('MT0', 3, 8, 21, MAPS, ITEMS, ENEMIES)).toBeNull()
    expect(gameStore.getState().state.hero.keys.yellowKey).toBe(1)
  })

  it('returns null for unknown items', () => {
    expect(pickUpItem('doesNotExist', ITEMS)).toBeNull()
    expect(battleEnemy('doesNotExist', ENEMIES)).toBeNull()
  })
})
