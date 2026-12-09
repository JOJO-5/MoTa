import Phaser from 'phaser'
import { hasPickaxe, pickaxeHints } from './pickaxe-hints.js'
import type { Floor, Event, Enemy } from '@modern-mota/data'
import { TileMapLayer } from './tilemap.js'
import { CameraSystem } from './camera.js'
import { HeroSprite } from './sprite.js'
import { KeyboardInput } from './input/keyboard.js'
import {
  gameStore,
  moveHero,
  eventMachine,
  dispatch,
  interactWithTile,
  getRuntimeLayer,
  getRuntimeMap,
  isRuntimeFloorEventEnabled,
  resolveRuntimeTileValue,
  getTileOpacities,
  evaluate,
  previewBattle,
  hasSpecial,
  resolveItemUse,
  getFlyDestinations,
  canFlyFrom,
  type Direction,
} from '@modern-mota/core'
import { GameLoop } from './game-loop.js'
import { getActiveFloorLinks, getStairPoints, resolveStairLanding } from './floor-transition.js'
import { formatKeyRequirement } from './ui/keys.js'
import { TILE_SIZE } from './constants.js'
import { getRouteDoorKey, planSafeRoute, routeStepStillMatches, summarizeRouteDangers, summarizeRouteHp, findMissingRouteKey,
  type RouteContext, type RouteMapEntry, type RouteStep } from './safe-route.js'
import { RoutePrompt } from './ui/route-prompt.js'
import { EnemyGuide, getEnemyGuideHints, type EnemyGuideEntry } from './enemy-guide.js'
import { adjacentTargets, describeThreat, floorPalette } from './floor-visual.js'

export class GameScene extends Phaser.Scene {
  private tileMap!: TileMapLayer
  private cameraSystem!: CameraSystem
  private heroSprite!: HeroSprite
  private keyboardInput: KeyboardInput | null = null
  private gameLoop: GameLoop | null = null
  private unsubscribers: (() => void)[] = []
  private currentFloor: Floor | null = null
  private pathQueue: RouteStep[] = []
  private routePrompt: RoutePrompt | null = null
  private pathTimer: Phaser.Time.TimerEvent | null = null
  private pathGuide: Phaser.GameObjects.Container | null = null
  private pathGuideTween: Phaser.Tweens.Tween | null = null
  private enemyGuide: EnemyGuide | null = null
  private pickaxeGuide: Phaser.GameObjects.Graphics | null = null

  constructor() {
    super('GameScene')
  }

  create() {
    console.log('[GameScene] create() called')

    const loadFloorFromState = () => {
      const towerData = (globalThis as Record<string, unknown>)['__towerData'] as {
        floors: Record<string, Floor>
        maps: Record<string, { cls: string; id: string; trigger?: string; doorInfo?: unknown }>
      } | null
      console.log('[GameScene] towerData:', !!towerData)
      if (!towerData) return
      const { state } = gameStore.getState()
      console.log('[GameScene] floorId:', state.floorId)
      if (!state.floorId) return
      const floor = towerData.floors[state.floorId]
      console.log('[GameScene] floor found:', floor?.floorId, 'map rows:', floor?.map?.length)
      if (floor) {
        this.loadFloor(floor)
      }
    }

    // Zustand v4 subscribe listener signature is (state, previousState):
    // first arg is the NEW state, second is the OLD one.
    this.unsubscribers.push(
      gameStore.subscribe((next, _prev) => {
        console.log('[GameScene] Zustand:', next.state.floorId)
        if (next.state.floorId && next.state.floorId !== this.currentFloor?.floorId) {
          loadFloorFromState()
        }
      })
    )

    // Sync hero sprite with store position/direction
    this.unsubscribers.push(
      gameStore.subscribe((next, prev) => {
        if (!this.heroSprite) return
        if (
          prev.state.position.x !== next.state.position.x ||
          prev.state.position.y !== next.state.position.y
        ) {
          this.heroSprite.setPosition(next.state.position.x, next.state.position.y)
        }
        if (prev.state.direction !== next.state.direction) {
          this.heroSprite.setDirection(next.state.direction)
        }
      })
    )

    this.unsubscribers.push(
      gameStore.subscribe((next, prev) => {
        if (next.state.tileOverrides !== prev.state.tileOverrides && this.tileMap) {
          this.rerenderTiles()
        }
        if (
          next.state.floorId === prev.state.floorId &&
          (next.state.position !== prev.state.position ||
            next.state.direction !== prev.state.direction ||
            next.state.tileOverrides !== prev.state.tileOverrides ||
            next.state.collectedTiles !== prev.state.collectedTiles ||
            next.state.flags.pzf !== prev.state.flags.pzf ||
            hasPickaxe(next.state) !== hasPickaxe(prev.state))
        ) {
          this.refreshPickaxeGuide()
        }
      })
    )

    // Set up keyboard input: move with arrows/WASD, confirm dialogs with Enter/Space
    this.keyboardInput = new KeyboardInput(
      this,
      (direction) => {
        this.tryMove(direction)
      },
      () => {
        // Advance dialogs or interact with the tile directly in front of hero.
        this.tryAction()
      }
    )
    this.input.on('pointerdown', this.handlePointerDown, this)

    // Mount DOM UI layer (HP bar, floor name, messages) inside the game container
    const container = (this.game.canvas?.parentElement as HTMLElement | null) ?? document.body
    this.gameLoop = new GameLoop(this, container)

    // Cleanup on scene shutdown
    this.events.once('shutdown', () => {
      this.shutdown()
    })
    this.events.once('destroy', () => {
      this.shutdown()
    })

    // Expose for automated end-to-end testing
    if (typeof window !== 'undefined') {
      ;(window as unknown as Record<string, unknown>).__gameScene = this
      ;(window as unknown as Record<string, unknown>).__gameStore = gameStore
      ;(window as unknown as Record<string, unknown>).__eventMachine = eventMachine
    }

    loadFloorFromState()
  }

