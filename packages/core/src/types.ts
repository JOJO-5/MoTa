export type Direction = 'up' | 'down' | 'left' | 'right'

import type { Enemy } from '@modern-mota/data'

export interface Position {
  x: number
  y: number
}

export type EquipmentSlot = 'weapon' | 'shield' | 'aura' | 'armor' | 'artifact' | 'accessory'

export type HeroEquipment = Partial<Record<EquipmentSlot, string>>

export interface HeroSnapshot {
  hp: number
  hpMax: number
  mana: number
  manaMax: number
  atk: number
  def: number
  mdef: number
  money: number
  exp: number
  level: number
  keys: Record<string, number>
  items: string[]
  equipment: HeroEquipment
}

export interface ActorSnapshot {
  id: string
  x: number
  y: number
  sprite?: string
  direction?: Direction
}

export interface GameState {
  hero: HeroSnapshot
  floorId: string
  position: Position
  direction: Direction
  actors: ActorSnapshot[]
  flags: Record<string, unknown>
  values: Record<string, number>
  enemys: Record<string, Enemy>
  battle: BattleSnapshot | null
  ui: UiSnapshot
  /** Tiles picked up / cleared per floor: floorId -> ["x,y", ...] */
  collectedTiles: Record<string, string[]>
  /** Floors that have been entered, in first-visit order. */
  visitedFloors: string[]
  /** Runtime tile changes keyed by floor and coordinate; source JSON stays immutable. */
  tileOverrides: Record<string, Record<string, TileOverride>>
  /** Runtime floor properties changed by legacy setFloor events. */
  floorProperties: Record<string, Record<string, unknown>>
}

export type RuntimeTileValue = number | string | null

export interface TileOverride {
  map?: RuntimeTileValue
  bgmap?: RuntimeTileValue
  fgmap?: RuntimeTileValue
  hidden?: boolean
  opacity?: number
  /** A legacy show event activates a previously disabled tile event. */
  eventEnabled?: boolean
}

export interface BattleSnapshot {
  enemyId: string
  enemyHp: number
  turns: number
  enemyHpMax?: number
  enemyName?: string
  enemyAtk?: number
  enemyDef?: number
  heroHpBefore?: number
  heroHpAfter?: number
  heroAtk?: number
  heroDef?: number
  damage?: number | null
  outcome?: 'victory' | 'defeat' | 'stalemate'
}

export interface UiSnapshot {
  modal: string | null
  floorMsg: string | null
  bgm: string | null
}

export type GameAction =
  | { type: 'SET_HERO'; hero: Partial<HeroSnapshot> }
  | { type: 'SET_FLOOR'; floorId: string }
  | { type: 'SET_POSITION'; position: Position }
  | { type: 'SET_DIRECTION'; direction: Direction }
  | { type: 'ENTER_FLOOR'; floorId: string; position?: Position; direction?: Direction }
  | { type: 'MARK_FLOOR_VISITED'; floorId: string }
  | { type: 'SET_TILE_OVERRIDE'; floorId: string; x: number; y: number; override: TileOverride }
  | { type: 'CLEAR_TILE_OVERRIDE'; floorId: string; x: number; y: number }
  | { type: 'SET_FLOOR_PROPERTY'; floorId: string; name: string; value: unknown }
  | { type: 'SET_FLAG'; name: string; value: unknown }
  | { type: 'SET_VALUE'; name: string; value: number }
  | { type: 'ADD_ITEM'; itemId: string }
  | { type: 'REMOVE_ITEM'; itemId: string }
  | { type: 'USE_KEY'; keyType: string }
  | { type: 'SET_BATTLE'; battle: BattleSnapshot | null }
  | { type: 'SET_UI'; ui: Partial<UiSnapshot> }
  | { type: 'SET_ENEMYS'; enemys: Record<string, Enemy> }
  | { type: 'COLLECT_TILE'; floorId: string; x: number; y: number }
  | { type: 'LOAD_STATE'; state: GameState }
  | { type: 'RESET' }
