export class RoutePrompt {
  private readonly dialog = document.createElement('dialog')
  private readonly list: HTMLUListElement
  private decision?: (confirmed: boolean) => void

  constructor(host: HTMLElement) {
    this.dialog.className = 'mota-route-prompt'
    this.dialog.setAttribute('aria-labelledby', 'mota-route-heading')
    this.dialog.innerHTML = `
      <h2 id="mota-route-heading">这条路线有风险</h2>
      <p>红框标出了需要留意的格子。</p>
      <ul></ul>
      <div><button type="button" data-cancel autofocus>取消</button>
      <button type="button" data-continue>继续前往</button></div>
    `
    this.list = this.dialog.querySelector('ul')!
    this.dialog.addEventListener('keydown', (event) => event.stopPropagation())
    this.dialog.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.finish(false)
    })
    this.dialog.querySelector('[data-cancel]')!.addEventListener('click', () => this.finish(false))
    this.dialog.querySelector('[data-continue]')!.addEventListener('click', () => this.finish(true))
    host.append(this.dialog)
  }

  get isOpen() {
    return this.dialog.open
  }

  open(risks: string[], decision: (confirmed: boolean) => void) {
    this.close()
    this.decision = decision
    this.list.replaceChildren(
      ...risks.map((risk) => {
        const li = document.createElement('li')
        li.textContent = risk
        return li
      })
    )
    this.dialog.showModal()
  }

  close() {
    this.decision = undefined
    if (this.isOpen) this.dialog.close()
  }

  destroy() {
    this.close()
    this.dialog.remove()
  }

  private finish(confirmed: boolean) {
    const callback = this.decision
    this.close()
    callback?.(confirmed)
  }
}
