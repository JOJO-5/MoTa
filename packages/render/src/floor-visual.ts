import type { Direction } from '@modern-mota/core'

export type FocusKind = 'portal' | 'switch' | 'reward' | 'boss'
export interface FocusTile {
  x: number
  y: number
  kind: FocusKind
}

export const FLOOR_PALETTES = {
  MT18: {
    ground: 0x181b20,
    grid: 0x63594c,
    floorTint: 0xb4a58c,
    wallTint: 0xbbab96,
    wallEdge: 0x968573,
    wallShade: 0x322923,
  },
  JX1: {
    ground: 0x101e2d,
    grid: 0x51758d,
    floorTint: 0x8db6d0,
    wallTint: 0x8ea8ba,
    wallEdge: 0x7494a6,
    wallShade: 0x263644,
  },
} as const

export function floorPalette(floorId: string) {
  return FLOOR_PALETTES[floorId as keyof typeof FLOOR_PALETTES]
}

export const FOCUS_COLORS: Record<FocusKind, number> = {
  portal: 0x78e2d1,
  switch: 0xe7b860,
  reward: 0xf6d383,
  boss: 0xf18278,
}

export function getFocusTiles(floorId: string, map: number[][]): FocusTile[] {
  const tiles: FocusTile[] = []
  const mark = (x: number, y: number, tile: number, kind: FocusKind) => {
    if (map[y]?.[x] === tile) tiles.push({ x, y, kind })
  }
  if (floorId === 'MT18') mark(13, 13, 420, 'portal') // the scripted portal, not the MT19 exit
  if (floorId === 'JX1') {
    mark(1, 13, 423, 'switch')
    mark(13, 13, 423, 'switch')
    mark(3, 4, 496, 'reward')
    mark(11, 4, 497, 'reward')
    mark(7, 4, 398, 'boss')
    mark(7, 0, 367, 'portal')
  }
  return tiles
}

export function adjacentTargets(pos: { x: number; y: number }, facing: Direction) {
  const vectors: Record<Direction, [number, number]> = {
    up: [0, -1],
    right: [1, 0],
    down: [0, 1],
    left: [-1, 0],
  }
  return Object.entries(vectors).map(([direction, [dx, dy]]) => ({
    x: pos.x + dx,
    y: pos.y + dy,
    facing: direction === facing,
  }))
}

export function describeThreat(
  result: {
    outcome: 'victory' | 'defeat' | 'stalemate'
    damage: number | null
    cannotDamage?: true
  },
  fatalAfterBattle = false
) {
  if (fatalAfterBattle) return { tone: 'danger', text: '战后有致命效果' } as const
  if (result.cannotDamage || result.damage === null)
    return { tone: 'blocked', text: '无法造成伤害' } as const
  if (result.outcome !== 'victory')
    return {
      tone: 'danger',
      text: `血量不足 · 预计损失 ${result.damage.toLocaleString('zh-CN')} HP`,
    } as const
  if (!result.damage) return { tone: 'safe', text: '可无伤击败' } as const
  return { tone: 'cost', text: `预计损失 ${result.damage.toLocaleString('zh-CN')} HP` } as const
}
