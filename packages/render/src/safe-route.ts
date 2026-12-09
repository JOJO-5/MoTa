import {
  findPath,
  isRuntimeFloorEventEnabled,
  resolveStepHazards,
  type GameState,
  type HazardEnemy,
  type MapBlockInfo,
  type Position,
} from '@modern-mota/core'
import type { Floor } from '@modern-mota/data'
import { buildRoutePoints, type RoutePoint } from './path-visual.js'
import { formatKeyRequirement } from './ui/keys.js'

export type RouteMapEntry = MapBlockInfo & {
  name?: string
  trigger?: string
  event?: unknown[]
  script?: string
}

type RouteDanger = {
  kind: 'enemy' | 'door' | 'event' | 'damage' | 'debuff'
  text: string
  hpLoss?: number
}

export interface RouteStep extends RoutePoint {
  from: Position
  tile: number
  dangers: RouteDanger[]
  estimateEnds?: boolean
}

export interface RouteContext {
  floor: Pick<Floor, 'floorId' | 'map' | 'cannotMove' | 'changeFloor' | 'events'>
  state: GameState
  maps: Record<string, RouteMapEntry>
  enemies: Record<string, HazardEnemy & { name?: string }>
  items?: Record<string, { itemEffect?: string; equip?: { value?: Record<string, number> } }>
}

const NETS: Record<string, string> = {
  poisonNet: '中毒地格',
  weakNet: '衰弱地格',
  curseNet: '诅咒地格',
}

const hasItem = (state: GameState, id: string) =>
  state.hero.items.includes(id) || Number(state.values[`item:${id}`]) > 0

export function getRouteDoorKey(entry: RouteMapEntry, state: GameState) {
  if (entry.id === 'steelDoor' && hasItem(state, 'MagicKey')) return undefined
  const info = entry.doorInfo as { keys?: Record<string, number> } | undefined
  return Object.entries(info?.keys ?? {}).find(([, count]) => count > 0)
}

const positionKey = ({ x, y }: Position) => `${x},${y}`
const samePosition = (a: Position, b: Position) => a.x === b.x && a.y === b.y

export function describeRouteTile(position: Position, context: RouteContext): RouteDanger[] {
  return forecastRouteStep(position, context).dangers
}

