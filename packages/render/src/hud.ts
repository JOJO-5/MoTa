import type { HeroSnapshot } from '@modern-mota/core'
import { itemIcon } from './ui/item-icon.js'
import { formatKeyCounts, renderKeyIcons } from './ui/keys.js'
import { buildInventoryView, type ItemDefinition } from './item-catalog.js'
import { InventoryGrid } from './ui/inventory-grid.js'

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

export class Hud {
  private container: HTMLElement
  private identityEl: HTMLElement
  private vitalityEl: HTMLElement
  private statsEl: HTMLElement
  private keysEl: HTMLElement
  private equipmentEl: HTMLElement
  private itemsEl: HTMLElement
  private inventoryToggle: HTMLButtonElement
  private body: HTMLElement
  private scroll: HTMLElement
  private character: HTMLElement
  private tabs: HTMLElement
  private closeButton: HTMLButtonElement
  private backdrop: HTMLElement
  private pilot = false
  private bag?: InventoryGrid
  private lastInventorySignature = ''

  constructor(
    host: HTMLElement = document.body,
    private readonly onUseItem: (itemId: string) => void = () => undefined
  ) {
    this.container = document.createElement('aside')
    this.container.className = 'mota-hud'
    this.container.setAttribute('aria-label', '勇者档案')
    this.container.innerHTML = `
      <button class="mota-hud__toggle" type="button" aria-expanded="false" aria-controls="mota-inventory-panel" aria-label="打开勇者行囊">
        <span aria-hidden="true">✦</span><b>行囊</b>
      </button>
      <div class="mota-hud__backdrop" aria-hidden="true" hidden></div>
      <div class="mota-hud__body" id="mota-inventory-panel" role="region" aria-label="勇者行囊">
        <div class="mota-hud__toolbar" hidden>
          <div class="mota-hud__views" role="group" aria-label="行囊视图">
            <button type="button" data-view="items" aria-pressed="true">道具</button>
            <button type="button" data-view="character" aria-pressed="false">角色</button>
          </div>
          <button type="button" class="mota-hud__close" aria-label="关闭行囊">✕</button>
        </div>
        <div class="mota-hud__scroll">
        <div class="mota-hud__character">
        <div class="mota-hud__ornament" aria-hidden="true"></div>
        <header class="mota-hud__header">
          <div class="mota-hud__portrait" role="img" aria-label="勇者菲利安"></div>
          <div class="mota-hud__identity"></div>
        </header>
        <div class="mota-hud__vitality"></div>
        <div class="mota-hud__stats"></div>
        <section class="mota-hud__section mota-hud__keys"></section>
        <section class="mota-hud__section mota-hud__equipment"></section>
        </div>
        <section class="mota-hud__section mota-hud__items"></section>
        </div>
      </div>
    `
    host.appendChild(this.container)

    this.identityEl = this.container.querySelector('.mota-hud__identity') as HTMLElement
    this.vitalityEl = this.container.querySelector('.mota-hud__vitality') as HTMLElement
    this.statsEl = this.container.querySelector('.mota-hud__stats') as HTMLElement
    this.keysEl = this.container.querySelector('.mota-hud__keys') as HTMLElement
    this.equipmentEl = this.container.querySelector('.mota-hud__equipment') as HTMLElement
    this.itemsEl = this.container.querySelector('.mota-hud__items') as HTMLElement
    this.inventoryToggle = this.container.querySelector('.mota-hud__toggle') as HTMLButtonElement
    this.body = this.container.querySelector('.mota-hud__body')!
    this.scroll = this.container.querySelector('.mota-hud__scroll')!
    this.character = this.container.querySelector('.mota-hud__character')!
    this.tabs = this.container.querySelector('.mota-hud__toolbar')!
    this.closeButton = this.container.querySelector('.mota-hud__close')!
    this.backdrop = this.container.querySelector('.mota-hud__backdrop')!
    this.tabs.addEventListener('click', this.handleToolbarClick)
    this.backdrop.addEventListener('click', this.closePanel)
    this.body.addEventListener('keydown', this.handlePanelKey)
    this.inventoryToggle.addEventListener('keydown', this.handleToggleKey)
    this.inventoryToggle.addEventListener('click', this.handleToggle)
    this.itemsEl.addEventListener('click', this.handleItemClick)
  }

  get blocksBoard() {
    return this.pilot && this.isOpen && this.inventoryToggle.getClientRects().length > 0
  }

  dismissCompactInventory() {
    if (this.isOpen && this.inventoryToggle.getClientRects().length) this.closePanel()
  }