  get blocksQuickbar() {
    return Boolean(this.routePrompt?.isOpen || this.enemyGuide?.isVisible() || eventMachine.getState() === 'waiting')
  }

  tryMove(direction: Direction, fromPath = false) {
    if (this.game?.canvas?.closest('.game-screen')?.querySelector('.leave-dialog[open]')) {
      this.cancelPath()
      return
    }
    if (this.routePrompt?.isOpen) return
    if (this.gameLoop?.panelBlocksBoard) {
      this.cancelPath()
      return
    }
    if (!fromPath) this.cancelPath()
    if (gameStore.getState().state.battle) return
    if (this.enemyGuide?.isVisible()) return
    if (eventMachine.getState() === 'waiting') {
      eventMachine.moveChoice(direction)
      return
    }
    if (!this.currentFloor) return
    // Block movement while a modal dialog is open
    if (gameStore.getState().state.ui.modal) return
    const towerData = (globalThis as Record<string, unknown>)['__towerData'] as {
      maps: Record<string, { cls: string; id: string; trigger?: string; doorInfo?: unknown }>
    } | null
    const maps = towerData?.maps ?? {}

    const runtimeFloor = {
      ...this.currentFloor,
      changeFloor: this.getActiveFloorLinks(this.currentFloor),
      map: getRuntimeMap(
        this.currentFloor.floorId,
        this.currentFloor.map,
        gameStore.getState().state,
        maps,
        this.currentFloor.events
      ),
    }
    const previousPosition = { ...gameStore.getState().state.position }
    const moved = moveHero(direction, runtimeFloor, maps)
    if (moved) {
      this.triggerEventsAtHero(previousPosition)
    } else {
      this.tryOpenDoor(direction, maps)
    }
  }

  private routeContext(): RouteContext | null {
    const floor = this.currentFloor
    if (!floor) return null
    const { state } = gameStore.getState()
    const data = (globalThis as Record<string, unknown>).__towerData as {
      maps?: Record<string, RouteMapEntry>
      enemys?: RouteContext['enemies']
      items?: RouteContext['items']
    } | null
    const maps = data?.maps ?? {}
    return {
      state,
      maps,
      items: data?.items,
      enemies: Object.keys(state.enemys).length ? state.enemys : (data?.enemys ?? {}),
      floor: {
        ...floor,
        changeFloor: this.getActiveFloorLinks(floor),
        map: getRuntimeMap(floor.floorId, floor.map, state, maps, floor.events),
      },
    }
  }

  private staffGateProgress(x: number, y: number, floorId: string, id: string, state: RouteContext['state']) {
    if (floorId !== 'MT3' || x !== 7 || y !== 12 || id !== 'specialDoor') return null
    const count = Math.min(4, Math.max(0, Math.floor(Number(state.flags['2F机关']) || 0)))
    return `主塔 2 层机关已激活 ${count}/4`
  }

  navigateToTile(x: number, y: number) {
    if (this.routePrompt?.isOpen || this.gameLoop?.panelBlocksBoard) return false
    const context = this.routeContext()
    if (!context) return false
    const { state, floor, maps } = context
    if (state.battle || state.ui.modal || this.enemyGuide?.isVisible() || eventMachine.getState() === 'waiting')
      return false

    this.cancelPath()
    const targetEntry = maps[String(floor.map[y]?.[x])]
    if (targetEntry?.trigger === 'openDoor' && !floor.changeFloor?.[`${x},${y}`]) {
      const progress = this.staffGateProgress(x, y, floor.floorId, targetEntry.id, state)
      if (progress && !(state.hero.keys.specialKey > 0)) {
        const host = this.game.canvas?.parentElement ?? document.body
        this.routePrompt ??= new RoutePrompt(host)
        this.routePrompt.showClue(progress)
        return false
      }
      const required = getRouteDoorKey(targetEntry, state)
      if (required && (state.hero.keys[required[0]] ?? 0) < required[1]) {
        dispatch({ type: 'SET_UI', ui: { floorMsg: formatKeyRequirement(...required) } })
        return false
      }
    }
    const steps = planSafeRoute(state.position, { x, y }, context)
    if (!steps) {
      const key = findMissingRouteKey(state.position, { x, y }, context)
      dispatch({ type: 'SET_UI', ui: { floorMsg: key ? `${formatKeyRequirement(...key)}（目的地在门后）` : '这里无法到达' } })
      return false
    }
    if (!steps.length) return true
    this.renderPathGuide(state.position, steps)
    const start = () => {
      if (gameStore.getState().state.floorId !== state.floorId) {
        this.cancelPath()
        return
      }
      this.pathQueue = steps
      this.pathTimer = this.time.delayedCall(90, () => this.runNextPathStep())
    }
    const explicitlyAttacking = targetEntry?.cls === 'enemys' || targetEntry?.cls === 'enemy48'
    const risks = summarizeRouteDangers(steps, explicitlyAttacking)
    if (risks.length) {
      const hpRisk = summarizeRouteHp(steps)
      if (hpRisk) risks.unshift(hpRisk)
      const host = this.game.canvas?.parentElement ?? document.body
      this.routePrompt ??= new RoutePrompt(host)
      this.routePrompt.open(risks, (confirmed) => confirmed ? start() : this.cancelPath())
    } else start()
    return true
  }

