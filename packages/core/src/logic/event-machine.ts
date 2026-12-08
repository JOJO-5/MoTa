import { dispatch, State } from '../state/store.js'
import { evaluate, localSwitchKey } from './expr.js'
import { startBattle, endBattle } from './battle.js'
import { setLegacyItemCount, type ItemEffectData } from './item-effects.js'
import type { Event } from '@modern-mota/data'
import type { Direction, HeroSnapshot, RuntimeTileValue, TileOverride } from '../types.js'

export const COMPLETED_ENDING_FLAG = '__motaCompletedEnding'

export type EventContext = {
  floorId: string
  x: number
  y: number
  eventIndex: number
  eventCount: number
}

export type EventMachineState = 'idle' | 'running' | 'waiting' | 'done' | 'error'

export interface EventMachine {
  start(events: Event[] | LegacyEventContainer, context: EventContext): void
  pause(): void
  resume(): void
  stop(): void
  getState(): EventMachineState
  getContext(): EventContext | null
  moveChoice(direction: Direction): void
}

type LegacyEvent = {
  type: string
  [key: string]: unknown
}

export type LegacyEventContainer = {
  data?: Event[]
  enable?: boolean
  trigger?: string
}

type PendingChoice = {
  text: string
  choices: Array<{ text: string; action: Event[]; cancel?: boolean }>
  index: number
}

let machineState: EventMachineState = 'idle'
let currentContext: EventContext | null = null
let generator: Generator<unknown, void, unknown> | null = null
let pendingChoice: PendingChoice | null = null
const queuedStarts: Array<{ events: Event[]; context: EventContext }> = []
const LEGACY_KEY_IDS = new Set([
  'yellowKey',
  'blueKey',
  'redKey',
  'greenKey',
  'steelKey',
  'bigKey',
  'specialKey',
])

function asLegacyEvent(event: Event): LegacyEvent | null {
  return typeof event === 'object' && event !== null ? (event as LegacyEvent) : null
}

function normalizeEventInput(events: Event[] | LegacyEventContainer): Event[] {
  if (Array.isArray(events)) return events
  if (events?.enable === false) return []
  return Array.isArray(events?.data) ? events.data : []
}

function eventLocation() {
  return currentContext ?? { floorId: State.floorId, ...State.position }
}

function evaluateEventExpression(expression: string) {
  return evaluate(expression, eventLocation())
}

function flagKey(name: string) {
  return name.startsWith('switch:') ? localSwitchKey(name.slice(7), eventLocation()) : name.slice(5)
}

function parseLegacyValue(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  const value = raw.trim()
  if (value === 'true') return true
  if (value === 'false') return false
  if (value === 'null') return null
  const evaluated = evaluateEventExpression(value)
  return evaluated === null ? value : evaluated
}

function statKey(name: string): keyof HeroSnapshot {
  return name === 'status:lv' ? 'level' : (name.slice(7) as keyof HeroSnapshot)
}

function readLegacyValue(name: string): unknown {
  if (name.startsWith('flag:') || name.startsWith('switch:')) {
    return State.flags[flagKey(name)] ?? 0
  }
  if (name.startsWith('status:')) {
    return State.hero[statKey(name)] ?? 0
  }
  if (name.startsWith('item:')) {
    const itemId = name.slice(5)
    if (LEGACY_KEY_IDS.has(itemId)) return State.hero.keys[itemId] ?? 0
    return State.values[name] ?? (State.hero.items.includes(itemId) ? 1 : 0)
  }
  return State.values[name] ?? 0
}

function applyOperator(current: unknown, next: unknown, operator: unknown): unknown {
  const op = typeof operator === 'string' ? operator : '='
  if (op === '=' || op === '==') return next
  const left = Number(current) || 0
  const right = Number(next) || 0
  if (op === '+=') return left + right
  if (op === '-=') return left - right
  if (op === '*=') return left * right
  if (op === '/=') return right === 0 ? left : Math.floor(left / right)
  return next
}

