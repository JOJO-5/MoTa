// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { createInitialState, previewBattle } from '@modern-mota/core'
import type { Enemy } from '@modern-mota/data'
import { EnemyGuide, getEnemyGuideHints } from './enemy-guide.js'

describe('EnemyGuide', () => {
  it('shows the minimum attack needed against a wind mage, not a defense upgrade', () => {
    const hero = { ...createInitialState('MT3', 7, 13).hero, hp: 7998, atk: 334, def: 165, mdef: 0 }
    const mage = {
      id: 'brownWizard',
      name: '风术师',
      hp: 910,
      atk: 100,
      def: 330,
      special: [2],
    } as Enemy
    const preview = previewBattle(mage, hero)
    expect(preview.damage).toBe(22700)
    expect(getEnemyGuideHints(mage, hero, preview)).toEqual([
      '魔攻无视防御',
      '以当前生命和装备，攻击至少需 342',
    ])
    expect(previewBattle(mage, { ...hero, atk: 341 }).outcome).toBe('defeat')
    expect(previewBattle(mage, { ...hero, atk: 342 }).outcome).toBe('victory')
    expect(getEnemyGuideHints({ ...mage, special: [19] } as Enemy, hero, preview)).toEqual([
      '胜利后仍会触发致死效果',
    ])
  })

  it('shows a readable current-floor enemy list and can close it', () => {
    const host = document.createElement('div')
    const guide = new EnemyGuide(host)

    guide.showFloor([
      {
        id: 'greenSlime',
        name: '绿头怪',
        hp: 50,
        atk: 20,
        def: 1,
        money: 1,
        exp: 1,
        damage: 12,
        outcome: 'victory',
      },
    ])

    expect(host.querySelector('.mota-enemy-guide')?.textContent).toContain('本层怪物')
    expect(guide.isVisible()).toBe(true)
    expect(host.querySelector('.mota-enemy-guide')?.textContent).toContain('绿头怪')
    expect(host.querySelector('.mota-enemy-guide')?.textContent).toContain('预计损伤 12')
    ;(host.querySelector('.mota-enemy-guide__close') as HTMLButtonElement).click()
    expect(host.querySelector('.mota-enemy-guide')).toBeNull()
    expect(guide.isVisible()).toBe(false)
  })
})
