import type { EquipmentView, InventoryGroup, InventoryItemView } from '../item-catalog.js'
import { itemIcon } from './item-icon.js'
import { renderKeyIcons } from './keys.js'

const MAGIC_KEY = 'MagicKey'

type Filter = 'all' | InventoryGroup
const FILTERS: ReadonlyArray<[Filter, string]> = [
  ['all', '全部'],
  ['consumable', '消耗'],
  ['permanent', '常驻'],
  ['equipment', '装备'],
]

export class InventoryGrid {
  private readonly keys: HTMLElement
  private readonly magicKeyButton: HTMLButtonElement
  private readonly list: HTMLElement
  private readonly detail: HTMLElement
  private readonly layout: HTMLElement
  private items: InventoryItemView[] = []
  private slots = new Map<string, string>()
  private filter: Filter = 'all'
  private selected?: string
  private keyMarkup = ''

  constructor(
    private readonly host: HTMLElement,
    private readonly onUse: (id: string) => void
  ) {
    host.classList.add('mota-hud__items--grid')
    host.innerHTML = `
      <div class="mota-bag__keys" role="group" aria-label="钥匙栏">
        <span>钥匙</span><div></div>
        <button type="button" data-item-select="${MAGIC_KEY}" class="mota-bag__magic-key" aria-pressed="false" hidden>${itemIcon(MAGIC_KEY, 16)}<span>魔法钥匙</span></button>
      </div>
      <div class="mota-bag__filters" role="group" aria-label="物品分类">
        ${FILTERS.map(([key, label]) => `<button type="button" data-bag-filter="${key}" aria-pressed="${key === 'all'}">${label}</button>`).join('')}
      </div>
      <div class="mota-bag__layout">
        <div class="mota-bag__scroll" role="group" aria-label="物品格子"></div>
        <div class="mota-bag__detail" role="region" aria-label="道具详情" tabindex="-1"></div>
      </div>
    `
    this.keys = host.querySelector('.mota-bag__keys > div')!
    this.magicKeyButton = host.querySelector('.mota-bag__magic-key')!
    this.list = host.querySelector('.mota-bag__scroll')!
    this.detail = host.querySelector('.mota-bag__detail')!
    this.layout = host.querySelector('.mota-bag__layout')!
    host.addEventListener('click', this.onClick)
    this.render()
  }

  updateKeys(counts: Record<string, number>) {
    const markup = renderKeyIcons(counts)
    if (this.keyMarkup === markup) return
    this.keyMarkup = markup
    this.keys.innerHTML = markup
  }

  updateItems(items: InventoryItemView[], equipped: EquipmentView[]) {
    const active = document.activeElement as HTMLButtonElement | null
    const restoreFocus =
      active !== null &&
      this.host.contains(active) &&
      (active.hasAttribute('data-item-select') || this.detail.contains(active))
    const focusedId = active?.dataset.itemSelect ?? this.selected
    this.slots = new Map(equipped.map(({ id, slot }) => [id, slot]))
    const owned = new Set(items.map(({ id }) => id))
    this.items = [
      ...items,
      ...equipped
        .filter(({ id }) => !owned.has(id))
        .map(({ id, name, description }): InventoryItemView => ({
          id,
          name,
          description,
          count: 1,
          category: '装备',
          group: 'equipment',
          usable: false,
          availability: 'passive',
        })),
    ]
    this.render()
    if (restoreFocus) this.focusTile(focusedId)
  }

  private visibleItems() {
    return this.items.filter(
      ({ id, group }) => id !== MAGIC_KEY && (this.filter === 'all' || group === this.filter)
    )
  }

  private currentItem() {
    return this.selected === MAGIC_KEY
      ? this.items.find(({ id }) => id === MAGIC_KEY)
      : this.visibleItems().find(({ id }) => id === this.selected)
  }

  private tiles() {
    return Array.from(this.list.querySelectorAll<HTMLButtonElement>('button[data-item-select]'))
  }

  private focusTile(id?: string) {
    const tiles = this.tiles()
    const target =
      (id === MAGIC_KEY && !this.magicKeyButton.hidden ? this.magicKeyButton : undefined) ??
      tiles.find(({ dataset }) => dataset.itemSelect === id) ??
      tiles[0] ??
      this.host.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
    target?.focus({ preventScroll: true })
  }

