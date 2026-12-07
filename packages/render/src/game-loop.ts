import { gameStore, dispatch, type BattleSnapshot } from '@modern-mota/core'
import type { GameScene } from './scene-transition.js'
import { UiLayer } from './ui/layer.js'
import { Hud } from './hud.js'
import { BattleOverlay } from './battle-overlay.js'
import { FlyPicker, type FlyFloor } from './ui/fly-picker.js'
import { Quickbar } from './ui/quickbar.js'

const FLOOR_MSG_TIMEOUT = 3500

export class GameLoop {
  private uiLayer: UiLayer
  private hud: Hud
  private flyPicker: FlyPicker
  private quickbar?: Quickbar
  private battleOverlay: BattleOverlay
  private pendingBattle: BattleSnapshot | null = null
  private unsubscribe: () => void
  private running: boolean = false
  private lastMsg = ''
  private lastMsgAt = 0
  private lastSnapshot: ReturnType<typeof gameStore.getState>['state'] | undefined

  constructor(
    private readonly scene: GameScene,
    container: HTMLElement
  ) {
    this.uiLayer = new UiLayer(container)
    this.hud = new Hud(container, (itemId) => {
      if (itemId === 'fly') this.hud.dismissCompactInventory()
      scene.useItem(itemId)
    })
    this.battleOverlay = new BattleOverlay(container)
    this.flyPicker = new FlyPicker(container)
    const quickbarHost = container.parentElement?.querySelector<HTMLElement>('[data-mota-quickbar]')
    if (quickbarHost) this.quickbar = new Quickbar(quickbarHost, (id) => {
      const { state } = gameStore.getState()
      if (!this.panelBlocksBoard && !this.scene.blocksQuickbar && !this.pendingBattle && !state.ui.modal && !state.battle && state.hero.hp > 0) {
        scene.useItem(id)
      }
    })
    this.unsubscribe = gameStore.subscribe((next, prev) => {
      const { state } = next
      if (prev.state.floorId !== state.floorId) {
        this.pendingBattle = null
        this.battleOverlay.cancel()
      }
      if (state.battle && state.battle !== prev.state.battle) this.pendingBattle = state.battle
    })
    this.running = true
    this.tick()
  }

  get panelBlocksBoard() {
    return this.hud.blocksBoard || this.flyPicker.isOpen || this.battleOverlay.isPresenting
  }

  showFlyPicker(origin: FlyFloor, floors: FlyFloor[], onConfirm: (id: string) => void) {
    this.flyPicker.open(origin, floors, onConfirm)
  }

  private tick = () => {
    if (!this.running) return
    this.update()
    requestAnimationFrame(this.tick)
  }

  private update() {
    const { state } = gameStore.getState()
    const { hero, ui, floorId, battle } = state

    this.uiLayer.updateHero(hero, floorId)
    this.uiLayer.updateStatus(hero, state.flags, floorId)
    if (this.lastSnapshot !== state) {
      const threat = this.scene.getNearbyThreat?.()
      this.uiLayer.updateThreat(threat ?? null)
      // Scene creation draws the first UI frame before the loaded floor exists.
      if (threat !== undefined) this.lastSnapshot = state
    }
    const presented = battle ?? this.pendingBattle
    this.pendingBattle = null
    this.battleOverlay.update(
      presented,
      hero,
      presented ? state.enemys[presented.enemyId] : undefined,
      !battle && presented !== null
    )

    // Show current floor name (e.g. 魔塔 0 层 / 第 1 层)
    const towerData = (globalThis as Record<string, unknown>)['__towerData'] as {
      floors: Record<string, { name?: string; title?: string }>
      items?: Record<string, { cls?: string; name?: string; text?: string }>
    } | null
    // The backpack is a common HUD, not part of the two-floor art pilot.
    this.hud.update(hero, towerData?.items, state.values, state.flags, true)
    this.quickbar?.update(hero, state.values, Boolean(ui.modal || battle || this.panelBlocksBoard || this.scene.blocksQuickbar || hero.hp <= 0))
    const floor = towerData?.floors?.[floorId]
    this.uiLayer.updateFloorName(floor?.name || floorId)

    // Modal dialog (NPC conversations) — stays until player confirms
    if (ui.modal) {
      this.uiLayer.showModal(ui.modal)
      this.lastMsg = ''
    } else {
      this.uiLayer.hideModal()
    }

    // Floor message box with auto-hide after a few seconds
    if (ui.floorMsg) {
      if (ui.floorMsg !== this.lastMsg) {
        this.lastMsg = ui.floorMsg
        this.lastMsgAt = Date.now()
      }
      this.uiLayer.showMessage(ui.floorMsg)
      if (Date.now() - this.lastMsgAt > FLOOR_MSG_TIMEOUT) {
        dispatch({ type: 'SET_UI', ui: { floorMsg: null } })
      }
    } else {
      this.lastMsg = ''
      this.uiLayer.hideMessage()
    }
  }

  stop() {
    this.running = false
    this.unsubscribe()
    this.uiLayer.destroy()
    this.quickbar?.destroy()
    this.flyPicker.destroy()
    this.hud.destroy()
    this.battleOverlay.destroy()
  }
}
