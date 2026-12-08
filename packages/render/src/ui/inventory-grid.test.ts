// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { InventoryGrid } from './inventory-grid.js'
import type { InventoryItemView } from '../item-catalog.js'

const item = (
  id: string,
  name: string,
  group: InventoryItemView['group'],
  usable: boolean
): InventoryItemView => ({
  id,
  name,
  group,
  usable,
  category: '道具',
  count: 1,
  description: '道具说明',
  availability: usable ? 'usable' : 'passive',
})

describe('inventory grid', () => {
  it('keeps keys across categories and only uses a consumable from its details', () => {
    const host = document.body.appendChild(document.createElement('section'))
    const used: string[] = []
    const grid = new InventoryGrid(host, (id) => used.push(id))
    const click = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!.click()
    const water = item('superPotion', '圣灵水', 'consumable', true)
    const passive = item('cross', '十字架', 'permanent', false)
    const sword = { id: 'sword1', name: '铁剑', description: '已装备的剑', slot: '武器' }
    grid.updateKeys({ redKey: 2 })
    grid.updateItems([water, passive, item('MagicKey', '魔法钥匙', 'permanent', false)], [sword])
    const rail = host.querySelector('[aria-label="红钥匙 2 把"]')
    expect(rail).not.toBeNull()
    click('.mota-bag__keys [data-item-select="MagicKey"]')
    expect(host.querySelector('.mota-bag__detail')?.textContent).toContain('魔法钥匙')
    expect(host.querySelector('.mota-bag__grid [data-item-select="MagicKey"]')).toBeNull()
    click('[data-bag-filter="permanent"]')
    expect(host.querySelector('[data-item-select="superPotion"]')).toBeNull()
    click('[data-item-select="cross"]')
    expect(host.querySelector('.mota-bag__detail')?.textContent).toContain('十字架')
    expect(host.querySelector('[data-bag-use]')).toBeNull()
    expect(host.querySelector('[aria-label="红钥匙 2 把"]')).toBe(rail)
    click('[data-bag-filter="equipment"]')
    click('[data-item-select="sword1"]')
    expect(host.querySelector('.mota-bag__detail')?.textContent).toContain('已装备 · 武器')
    click('[data-bag-filter="consumable"]')
    click('[data-item-select="superPotion"]')
    expect(used).toEqual([])
    click('[data-bag-use]')
    expect(used).toEqual(['superPotion'])
    grid.updateItems([passive], [sword])
    expect(host.querySelector('[data-bag-use]')).toBeNull()
    grid.destroy()
    host.remove()
  })

  it('requires an explicit equip action after inspecting an owned item', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const used: string[] = []
    const grid = new InventoryGrid(host, (id) => used.push(id))
    grid.updateItems([item('I357', '攻击魔杖', 'equipment', true)], [])
    host.querySelector<HTMLButtonElement>('[data-bag-filter="equipment"]')!.click()
    host.querySelector<HTMLButtonElement>('[data-item-select="I357"]')!.click()
    expect(used).toEqual([])
    const equip = host.querySelector<HTMLButtonElement>('[data-bag-use]')!
    expect(equip.textContent).toBe('装备')
    equip.click()
    expect(used).toEqual(['I357'])
    grid.updateItems([item('I357', '攻击魔杖', 'equipment', false)], [
      { id: 'I357', name: '攻击魔杖', description: '', slot: '神器' },
    ])
    expect(host.querySelector('[data-bag-use]')).toBeNull()
    grid.destroy()
    host.remove()
  })
})
