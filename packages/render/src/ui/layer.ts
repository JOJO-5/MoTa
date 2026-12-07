import type { HeroSnapshot } from '@modern-mota/core'
import { formatKeyCounts, renderKeyIcons } from './keys.js'
import { floorPalette } from '../floor-visual.js'

export class UiLayer {
  private container: HTMLElement
  private topRail: HTMLElement
  private hpBar: HTMLElement
  private floorNameEl: HTMLElement
  private msgBox: HTMLElement
  private statusEl: HTMLElement
  private threatEl: HTMLElement
  private lastStatus = ''
  private modalEl: HTMLElement
  private modalTextEl!: HTMLElement

  constructor(container: HTMLElement) {
    this.container = document.createElement('div')
    this.container.className = 'mota-ui-layer'
    container.appendChild(this.container)

    this.topRail = document.createElement('div')
    this.topRail.className = 'mota-ui-top-rail'
    this.container.appendChild(this.topRail)

    this.hpBar = this.createHpBar()
    this.floorNameEl = this.createFloorName()
    this.msgBox = this.createMsgBox()
    this.statusEl = this.createStatus()
    this.threatEl = document.createElement('div')
    this.threatEl.className = 'mota-threat'
    this.threatEl.hidden = true
    this.container.appendChild(this.threatEl)
    this.modalEl = this.createModal()
  }

  private createHpBar(): HTMLElement {
    const hpBar = document.createElement('div')
    hpBar.className = 'mota-hp-bar'
    hpBar.innerHTML = `
      <div class="mota-hp-fill"></div>
      <div class="mota-hp-text">1000/1000</div>
    `
    this.topRail.appendChild(hpBar)
    return hpBar
  }

  private createFloorName(): HTMLElement {
    const el = document.createElement('div')
    el.className = 'mota-floor-name'
    el.textContent = '第 1 层'
    this.topRail.appendChild(el)
    return el
  }

  private createMsgBox(): HTMLElement {
    const box = document.createElement('div')
    box.className = 'mota-msg-box'
    box.style.display = 'none'
    this.container.appendChild(box)
    return box
  }

  private createStatus(): HTMLElement {
    const el = document.createElement('div')
    el.className = 'mota-status'
    this.container.appendChild(el)
    return el
  }

  private createModal(): HTMLElement {
    const el = document.createElement('div')
    el.className = 'mota-modal'
    el.style.display = 'none'
    this.modalTextEl = document.createElement('div')
    this.modalTextEl.className = 'mota-modal__text'
    el.appendChild(this.modalTextEl)
    const hint = document.createElement('div')
    hint.className = 'mota-modal__hint'
    hint.textContent = 'Enter / A 继续'
    el.appendChild(hint)
    this.container.appendChild(el)
    return el
  }

  showModal(text: string) {
    this.modalTextEl.textContent = text
    this.modalEl.style.display = 'block'
  }

  hideModal() {
    this.modalEl.style.display = 'none'
    this.modalTextEl.textContent = ''
  }

  updateHero(hero: HeroSnapshot, floorId = '') {
    const pct = Math.max(0, Math.min(100, (hero.hp / hero.hpMax) * 100))
    const fill = this.hpBar.querySelector('.mota-hp-fill') as HTMLElement
    const text = this.hpBar.querySelector('.mota-hp-text') as HTMLElement
    if (fill) fill.style.width = `${pct}%`
    if (text)
      text.textContent = floorPalette(floorId)
        ? `生命 ${hero.hp.toLocaleString('zh-CN')}`
        : `${hero.hp}/${hero.hpMax}`
  }

  updateFloorName(name: string) {
    this.floorNameEl.textContent = name
  }

  showMessage(text: string) {
    this.msgBox.textContent = text
    this.msgBox.style.display = 'block'
  }

  hideMessage() {
    this.msgBox.style.display = 'none'
  }

  updateThreat(threat: { name: string; tone: string; text: string } | null) {
    this.threatEl.hidden = !threat
    if (!threat) return
    this.threatEl.dataset.tone = threat.tone
    this.threatEl.textContent = `${threat.name} · ${threat.text}`
  }

  updateStatus(hero: HeroSnapshot, flags: Record<string, unknown> = {}, floorId = '') {
    const pilot = Boolean(floorPalette(floorId))
    const conditions = [flags.poison && '中毒', flags.weak && '衰弱', flags.curse && '诅咒']
      .filter(Boolean)
      .join(' · ')
    const doubleSlashActive = flags.skill === 1 || flags.skill === true
    const markup = pilot
      ? `
      <span class="mota-status__combat"><b>攻</b> ${hero.atk} <b>防</b> ${hero.def}</span>
      <span class="mota-status__keys">${renderKeyIcons(hero.keys)}</span>
      ${conditions ? `<span class="mota-status__condition">${conditions}</span>` : ''}
      ${doubleSlashActive ? '<span class="mota-status__skill">二倍斩</span>' : ''}
    `
      : `
      <span>ATK: ${hero.atk}</span>
      <span>DEF: ${hero.def}</span>
      <span>MP: ${hero.mana}/${hero.manaMax}</span>
      <span>💰 ${hero.money}</span>
      <span class="mota-status__keys">🔑 ${formatKeyCounts(hero.keys)}</span>
      ${doubleSlashActive ? '<span class="mota-status__skill">二倍斩 ON</span>' : ''}
    `
    if (markup === this.lastStatus) return
    this.lastStatus = markup
    this.statusEl.classList.toggle('mota-status--compact', pilot)
    this.statusEl.innerHTML = markup
  }

  destroy() {
    this.container.remove()
  }
}