  private render() {
    const before = this.list.scrollTop
    const items = this.visibleItems()
    this.magicKeyButton.hidden = !this.items.some(({ id }) => id === MAGIC_KEY)
    if (!this.currentItem()) this.selected = undefined
    const grid = document.createElement('div')
    grid.className = 'mota-bag__grid'
    for (const item of items) {
      const tile = document.createElement('button')
      tile.type = 'button'
      tile.className = `mota-bag__tile${item.usable ? ' mota-bag__tile--usable' : ''}`
      tile.dataset.itemSelect = item.id
      tile.title = item.name
      tile.innerHTML = `<span class="mota-item-well">${itemIcon(item.id, 32)}</span>`
      const name = document.createElement('span')
      name.className = 'mota-bag__tile-name'
      name.textContent = item.name
      tile.append(name)
      if (item.count > 1) {
        const count = document.createElement('small')
        count.className = 'mota-bag__count'
        count.textContent = `×${item.count}`
        tile.append(count)
      }
      grid.append(tile)
    }
    this.list.replaceChildren(grid)
    if (!items.length) {
      const empty = document.createElement('p')
      empty.className = 'mota-bag__empty'
      empty.textContent = this.filter === 'all' ? '背包还是空的' : '没有这类物品'
      this.list.append(empty)
    }
    this.renderDetail()
    this.list.scrollTop = before
  }

  private renderDetail() {
    const item = this.currentItem()
    for (const tile of this.tiles()) {
      tile.setAttribute('aria-pressed', String(!!item && tile.dataset.itemSelect === item.id))
    }
    this.magicKeyButton.setAttribute('aria-pressed', String(item?.id === MAGIC_KEY))
    this.layout.classList.toggle('mota-bag__layout--selected', Boolean(item))
    if (!item) {
      this.detail.innerHTML = '<p class="mota-bag__hint">点选一个物品查看详情</p>'
      return
    }
    this.detail.innerHTML = `
      <div class="mota-bag__detail-head">
        <div class="mota-item-well">${itemIcon(item.id, 24)}</div>
        <div><strong></strong><small></small></div>
        <button type="button" class="mota-bag__dismiss" data-bag-dismiss aria-label="收起道具详情">×</button>
      </div>
      <p class="mota-bag__description"></p>
      ${item.usable ? `<button type="button" class="mota-bag__use" data-bag-use>${item.group === 'equipment' ? '装备' : '使用'}</button>` : ''}
    `
    this.detail.querySelector('strong')!.textContent = item.name
    const equipped = this.slots.get(item.id)
    const label = equipped
      ? `已装备 · ${equipped}`
      : item.group === 'equipment'
        ? '装备'
        : item.category
    this.detail.querySelector('small')!.textContent = `${label} · 持有 ${item.count}`
    this.detail.querySelector('p')!.textContent = item.description
  }

  private readonly onClick = (event: Event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button')
    if (!button || !this.host.contains(button)) return
    const filter = FILTERS.find(([key]) => key === button.dataset.bagFilter)?.[0]
    if (filter) {
      if (this.filter === filter) return
      this.filter = filter
      for (const option of this.host.querySelectorAll<HTMLButtonElement>('[data-bag-filter]')) {
        option.setAttribute('aria-pressed', String(option.dataset.bagFilter === filter))
      }
      this.list.scrollTop = 0
      this.render()
    } else if (button.dataset.itemSelect !== undefined) {
      this.selected = button.dataset.itemSelect
      this.renderDetail()
      if (button !== this.magicKeyButton) {
        const tile = button.getBoundingClientRect()
        const clip = this.list.getBoundingClientRect()
        if (tile.bottom > clip.bottom) this.list.scrollTop += tile.bottom - clip.bottom
        else if (tile.top < clip.top) this.list.scrollTop -= clip.top - tile.top
      }
      if (event instanceof MouseEvent && event.detail === 0) {
        this.detail.focus({ preventScroll: true })
      }
    } else if (button.hasAttribute('data-bag-dismiss')) {
      const id = this.selected
      this.selected = undefined
      this.renderDetail()
      this.focusTile(id)
    } else if (button.hasAttribute('data-bag-use')) {
      const item = this.currentItem()
      if (item?.usable) this.onUse(item.id)
    }
  }

  destroy() {
    this.host.removeEventListener('click', this.onClick)
    this.host.classList.remove('mota-hud__items--grid')
    this.host.replaceChildren()
  }
}
