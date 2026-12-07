// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import type Phaser from 'phaser'
import { HeroSprite, MAP_HERO_TEXTURE } from './sprite.js'

function setup(modern: boolean) {
  const sprite = {
    setOrigin: vi.fn().mockReturnThis(),
    setDisplaySize: vi.fn().mockReturnThis(),
    setFrame: vi.fn().mockReturnThis(),
  }
  const element = {
    setStrokeStyle: vi.fn().mockReturnThis(),
    setOrigin: vi.fn().mockReturnThis(),
    setDepth: vi.fn().mockReturnThis(),
    add: vi.fn().mockReturnThis(),
  }
  const image = vi.fn(() => sprite)
  const scene = {
    add: {
      container: () => element,
      rectangle: () => element,
      ellipse: () => element,
      image,
      text: () => element,
    },
    textures: { exists: (id: string) => modern && id === MAP_HERO_TEXTURE },
    tweens: { add: vi.fn() },
  } as unknown as Phaser.Scene
  const hero = new HeroSprite(scene, 6, 6)
  return { hero, image, sprite, element }
}

describe('HeroSprite', () => {
  it('uses a distinct frame for each direction and renders above the map from first paint', () => {
    const { hero, image, sprite, element } = setup(true)
    expect(element.setDepth).toHaveBeenCalledWith(10)
    expect(image).toHaveBeenCalledWith(16, 30, MAP_HERO_TEXTURE, 0)
    for (const direction of ['up', 'right', 'left', 'down'] as const) hero.setDirection(direction)
    expect(sprite.setFrame.mock.calls.map(([frame]) => frame)).toEqual([3, 2, 1, 0])
  })

  it('keeps the original four-way frames if the modern sheet is missing', () => {
    const { hero, image, sprite } = setup(false)
    expect(image).toHaveBeenCalledWith(16, 30, 'hero', 0)
    for (const direction of ['up', 'right', 'left', 'down'] as const) hero.setDirection(direction)
    expect(sprite.setFrame.mock.calls.map(([frame]) => frame)).toEqual([12, 8, 4, 0])
  })
})