  private readonly handlePointerDown = (pointer: Phaser.Input.Pointer) => {
    if (!this.currentFloor) return
    const camera = this.cameras.main
    if (
      pointer.x < camera.x ||
      pointer.y < camera.y ||
      pointer.x >= camera.x + camera.width ||
      pointer.y >= camera.y + camera.height
    ) {
      return
    }
    const world = camera.getWorldPoint(pointer.x, pointer.y)
    this.navigateToTile(Math.floor(world.x / TILE_SIZE), Math.floor(world.y / TILE_SIZE))
  }

  private runNextPathStep() {
    this.pathTimer = null
    if (this.game?.canvas?.closest('.game-screen')?.querySelector('.leave-dialog[open]')) {
      this.cancelPath()
      return
    }
    const step = this.pathQueue.shift()
    if (!step || !this.currentFloor) {
      this.clearPathGuide()
      return
    }

    const context = this.routeContext()
    if (!context || !routeStepStillMatches(step, context)) {
      this.cancelPath()
      dispatch({ type: 'SET_UI', ui: { floorMsg: '路线有变化，已停止。请重新点选目的地。' } })
      return
    }
    const before = context.state
    const floorId = before.floorId
    const position = { ...before.position }
    this.tryMove(step.direction, true)
    const after = gameStore.getState().state
    const moved = after.position.x !== position.x || after.position.y !== position.y
    if (
      !moved ||
      after.floorId !== floorId ||
      after.battle ||
      after.ui.modal ||
      step.dangers.some(({ kind }) => kind === 'enemy' || kind === 'event') ||
      eventMachine.getState() === 'waiting'
    ) {
      this.cancelPath()
      return
    }
    if (this.pathQueue.length > 0) {
      this.renderPathGuide(after.position, this.pathQueue)
      this.pathTimer = this.time.delayedCall(105, () => this.runNextPathStep())
    } else {
      this.clearPathGuide()
    }
  }

  private renderPathGuide(start: { x: number; y: number }, points: RouteStep[]) {
    this.clearPathGuide()
    if (points.length === 0) return

    const route = this.add.graphics()
    const center = (coordinate: number) => coordinate * TILE_SIZE + TILE_SIZE / 2

    // A dark outline keeps the route readable on both floor and wall textures.
    route.lineStyle(5, 0x24180f, 0.58)
    route.beginPath()
    route.moveTo(center(start.x), center(start.y))
    for (const point of points) route.lineTo(center(point.x), center(point.y))
    route.strokePath()

    route.lineStyle(2, 0xf2ba54, 0.9)
    route.beginPath()
    route.moveTo(center(start.x), center(start.y))
    for (const point of points) route.lineTo(center(point.x), center(point.y))
    route.strokePath()

    route.fillStyle(0xffd77b, 0.95)
    route.fillCircle(center(start.x), center(start.y), 2)
    for (const point of points) {
      const x = center(point.x)
      const y = center(point.y)
      if (point.dangers.length) {
        route.fillStyle(0x5f1b23, 0.34)
        route.fillRoundedRect(x - 13, y - 13, 26, 26, 4)
        route.lineStyle(2.5, 0xff8374, 1)
        route.strokeRoundedRect(x - 13, y - 13, 26, 26, 4)
      }
      const vector = {
        x: point.direction === 'left' ? -1 : point.direction === 'right' ? 1 : 0,
        y: point.direction === 'up' ? -1 : point.direction === 'down' ? 1 : 0,
      }
      const perpendicular = { x: -vector.y, y: vector.x }
      const tip = { x: x + vector.x * 6, y: y + vector.y * 6 }
      const back = { x: x - vector.x * 4, y: y - vector.y * 4 }
      route.lineStyle(2, 0xffdc83, 0.95)
      route.lineBetween(back.x + perpendicular.x * 4, back.y + perpendicular.y * 4, tip.x, tip.y)
      route.lineBetween(tip.x, tip.y, back.x - perpendicular.x * 4, back.y - perpendicular.y * 4)
    }

    const destination = points.at(-1)!
    const target = this.add.graphics().setPosition(center(destination.x), center(destination.y))
    target.fillStyle(0xf2ba54, 0.16)
    target.fillCircle(0, 0, 13)
    target.lineStyle(2, 0xffdc83, 0.95)
    target.strokeRect(-11, -11, 22, 22)
    target.lineStyle(1, 0x5b381b, 0.95)
    target.strokeRect(-14, -14, 28, 28)

    this.pathGuide = this.add.container(0, 0, [route, target]).setDepth(8)
    this.pathGuideTween = this.tweens.add({
      targets: target,
      alpha: { from: 0.58, to: 1 },
      scale: { from: 0.94, to: 1.06 },
      duration: 360,
      yoyo: true,
      repeat: -1,
    })
  }

  private clearPathGuide() {
    this.pathGuideTween?.remove()
    this.pathGuideTween = null
    this.pathGuide?.destroy(true)
    this.pathGuide = null
  }

  private cancelPath() {
    this.routePrompt?.close()
    this.pathTimer?.remove(false)
    this.pathTimer = null
    this.pathQueue = []
    this.clearPathGuide()
  }

  tryAction() {
    if (this.routePrompt?.isOpen || this.gameLoop?.panelBlocksBoard) return
    if (gameStore.getState().state.battle) return
    if (this.enemyGuide?.isVisible()) return
    if (eventMachine.getState() === 'waiting') {
      eventMachine.resume()
      return
    }
    if (gameStore.getState().state.ui.modal) return
    this.triggerEventsAtFacing()
  }

