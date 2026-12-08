import {
  resolveItemUse,
  type Direction,
  type GameState,
  type ItemUseContext,
  type Position,
} from '@modern-mota/core'

const DIRECTIONS: Direction[] = ['up', 'right', 'down', 'left']

export function hasPickaxe(state: GameState): boolean {
  return (Number(state.values['item:pickaxe']) || 0) > 0 || state.hero.items.includes('pickaxe')
}

/** Only nearby, visible targets, using exactly the same rules as the actual item. */
export function pickaxeHints(
  context: Pick<ItemUseContext, 'state' | 'map' | 'maps'>,
  opacities: Record<string, number> = {}
): Array<Position & { facing: boolean }> {
  const { state } = context
  if (!hasPickaxe(state)) return []
  const collected = new Set(state.collectedTiles[state.floorId] ?? [])
  return DIRECTIONS.flatMap((direction) => {
    const result = resolveItemUse('pickaxe', { ...context, state: { ...state, direction } })
    if (!result.ok || result.effect?.type !== 'clear-tiles') return []
    return result.effect.tiles.flatMap((position) => {
      const key = `${position.x},${position.y}`
      return collected.has(key) || (opacities[key] ?? 1) < 0.35
        ? []
        : [{ ...position, facing: state.direction === direction }]
    })
  })
}
