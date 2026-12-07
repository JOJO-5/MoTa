export interface FlyFloor {
  id: string
  label: string
}

/** The scene supplies already filtered destinations and validates again on confirmation. */
export class FlyPicker {
  private readonly dialog = document.createElement('dialog')
  private readonly title: HTMLElement
  private readonly origin: HTMLElement
  private readonly filter: HTMLInputElement
  private readonly list: HTMLElement
  private readonly status: HTMLElement
  private readonly confirm: HTMLButtonElement
  private floors: FlyFloor[] = []
  private selected: string | undefined
  private onConfirm: ((id: string) => void) | undefined

  constructor(host: HTMLElement) {
    this.dialog.className = 'mota-fly'
    this.dialog.setAttribute('aria-labelledby', 'mota-fly-title')
    this.dialog.innerHTML = `
      <form class="mota-fly__form">
        <header class="mota-fly__header">
          <div>
            <p>传送法杖</p>
            <h2 id="mota-fly-title" tabindex="-1">选择传送楼层</h2>
          </div>
          <button type="button" data-close aria-label="关闭传送面板">×</button>
        </header>
        <p class="mota-fly__origin"></p>
        <label class="mota-fly__filter"><span>筛选楼层</span>
          <input type="search" placeholder="例如：18 层、MT18" maxlength="40" autocomplete="off">
        </label>
        <p class="mota-fly__status" role="status"></p>
        <div class="mota-fly__list" role="group" aria-label="可传送楼层"></div>
        <footer class="mota-fly__footer">
          <button type="button" data-close>取消</button>
          <button type="submit" disabled>确认传送</button>
        </footer>
      </form>
    `
    this.title = this.dialog.querySelector('h2')!
    this.origin = this.dialog.querySelector('.mota-fly__origin')!
    this.filter = this.dialog.querySelector('input')!
    this.list = this.dialog.querySelector('.mota-fly__list')!
    this.status = this.dialog.querySelector('.mota-fly__status')!
    this.confirm = this.dialog.querySelector('[type="submit"]')!
    this.dialog.addEventListener('keydown', (event) => event.stopPropagation())
    for (const button of this.dialog.querySelectorAll('[data-close]')) {
      button.addEventListener('click', () => this.dialog.close())
    }
    this.dialog.addEventListener('click', (event) => {
      if (event.target === this.dialog) this.dialog.close()
    })
    this.dialog.addEventListener('close', () => {
      if (!this.dialog.open) this.onConfirm = undefined
    })
    this.filter.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') event.preventDefault()
    })
    this.filter.addEventListener('input', this.renderList)
    this.list.addEventListener('change', (event) => {
      const radio = event.target as HTMLInputElement
      if (radio.checked && this.floors.some(({ id }) => id === radio.value)) {
        this.selected = radio.value
        this.confirm.disabled = false
      }
    })
    this.dialog.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!this.selected || !this.dialog.open) return
      const id = this.selected
      const callback = this.onConfirm
      this.onConfirm = undefined
      this.dialog.close()
      callback?.(id)
    })
    host.append(this.dialog)
  }

  get isOpen() {
    return this.dialog.open
  }

  open(origin: FlyFloor, floors: FlyFloor[], onConfirm: (id: string) => void) {
    if (this.dialog.open) return
    this.origin.textContent = `当前：${origin.label}（${origin.id}）`
    this.floors = floors
    this.onConfirm = onConfirm
    this.filter.value = ''
    this.renderList()
    this.dialog.showModal()
    this.title.focus()
  }

  private readonly renderList = () => {
    const normalize = (s: string) => s.toLowerCase().replace(/\s/g, '')
    const query = normalize(this.filter.value)
    const matches = this.floors.filter(({ id, label }) =>
      normalize(`${label} ${id}`).includes(query)
    )
    this.selected = undefined
    this.confirm.disabled = true
    this.list.replaceChildren()
    this.list.scrollTop = 0
    this.status.textContent = matches.length
      ? `${matches.length} 个可传送楼层`
      : '没有匹配的可传送楼层'
    for (const { id, label } of matches) {
      const card = document.createElement('label')
      const radio = document.createElement('input')
      radio.type = 'radio'
      radio.name = 'destination'
      radio.value = id
      const title = document.createElement('span')
      title.textContent = label
      const code = document.createElement('small')
      code.textContent = id
      card.append(radio, title, code)
      this.list.append(card)
    }
  }

  destroy() {
    this.onConfirm = undefined
    if (this.dialog.open) this.dialog.close()
    this.dialog.remove()
  }
}
