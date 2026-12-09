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
      <details data-route-clue hidden>
        <summary>查看具体楼层（含提示）</summary>
        <p>从主塔 4、7、13 层各有一处入口。最后一处要从 14 层底部绕到 15、16 层底部，再返回 2 层。</p>
      </details>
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
    this.setClueMode(false)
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

  showClue(progress: string) {
    this.close()
    this.setClueMode(true)
    this.list.replaceChildren()
    const line = document.createElement('li')
    line.textContent = progress
    this.list.append(line)
    this.dialog.showModal()
  }

  private setClueMode(clue: boolean) {
    this.dialog.querySelector('h2')!.textContent = clue ? '主塔 3 层机关门' : '这条路线有风险'
    this.dialog.querySelector('p')!.textContent = clue
      ? '后面的楼层有回到主塔 2 层的入口，踩齐四个机关后再回来。'
      : '红框标出了需要留意的格子。'
    const details = this.dialog.querySelector<HTMLDetailsElement>('[data-route-clue]')!
    details.hidden = !clue
    details.open = false
    this.dialog.querySelector<HTMLButtonElement>('[data-continue]')!.hidden = clue
    this.dialog.querySelector('[data-cancel]')!.textContent = clue ? '关闭' : '取消'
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