function writeLegacyValue(name: string, value: unknown) {
  if (name.startsWith('flag:') || name.startsWith('switch:')) {
    dispatch({ type: 'SET_FLAG', name: flagKey(name), value })
    return
  }
  if (name.startsWith('status:')) {
    const key = statKey(name)
    if (
      ['hp', 'hpMax', 'mana', 'manaMax', 'atk', 'def', 'mdef', 'money', 'exp', 'level'].includes(
        key
      )
    ) {
      dispatch({ type: 'SET_HERO', hero: { [key]: Number(value) || 0 } })
      return
    }
  }
  if (name.startsWith('item:')) {
    const itemId = name.slice(5)
    if (LEGACY_KEY_IDS.has(itemId)) {
      dispatch({
        type: 'SET_HERO',
        hero: {
          keys: {
            ...State.hero.keys,
            [itemId]: Math.max(0, Number(value) || 0),
          },
        },
      })
      return
    }
    const towerData = (globalThis as Record<string, unknown>).__towerData as
      | {
          items?: Record<string, ItemEffectData>
        }
      | undefined
    if (towerData?.items?.[itemId]) {
      setLegacyItemCount(itemId, Number(value) || 0, towerData.items)
      return
    }
  }
  dispatch({ type: 'SET_VALUE', name, value: Number(value) || 0 })
}

function normalizeLocations(raw: unknown, context: EventContext): Array<[number, number]> {
  if (!Array.isArray(raw)) return [[context.x, context.y]]
  if (raw.length === 2 && raw.every((value) => typeof value === 'number')) {
    return [[raw[0] as number, raw[1] as number]]
  }
  return raw.flatMap((value) => {
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      value.every((item) => typeof item === 'number')
    ) {
      return [[value[0] as number, value[1] as number]]
    }
    return []
  })
}

function blockValue(raw: LegacyEvent): RuntimeTileValue | undefined {
  const value = raw.blockId !== undefined ? raw.blockId : raw.number
  if (value === undefined) return undefined
  if (value === null || value === 'null') return null
  return typeof value === 'number' ? value : String(value)
}

function applyTileOverride(
  floorId: string,
  locations: Array<[number, number]>,
  override: TileOverride
) {
  for (const [x, y] of locations) {
    dispatch({ type: 'SET_TILE_OVERRIDE', floorId, x, y, override })
  }
}

function parseMoveSteps(raw: unknown): Array<{ dx: number; dy: number }> {
  if (!Array.isArray(raw)) return []
  const directions: Record<string, { dx: number; dy: number }> = {
    up: { dx: 0, dy: -1 },
    down: { dx: 0, dy: 1 },
    left: { dx: -1, dy: 0 },
    right: { dx: 1, dy: 0 },
  }
  return raw.flatMap((step) => {
    if (typeof step !== 'string') return []
    const [name, countRaw] = step.split(':')
    const vector = directions[name]
    if (!vector) return []
    const count = Math.max(0, Number(countRaw ?? 1) || 0)
    return Array.from({ length: count }, () => vector)
  })
}

function moveLegacyBlock(raw: LegacyEvent, context: EventContext) {
  const floorId = String(raw.floorId ?? context.floorId)
  const loc = Array.isArray(raw.loc) ? raw.loc : [context.x, context.y]
  let x = Number(loc[0])
  let y = Number(loc[1])
  if (!Number.isInteger(x) || !Number.isInteger(y)) return

  const towerData = (globalThis as Record<string, unknown>).__towerData as
    | {
        floors?: Record<string, { map?: number[][] }>
        maps?: Record<string, { id?: string }>
      }
    | undefined
  const floorMap = towerData?.floors?.[floorId]?.map
  const mapIdAt = (px: number, py: number): RuntimeTileValue => {
    const tileId = floorMap?.[py]?.[px]
    if (tileId === undefined) return 0
    return towerData?.maps?.[String(tileId)]?.id ?? tileId
  }

  for (const { dx, dy } of parseMoveSteps(raw.steps)) {
    applyTileOverride(floorId, [[x, y]], { hidden: true })
    const nextX = x + dx
    const nextY = y + dy
    applyTileOverride(floorId, [[nextX, nextY]], {
      map: mapIdAt(x, y),
      hidden: false,
    })
    x = nextX
    y = nextY
  }
}

