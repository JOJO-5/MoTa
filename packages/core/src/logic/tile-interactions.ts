import { dispatch, State } from '../state/store.js'
import { previewBattle, startBattle } from './battle.js'
import { hasSpecial } from './battle-utils.js'
import { eventMachine } from './event-machine.js'
import { grantItem } from './item-effects.js'
import type { Event } from '@modern-mota/data'

/**
 * Raw item entry as exported from the original mota-js project (items.json).
 * The project schema (ItemSchema) does not match the source data format, so we
 * work with the raw shape here.
 */
export interface RawItem {
  cls?: string
  name?: string
  text?: string
  hideInToolbox?: boolean
  itemEffect?: string
  equip?: {
    type?: number
    animate?: string
    value?: Record<string, number>
    percentage?: Record<string, number>
  }
}

/** Raw enemy entry as exported from the original mota-js project (enemys.json). */
export interface RawEnemy {
  name?: string
  hp: number
  atk: number
  def: number
  money: number
  exp: number
  point?: number
  special?: number | Array<number | string>
  beforeBattle?: Event[]
  afterBattle?: Event[]
}

export interface RawMapEntry {
  cls?: string
  id?: string
  name?: string
  event?: Event[]
  script?: string
}

/** Gem values copied from the original project's data.js `values` table. */
export interface TileInteractionResult {
  /** Short message shown to the player (floor message box). */
  message: string
  /** Whether the tile should be cleared from the map. */
  consumed: boolean
  kind?: 'item' | 'enemy' | 'map-event'
  afterBattle?: Event[]
}

/** Resolve and apply one map tile interaction, including its collection state. */
export function interactWithTile(
  floorId: string,
  x: number,
  y: number,
  tileId: number,
  maps: Record<string, RawMapEntry> | undefined,
  itemsData: Record<string, RawItem> | undefined,
  enemysData: Record<string, RawEnemy> | undefined
): TileInteractionResult | null {
  if (State.collectedTiles[floorId]?.includes(`${x},${y}`)) return null

  const entry = maps?.[String(tileId)]
  if (!entry?.id) return null

  let result: TileInteractionResult | null
  if (entry.cls === 'items') {
    const pickedUp = pickUpItem(entry.id, itemsData)
    result = pickedUp ? { ...pickedUp, kind: 'item' } : null
  } else if (entry.cls === 'enemys' || entry.cls === 'enemy48') {
    const battle = battleEnemy(entry.id, enemysData)
    result = battle ? { ...battle, kind: 'enemy' } : null
  } else {
    result = interactWithEmbeddedMapEvent(floorId, x, y, entry, itemsData)
  }

  if (result?.consumed) {
    dispatch({ type: 'COLLECT_TILE', floorId, x, y })
  }

  return result
}

function hasItem(itemId: string): boolean {
  return State.hero.items.includes(itemId) || Number(State.values[`item:${itemId}`]) > 0
}

