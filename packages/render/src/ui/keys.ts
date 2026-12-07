import { itemIcon } from './item-icon.js'

const KEY_LABELS: Array<[string, string]> = [
  ['yellowKey', '黄'],
  ['blueKey', '蓝'],
  ['redKey', '红'],
  ['greenKey', '绿'],
  ['steelKey', '铁'],
  ['bigKey', '大'],
]

const KEY_NAMES: Record<string, string> = {
  yellowKey: '黄钥匙',
  blueKey: '蓝钥匙',
  redKey: '红钥匙',
  greenKey: '绿钥匙',
  steelKey: '铁钥匙',
  bigKey: '大钥匙',
  MagicKey: '魔法钥匙',
}

export function formatKeyCounts(keys: Record<string, number>): string {
  return KEY_LABELS.map(([id, label]) => `${label}${keys[id] ?? 0}`).join(' ')
}

export function renderKeyIcons(keys: Record<string, number>, detail = false, quick = false): string {
  const labels = quick
    ? [...KEY_LABELS.filter(([id], index) => index < 3 || keys[id] > 0), ...(keys.MagicKey > 0 ? [['MagicKey', '魔']] : [])]
    : KEY_LABELS
  const chips = labels.map(([id, label]) => {
    const value = keys[id]
    const count = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
    return `<span class="mota-key-chip${count === 0 ? ' mota-key-chip--empty' : ''}" role="img" aria-label="${KEY_NAMES[id]} ${count} 把" title="${KEY_NAMES[id]}">
      ${itemIcon(id, detail ? 24 : 16, label)}
      ${detail ? `<span class="mota-key-chip__name">${KEY_NAMES[id]}</span>` : ''}
      <b>${quick && count > 99 ? '99+' : count}</b>
    </span>`
  }).join('')
  return `<span class="mota-key-rack${detail ? ' mota-key-rack--detail' : ''}">${chips}</span>`
}

export function formatKeyRequirement(keyId: string, count: number): string {
  return `需要${KEY_NAMES[keyId] ?? '钥匙'}×${count}`
}