  /** Trigger the legacy event attached to the tile directly in front of hero. */
  private triggerEventsAtFacing() {
    const { state } = gameStore.getState()
    const target = { ...state.position }
    if (state.direction === 'up') target.y--
    if (state.direction === 'down') target.y++
    if (state.direction === 'left') target.x--
    if (state.direction === 'right') target.x++
    this.triggerEventsAtPosition(target.x, target.y)
  }

  /** Open legacy mota-js doors when the player taps into them. */
  private tryOpenDoor(
    direction: 'up' | 'down' | 'left' | 'right',
    maps: Record<
      string,
      { cls: string; id: string; name?: string; trigger?: string; doorInfo?: unknown }
    >
  ) {
    if (!this.currentFloor) return
    const { state } = gameStore.getState()
    const next = { ...state.position }
    if (direction === 'up') next.y--
    if (direction === 'down') next.y++
    if (direction === 'left') next.x--
    if (direction === 'right') next.x++
    const tileId =
      getRuntimeMap(this.currentFloor.floorId, this.currentFloor.map, state, maps, this.currentFloor.events)[next.y]?.[
        next.x
      ] ?? 0
    const entry = maps[String(tileId)]
    const doorInfo = entry?.doorInfo as { keys?: Record<string, number> } | undefined
    if (!entry || entry.trigger !== 'openDoor' || !doorInfo) return

    const progress = this.staffGateProgress(next.x, next.y, this.currentFloor.floorId, entry.id, state)
    const required = getRouteDoorKey(entry, state)
    if (required && (state.hero.keys[required[0]] ?? 0) < required[1]) {
      dispatch({ type: 'SET_UI', ui: { floorMsg: progress
        ? `${progress}。后面的楼层有回到 2 层的入口。`
        : formatKeyRequirement(required[0], required[1]) } })
      return
    }
    if (required) {
      dispatch({
        type: 'SET_HERO',
        hero: {
          keys: {
            ...state.hero.keys,
            [required[0]]: (state.hero.keys[required[0]] ?? 0) - required[1],
          },
        },
      })
    }

    dispatch({
      type: 'SET_TILE_OVERRIDE',
      floorId: this.currentFloor.floorId,
      x: next.x,
      y: next.y,
      override: { map: 0, hidden: false },
    })
    dispatch({ type: 'SET_UI', ui: { floorMsg: `${entry.name ?? entry.id}已开启` } })
    this.rerenderTiles()
    const afterOpen = this.currentFloor.afterOpenDoor?.[`${next.x},${next.y}`]
    if (afterOpen?.length) {
      eventMachine.start(afterOpen, {
        floorId: this.currentFloor.floorId,
        x: next.x,
        y: next.y,
        eventIndex: 0,
        eventCount: afterOpen.length,
      })
    }
  }

  private getActiveFloorLinks(floor: Floor) {
    const { state } = gameStore.getState()
    return getActiveFloorLinks(floor.changeFloor, floor.events, state.tileOverrides[floor.floorId])
  }

  private triggerEventsAtHero(previousPosition?: { x: number; y: number }) {
    if (!this.currentFloor) return
    const { state } = gameStore.getState()
    const pos = state.position
    const key = `${pos.x},${pos.y}`
    const towerData = (globalThis as Record<string, unknown>)['__towerData'] as {
      main: { floorIds: string[] }
      floors: Record<string, Floor>
      maps: Record<string, { cls: string; id: string; doorInfo?: unknown }>
      items: Record<string, unknown>
      enemys: Record<string, unknown>
    } | null

    // Trigger changeFloor (stairs) — resolve :next/:before and missing loc
    const changeFloor = this.getActiveFloorLinks(this.currentFloor)[key]
    if (changeFloor) {
      const resolved = this.resolveChangeFloor(changeFloor)
      if (resolved) {
        eventMachine.start([{ type: 'changeFloor', ...resolved }], {
          floorId: this.currentFloor.floorId,
          x: pos.x,
          y: pos.y,
          eventIndex: 0,
          eventCount: 1,
        })
      }
      return
    }

    // Trigger tile events (items, enemies, npcs)
    const handledByFloorEvent = this.triggerEventsAtPosition(pos.x, pos.y)
    if (handledByFloorEvent) return

    // Step-on interactions: pick up items, fight enemies
    if (!towerData) return
    const tileId =
      getRuntimeMap(this.currentFloor.floorId, this.currentFloor.map, state, towerData.maps, this.currentFloor.events)[
        pos.y
      ]?.[pos.x] ?? 0
    const entry = towerData.maps[String(tileId)]
    if (!entry) return

    const result = interactWithTile(
      this.currentFloor.floorId,
      pos.x,
      pos.y,
      tileId,
      towerData.maps,
      towerData.items as never,
      towerData.enemys as never
    )

    if (result) {
      if (result.kind === 'enemy' && !result.consumed && previousPosition) {
        dispatch({ type: 'SET_POSITION', position: previousPosition })
      }
      if (result.message) dispatch({ type: 'SET_UI', ui: { floorMsg: result.message } })
      if (result.consumed && result.kind === 'enemy') {
        const afterBattle = [
          ...(result.afterBattle ?? []),
          ...(this.currentFloor.afterBattle?.[`${pos.x},${pos.y}`] ?? []),
        ]
        if (afterBattle?.length) {
          eventMachine.start(afterBattle as Event[], {
            floorId: this.currentFloor.floorId,
            x: pos.x,
            y: pos.y,
            eventIndex: 0,
            eventCount: afterBattle.length,
          })
        }
      }
      this.rerenderTiles()
      this.runAutoEvents()
    }
  }

