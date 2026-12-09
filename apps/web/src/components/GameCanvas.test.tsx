import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { dispatch, gameStore } from '@modern-mota/core'
import { GameCanvas } from './GameCanvas'

const { saveGame, canSaveGame } = vi.hoisted(() => ({
  saveGame: vi.fn(() => true),
  canSaveGame: vi.fn(
    (state: { battle: unknown; ui: { modal: string | null } }) => !state.battle && !state.ui.modal
  ),
}))

vi.mock('@modern-mota/render', () => ({
  createGame: vi.fn(() => ({ destroy: vi.fn() })),
  saveGame,
  listSaves: () => [null, null, null],
  loadGame: () => null,
  canSaveGame,
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  saveGame.mockReset().mockReturnValue(true)
  vi.useRealTimers()
  delete (window as unknown as { __gameScene?: unknown }).__gameScene
})

beforeEach(() => {
  dispatch({ type: 'RESET' })
  // jsdom doesn't implement the top layer; Chromium E2E covers native dialog behavior.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
      },
    },
  })
})

describe('GameCanvas', () => {
  it('saves the current run from an in-game button', () => {
    render(<GameCanvas onBackToMenu={vi.fn()} onRestart={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /保存游戏/i }))
    fireEvent.click(screen.getByRole('button', { name: '存档 1' }))

    expect(saveGame).toHaveBeenCalledWith(0, gameStore.getState().state)
    expect(screen.getByText('已保存')).toBeVisible()
  })

  it('blocks saving while a dialog is open and explains why', () => {
    dispatch({ type: 'SET_UI', ui: { modal: '当前对话' } })
    render(<GameCanvas onBackToMenu={vi.fn()} onRestart={vi.fn()} />)

    const saveButton = screen.getByRole('button', { name: /保存游戏/i })
    expect(saveButton).toBeDisabled()
    expect(screen.getByText('请结束当前对话后再保存')).toBeVisible()
    fireEvent.click(saveButton)
    expect(saveGame).not.toHaveBeenCalled()
    dispatch({ type: 'SET_UI', ui: { modal: null } })
  })

  it('repeats mobile movement while a direction button is held', () => {
    vi.useFakeTimers()
    const tryMove = vi.fn()
    ;(window as unknown as { __gameScene?: { tryMove: typeof tryMove } }).__gameScene = {
      tryMove,
    }
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    })
    render(<GameCanvas onBackToMenu={vi.fn()} onRestart={vi.fn()} />)
    const right = screen.getByRole('button', { name: '向右移动' })

    fireEvent.pointerDown(right, { pointerId: 1 })
    expect(tryMove).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(180)
    expect(tryMove).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(180)
    expect(tryMove).toHaveBeenCalledTimes(4)

    fireEvent.pointerUp(right, { pointerId: 1 })
    vi.advanceTimersByTime(500)
    expect(tryMove).toHaveBeenCalledTimes(4)
  })

  it('warns about unsaved movement and stays in the game if cancelled', () => {
    const back = vi.fn()
    render(<GameCanvas onBackToMenu={back} onRestart={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '保存游戏' }))
    fireEvent.click(screen.getByRole('button', { name: '存档 1' }))
    act(() => dispatch({ type: 'SET_POSITION', position: { x: 7, y: 6 } }))
    fireEvent.click(screen.getByRole('button', { name: '返回主菜单' }))

    expect(screen.getByRole('dialog', { name: '有未保存的进度' })).toBeVisible()
    expect(back).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '继续游戏' }))

    expect(screen.queryByRole('dialog', { name: '有未保存的进度' })).toBeNull()
    expect(gameStore.getState().state.position).toEqual({ x: 7, y: 6 })
    expect(back).not.toHaveBeenCalled()
  })

  it('only leaves via save and return after successfully saving', () => {
    const back = vi.fn()
    render(<GameCanvas onBackToMenu={back} onRestart={vi.fn()} />)
    act(() => dispatch({ type: 'SET_HERO', hero: { money: 10 } }))
    fireEvent.click(screen.getByRole('button', { name: '返回主菜单' }))
    saveGame.mockReturnValueOnce(false)
    const saveAndBack = screen.getByRole('button', { name: '保存并返回' })
    fireEvent.click(saveAndBack)
    fireEvent.click(screen.getByRole('button', { name: '存档 1' }))
    expect(screen.getByRole('alert')).toHaveTextContent('没有保存成功')
    expect(back).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '存档 1' }))
    expect(saveGame).toHaveBeenLastCalledWith(0, gameStore.getState().state)
    expect(back).toHaveBeenCalledOnce()
  })

  it('discards only when asked and leaves with no prompt if already saved', () => {
    const back = vi.fn()
    render(<GameCanvas onBackToMenu={back} onRestart={vi.fn()} />)
    act(() => dispatch({ type: 'SET_POSITION', position: { x: 7, y: 6 } }))
    fireEvent.click(screen.getByRole('button', { name: '返回主菜单' }))
    fireEvent.click(screen.getByRole('button', { name: '不保存返回' }))
    expect(saveGame).not.toHaveBeenCalled()
    expect(back).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '保存游戏' }))
    fireEvent.click(screen.getByRole('button', { name: '存档 1' }))
    fireEvent.click(screen.getByRole('button', { name: '返回主菜单' }))
    expect(back).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog', { name: '有未保存的进度' })).toBeNull()
  })
})