  private get isOpen() {
    return this.container.classList.contains('mota-hud--open')
  }

  private setExpanded(expanded: boolean) {
    this.container.classList.toggle('mota-hud--open', expanded)
    this.backdrop.hidden = !expanded || !this.pilot
    this.inventoryToggle.setAttribute('aria-expanded', String(expanded))
    this.inventoryToggle.setAttribute('aria-label', expanded ? '关闭勇者行囊' : '打开勇者行囊')
    const label = this.inventoryToggle.querySelector('b')
    if (label) label.textContent = expanded ? '收起' : '行囊'
  }

  private readonly handleToggle = () => {
    const expanded = !this.isOpen
    this.setExpanded(expanded)
    if (expanded && this.pilot) {
      this.tabs.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    }
  }

  private readonly closePanel = () => {
    this.setExpanded(false)
    this.inventoryToggle.focus()
  }

  private readonly handleToggleKey = (event: KeyboardEvent) => {
    if (this.pilot && ['Enter', ' ', 'Spacebar'].includes(event.key)) event.stopPropagation()
  }

  private readonly handlePanelKey = (event: KeyboardEvent) => {
    if (!this.pilot) return
    // The game listens on window; keep panel keys local, including native button activation.
    event.stopPropagation()
    if (!this.blocksBoard) return
    if (event.key === 'Escape') {
      event.preventDefault()
      this.closePanel()
    } else if (event.key === 'Tab') {
      const focusable = Array.from(this.body.querySelectorAll<HTMLButtonElement>('button')).filter(
        (button) => !button.disabled && button.getClientRects().length > 0
      )
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
  }

  private readonly handleToolbarClick = (event: Event) => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('button')
    if (target === this.closeButton) this.closePanel()
    else if (target?.dataset.view) this.setView(target.dataset.view === 'character')
  }

  private setView(character: boolean) {
    this.character.hidden = character === false
    this.itemsEl.hidden = character
    this.scroll.classList.toggle('mota-hud__scroll--bag', !character)
    for (const button of this.tabs.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      button.setAttribute(
        'aria-pressed',
        String(button.dataset.view === (character ? 'character' : 'items'))
      )
    }
    this.scroll.scrollTop = 0
  }

  private readonly handleItemClick = (event: Event) => {
    const target = event.target as Element | null
    const button = target?.closest<HTMLButtonElement>('button[data-item-id]')
    if (!button || !this.itemsEl.contains(button)) return
    this.activateItem(button.dataset.itemId ?? '')
  }

  private readonly activateItem = (id: string) => {
    if (this.blocksBoard) this.closePanel()
    else if (
      document.activeElement instanceof HTMLElement &&
      this.itemsEl.contains(document.activeElement)
    )
      document.activeElement.blur() // Return keyboard controls to the board after using an item.
    this.onUseItem(id)
  }

