// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { createInitialState } from '@modern-mota/core'
import { Quickbar } from './quickbar.js'

describe('map quickbar', () => {
  it('shows normal key counts immediately, rarer keys only when held, and never triggers a key', () => {
    const host = document.createElement('aside')
    const use = vi.fn()
    const rail = new Quickbar(host, use)
    const hero = createInitialState('MT1', 0, 0).hero
    rail.update({ ...hero, items: [], keys: { yellowKey: 101, blueKey: 0, redKey: 1 } }, {}, false)
    expect(host.querySelector('[aria-label="黄钥匙 101 把"]')?.textContent?.trim()).toBe('99+')
    expect(host.querySelector('[aria-label="蓝钥匙 0 把"]')).not.toBeNull()
    expect(host.querySelector('[title="铁钥匙"]')).toBeNull()
    expect(host.querySelectorAll('button:not([hidden])')).toHaveLength(0)
    host.querySelector<HTMLElement>('[title="黄钥匙"]')!.click()
    expect(use).not.toHaveBeenCalled()

    rail.update({ ...hero, items: ['MagicKey'], keys: { steelKey: 1 } }, {}, false)
    expect(host.querySelector('[aria-label="铁钥匙 1 把"]')).not.toBeNull()
    expect(host.querySelector('[aria-label="魔法钥匙 1 把"]')).not.toBeNull()
  })

  it('shortcuts only reusable book and teleporter and disables them while a panel is active', () => {
    const host = document.createElement('aside')
    const use = vi.fn()
    const rail = new Quickbar(host, use)
    const hero = { ...createInitialState('MT1', 0, 0).hero, items: ['book', 'bomb'] }
    const book = host.querySelector<HTMLButtonElement>('[data-quick-item=book]')!
    const fly = host.querySelector<HTMLButtonElement>('[data-quick-item=fly]')!
    rail.update(hero, { 'item:fly': 1 }, true)
    expect(book.hidden).toBe(false)
    expect(fly.hidden).toBe(false)
    expect(host.querySelector('[data-quick-item=bomb]')).toBeNull()
    book.click()
    expect(use).not.toHaveBeenCalled()
    rail.update(hero, { 'item:fly': 1 }, false)
    book.click()
    fly.click()
    expect(use.mock.calls).toEqual([['book'], ['fly']])
    rail.destroy()
    expect(host.children).toHaveLength(0)
  })
})