function interactWithEmbeddedMapEvent(
  floorId: string,
  x: number,
  y: number,
  entry: RawMapEntry,
  itemsData: Record<string, RawItem> | undefined
): TileInteractionResult | null {
  if (Array.isArray(entry.event) && entry.event.length > 0) {
    const previousValues = State.values
    eventMachine.start(entry.event, {
      floorId,
      x,
      y,
      eventIndex: 0,
      eventCount: entry.event.length,
    })
    const consumed = entry.event.some(
      (event) =>
        typeof event === 'object' &&
        event !== null &&
        (event as { type?: string; remove?: boolean }).type === 'hide' &&
        (event as { remove?: boolean }).remove !== false
    )
    // The event bridge already presents explicit tips; do not replace them
    // with a tile label (or with an internal ID such as A487).
    const hasTip = entry.event.some(
      (event) =>
        typeof event === 'object' && event !== null && 'type' in event && event.type === 'tip'
    )
    const awards = Object.entries(State.values).flatMap(([key, count]) => {
      const name = key.startsWith('item:') ? itemsData?.[key.slice(5)]?.name : undefined
      const gained = count - (previousValues[key] ?? 0)
      return name && gained > 0 ? [gained > 1 ? `${name} ×${gained}` : name] : []
    })
    const message = hasTip ? '' : awards.length ? `获得${awards.join('、')}` : (entry.name ?? '')
    return { message, consumed, kind: 'map-event' }
  }

  if (!entry.script || !entry.id) return null
  if (entry.id === 'lavaNet') {
    dispatch({ type: 'SET_HERO', hero: { hp: Math.max(0, State.hero.hp - 50) } })
    return { message: '经过熔岩，受到伤害50点', consumed: false, kind: 'map-event' }
  }
  const amuletName = itemsData?.amulet?.name ?? '驱邪法杖'
  if (entry.id === 'IceNet') {
    if (!hasItem('amulet')) {
      dispatch({ type: 'SET_HERO', hero: { hp: Math.max(0, State.hero.hp - 50) } })
      return { message: '经过过冷水，受到伤害50点', consumed: false, kind: 'map-event' }
    }
    return { message: `${amuletName}抵消了过冷水`, consumed: false, kind: 'map-event' }
  }
  if (entry.id === 'poisonNet' || entry.id === 'weakNet' || entry.id === 'curseNet') {
    if (!hasItem('amulet')) {
      const debuff = entry.id.replace('Net', '')
      dispatch({ type: 'SET_FLAG', name: debuff, value: true })
      const label = debuff === 'weak' ? '衰弱' : debuff === 'poison' ? '中毒' : '诅咒'
      return { message: `陷入${label}状态`, consumed: false, kind: 'map-event' }
    }
    return { message: `${amuletName}抵消了异常状态`, consumed: false, kind: 'map-event' }
  }
  return null
}

/**
 * Pick up an item tile. Handles the common item classes from the original
 * game (keys, gems, potions, equipment); anything else is stored in the
 * hero's item bag without an effect yet.
 */
export function pickUpItem(
  itemId: string,
  itemsData: Record<string, RawItem> | undefined
): TileInteractionResult | null {
  const item = itemsData?.[itemId]
  if (!item) return null

  const result = grantItem(itemId, itemsData)
  return result.applied ? { message: result.message, consumed: true } : null
}

/**
 * Fight an enemy tile. Impossible battles are rejected without changing HP,
 * matching the original game's canBattle guard.
 */
export function battleEnemy(
  enemyId: string,
  enemysData: Record<string, RawEnemy> | undefined
): TileInteractionResult | null {
  const enemy = enemysData?.[enemyId]
  if (!enemy) return null

  const name = enemy.name ?? enemyId
  const preview = previewBattle({ ...enemy, id: enemyId } as never)
  if (preview.outcome !== 'victory') {
    const reason =
      preview.cannotDamage || preview.damage === null
        ? '无法造成有效伤害'
        : `预计受到 ${preview.damage} 伤害，当前 HP ${State.hero.hp}`
    return { message: `你打不过 ${name}（${reason}）`, consumed: false }
  }
  const battle = startBattle({ ...enemy, id: enemyId } as never)

  const { hero } = State
  if (battle.outcome !== 'victory' || hero.hp <= 0) return null

  if (hasSpecial(enemy as never, 12)) {
    dispatch({ type: 'SET_FLAG', name: 'poison', value: true })
  }
  if (hasSpecial(enemy as never, 13)) {
    dispatch({ type: 'SET_FLAG', name: 'weak', value: true })
  }
  if (hasSpecial(enemy as never, 14)) {
    dispatch({ type: 'SET_FLAG', name: 'curse', value: true })
  }
  if (hasSpecial(enemy as never, 19) || hasSpecial(enemy as never, 29)) {
    dispatch({ type: 'SET_HERO', hero: { hp: 0 } })
  }

  if (!State.flags.curse) {
    dispatch({
      type: 'SET_HERO',
      hero: { money: State.hero.money + enemy.money, exp: State.hero.exp + enemy.exp },
    })
  }
  return {
    message: `击败${name}（💰+${State.flags.curse ? 0 : enemy.money} ⭐+${State.flags.curse ? 0 : enemy.exp}）`,
    consumed: true,
    afterBattle: enemy.afterBattle,
  }
}