  /**
   * Resolve a changeFloor entry: expand :next/:before floorId aliases and
   * fill in the landing position when `loc` is missing (matching the
   * original mota-js behaviour of honoring its declared destination stair).
   */
  private resolveChangeFloor(
    changeFloor: Record<string, unknown>
  ): { floorId: string; loc?: [number, number] } | null {
    const towerData = (globalThis as Record<string, unknown>)['__towerData'] as {
      main: { floorIds: string[] }
      floors: Record<string, Floor>
    } | null
    if (!towerData || !this.currentFloor) return null

    const floorIds = towerData.main.floorIds
    const currentIdx = floorIds.indexOf(this.currentFloor.floorId)
    let nextFloorId = changeFloor.floorId as string
    if (nextFloorId === ':next') nextFloorId = floorIds[currentIdx + 1]
    else if (nextFloorId === ':before') nextFloorId = floorIds[currentIdx - 1]

    if (!nextFloorId || !towerData.floors[nextFloorId]) {
      console.warn(
        '[GameScene] cannot resolve changeFloor target:',
        changeFloor.floorId,
        'from',
        this.currentFloor.floorId
      )
      return null
    }

    const loc = changeFloor.loc as [number, number] | undefined
    if (loc && Array.isArray(loc) && loc.length === 2) {
      return { floorId: nextFloorId, loc: [loc[0] as number, loc[1] as number] }
    }

    const target = towerData.floors[nextFloorId]
    const landing = resolveStairLanding(target, changeFloor.stair as string | undefined, target.map)
    if (landing) {
      return { floorId: nextFloorId, loc: landing }
    }
    // Fallback: keep current position
    return { floorId: nextFloorId }
  }

  /** Re-render the tile layer, skipping tiles that were picked up / cleared. */
  private rerenderTiles() {
    if (!this.currentFloor) return
    const { state } = gameStore.getState()
    const maps =
      (
        (globalThis as Record<string, unknown>)['__towerData'] as {
          maps?: Record<string, { id: string }>
        } | null
      )?.maps ?? {}
    const runtimeMap = getRuntimeMap(this.currentFloor.floorId, this.currentFloor.map, state, maps, this.currentFloor.events)
    const runtimeBgMap = getRuntimeLayer(
      this.currentFloor.floorId,
      'bgmap',
      this.currentFloor.bgmap,
      state
    ).map((row) => row.map((value) => resolveRuntimeTileValue(value, maps)))
    const runtimeFgMap = getRuntimeLayer(
      this.currentFloor.floorId,
      'fgmap',
      this.currentFloor.fgmap,
      state
    ).map((row) => row.map((value) => resolveRuntimeTileValue(value, maps)))
    const collected = state.collectedTiles[this.currentFloor.floorId] ?? []
    this.tileMap.render(
      runtimeMap,
      runtimeBgMap,
      runtimeFgMap,
      this.currentFloor.defaultGround || null,
      collected,
      getTileOpacities(this.currentFloor.floorId, state),
      getStairPoints(this.getActiveFloorLinks(this.currentFloor))
    )
    // Keep hero above freshly added tiles
    this.heroSprite?.container.setDepth(10)
  }

  private refreshPickaxeGuide() {
    this.pickaxeGuide?.clear()
    const floor = this.currentFloor
    const { state } = gameStore.getState()
    if (!floor || floor.floorId !== state.floorId || !hasPickaxe(state)) return
    const maps =
      (globalThis as { __towerData?: { maps?: Record<string, { cls: string; id: string; canBreak?: boolean }> } })
        .__towerData?.maps ?? {}
    const hints = pickaxeHints(
      { state, maps, map: getRuntimeMap(floor.floorId, floor.map, state, maps, floor.events) },
      getTileOpacities(floor.floorId, state)
    )
    if (!hints.length) return
    this.pickaxeGuide ??= this.add.graphics().setDepth(6)
    for (const { x, y, facing } of hints) {
      const px = x * TILE_SIZE
      const py = y * TILE_SIZE
      // An irregular fracture, not a full-tile glow. Dark edges keep it readable on light walls.
      for (const [width, color, alpha] of [[4, 0x241612, 0.95], [2, 0xffe3a3, facing ? 1 : 0.72]]) {
        this.pickaxeGuide.lineStyle(width, color, alpha)
        this.pickaxeGuide.lineBetween(px + 11, py + 7, px + 15, py + 13)
        this.pickaxeGuide.lineBetween(px + 15, py + 13, px + 12, py + 18)
        this.pickaxeGuide.lineBetween(px + 12, py + 18, px + 18, py + 24)
        this.pickaxeGuide.lineBetween(px + 15, py + 13, px + 21, py + 11)
      }
    }
  }

