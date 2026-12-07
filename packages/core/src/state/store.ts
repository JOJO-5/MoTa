import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { GameState, GameAction, HeroSnapshot, Direction } from '../types.js'

const INITIAL_HERO: HeroSnapshot = {
  hp: 1000,
  hpMax: 1000,
  mana: 10,
  manaMax: 10,
  atk: 10,
  def: 10,
  mdef: 0,
  money: 0,
  exp: 0,
  level: 1,
  keys: { yellowKey: 0, blueKey: 0, redKey: 0 },
  items: [],
  equipment: {},
}

const INITIAL_UI = {
  modal: null as string | null,
  floorMsg: null as string | null,
  bgm: null as string | null,
}

export const createInitialState = (floorId: string, x: number, y: number): GameState => ({
  hero: {
    ...INITIAL_HERO,
    keys: { ...INITIAL_HERO.keys },
    items: [...INITIAL_HERO.items],
    equipment: { ...INITIAL_HERO.equipment },
  },
  floorId,
  position: { x, y },
  direction: 'up' as Direction,
  actors: [],
  // The 2014 event data uses numeric flag:hard conditions.  The web entry
  // starts in the default Premium mode, so keep that legacy flag populated
  // instead of letting a missing value behave like null in comparisons.
  flags: { hard: 3 },
  values: {},
  enemys: {},
  battle: null,
  ui: { ...INITIAL_UI },
  collectedTiles: {},
  visitedFloors: [],
  tileOverrides: {},
  floorProperties: {},
})

interface StoreState {
  state: GameState
  dispatch: (action: GameAction) => void
}