function formatChoices(text: string, choices: PendingChoice['choices'], index: number) {
  const title = text ? `${text}\n\n` : ''
  return `${title}${choices.map((choice, i) => `${i === index ? '▶' : ' '} ${choice.cancel ? '0' : i + 1}. ${choice.text}`).join('\n')}`
}

function* selectChoice(
  text: string,
  choices: PendingChoice['choices'],
  index = 0
): Generator<'choice', PendingChoice['choices'][number] | undefined, unknown> {
  pendingChoice = { text, choices, index }
  dispatch({ type: 'SET_UI', ui: { modal: formatChoices(text, choices, index) } })
  const selectedIndex = yield 'choice'
  pendingChoice = null
  return choices[Math.max(0, Math.min(choices.length - 1, Number(selectedIndex) || 0))]
}

type LegacyShop = {
  id: string
  text?: string
  choices?: Array<{ text?: string; need?: string; action?: Event[] }>
}

function renderLegacyText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^\t?\[[^\]]*\]/, '')
    .replace(/\$\{([^}]+)\}/g, (_match, expression: string) =>
      String(evaluateEventExpression(expression) ?? 0)
    )
}

function findLegacyShop(shopId: string): LegacyShop | null {
  const towerData = (globalThis as Record<string, unknown>).__towerData as
    { shops?: LegacyShop[] } | null | undefined
  return towerData?.shops?.find((shop) => shop.id === shopId) ?? null
}

