import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Settings } from './Settings'

describe('Settings', () => {
  afterEach(cleanup)
  it('does not expose controls that are not connected to runtime systems', () => {
    render(<Settings onClose={vi.fn()} />)

    expect(screen.getByRole('heading', { name: '游戏设置' })).toBeVisible()
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.getByText(/音频功能开发中/)).toBeVisible()
    expect(screen.getByText(/小地图功能开发中/)).toBeVisible()
  })

  it('persists the quick battle preference across reopening settings', () => {
    localStorage.clear()
    const view = render(<Settings onClose={vi.fn()} />)
    const option = screen.getByRole('checkbox', { name: '快速结算' })
    expect(option).not.toBeChecked()
    fireEvent.click(option)
    expect(option).toBeChecked()
    view.unmount()
    render(<Settings onClose={vi.fn()} />)
    expect(screen.getByRole('checkbox', { name: '快速结算' })).toBeChecked()
    localStorage.clear()
  })
})
