import Phaser from 'phaser'
import type { Direction } from '@modern-mota/core'

export type MoveCallback = (direction: Direction) => void
export type ActionCallback = () => void

const KEY_REPEAT_GUARD_MS = 180
const HOLD_DELAY_MS = 180
const HOLD_REPEAT_MS = 90

export function acceptKeydown(
  event: Pick<KeyboardEvent, 'key' | 'repeat'>,
  pressedKeys: Set<string>,
  acceptedAt: Map<string, number>,
  now: number
) {
  if (event.repeat || pressedKeys.has(event.key)) return false
  const previous = acceptedAt.get(event.key)
  if (previous !== undefined && now - previous < KEY_REPEAT_GUARD_MS) return false
  pressedKeys.add(event.key)
  acceptedAt.set(event.key, now)
  return true
}

// DOM KeyboardEvent.key uses a literal space (Space is the physical code).
function normalizeKey(key: string): string {
  return key === ' ' || key === 'Spacebar' ? 'Space' : key
}

const KEY_MAP: Record<string, Direction> = {
  up: 'up',
  w: 'up',
  W: 'up',
  ArrowUp: 'up',
  down: 'down',
  s: 'down',
  S: 'down',
  ArrowDown: 'down',
  left: 'left',
  a: 'left',
  A: 'left',
  ArrowLeft: 'left',
  right: 'right',
  d: 'right',
  D: 'right',
  ArrowRight: 'right',
}

export class KeyboardInput {
  private scene: Phaser.Scene
  private onMove: MoveCallback
  private onAction: ActionCallback | null = null
  private actionKeys = ['Space', 'Enter', 'z', 'Z']
  private pressedKeys = new Set<string>()
  private acceptedAt = new Map<string, number>()
  private holdTimers = new Map<
    string,
    { delay: ReturnType<typeof setTimeout>; repeat: ReturnType<typeof setInterval> | null }
  >()
  private readonly handleBlur = () => this.stopAllHolds()

  constructor(scene: Phaser.Scene, onMove: MoveCallback, onAction?: ActionCallback) {
    this.scene = scene
    this.onMove = onMove
    if (onAction) this.onAction = onAction
    this.setup()
  }

  private setup() {
    this.scene.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      const key = normalizeKey(event.key)
      const direction = KEY_MAP[key]
      if (!direction && !(this.onAction && this.actionKeys.includes(key))) return
      event.preventDefault()
      if (
        !acceptKeydown(
          { key, repeat: event.repeat },
          this.pressedKeys,
          this.acceptedAt,
          performance.now()
        )
      )
        return
      if (direction) {
        this.onMove(direction)
        this.startHold(key, direction)
      } else {
        this.onAction?.()
      }
    })
    this.scene.input.keyboard?.on('keyup', (event: KeyboardEvent) => {
      const key = normalizeKey(event.key)
      this.pressedKeys.delete(key)
      this.stopHold(key)
    })
    if (typeof window !== 'undefined') window.addEventListener('blur', this.handleBlur)
  }

  private startHold(key: string, direction: Direction) {
    this.stopHold(key)
    const delay = setTimeout(() => {
      this.onMove(direction)
      const active = this.holdTimers.get(key)
      if (!active || !this.pressedKeys.has(key)) return
      active.repeat = setInterval(() => this.onMove(direction), HOLD_REPEAT_MS)
    }, HOLD_DELAY_MS)
    this.holdTimers.set(key, { delay, repeat: null })
  }

  private stopHold(key: string) {
    const active = this.holdTimers.get(key)
    if (!active) return
    clearTimeout(active.delay)
    if (active.repeat) clearInterval(active.repeat)
    this.holdTimers.delete(key)
  }

  private stopAllHolds() {
    for (const key of this.holdTimers.keys()) this.stopHold(key)
    this.pressedKeys.clear()
  }

  enable() {}
  disable() {}
  destroy() {
    this.scene.input.keyboard?.off('keydown')
    this.scene.input.keyboard?.off('keyup')
    this.stopAllHolds()
    this.acceptedAt.clear()
    if (typeof window !== 'undefined') window.removeEventListener('blur', this.handleBlur)
  }
}
