import { describe, expect, it } from 'vitest'
import { formatKeyCounts, formatKeyRequirement, renderKeyIcons } from './keys.js'

describe('mobile key status', () => {
  it('shows every legacy key type in a stable order', () => {
    expect(formatKeyCounts({ yellowKey: 1, blueKey: 2, redKey: 0, greenKey: 3 })).toBe(
      '黄1 蓝2 红0 绿3 铁0 大0'
    )
  })

  it('renders each key from its original item frame and keeps spoken counts', () => {
    const compact = renderKeyIcons({ yellowKey: 11, blueKey: 6 })
    expect(compact.match(/role="img"/g)).toHaveLength(6)
    expect(compact).toContain('aria-label="黄钥匙 11 把"')
    expect(compact).toContain('aria-label="铁钥匙 0 把"')
    expect(compact).toContain('background-position:0 -16px')
    expect(compact).toContain('materials/items.png')
    const detail = renderKeyIcons({ bigKey: 1 }, true)
    expect(detail).toContain('aria-label="大钥匙 1 把"')
    expect(detail).toContain('background-position:0 -144px')
  })

  it('never exposes internal key ids in a door requirement', () => {
    expect(formatKeyRequirement('yellowKey', 1)).toBe('需要黄钥匙×1')
    expect(formatKeyRequirement('blueKey', 2)).toBe('需要蓝钥匙×2')
    expect(formatKeyRequirement('redKey', 1)).toBe('需要红钥匙×1')
    expect(formatKeyRequirement('greenKey', 1)).toBe('需要绿钥匙×1')
    expect(formatKeyRequirement('steelKey', 1)).toBe('需要铁钥匙×1')
    expect(formatKeyRequirement('bigKey', 1)).toBe('需要大钥匙×1')
    expect(formatKeyRequirement('MagicKey', 1)).toBe('需要魔法钥匙×1')
  })
})
