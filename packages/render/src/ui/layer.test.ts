// @vitest-environment jsdom

import { createInitialState } from '@modern-mota/core'
import { describe, expect, it } from 'vitest'
import { UiLayer } from './layer.js'

describe('in-game UI safe areas', () => {
  it('keeps the persistent HP and floor labels in a dedicated top rail', () => {
    const host = document.createElement('div')
    const ui = new UiLayer(host)

    const rail = host.querySelector('.mota-ui-top-rail')
    expect(rail).not.toBeNull()
    expect(rail?.querySelector('.mota-hp-text')).not.toBeNull()
    expect(rail?.querySelector('.mota-floor-name')).not.toBeNull()

    ui.destroy()
  })
  it('shows current HP instead of a misleading maximum or always-full bar', () => {
    const host = document.createElement('div')
    const ui = new UiLayer(host)
    const hero = createInitialState('Dark2', 7, 2).hero
    ui.updateHero(hero)
    expect(host.querySelector('.mota-hp-text')?.textContent).toBe('生命 1,000')
    ui.updateHero({ ...hero, hp: 20800 })
    expect(host.querySelector('.mota-hp-text')?.textContent).toBe('生命 20,800')
    ui.updateHero({ ...hero, hp: 800 })
    expect(host.querySelector('.mota-hp-text')?.textContent).toBe('生命 800')
    expect(host.querySelector('.mota-hp-fill')).toBeNull()
    ui.destroy()
  })

})
