import type { HeroSnapshot } from '@modern-mota/core'
import { itemIcon } from './item-icon.js'
import { renderKeyIcons } from './keys.js'

const TOOLS = [
  { id: 'book', label: '查看怪物手册', short: '手册' },
  { id: 'fly', label: '打开楼层传送', short: '传送' },
] as const

export class Quickbar {
  private readonly keys: HTMLElement
  private readonly tools: { id: string; button: HTMLButtonElement }[]
  private lastKeys = ''

  constructor(
    private readonly host: HTMLElement,
    onUse: (id: string) => void
  ) {
    this.host.innerHTML = `<div class="mota-quickbar__keys" role="group" aria-label="随身钥匙"></div>
      <div class="mota-quickbar__tools" role="group" aria-label="常用道具">
        ${TOOLS.map(({ id, label, short }) => `<button type="button" data-quick-item="${id}" aria-label="${label}" hidden>${itemIcon(id, 16)}<span>${short}</span></button>`).join('')}
      </div>`
    this.keys = this.host.querySelector('.mota-quickbar__keys')!
    this.tools = TOOLS.map(({ id }) => {
      const button = this.host.querySelector<HTMLButtonElement>(`[data-quick-item="${id}"]`)!
      button.addEventListener('click', () => {
        if (button.hidden || button.disabled) return
        button.blur()
        onUse(id)
      })
      return { id, button }
    })
  }

  update(hero: HeroSnapshot, values: Record<string, unknown>, blocked: boolean) {
    const owns = (id: string) => hero.items.includes(id) || Number(values[`item:${id}`]) > 0
    for (const { id, button } of this.tools) {
      button.hidden = !owns(id)
      button.disabled = blocked
    }
    const keys = renderKeyIcons({ ...hero.keys, MagicKey: owns('MagicKey') ? 1 : 0 }, false, true)
    if (this.lastKeys !== keys) {
      this.keys.innerHTML = keys
      this.lastKeys = keys
    }
  }

  destroy() {
    this.host.replaceChildren()
  }
}