function forecastRouteStep(position: Position, context: RouteContext) {
  const { x, y } = position
  const { state, floor, maps, enemies } = context
  const dangers: RouteDanger[] = []
  const entry = maps[String(floor.map[y]?.[x])]
  const key = positionKey(position)
  const link = floor.changeFloor?.[key]
  // Stairs short-circuit normal tile interaction once the step is taken.
  const rawEvent = floor.events?.[key] as unknown
  const override = state.tileOverrides[floor.floorId]?.[key]
  const eventList = Array.isArray(rawEvent) ? rawEvent : (rawEvent as { data?: unknown[] })?.data
  const hasFloorEvent = Boolean(eventList?.length && isRuntimeFloorEventEnabled(rawEvent, override))
  if (entry?.trigger === 'openDoor' && !link) {
    const required = getRouteDoorKey(entry, state)
    return {
      hp: state.hero.hp,
      poisoned: Boolean(state.flags.poison),
      estimateEnds: true,
      dangers: [
        {
          kind: 'door',
          text: required
            ? `开启${entry.name ?? '门'}：${formatKeyRequirement(...required).replace(/^需要/, '消耗')}`
            : `开启${entry.name ?? '门'}（不消耗钥匙）`,
        },
      ] as RouteDanger[],
    }
  }
  let groundDamage = 0
  let poisoned = Boolean(state.flags.poison)
  if (!link) {
    if (entry?.cls === 'enemys' || entry?.cls === 'enemy48') {
      dangers.push({
        kind: 'enemy',
        text: `可能触发战斗：${enemies[entry.id]?.name ?? entry.name ?? '怪物'}`,
      })
    }
    if (hasFloorEvent || (entry?.cls !== 'items' && entry?.event?.length)) {
      dangers.push({ kind: 'event', text: '经过会触发楼层事件' })
    } else if (entry?.script) {
      if (entry.id === 'lavaNet' || (entry.id === 'IceNet' && !hasItem(state, 'amulet'))) {
        groundDamage = 50
      } else if (NETS[entry.id] && !hasItem(state, 'amulet')) {
        dangers.push({ kind: 'debuff', text: NETS[entry.id] })
        if (entry.id === 'poisonNet') poisoned = true
      }
    }
  }
  const poison = state.flags.poison ? Math.min(10, state.hero.hp) : 0
  if (poison) dangers.push({ kind: 'damage', text: '中毒：每走一格损失 10 HP', hpLoss: poison })
  let hp = Math.max(0, state.hero.hp - poison)
  const aura = resolveStepHazards(position, floor.map, maps, enemies, hp, state.flags)
  const auraLoss = Math.min(hp, aura.damage)
  if (aura.damage || aura.repulses.length) {
    dangers.push({
      kind: 'damage',
      text: aura.damage
        ? `${aura.types.join('、') || '怪物范围伤害'}：预计损失 ${auraLoss} HP`
        : '可能触发怪物位移',
      hpLoss: auraLoss,
    })
  }
  hp -= auraLoss
  if (groundDamage) {
    const hpLoss = Math.min(hp, groundDamage)
    hp -= hpLoss
    dangers.push({
      kind: 'damage',
      text: `${entry.id === 'lavaNet' ? '熔岩' : '过冷水'}：损失 ${hpLoss} HP`,
      hpLoss,
    })
  }
  // Item heal/equipment scripts, monster displacement and events may invalidate
  // the damage after this square. Don't present a precise whole-route total.
  const item = entry?.cls === 'items' ? context.items?.[entry.id] : undefined
  const variablePickup =
    !link &&
    entry?.cls === 'items' &&
    (entry.id === 'amulet' ||
      /\bhp\s*(?:[+*\/-]=)/.test(item?.itemEffect ?? '') ||
      Boolean(item?.equip?.value?.hp))
  const estimateEnds =
    hp <= 0 ||
    aura.repulses.length > 0 ||
    variablePickup ||
    dangers.some(({ kind }) => kind === 'enemy' || kind === 'event')
  return { hp, poisoned, estimateEnds, dangers }
}

export function planSafeRoute(
  start: Position,
  target: Position,
  context: RouteContext
): RouteStep[] | null {
  const { floor, maps } = context
  const targetEntry = maps[String(floor.map[target.y]?.[target.x])]
  const allowBlockedTarget = targetEntry?.trigger === 'openDoor'
  const riskCache = new Map<string, RouteDanger[]>()
  const risks = (position: Position) => {
    const key = positionKey(position)
    if (!riskCache.has(key)) riskCache.set(key, describeRouteTile(position, context))
    return riskCache.get(key)!
  }
  const skipStair = (position: Position, isTarget: boolean) =>
    !isTarget && Boolean(floor.changeFloor?.[positionKey(position)])
  // Prefer a zero-risk route even if it is several steps longer.
  const path =
    findPath(start, target, floor, maps, {
      allowBlockedTarget,
      avoidStep: (position, isTarget) =>
        skipStair(position, isTarget) || (!isTarget && risks(position).length > 0),
    }) ??
    findPath(start, target, floor, maps, {
      allowBlockedTarget,
      avoidStep: (position, isTarget) =>
        skipStair(position, isTarget) ||
        (!isTarget && risks(position).some(({ kind }) => kind === 'enemy' || kind === 'event')),
    }) ??
    findPath(start, target, floor, maps, {
      allowBlockedTarget,
      avoidStep: skipStair,
    })
  if (!path) return null
  let from = start
  let projection = context.state
  let uncertain = false
  return buildRoutePoints(start, path).map((point) => {
    const forecast = forecastRouteStep(point, {
      ...context,
      state: uncertain ? context.state : projection,
    })
    const step = {
      ...point,
      from,
      tile: floor.map[point.y][point.x],
      dangers: forecast.dangers,
      estimateEnds: forecast.estimateEnds,
    }
    if (!uncertain && !forecast.estimateEnds) {
      projection = {
        ...projection,
        hero: { ...projection.hero, hp: forecast.hp },
        flags: { ...projection.flags, poison: forecast.poisoned },
      }
    }
    uncertain ||= forecast.estimateEnds
    from = point
    return step
  })
}