  /** Evaluate legacy autoEvent entries after a stable gameplay state change. */
  private runAutoEvents() {
    if (!this.currentFloor) return
    const autoEvent = this.currentFloor.autoEvent as unknown as
      Record<string, Record<string, unknown>> | undefined
    if (!autoEvent) return
    const { state } = gameStore.getState()
    const candidates: Array<{
      key: string
      x: number
      y: number
      index: string
      data: Event[]
      condition: string
      multiExecute: boolean
      priority: number
    }> = []

    for (const [key, entries] of Object.entries(autoEvent)) {
      const location = /^(\d+),(\d+)$/.exec(key)
      if (!location) continue
      const x = Number(location[1])
      const y = Number(location[2])
      for (const [index, rawValue] of Object.entries(entries ?? {})) {
        if (!rawValue || typeof rawValue !== 'object') continue
        const raw = rawValue as Record<string, unknown>
        if (!Array.isArray(raw.data)) continue
        candidates.push({
          key,
          x,
          y,
          index,
          data: raw.data as Event[],
          condition: String(raw.condition ?? 'false'),
          multiExecute: raw.multiExecute === true,
          priority: Number(raw.priority) || 0,
        })
      }
    }

    candidates.sort((a, b) => b.priority - a.priority)
    for (const candidate of candidates) {
      const firedKey = `__autoEvent:${this.currentFloor.floorId}:${candidate.key}:${candidate.index}`
      if (!candidate.multiExecute && state.flags[firedKey]) continue
      if (!Boolean(evaluate(candidate.condition, {
        floorId: this.currentFloor.floorId,
        x: candidate.x,
        y: candidate.y,
      }))) continue

      if (!candidate.multiExecute) dispatch({ type: 'SET_FLAG', name: firedKey, value: true })
      eventMachine.start(candidate.data, {
        floorId: this.currentFloor.floorId,
        // Legacy commands without loc act on the auto-event's owning cell.
        x: candidate.x,
        y: candidate.y,
        eventIndex: 0,
        eventCount: candidate.data.length,
      })
    }
  }

  shutdown() {
    console.log('[GameScene] shutdown')
    this.unsubscribers.forEach((unsub) => unsub())
    this.unsubscribers = []
    this.keyboardInput?.destroy()
    this.keyboardInput = null
    this.input.off('pointerdown', this.handlePointerDown, this)
    this.cancelPath()
    this.routePrompt?.destroy()
    this.routePrompt = null
    this.enemyGuide?.hide()
    this.enemyGuide = null
    this.pickaxeGuide?.destroy()
    this.pickaxeGuide = null
    this.gameLoop?.stop()
    this.gameLoop = null
    if (typeof window !== 'undefined') {
      const globals = window as unknown as Record<string, unknown>
      if (globals.__gameScene === this) globals.__gameScene = undefined
    }
  }

  private triggerEventsAtPosition(x: number, y: number): boolean {
    if (!this.currentFloor) return false
    const key = `${x},${y}`
    const override = gameStore.getState().state.tileOverrides[this.currentFloor.floorId]?.[key]
    if (override?.hidden) return false
    const tileEvents = (
      this.currentFloor.events as
        Record<string, Event[] | { data?: Event[]; enable?: boolean; trigger?: string }> | undefined
    )?.[key]
    const events = Array.isArray(tileEvents) ? tileEvents : tileEvents?.data
    if (!isRuntimeFloorEventEnabled(tileEvents, override) || !events?.length) return false
    eventMachine.start(events, {
      floorId: this.currentFloor.floorId,
      x,
      y,
      eventIndex: 0,
      eventCount: events.length,
    })
    // A synchronous tile event can change the flags that unlock an auto-event.
    if (eventMachine.getState() === 'idle' && gameStore.getState().state.floorId === this.currentFloor.floorId) {
      this.runAutoEvents()
    }
    return true
  }