function withEquipmentRequirement(condition: string, events: Event[]): Event[] {
  const denial = events[0]
  if (typeof denial !== 'string' || !/^你的潜质无法接受新的(?:武器|防具)。$/.test(denial))
    return events

  const match = condition.trim().match(/^core\.hasEquip\((['"])([\w-]+)\1\)$/)
  if (!match) return events
  const tower = (globalThis as Record<string, unknown>).__towerData as
    { items?: Record<string, ItemEffectData> } | undefined
  const name = tower?.items?.[match[2]!]?.name
  return name ? [`${denial}\n需先取得「${name}」。`, ...events.slice(1)] : events
}

function* processEvents(events: Event[], context: EventContext): Generator<unknown, void, unknown> {
  for (let i = 0; i < events.length; i++) {
    const event = events[i]
    currentContext = { ...context, eventIndex: i, eventCount: events.length }

    // Original mota-js dialog format: strings like "\t[speaker,icon]text"
    if (typeof event === 'string') {
      const trimmed = event.replace(/^\t/, '').trim()
      const m = trimmed.match(/^\[([^\]]*)\]([\s\S]*)/)
      const text = m ? m[2].trim() : trimmed
      dispatch({ type: 'SET_UI', ui: { modal: text } })
      yield 'dialog'
      continue
    }

    const raw = asLegacyEvent(event)
    if (!raw) continue

    switch (raw.type) {
      case 'setValue': {
        const name = String(raw.name ?? '')
        const next = parseLegacyValue(raw.value)
        writeLegacyValue(name, applyOperator(readLegacyValue(name), next, raw.operator))
        break
      }
      case 'addValue': {
        const name = String(raw.name ?? '')
        const next = parseLegacyValue(raw.value)
        writeLegacyValue(name, applyOperator(readLegacyValue(name), next, '+='))
        break
      }
      case 'setFlag': {
        dispatch({
          type: 'SET_FLAG',
          name: String(raw.name ?? ''),
          value: parseLegacyValue(raw.value),
        })
        break
      }
      case 'if': {
        const expression = String(raw.condition ?? 'false')
        const condition = evaluateEventExpression(expression)
        const branch = ((condition ? raw.true : raw.false) as Event[] | undefined) ?? []
        yield* processEvents(
          condition ? branch : withEquipmentRequirement(expression, branch),
          context
        )
        break
      }
      case 'switch': {
        const value = evaluateEventExpression(String(raw.condition ?? ''))
        const cases = Array.isArray(raw.caseList)
          ? (raw.caseList as Array<Record<string, unknown>>)
          : []
        const selected =
          cases.find((item) => String(item.case) === String(value)) ??
          cases.find((item) => item.case === 'default')
        if (selected && Array.isArray(selected.action))
          yield* processEvents(selected.action as Event[], context)
        break
      }
      case 'while': {
        const data = Array.isArray(raw.data) ? (raw.data as Event[]) : []
        let guard = 0
        while (
          Boolean(evaluateEventExpression(String(raw.condition ?? 'false'))) &&
          guard++ < 1000
        ) {
          yield* processEvents(data, context)
        }
        break
      }
      case 'for': {
        const variable = String(raw.variable ?? '')
        const from = Number(parseLegacyValue(raw.from)) || 0
        const to = Number(parseLegacyValue(raw.to)) || 0
        const stepValue = Number(parseLegacyValue(raw.step ?? '1')) || 1
        const data = Array.isArray(raw.data) ? (raw.data as Event[]) : []
        if (stepValue !== 0) {
          for (let value = from; stepValue > 0 ? value <= to : value >= to; value += stepValue) {
            writeLegacyValue(variable, value)
            yield* processEvents(data, context)
          }
        }
        break
      }
      case 'tip': {
        dispatch({ type: 'SET_UI', ui: { floorMsg: String(raw.text ?? '') } })
        break
      }
      case 'choices': {
        const choices = Array.isArray(raw.choices)
          ? raw.choices
              .filter((choice): choice is { text: string; action: Event[] } =>
                Boolean(
                  choice &&
                  typeof choice === 'object' &&
                  Array.isArray((choice as Record<string, unknown>).action)
                )
              )
              .map((choice) => ({
                text: String((choice as Record<string, unknown>).text ?? ''),
                action: (choice as Record<string, unknown>).action as Event[],
                cancel: (choice as Record<string, unknown>).cancel === true,
              }))
          : []
        if (choices.length === 0) break
        const choice = yield* selectChoice(String(raw.text ?? ''), choices)
        if (choice?.cancel) return
        if (choice) yield* processEvents(choice.action, context)
        break
      }
      case 'showText': {
        const text = Array.isArray(raw.text) ? raw.text.join('\n') : String(raw.text ?? '')
        dispatch({ type: 'SET_UI', ui: { modal: text } })
        yield 'dialog'
        break
      }
      case 'wait':
      case 'sleep': {
        // No timed animation system yet; treat as instant to avoid deadlock.
        break
      }
      case 'battle': {
        const enemyId = String(raw.id ?? '')
        const enemy = State.enemys?.[enemyId]
        if (enemy) {
          // Legacy enemy definitions can omit id; preserve the script's identity for the overlay.
          const battle = startBattle(enemy, enemyId)
          endBattle()
          if (battle.outcome !== 'victory') {
            dispatch({
              type: 'SET_UI',
              ui: {
                floorMsg:
                  battle.outcome === 'stalemate'
                    ? `${enemy.name} 当前无法被有效攻击`
                    : `你被 ${enemy.name} 击败了…`,
              },
            })
            return
          }
          if (!State.flags.curse) {
            dispatch({
              type: 'SET_HERO',
              hero: {
                money: State.hero.money + enemy.money,
                exp: State.hero.exp + enemy.exp,
              },
            })
          }
        }
        break
      }
      case 'getItem': {
        const id = String(raw.id ?? '')
        const number = Math.max(1, Number(raw.number) || 1)
        for (let i = 0; i < number; i++) dispatch({ type: 'ADD_ITEM', itemId: id })
        break
      }
      case 'setItem': {
        const id = String(raw.id ?? '')
        writeLegacyValue(`item:${id}`, Number(raw.number) || 0)
        break
      }
      case 'changeFloor': {
        const position = raw.loc
          ? (() => {
              const loc = Array.isArray(raw.loc) ? raw.loc : [raw.loc, 0]
              return { x: loc[0] as number, y: loc[1] as number }
            })()
          : undefined
        dispatch({
          type: 'ENTER_FLOOR',
          floorId: String(raw.floorId ?? ''),
          ...(position ? { position } : {}),
          ...(raw.direction ? { direction: raw.direction as Direction } : {}),
        })
        break
      }
      case 'loadBgm':
      case 'playBgm': {
        dispatch({ type: 'SET_UI', ui: { bgm: String(raw.name ?? '') } })
        break
      }
      case 'win':
      case 'lose': {
        const outcome = String(raw.reason ?? raw.id ?? (raw.type === 'win' ? '已通关' : '事件已触发'))
        if (raw.type === 'win') {
          dispatch({ type: 'SET_FLAG', name: COMPLETED_ENDING_FLAG, value: outcome })
        }
        dispatch({ type: 'SET_UI', ui: { modal: outcome } })
        yield 'dialog'
        break
      }
      case 'openShop': {
        const shop = findLegacyShop(String(raw.id ?? ''))
        if (!shop) {
          dispatch({ type: 'SET_UI', ui: { floorMsg: `商店 ${String(raw.id ?? '')} 尚未配置` } })
          break
        }
        let previousPurchase: NonNullable<LegacyShop['choices']>[number] | undefined
        const shopFloor = State.floorId
        while (State.floorId === shopFloor && State.hero.hp > 0) {
          const affordable = (shop.choices ?? [])
            .filter((choice) => !choice.need || Boolean(evaluateEventExpression(choice.need)))
          const choices: PendingChoice['choices'] = affordable.map((choice) => ({
            text: renderLegacyText(choice.text),
            action: Array.isArray(choice.action) ? choice.action : [],
          }))
          choices.push({ text: '离开商店（不购买）', action: [], cancel: true })
          const availability = affordable.length ? '' : '\n暂无可购买项目（资源不足）'
          const balance = (shop.choices ?? []).some((choice) => choice.need?.includes('status:exp'))
            ? `当前经验：${State.hero.exp}`
            : `当前金币：${State.hero.money}`
          const text = `【商店】\n${renderLegacyText(shop.text)}\n${balance}${availability}`
          const previousIndex = previousPurchase ? affordable.indexOf(previousPurchase) : 0
          // If the same purchase is now unavailable, select the safe exit instead
          // of silently moving the cursor to a different item.
          const choice = yield* selectChoice(text, choices, previousIndex < 0 ? choices.length - 1 : previousIndex)
          if (!choice || choice.cancel) break
          previousPurchase = affordable[choices.indexOf(choice)]
          yield* processEvents(choice.action, context)
        }
        break
      }
      case 'exit': {
        return
      }
      case 'comment': {
        break
      }
      case 'setBlock': {
        const value = blockValue(raw)
        if (value !== undefined) {
          applyTileOverride(
            String(raw.floorId ?? context.floorId),
            normalizeLocations(raw.loc, context),
            { map: value, hidden: false }
          )
        }
        break
      }
      case 'hide': {
        const remove = raw.remove !== false
        applyTileOverride(
          String(raw.floorId ?? context.floorId),
          normalizeLocations(raw.loc, context),
          remove ? { hidden: true } : { opacity: 0 }
        )
        break
      }
      case 'show': {
        applyTileOverride(
          String(raw.floorId ?? context.floorId),
          normalizeLocations(raw.loc, context),
          { hidden: false, opacity: 1, eventEnabled: true }
        )
        break
      }
      case 'setBlockOpacity': {
        applyTileOverride(
          String(raw.floorId ?? context.floorId),
          normalizeLocations(raw.loc, context),
          { opacity: Math.max(0, Math.min(1, Number(raw.opacity) || 0)) }
        )
        break
      }
      case 'openDoor': {
        applyTileOverride(
          String(raw.floorId ?? context.floorId),
          normalizeLocations(raw.loc, context),
          { map: 0, hidden: false }
        )
        break
      }
      case 'closeDoor': {
        const value = blockValue(raw)
        const floorId = String(raw.floorId ?? context.floorId)
        for (const [x, y] of normalizeLocations(raw.loc, context)) {
          if (value === undefined) dispatch({ type: 'CLEAR_TILE_OVERRIDE', floorId, x, y })
          else
            dispatch({
              type: 'SET_TILE_OVERRIDE',
              floorId,
              x,
              y,
              override: { map: value, hidden: false },
            })
        }
        break
      }
      case 'setFloor': {
        const floorId = String(raw.floorId ?? context.floorId)
        const name = String(raw.name ?? '')
        if (name)
          dispatch({
            type: 'SET_FLOOR_PROPERTY',
            floorId,
            name,
            value: parseLegacyValue(raw.value),
          })
        break
      }
      case 'turnBlock': {
        const value = blockValue(raw)
        if (value !== undefined) {
          applyTileOverride(
            String(raw.floorId ?? context.floorId),
            normalizeLocations(raw.loc, context),
            { map: value }
          )
        } else {
          console.warn(
            '[event-machine] legacy turnBlock has no block value; visual rotation is not available',
            raw
          )
        }
        break
      }
      // Pure visual/audio commands are explicitly logged until their Phaser
      // animation/audio bridge is available; gameplay-changing commands above
      // must never be silently skipped.
      case 'playSound':
      case 'waitAsync':
      case 'animate':
      case 'setCurtain':
      case 'setText':
      case 'input':
      case 'function':
        console.warn(
          `[event-machine] legacy event ${raw.type} is deferred to the render bridge`,
          raw
        )
        break
      case 'move':
        moveLegacyBlock(raw, context)
        break
      default:
        console.warn(`[event-machine] unknown legacy event ${raw.type}`, raw)
        break
    }
  }
}

export const eventMachine: EventMachine = {
  start(events, context) {
    const normalized = normalizeEventInput(events)
    if (machineState === 'running' || machineState === 'waiting') {
      queuedStarts.push({ events: normalized, context })
      return
    }
    startSequence(normalized, context)
  },
  pause() {
    if (machineState === 'running') {
      machineState = 'waiting'
    }
  },
  resume() {
    if (machineState === 'waiting' && generator) {
      machineState = 'running'
      step(pendingChoice?.index)
    }
  },
  stop() {
    machineState = 'idle'
    currentContext = null
    generator = null
    pendingChoice = null
    queuedStarts.length = 0
  },
  getState() {
    return machineState
  },
  getContext() {
    return currentContext
  },
  moveChoice(direction) {
    if (machineState !== 'waiting' || !pendingChoice) return
    const delta = direction === 'up' || direction === 'left' ? -1 : 1
    pendingChoice.index =
      (pendingChoice.index + delta + pendingChoice.choices.length) % pendingChoice.choices.length
    dispatch({
      type: 'SET_UI',
      ui: { modal: formatChoices(pendingChoice.text, pendingChoice.choices, pendingChoice.index) },
    })
  },
}

function startSequence(events: Event[], context: EventContext) {
  currentContext = context
  pendingChoice = null
  machineState = 'running'
  generator = processEvents(events, context)
  step()
}

function step(input?: unknown) {
  if (!generator || machineState !== 'running') return
  const result = generator.next(input)
  if (result.done) {
    const next = queuedStarts.shift()
    machineState = 'idle'
    currentContext = null
    generator = null
    pendingChoice = null
    // Close any dialog/message left open by the event sequence.
    dispatch({ type: 'SET_UI', ui: { modal: null } })
    if (next) startSequence(next.events, next.context)
  } else {
    // Yielded -> waiting for external resume
    machineState = 'waiting'
  }
}
