import { useEffect, useRef, useState } from 'react'
import type React from 'react'
import {
  canSaveGame,
  createGame,
  listSaves,
  loadGame,
  saveGame,
  type SaveSlot,
} from '@modern-mota/render'
import { eventMachine, gameStore, type Direction, type GameState } from '@modern-mota/core'
import { SaveSlotsDialog, type RunAssist } from './SaveSlotsDialog'
import { useGameState } from './useGameState'
import '../styles/leave-dialog.css'

interface Props {
  onBackToMenu: () => void
  onRestart: () => void
}

function progressSnapshot({
  battle: _battle,
  ui: _ui,
  direction: _direction,
  ...state
}: GameState) {
  return JSON.stringify(state)
}

export function GameCanvas({ onBackToMenu, onRestart }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const leaveDialogRef = useRef<HTMLDialogElement>(null)
  const gameRef = useRef<ReturnType<typeof createGame> | null>(null)
  const moveHoldRef = useRef<{
    delay: ReturnType<typeof setTimeout>
    repeat: ReturnType<typeof setInterval> | null
  } | null>(null)
  const [saveNotice, setSaveNotice] = useState<string | null>(null)
  const [savePicker, setSavePicker] = useState<{
    leave: boolean
    slots: (SaveSlot | null)[]
  } | null>(null)
  const gameState = useGameState()
  const savedProgressRef = useRef<string | null>(null)
  if (savedProgressRef.current === null) savedProgressRef.current = progressSnapshot(gameState)

  useEffect(() => {
    if (!containerRef.current) return

    const game = createGame(containerRef.current)
    gameRef.current = game

    return () => {
      if (moveHoldRef.current) {
        clearTimeout(moveHoldRef.current.delay)
        if (moveHoldRef.current.repeat) clearInterval(moveHoldRef.current.repeat)
        moveHoldRef.current = null
      }
      game.destroy(true)
    }
  }, [])

  const moveFromTouch = (direction: Direction) => {
    const scene = (
      window as unknown as { __gameScene?: { tryMove?: (direction: Direction) => void } }
    ).__gameScene
    scene?.tryMove?.(direction)
  }

  const actionFromTouch = () => {
    const scene = (window as unknown as { __gameScene?: { tryAction?: () => void } }).__gameScene
    scene?.tryAction?.()
  }

  const preventTouchScroll = (event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const stopMoveHold = () => {
    const active = moveHoldRef.current
    if (!active) return
    clearTimeout(active.delay)
    if (active.repeat) clearInterval(active.repeat)
    moveHoldRef.current = null
  }

  const startMoveHold = (direction: Direction, event: React.PointerEvent<HTMLButtonElement>) => {
    preventTouchScroll(event)
    stopMoveHold()
    event.currentTarget.setPointerCapture(event.pointerId)
    moveFromTouch(direction)
    const delay = setTimeout(() => {
      moveFromTouch(direction)
      const active = moveHoldRef.current
      if (!active) return
      active.repeat = setInterval(() => moveFromTouch(direction), 90)
    }, 180)
    moveHoldRef.current = { delay, repeat: null }
  }

  const saveCurrentGame = (id: number, expected?: SaveSlot | null) => {
    const current = gameStore.getState().state
    if (!canSaveGame(current, eventMachine.getState())) {
      setSaveNotice(current.ui.modal ? '请结束当前对话后再保存' : '当前状态无法保存，请稍后再试')
      return false
    }
    const previous = loadGame(id)
    if ((previous?.timestamp ?? null) !== (expected?.timestamp ?? null)) {
      setSavePicker((old) => old && { ...old, slots: listSaves() })
      return false
    }
    const saved = saveGame(id, current)
    if (saved) savedProgressRef.current = progressSnapshot(current)
    setSaveNotice(saved ? '已保存' : '保存失败')
    return saved
  }

  const requestBackToMenu = () => {
    const current = gameStore.getState().state
    if (
      progressSnapshot(current) === savedProgressRef.current &&
      canSaveGame(current, eventMachine.getState())
    ) {
      onBackToMenu()
      return
    }
    stopMoveHold()
    leaveDialogRef.current?.showModal()
  }

  const openSavePicker = (leave = false) => {
    stopMoveHold()
    leaveDialogRef.current?.close()
    setSavePicker({ leave, slots: listSaves() })
  }

  const grantRunAssist = (resource: RunAssist) => {
    const current = gameStore.getState().state
    if (!canSaveGame(current, eventMachine.getState())) return false
    const { hero } = current
    if (resource === 'keys') {
      const keys = { ...hero.keys }
      for (const key of ['yellowKey', 'blueKey', 'redKey', 'greenKey'] as const) {
        keys[key] = (keys[key] ?? 0) + 3
      }
      gameStore.getState().dispatch({ type: 'SET_HERO', hero: { keys } })
    } else {
      gameStore
        .getState()
        .dispatch({ type: 'SET_HERO', hero: { [resource]: hero[resource] + 100 } })
    }
    return true
  }

  const saveAllowed = canSaveGame(gameState, eventMachine.getState())
  const displayedSaveNotice = saveAllowed
    ? saveNotice === '已保存' && progressSnapshot(gameState) !== savedProgressRef.current
      ? null
      : saveNotice
    : gameState.ui.modal
      ? '请结束当前对话后再保存'
      : '当前状态无法保存，请稍后再试'

  return (
    <div className="game-screen">
      <div className="game-container" ref={containerRef} />
      <aside className="mota-quickbar" data-mota-quickbar aria-label="地图快捷栏" />
      <div className="mobile-controls" aria-label="手机操作">
        <div className="mobile-dpad" aria-label="方向控制">
          <button
            aria-label="向上移动"
            onPointerDown={(event) => startMoveHold('up', event)}
            onPointerUp={stopMoveHold}
            onPointerCancel={stopMoveHold}
            onLostPointerCapture={stopMoveHold}
          >
            ▲
          </button>
          <button
            aria-label="向左移动"
            onPointerDown={(event) => startMoveHold('left', event)}
            onPointerUp={stopMoveHold}
            onPointerCancel={stopMoveHold}
            onLostPointerCapture={stopMoveHold}
          >
            ◀
          </button>
          <button
            aria-label="向下移动"
            onPointerDown={(event) => startMoveHold('down', event)}
            onPointerUp={stopMoveHold}
            onPointerCancel={stopMoveHold}
            onLostPointerCapture={stopMoveHold}
          >
            ▼
          </button>
          <button
            aria-label="向右移动"
            onPointerDown={(event) => startMoveHold('right', event)}
            onPointerUp={stopMoveHold}
            onPointerCancel={stopMoveHold}
            onLostPointerCapture={stopMoveHold}
          >
            ▶
          </button>
        </div>
        <button
          className="mobile-action"
          aria-label="确认或继续"
          onPointerDown={(event) => {
            preventTouchScroll(event)
            actionFromTouch()
          }}
        >
          A
        </button>
      </div>
      <div className="game-hud-top">
        <button className="back-btn" aria-label="返回主菜单" onClick={requestBackToMenu}>
          ←
        </button>
        <button
          className="save-btn"
          aria-label="保存游戏"
          onClick={() => openSavePicker()}
          disabled={!saveAllowed}
          title={saveAllowed ? '保存当前进度' : '请结束当前对话或战斗后再保存'}
        >
          保存
        </button>
        {displayedSaveNotice && <span className="save-notice">{displayedSaveNotice}</span>}
      </div>
      <dialog
        ref={leaveDialogRef}
        className="leave-dialog"
        aria-labelledby="leave-title"
        aria-describedby="leave-description"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h2 id="leave-title">有未保存的进度</h2>
        <p id="leave-description">
          {saveAllowed
            ? '现在返回会丢失上次保存之后的进度。'
            : '请先结束当前对话或战斗，再保存进度。直接返回会丢失本次未保存的进度。'}
        </p>
        <div className="leave-dialog__actions">
          <button type="button" autoFocus onClick={() => leaveDialogRef.current?.close()}>
            继续游戏
          </button>
          <button type="button" disabled={!saveAllowed} onClick={() => openSavePicker(true)}>
            保存并返回
          </button>
          <button
            type="button"
            onClick={() => {
              leaveDialogRef.current?.close()
              onBackToMenu()
            }}
          >
            不保存返回
          </button>
        </div>
      </dialog>
      {savePicker && (
        <SaveSlotsDialog
          mode="save"
          slots={savePicker.slots}
          onClose={() => setSavePicker(null)}
          onGrantAssist={savePicker.leave ? undefined : grantRunAssist}
          onSelect={(id, expected) => {
            if (!saveCurrentGame(id, expected)) return false
            const { leave } = savePicker
            setSavePicker(null)
            if (leave) onBackToMenu()
            return true
          }}
        />
      )}
      {gameState.hero.hp <= 0 && (
        <div
          className="death-overlay"
          role="dialog"
          aria-labelledby="death-title"
          aria-modal="true"
        >
          <div className="death-panel">
            <p className="death-panel__eyebrow">RUN ENDED</p>
            <h2 id="death-title">挑战失败</h2>
            <p>勇者已经倒下。本次挑战已经结束，你可以立即从主塔入口重新开始。</p>
            <div className="death-panel__actions">
              <button className="death-panel__restart" onClick={onRestart}>
                重新开始
              </button>
              <button onClick={onBackToMenu}>返回主菜单</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