  useItem(itemId: string, targetFloorId?: string) {
    this.cancelPath()
    if (!this.currentFloor) return
    const { state } = gameStore.getState()
    if (state.battle || state.ui.modal || eventMachine.getState() === 'waiting') {
      dispatch({ type: 'SET_UI', ui: { floorMsg: '当前状态不能使用道具' } })
      return
    }
    const count = Math.max(
      Number(state.values[`item:${itemId}`]) || 0,
      state.hero.items.includes(itemId) ? 1 : 0
    )
    if (count <= 0) {
      dispatch({ type: 'SET_UI', ui: { floorMsg: '行囊中没有这个道具' } })
      return
    }

    const towerData = (globalThis as Record<string, unknown>)['__towerData'] as {
      main: { floorIds: string[] }
      floors: Record<string, Floor>
      maps: Record<
        string,
        { cls: string; id: string; canBreak?: boolean; name?: string; canPass?: boolean }
      >
      items: Record<string, { name?: string; text?: string; cls?: string }>
      enemys: Record<string, Enemy & { notBomb?: boolean; afterBattle?: Event[] }>
    } | null
    if (!towerData) return

    if (itemId === 'fly' && targetFloorId === undefined) {
      if (!canFlyFrom({ state, floors: towerData.floors })) {
        dispatch({ type: 'SET_UI', ui: { floorMsg: '当前楼层禁止传送离开' } })
        return
      }
      const choices = getFlyDestinations({
        state,
        floorIds: towerData.main.floorIds,
        floors: towerData.floors,
      })
      if (choices.length === 0) {
        dispatch({ type: 'SET_UI', ui: { floorMsg: '还没有可传送的已探索楼层' } })
        return
      }
      const floorChoice = (id: string) => ({
        id,
        label: towerData.floors[id]?.title || towerData.floors[id]?.name || id,
      })
      const indices = new Map(towerData.main.floorIds.map((id, index) => [id, index]))
      const currentIndex = indices.get(state.floorId) ?? 0
      const distance = (id: string) => Math.abs((indices.get(id) ?? currentIndex) - currentIndex)
      const destinations = choices.sort((a, b) => distance(a) - distance(b)).map(floorChoice)
      this.gameLoop?.showFlyPicker(floorChoice(state.floorId), destinations, (id) => {
        if (gameStore.getState().state.floorId !== state.floorId) return
        // Confirm through the same resolver, so permission and landing rules remain authoritative.
        this.useItem(itemId, id)
      })
      return
    }

    const runtimeMap = getRuntimeMap(
      this.currentFloor.floorId,
      this.currentFloor.map,
      state,
      towerData.maps,
      this.currentFloor.events
    )
    const result = resolveItemUse(itemId, {
      state,
      map: runtimeMap,
      maps: towerData.maps,
      enemys: towerData.enemys,
      items: towerData.items,
      floorIds: towerData.main.floorIds,
      floors: towerData.floors,
      targetFloorId,
    })
    dispatch({ type: 'SET_UI', ui: { floorMsg: result.message } })
    if (!result.ok || !result.effect) return

    if (result.effect.type === 'show-enemy-guide') {
      this.showCurrentFloorEnemies(runtimeMap, towerData.maps, towerData.enemys)
      return
    }

    if (result.effect.type === 'hero-patch') {
      dispatch({ type: 'SET_HERO', hero: result.effect.hero })
      for (const [name, value] of Object.entries(result.effect.flags ?? {})) {
        dispatch({ type: 'SET_FLAG', name, value })
      }
      for (const removeItemId of result.effect.removeItems ?? []) {
        dispatch({ type: 'REMOVE_ITEM', itemId: removeItemId })
      }
      if (result.consume) dispatch({ type: 'REMOVE_ITEM', itemId })
      return
    }

    if (result.effect.type === 'change-floor') {
      const currentIndex = towerData.main.floorIds.indexOf(state.floorId)
      const targetIndex = result.effect.direction
        ? result.effect.direction === 'up'
          ? currentIndex + 1
          : currentIndex - 1
        : -1
      const targetFloorId = result.effect.floorId ?? towerData.main.floorIds[targetIndex]
      const targetFloor = targetFloorId ? towerData.floors[targetFloorId] : undefined
      if (!targetFloor) {
        dispatch({ type: 'SET_UI', ui: { floorMsg: '当前没有可以到达的楼层' } })
        return
      }

      const destinationStair = result.effect.direction
        ? result.effect.direction === 'up'
          ? 'downFloor'
          : 'upFloor'
        : undefined
      const landing =
        (itemId === 'fly'
          ? resolveStairLanding(targetFloor, 'flyPoint', targetFloor.map)
          : undefined) ?? resolveStairLanding(targetFloor, destinationStair, targetFloor.map)
      const samePositionIsEmpty = targetFloor.map[state.position.y]?.[state.position.x] === 0
      const fallback: { x: number; y: number } | undefined = samePositionIsEmpty
        ? state.position
        : targetFloor.map.reduce<{ x: number; y: number } | undefined>((found, row, y) => {
            if (found) return found
            const x = row.findIndex((tile) => tile === 0)
            return x >= 0 ? { x, y } : undefined
          }, undefined)
      const position: { x: number; y: number } | undefined = landing
        ? { x: landing[0], y: landing[1] }
        : fallback
          ? fallback
          : undefined
      if (!position) {
        dispatch({ type: 'SET_UI', ui: { floorMsg: '目标楼层没有安全落脚点' } })
        return
      }
      if (result.consume) dispatch({ type: 'REMOVE_ITEM', itemId })
      dispatch({
        type: 'ENTER_FLOOR',
        floorId: targetFloorId,
        position,
        direction: state.direction,
      })
      return
    }

    if (result.effect.type === 'clear-flags') {
      for (const flag of result.effect.flags)
        dispatch({ type: 'SET_FLAG', name: flag, value: false })
      if (result.consume) dispatch({ type: 'REMOVE_ITEM', itemId })
      return
    }

    if (result.effect.type === 'teleport') {
      dispatch({ type: 'SET_POSITION', position: result.effect.position })
      if (result.consume) dispatch({ type: 'REMOVE_ITEM', itemId })
      this.rerenderTiles()
      this.runAutoEvents()
      return
    }

    const followUpEvents: Event[] = []
    for (const position of result.effect.tiles) {
      const tileId = runtimeMap[position.y]?.[position.x]
      const entry = tileId === undefined ? undefined : towerData.maps[String(tileId)]
      if (entry?.id && (entry.cls === 'enemys' || entry.cls === 'enemy48')) {
        followUpEvents.push(...(towerData.enemys[entry.id]?.afterBattle ?? []))
        followUpEvents.push(
          ...(this.currentFloor.afterBattle?.[`${position.x},${position.y}`] ?? [])
        )
      }
      dispatch({
        type: 'SET_TILE_OVERRIDE',
        floorId: this.currentFloor.floorId,
        x: position.x,
        y: position.y,
        override: { map: 0, hidden: true },
      })
      dispatch({
        type: 'COLLECT_TILE',
        floorId: this.currentFloor.floorId,
        x: position.x,
        y: position.y,
      })
    }
    if (result.consume) dispatch({ type: 'REMOVE_ITEM', itemId })
    this.rerenderTiles()

    if (followUpEvents.length > 0) {
      eventMachine.start(followUpEvents, {
        floorId: this.currentFloor.floorId,
        x: state.position.x,
        y: state.position.y,
        eventIndex: 0,
        eventCount: followUpEvents.length,
      })
    }
    // Bombs run the enemies' afterBattle scripts first. Those scripts may complete a seal.
    this.runAutoEvents()
  }