  update(
    hero: HeroSnapshot,
    itemDefinitions: Record<string, ItemDefinition> = {},
    values: Record<string, number> = {},
    flags: Record<string, unknown> = {},
    pilot = false
  ) {
    if (this.pilot !== pilot) {
      this.pilot = pilot
      this.container.classList.toggle('mota-hud--pilot', pilot)
      this.tabs.hidden = !pilot
      this.setExpanded(false)
      if (pilot) this.setView(false)
      else {
        this.bag?.destroy()
        this.bag = undefined
        this.character.hidden = false
        this.itemsEl.hidden = false
        this.scroll.classList.remove('mota-hud__scroll--bag')
      }
      this.lastInventorySignature = ''
    }
    const hpPct = Math.max(0, Math.min(100, (hero.hp / Math.max(1, hero.hpMax)) * 100))
    const manaPct = Math.max(0, Math.min(100, (hero.mana / Math.max(1, hero.manaMax)) * 100))
    const doubleSlashActive = flags.skill === 1 || flags.skill === true
    this.identityEl.innerHTML = `
      <span class="mota-hud__eyebrow">HERO DOSSIER</span>
      <strong>勇者档案</strong>
      <small>菲利安 · LEVEL ${hero.level}</small>
    `
    this.vitalityEl.innerHTML = `
      ${
        pilot
          ? `<div class="mota-hud__vitality-label"><span>当前生命</span><b>${hero.hp.toLocaleString('en-US')}</b></div>`
          : `<div class="mota-hud__vitality-label"><span>生命值</span><b>${hero.hp} / ${hero.hpMax}</b></div>
          <div class="mota-hud__hp-track"><i class="mota-hud__hp-fill" style="width:${hpPct}%"></i></div>`
      }

      <div class="mota-hud__vitality-label mota-hud__mana-label"><span>魔力</span><b>${hero.mana} / ${hero.manaMax}</b></div>
      <div class="mota-hud__mana-track"><i class="mota-hud__mana-fill" style="width:${manaPct}%"></i></div>
      <div class="mota-hud__skill-state ${doubleSlashActive ? 'is-active' : ''}">
        <span>主动技能 · 二倍斩</span><b>${doubleSlashActive ? '已开启' : '未开启'}</b>
      </div>
    `
    this.statsEl.innerHTML = `
      <div class="mota-hud__stat"><span>攻击</span><strong>${hero.atk}</strong><em>ATK</em></div>
      <div class="mota-hud__stat"><span>防御</span><strong>${hero.def}</strong><em>DEF</em></div>
      <div class="mota-hud__stat"><span>魔防</span><strong>${hero.mdef}</strong><em>MDEF</em></div>
      <div class="mota-hud__stat"><span>金币</span><strong>${hero.money}</strong><em>GOLD</em></div>
      <div class="mota-hud__stat"><span>经验</span><strong>${hero.exp}</strong><em>EXP</em></div>
      <div class="mota-hud__stat"><span>等级</span><strong>${hero.level}</strong><em>LEVEL</em></div>
    `
    this.keysEl.innerHTML = `
      <span class="mota-hud__section-label">钥匙环 <i>KEYRING</i></span>
      ${pilot ? renderKeyIcons(hero.keys, true) : `<span class="mota-hud__key">${formatKeyCounts(hero.keys)}</span>`}
    `
    if (pilot) {
      this.bag ??= new InventoryGrid(this.itemsEl, this.activateItem)
      this.bag.updateKeys(hero.keys)
    }
    const inventory = buildInventoryView(hero, values, itemDefinitions)
    if (pilot) {
      const order = { usable: 0, passive: 1, unavailable: 2 } as const
      inventory.items.sort((a, b) => order[a.availability] - order[b.availability])
    }
    const signature = JSON.stringify(inventory)
    if (signature !== this.lastInventorySignature) {
      this.lastInventorySignature = signature
      this.equipmentEl.innerHTML = `
        <span class="mota-hud__section-label">当前装备 <i>LOADOUT</i></span>
        <div class="mota-hud__equipment-list">
          ${
            inventory.equipment.length
              ? inventory.equipment
                  .map(
                    (item) => `
                      <div class="mota-hud__equipment-card">
                        ${pilot ? `<div class="mota-item-well">${itemIcon(item.id, 24)}</div>` : ''}
                        <span>${escapeHtml(item.slot)}</span>
                        <div><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.description)}</small></div>
                      </div>
                    `
                  )
                  .join('')
              : '<span class="mota-hud__empty">尚未装备</span>'
          }
        </div>
      `
      if (this.bag) {
        this.bag.updateItems(inventory.items, inventory.equipment)
        return
      }
      this.itemsEl.innerHTML = `
        <span class="mota-hud__section-label">勇者行囊 <i>INVENTORY</i></span>
        <div class="mota-hud__item-list">
          ${
            inventory.items.length
              ? inventory.items
                  .map(
                    (item) => `
                      <${item.usable ? 'button type="button"' : 'div'}
                        class="mota-hud__item mota-hud__item--${item.availability}"
                        ${item.usable ? `data-item-id="${escapeHtml(item.id)}"` : ''}
                      >
                        <span class="mota-hud__item-heading">
                          <b>${escapeHtml(item.name)}</b>
                          <em>${escapeHtml(item.category)}${item.count > 1 ? ` · ×${item.count}` : ''}</em>
                        </span>
                        <small>${escapeHtml(item.description)}</small>
                        <span class="mota-hud__item-action">${
                          item.availability === 'usable'
                            ? '使用'
                            : item.availability === 'passive'
                              ? '被动生效'
                              : '暂未接入'
                        }</span>
                      </${item.usable ? 'button' : 'div'}>
                    `
                  )
                  .join('')
              : '<span class="mota-hud__empty">行囊还是空的</span>'
          }
        </div>
      `
    }
  }

  destroy() {
    this.bag?.destroy()
    this.tabs.removeEventListener('click', this.handleToolbarClick)
    this.backdrop.removeEventListener('click', this.closePanel)
    this.body.removeEventListener('keydown', this.handlePanelKey)
    this.inventoryToggle.removeEventListener('keydown', this.handleToggleKey)
    this.inventoryToggle.removeEventListener('click', this.handleToggle)
    this.itemsEl.removeEventListener('click', this.handleItemClick)
    this.container.remove()
  }
}