function createStore() {
  return create<StoreState>()(
    immer((set) => ({
      state: createInitialState('MT0', 6, 6),
      dispatch: (action: GameAction) => {
        set((s) => {
          switch (action.type) {
            case 'SET_HERO':
              Object.assign(s.state.hero, action.hero)
              break
            case 'SET_FLOOR':
              s.state.floorId = action.floorId
              break
            case 'SET_POSITION':
              s.state.position = action.position
              break
            case 'SET_DIRECTION':
              s.state.direction = action.direction
              break
            case 'ENTER_FLOOR':
              s.state.floorId = action.floorId
              if (action.position) s.state.position = action.position
              if (action.direction) s.state.direction = action.direction
              break
            case 'MARK_FLOOR_VISITED':
              if (!s.state.visitedFloors.includes(action.floorId)) {
                s.state.visitedFloors.push(action.floorId)
              }
              break
            case 'SET_TILE_OVERRIDE': {
              const floorOverrides = s.state.tileOverrides[action.floorId] ?? {}
              const key = `${action.x},${action.y}`
              floorOverrides[key] = { ...(floorOverrides[key] ?? {}), ...action.override }
              s.state.tileOverrides[action.floorId] = floorOverrides
              // A newly placed block replaces any consumed item or defeated enemy at this cell.
              const map = action.override.map
              const collected = s.state.collectedTiles[action.floorId]
              if (
                collected?.includes(key) &&
                map != null &&
                map !== 0 &&
                map !== '0' &&
                map !== 'null' &&
                !floorOverrides[key].hidden
              ) {
                s.state.collectedTiles[action.floorId] = collected.filter((tile) => tile !== key)
              }
              break
            }
            case 'CLEAR_TILE_OVERRIDE': {
              const floorOverrides = s.state.tileOverrides[action.floorId]
              if (floorOverrides) delete floorOverrides[`${action.x},${action.y}`]
              break
            }
            case 'SET_FLOOR_PROPERTY': {
              const properties = s.state.floorProperties[action.floorId] ?? {}
              properties[action.name] = action.value
              s.state.floorProperties[action.floorId] = properties
              break
            }
            case 'SET_FLAG': {
              if (action.name === 'weak') {
                const { hero, values, flags } = s.state
                if (action.value === true && !flags.weak) {
                  const loss = (stat: number) =>
                    Math.max(0, Math.min(stat, Math.max(1, Math.floor(stat * 0.1))))
                  values.__weakAtkLoss = loss(hero.atk)
                  values.__weakDefLoss = loss(hero.def)
                  hero.atk -= values.__weakAtkLoss
                  hero.def -= values.__weakDefLoss
                } else if (action.value === false && flags.weak === true) {
                  // Restore only a recorded deduction, preserving stat changes made
                  // while weakened and older saves without any recorded deduction.
                  if (values.__weakAtkLoss > 0) hero.atk += values.__weakAtkLoss
                  if (values.__weakDefLoss > 0) hero.def += values.__weakDefLoss
                  delete values.__weakAtkLoss
                  delete values.__weakDefLoss
                }
              }
              s.state.flags[action.name] = action.value
              break
            }
            case 'SET_VALUE':
              s.state.values[action.name] = action.value
              if (action.name.startsWith('item:')) {
                const itemId = action.name.slice('item:'.length)
                if (action.value > 0 && !s.state.hero.items.includes(itemId)) {
                  s.state.hero.items.push(itemId)
                } else if (action.value <= 0) {
                  s.state.hero.items = s.state.hero.items.filter((id) => id !== itemId)
                }
              }
              break
            case 'ADD_ITEM': {
              const countKey = `item:${action.itemId}`
              const currentCount = Math.max(
                Number(s.state.values[countKey]) || 0,
                s.state.hero.items.includes(action.itemId) ? 1 : 0
              )
              if (!s.state.hero.items.includes(action.itemId)) {
                s.state.hero.items.push(action.itemId)
              }
              s.state.values[countKey] = currentCount + 1
              break
            }
            case 'REMOVE_ITEM': {
              const countKey = `item:${action.itemId}`
              const currentCount = Math.max(
                Number(s.state.values[countKey]) || 0,
                s.state.hero.items.includes(action.itemId) ? 1 : 0
              )
              const nextCount = Math.max(0, currentCount - 1)
              s.state.values[countKey] = nextCount
              if (nextCount === 0) {
                s.state.hero.items = s.state.hero.items.filter((i) => i !== action.itemId)
              }
              break
            }
            case 'USE_KEY':
              if (s.state.hero.keys[action.keyType] !== undefined) {
                s.state.hero.keys[action.keyType]--
              }
              break
            case 'SET_BATTLE':
              s.state.battle = action.battle
              break
            case 'SET_ENEMYS':
              s.state.enemys = action.enemys
              break
            case 'COLLECT_TILE': {
              const key = `${action.x},${action.y}`
              const list = s.state.collectedTiles[action.floorId] ?? []
              if (!list.includes(key)) {
                s.state.collectedTiles[action.floorId] = [...list, key]
              }
              break
            }
            case 'SET_UI':
              Object.assign(s.state.ui, action.ui)
              break
            case 'LOAD_STATE':
              Object.assign(s.state, action.state)
              if (typeof s.state.hero.mana !== 'number') s.state.hero.mana = 10
              if (typeof s.state.hero.manaMax !== 'number' || s.state.hero.manaMax <= 0) {
                s.state.hero.manaMax = 10
              }
              s.state.visitedFloors = Array.isArray(action.state.visitedFloors)
                ? action.state.visitedFloors
                : []
              s.state.tileOverrides =
                action.state.tileOverrides && typeof action.state.tileOverrides === 'object'
                  ? action.state.tileOverrides
                  : {}
              s.state.collectedTiles =
                action.state.collectedTiles && typeof action.state.collectedTiles === 'object'
                  ? action.state.collectedTiles
                  : {}
              s.state.floorProperties =
                action.state.floorProperties && typeof action.state.floorProperties === 'object'
                  ? action.state.floorProperties
                  : {}
              break
            case 'RESET':
              Object.assign(s.state, createInitialState('MT0', 6, 6))
              break
          }
        })
      },
    }))
  )
}

export const gameStore = createStore()
export const getState = gameStore.getState
export const setState = gameStore.setState
export const dispatch = (action: GameAction) => gameStore.getState().dispatch(action)
export const State = new Proxy({} as GameState, {
  get: (_target, prop) =>
    (gameStore.getState().state as unknown as Record<string | symbol, unknown>)[prop as string],
  has: (_target, prop) => prop in gameStore.getState().state,
  ownKeys: () => Reflect.ownKeys(gameStore.getState().state),
  getOwnPropertyDescriptor: (_target, prop) => {
    const value = (gameStore.getState().state as unknown as Record<string | symbol, unknown>)[
      prop as string
    ]
    return {
      configurable: true,
      enumerable: true,
      writable: false,
      value,
    }
  },
})