  getNearbyThreat() {
    const floor = this.currentFloor
    if (!floor) return undefined
    if (!floorPalette(floor.floorId)) return null
    const { state } = gameStore.getState()
    if (state.battle || state.ui.modal || this.enemyGuide?.isVisible()) return null
    const tower = (globalThis as Record<string, unknown>).__towerData as {
      maps: Record<string, { id: string; cls: string }>
      enemys: Record<string, Enemy>
    } | undefined
    if (!tower) return null
    const map = getRuntimeMap(floor.floorId, floor.map, state, tower.maps, floor.events)
    const candidates = adjacentTargets(state.position, state.direction).flatMap((point) => {
      const entry = tower.maps[String(map[point.y]?.[point.x])]
      if (!entry || !['enemys', 'enemy48'].includes(entry.cls)) return []
      const enemy = tower.enemys[entry.id]
      return enemy ? [{ enemy, facing: point.facing }] : []
    })
    const target = candidates.find((candidate) => candidate.facing) ??
      (candidates.length === 1 ? candidates[0] : undefined)
    if (!target) return null
    const enemy = state.enemys[target.enemy.id] ?? target.enemy
    const result = previewBattle(enemy)
    const fatalAfterBattle = result.outcome === 'victory' &&
      [19, 29].some((special) => hasSpecial(enemy, special))
    return { name: enemy.name, ...describeThreat(result, fatalAfterBattle) }
  }

  private showCurrentFloorEnemies(
    runtimeMap: Array<Array<number | string | null>>,
    maps: Record<string, { cls?: string; id?: string }>,
    enemies: Record<string, Enemy>
  ) {
    const visibleEnemies: EnemyGuideEntry[] = []
    const seen = new Set<string>()
    for (const row of runtimeMap) {
      for (const tileId of row) {
        const entry = tileId === null ? undefined : maps[String(tileId)]
        if (!entry?.id || seen.has(entry.id) || (entry.cls !== 'enemys' && entry.cls !== 'enemy48'))
          continue
        const enemy = enemies[entry.id]
        if (!enemy) continue
        seen.add(entry.id)
        const preview = previewBattle(enemy)
        visibleEnemies.push({
          id: entry.id,
          name: enemy.name,
          hp: enemy.hp,
          atk: enemy.atk,
          def: enemy.def,
          money: enemy.money,
          exp: enemy.exp,
          damage: preview.damage,
          outcome: preview.outcome,
          hints: getEnemyGuideHints(enemy, gameStore.getState().state.hero, preview),
        })
      }
    }
    // The game board uses touch-action:none for drag/tap input. Keep the
    // guide outside it so touch scrolling is handled natively.
    const host = this.game.canvas?.closest<HTMLElement>('.game-screen') ?? document.body
    this.enemyGuide ??= new EnemyGuide(host)
    this.enemyGuide.showFloor(visibleEnemies)
  }

  loadFloor(floor: Floor) {
    console.log('[GameScene] loadFloor', floor.floorId)
    this.cancelPath()
    this.enemyGuide?.hide()
    this.currentFloor = floor
    const previousState = gameStore.getState().state
    const firstVisit = !(previousState.visitedFloors ?? []).includes(floor.floorId)
    if (firstVisit) {
      gameStore.getState().dispatch({ type: 'MARK_FLOOR_VISITED', floorId: floor.floorId })
    }
    if (this.tileMap) {
      this.tileMap.destroy()
    }
    if (this.heroSprite) {
      this.heroSprite.destroy()
    }

    // Set up camera with actual floor dimensions
    const w = floor.width || floor.map[0]?.length || 13
    const h = floor.height || floor.map.length || 13
    this.cameraSystem = new CameraSystem(this, w, h)

    this.tileMap = new TileMapLayer(this, floor.floorId)
    const state = gameStore.getState().state
    const maps =
      (
        (globalThis as Record<string, unknown>)['__towerData'] as {
          maps?: Record<string, { id: string }>
        } | null
      )?.maps ?? {}
    const runtimeMap = getRuntimeMap(floor.floorId, floor.map, state, maps, floor.events)
    const runtimeBgMap = getRuntimeLayer(floor.floorId, 'bgmap', floor.bgmap, state).map((row) =>
      row.map((value) => resolveRuntimeTileValue(value, maps))
    )
    const runtimeFgMap = getRuntimeLayer(floor.floorId, 'fgmap', floor.fgmap, state).map((row) =>
      row.map((value) => resolveRuntimeTileValue(value, maps))
    )
    const collected = state.collectedTiles[floor.floorId] ?? []
    this.tileMap.render(
      runtimeMap,
      runtimeBgMap,
      runtimeFgMap,
      floor.defaultGround || null,
      collected,
      getTileOpacities(floor.floorId, state),
      getStairPoints(this.getActiveFloorLinks(floor))
    )
    this.refreshPickaxeGuide()
    console.log('[GameScene] TileMapLayer done, rows:', floor.map.length)

    const { state: latestState } = gameStore.getState()
    this.heroSprite = new HeroSprite(this, latestState.position.x, latestState.position.y)
    this.heroSprite.setDirection(latestState.direction)
    this.cameraSystem.follow(this.heroSprite.container as Phaser.GameObjects.GameObject)
    console.log('[GameScene] HeroSprite done')

    // Trigger firstArrive only once; revisiting uses eachArrive.
    const arrivalEvents = firstVisit ? floor.firstArrive : floor.eachArrive
    if (arrivalEvents && arrivalEvents.length > 0) {
      eventMachine.start(arrivalEvents as Event[], {
        floorId: floor.floorId,
        x: latestState.position.x,
        y: latestState.position.y,
        eventIndex: 0,
        eventCount: arrivalEvents.length,
      })
    }
    this.runAutoEvents()
  }

  changeFloor(
    nextFloor: Floor,
    position: { x: number; y: number },
    direction: 'up' | 'down' | 'left' | 'right'
  ) {
    this.cameraSystem.fadeOut(300).once('camerafadeoutcomplete', () => {
      dispatch({ type: 'ENTER_FLOOR', floorId: nextFloor.floorId, position, direction })
      this.cameraSystem.fadeIn(300)
    })
  }
}
