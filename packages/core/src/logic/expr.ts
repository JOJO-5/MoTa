import jsep from 'jsep'
import { State } from '../state/store.js'

const LEGACY_KEY_IDS = [
  'yellowKey',
  'blueKey',
  'redKey',
  'greenKey',
  'steelKey',
  'bigKey',
  'specialKey',
]

function normalizeCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

export type ExpressionContext = {
  hero: {
    hp: number
    mana: number
    manaMax: number
    atk: number
    def: number
    mdef: number
    money: number
    exp: number
    level: number
  }
  flags: Record<string, unknown>
  values: Record<string, number>
  items: Record<string, number>
  status: Record<string, unknown>
  core: {
    status: Record<string, unknown>
  }
}

export function getContext(): ExpressionContext {
  const { hero, flags, values } = State
  const items: Record<string, number> = Object.create(null)
  // Older saves may only have the item list; explicit counts, including zero, take precedence.
  for (const itemId of hero.items) items[itemId] = 1
  for (const [name, count] of Object.entries(values)) {
    if (name.startsWith('item:')) items[name.slice(5)] = normalizeCount(count)
  }
  // Keys are tracked separately from tools, including legacy keys absent from older saves.
  for (const itemId of LEGACY_KEY_IDS) items[itemId] = 0
  for (const [itemId, count] of Object.entries(hero.keys)) items[itemId] = normalizeCount(count)
  // The original mota-js keeps the selected difficulty in core.status.hard,
  // while the exported 2014 events use numeric flag:hard for map branches.
  // The web entry currently starts directly in the tower without a difficulty
  // picker, so keep the legacy high-tier NPC entry available by default.
  const hardFlag = flags.hard ?? values.hard
  const hard =
    hardFlag === 1 || hardFlag === 'Starter'
      ? 'Starter'
      : hardFlag === 2 || hardFlag === 'Basic'
        ? 'Basic'
        : hardFlag === 3 || hardFlag === 'Premium' || hardFlag === undefined
          ? 'Premium'
          : hardFlag
  return {
    hero: {
      hp: hero.hp,
      mana: hero.mana,
      manaMax: hero.manaMax,
      atk: hero.atk,
      def: hero.def,
      mdef: hero.mdef,
      money: hero.money,
      exp: hero.exp,
      level: hero.level,
    },
    flags,
    values,
    items,
    status: { ...hero, lv: hero.level },
    core: { status: { hard } },
  }
}

type JsepNode = {
  type: string
  [key: string]: unknown
}

export type SwitchLocation = { floorId: string; x: number; y: number }

export function localSwitchKey(name: string, location: SwitchLocation): string {
  return `__switch:${location.floorId}:${location.x},${location.y}:${name}`
}

function preprocessExpression(expression: string, location: SwitchLocation): string {
  // Convert mota-js flag/status prefixes to member expressions.
  // Use bracket notation so names like flag:20F打开 are still valid members.
  return expression
    .replace(/!==/g, '!=')
    .replace(/===/g, '==')
    .replace(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(flag|switch|status|item):([A-Za-z0-9_\u4e00-\u9fff]+)/g,
      (match, namespace: string | undefined, name: string | undefined) => {
        if (!namespace || !name) return match
        const object =
          namespace === 'flag' || namespace === 'switch'
            ? 'flags'
            : namespace === 'item'
              ? 'items'
              : 'status'
        return `${object}[${JSON.stringify(namespace === 'switch' ? localSwitchKey(name, location) : name)}]`
      }
    )
}

export function evaluate(
  expression: string,
  location: SwitchLocation = { floorId: State.floorId, ...State.position }
): number | boolean | string | null {
  const ctx = getContext()
  const processed = preprocessExpression(expression, location)
  let ast: JsepNode
  try {
    ast = jsep(processed) as JsepNode
  } catch {
    // Unsupported expression syntax; default to false/0 to keep game running.
    return false
  }

  function evalNode(node: JsepNode): unknown {
    switch (node.type) {
      case 'Literal':
        return node.value
      case 'Identifier': {
        const name = node.name as string
        if (name === 'hero') return ctx.hero
        if (name in ctx.hero) return (ctx.hero as Record<string, unknown>)[name]
        if (name === 'flags') return ctx.flags
        if (name === 'items') return ctx.items
        if (name === 'status') return ctx.status
        if (name === 'core') return ctx.core
        if (name in ctx.flags) return ctx.flags[name]
        if (name in ctx.values) return ctx.values[name]
        return null
      }
      case 'BinaryExpression': {
        const left = evalNode(node.left as JsepNode)
        const right = evalNode(node.right as JsepNode)
        const op = node.operator as string
        if (op === '&&') return Boolean(left) && Boolean(right)
        if (op === '||') return Boolean(left) || Boolean(right)
        if (op === '==') return left === right
        if (op === '!=') return left !== right
        if (typeof left === 'string' || typeof right === 'string') {
          if (op === '+') return String(left) + String(right)
          return null
        }
        if (op === '<') return (left as number) < (right as number)
        if (op === '<=') return (left as number) <= (right as number)
        if (op === '>') return (left as number) > (right as number)
        if (op === '>=') return (left as number) >= (right as number)
        if (op === '+') return (left as number) + (right as number)
        if (op === '-') return (left as number) - (right as number)
        if (op === '*') return (left as number) * (right as number)
        if (op === '/') return right !== 0 ? Math.floor((left as number) / (right as number)) : 0
        if (op === '%') return (left as number) % (right as number)
        return null
      }
      case 'UnaryExpression': {
        const op = node.operator as string
        const arg = evalNode(node.argument as JsepNode)
        if (op === '!') return !arg
        if (op === '-') return -(arg as number)
        return null
      }
      case 'MemberExpression': {
        const object = evalNode(node.object as JsepNode) as Record<string, unknown> | null
        const propertyNode = node.property as JsepNode
        const property = node.computed ? evalNode(propertyNode) : propertyNode.name
        if (typeof property === 'string' && object === ctx.items) return ctx.items[property] ?? 0
        if (
          typeof property === 'string' &&
          object &&
          typeof object === 'object' &&
          Object.prototype.hasOwnProperty.call(object, property)
        ) {
          return object[property]
        }
        return null
      }
      case 'CallExpression': {
        const callee = node.callee as JsepNode
        if (callee?.type !== 'MemberExpression') return null
        const object = callee.object as JsepNode
        const property = callee.property as JsepNode
        if (object?.type !== 'Identifier' || object.name !== 'core') return null
        const name = String(property?.name ?? '')
        const args = Array.isArray(node.arguments)
          ? (node.arguments as JsepNode[]).map((argument) => evalNode(argument))
          : []
        const itemId = String(args[0] ?? '')
        if (name === 'hasEquip') {
          return (
            Object.values(State.hero.equipment).includes(itemId) ||
            State.hero.items.includes(itemId) ||
            Number(State.values[`item:${itemId}`]) > 0
          )
        }
        if (name === 'hasItem') {
          return (ctx.items[itemId] ?? 0) > 0
        }
        return null
      }
      default:
        return null
    }
  }

  return evalNode(ast) as number | boolean | string | null
}