/** Compare the live next step to what the player saw, before any irreversible movement. */
export function routeStepStillMatches(step: RouteStep, context: RouteContext): boolean {
  const { floor, state, maps } = context
  if (!samePosition(step.from, state.position) || floor.map[step.y]?.[step.x] !== step.tile)
    return false
  const entry = maps[String(step.tile)]
  const path = findPath(step.from, step, floor, maps, {
    allowBlockedTarget: entry?.trigger === 'openDoor',
    avoidStep: (position) => !samePosition(position, step),
  })
  if (path?.length !== 1 || path[0] !== step.direction) return false
  const current = describeRouteTile(step, context)
  return current.every(({ kind, text }) =>
    step.dangers.some((risk) => risk.kind === kind && risk.text === text)
  )
}

export function summarizeRouteDangers(steps: RouteStep[], explicitlyAttacking = false) {
  // A one-tile tap on a visible enemy expresses the same intent as an arrow-key bump.
  if (explicitlyAttacking && steps.length === 1) return []
  const risks = new Map<string, number>()
  let uncertainty = false
  for (const [index, step] of steps.entries()) {
    for (const risk of step.dangers) {
      // Consent covers the chosen monster and its own event, not the approach.
      if (
        explicitlyAttacking &&
        index === steps.length - 1 &&
        (risk.kind === 'enemy' || risk.kind === 'event')
      )
        continue
      if (uncertainty && risk.kind === 'damage') continue
      risks.set(risk.text, (risks.get(risk.text) ?? 0) + 1)
    }
    uncertainty ||= Boolean(step.estimateEnds)
  }
  return Array.from(risks, ([label, count]) => (count > 1 ? `${label}（${count} 格）` : label))
}

/** Sum actual HP decrements for the prefix we can model without guessing battles or scripts. */
export function summarizeRouteHp(steps: RouteStep[]): string | null {
  let loss = 0
  let through = 0
  for (const step of steps) {
    through++
    for (const danger of step.dangers) loss += danger.hpLoss ?? 0
    if (step.estimateEnds) break
  }
  if (through < steps.length)
    return `前 ${through} 格预计损失 ${loss} HP；后续受事件、战斗、道具或怪物位移影响，未计入。`
  return loss ? `移动预计共损失 ${loss} HP（不含战斗或事件结算）` : null
}

/** Give a key hint only if opening exactly one specific door would connect start and target. */
export function findMissingRouteKey(start: Position, target: Position, context: RouteContext) {
  const { floor, maps, state } = context
  if (floor.map[target.y]?.[target.x] === undefined) return null
  const options = {
    avoidStep: (p: Position, end: boolean) => !end && Boolean(floor.changeFloor?.[positionKey(p)]),
  }
  if (findPath(start, target, floor, maps, options)) return null
  let result: ReturnType<typeof getRouteDoorKey> | null = null
  for (const [y, row] of floor.map.entries()) {
    for (const [x, value] of row.entries()) {
      const entry = maps[String(value)]
      if (
        entry?.trigger !== 'openDoor' ||
        entry.id === 'specialDoor' ||
        floor.changeFloor?.[`${x},${y}`]
      )
        continue
      const key = getRouteDoorKey(entry, state)
      if (!key || (state.hero.keys[key[0]] ?? 0) >= key[1]) continue
      const map = [...floor.map]
      map[y] = [...row]
      map[y][x] = 0
      const route = findPath(start, target, { ...floor, map }, maps, options)
      if (!route) continue
      if (result) return null
      result = key
    }
  }
  return result
}
