import Phaser from 'phaser'
import { TILE_SIZE } from './constants.js'
import { HERO_FRAMES, HERO_COLS, ICONS } from './icons.js'
import type { Direction } from '@modern-mota/core'

// Four frames are packed in down, left, right, up order.
export const MAP_HERO_TEXTURE = 'map-hero-four-way'
const MODERN_FRAMES: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 }

function legacyFrame(direction: Direction) {
  const frame = HERO_FRAMES[direction]
  return frame.row * HERO_COLS + frame.stop
}

export class HeroSprite {
  public container: Phaser.GameObjects.Container
  private sprite: Phaser.GameObjects.Image
  private readonly useModern: boolean

  constructor(scene: Phaser.Scene, x: number, y: number) {
    // Keep the player above terrain, enemies and floor overlays from the first paint.
    this.container = scene.add.container(x * TILE_SIZE, y * TILE_SIZE).setDepth(10)
    this.useModern = scene.textures.exists(MAP_HERO_TEXTURE)

    const beacon = scene.add
      .rectangle(TILE_SIZE / 2, TILE_SIZE / 2, TILE_SIZE - 3, TILE_SIZE - 3, 0xe4b85b, 0.16)
      .setStrokeStyle(2, 0xffdc7a, 1)
    const shadow = scene.add
      .ellipse(TILE_SIZE / 2, TILE_SIZE - 4, 23, 8, 0x02050a, 0.78)
      .setStrokeStyle(1, 0xe0a642, 0.78)
    this.container.add([beacon, shadow])

    this.sprite = this.useModern
      ? scene.add.image(TILE_SIZE / 2, TILE_SIZE - 2, MAP_HERO_TEXTURE, MODERN_FRAMES.down)
          .setOrigin(0.5, 1).setDisplaySize(40, 40)
      : scene.add.image(TILE_SIZE / 2, TILE_SIZE - 2, 'hero', legacyFrame('down'))
          .setOrigin(0.5, 1)
    this.container.add(this.sprite)

    const playerLabel = scene.add
      .text(TILE_SIZE / 2, -10, '你', {
        color: '#241309',
        backgroundColor: '#ffcf6a',
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5, 1)
    this.container.add(playerLabel)

    scene.tweens.add({
      targets: beacon,
      alpha: 0.42,
      scale: 1.06,
      duration: 680,
      ease: 'Sine.InOut',
      yoyo: true,
      repeat: -1,
    })

    scene.tweens.add({
      targets: shadow,
      scaleX: 0.88,
      alpha: 0.55,
      duration: 820,
      ease: 'Sine.InOut',
      yoyo: true,
      repeat: -1,
    })
  }

  setDirection(direction: Direction) {
    this.sprite.setFrame(this.useModern ? MODERN_FRAMES[direction] : legacyFrame(direction))
  }

  setPosition(x: number, y: number) {
    this.container.setPosition(x * TILE_SIZE, y * TILE_SIZE)
  }

  destroy() {
    this.container.destroy()
  }
}

export class EnemySprite {
  private container: Phaser.GameObjects.Container

  constructor(scene: Phaser.Scene, x: number, y: number, enemyId: string) {
    this.container = scene.add.container(x * TILE_SIZE, y * TILE_SIZE)

    // Try to use enemys sprite sheet
    const frame = ICONS.enemys?.[enemyId] ?? 0
    const sprite = scene.add.image(0, 0, 'enemys', frame).setOrigin(0, 0)
    this.container.add(sprite)
  }

  setPosition(x: number, y: number) {
    this.container.setPosition(x * TILE_SIZE, y * TILE_SIZE)
  }

  destroy() {
    this.container.destroy()
  }
}
