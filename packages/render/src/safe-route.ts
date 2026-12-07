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
}

export interface RouteStep extends RoutePoint {
  from: Position
  tile: number
  dangers: RouteDanger[]
}

export interface RouteContext {
  floor: Pick<Floor, 'floorId' | 'map' | 'cannotMove' | 'changeFloor' | 'events'>
  state: GameState
  maps: Record<string, RouteMapEntry>
  enemies: Record<string, HazardEnemy & { name?: string }>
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
    return [
      {
        kind: 'door',
        text: required
          ? `开启${entry.name ?? '门'}：${formatKeyRequirement(...required).replace(/^需要/, '消耗')}`
          : `开启${entry.name ?? '门'}（不消耗钥匙）`,
      },
    ]
  }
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
        dangers.push({
          kind: 'damage',
          text: entry.id === 'lavaNet' ? '熔岩：损失 50 HP' : '过冷水：损失 50 HP',
        })
      } else if (NETS[entry.id] && !hasItem(state, 'amulet')) {
        dangers.push({ kind: 'debuff', text: NETS[entry.id] })
      }
    }
  }
  const poison = state.flags.poison ? 10 : 0
  if (poison) dangers.push({ kind: 'damage', text: '中毒：每走一格损失 10 HP' })
  const aura = resolveStepHazards(
    position,
    floor.map,
    maps,
    enemies,
    Math.max(0, state.hero.hp - poison),
    state.flags
  )
  if (aura.damage || aura.repulses.length) {
    dangers.push({
      kind: 'damage',
      text: aura.damage
        ? `${aura.types.join('、') || '怪物范围伤害'}：当前预计 ${aura.damage} HP`
        : '可能触发怪物位移',
    })
  }
  return dangers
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
  return buildRoutePoints(start, path).map((point) => {
    const step = { ...point, from, tile: floor.map[point.y][point.x], dangers: risks(point) }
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
  for (const [index, step] of steps.entries()) {
    for (const risk of step.dangers) {
      // Consent covers the chosen monster and its own event, not the approach.
      if (
        explicitlyAttacking &&
        index === steps.length - 1 &&
        (risk.kind === 'enemy' || risk.kind === 'event')
      )
        continue
      risks.set(risk.text, (risks.get(risk.text) ?? 0) + 1)
    }
  }
  return Array.from(risks, ([label, count]) => (count > 1 ? `${label}（${count} 格）` : label))
}
