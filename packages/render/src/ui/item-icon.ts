import { ICONS } from '../icons.js'

/** Crop the same original item frame that the map renderer uses. */
export function itemIcon(id: string, size: 16 | 24 | 32, fallback = '◇'): string {
  const row = ICONS.items[id]
  if (!Number.isInteger(row)) {
    return `<span class="mota-item-icon mota-item-icon--fallback" aria-hidden="true" style="width:${size}px;height:${size}px">${fallback}</span>`
  }
  // The item sheet is a vertical strip of 32px frames. Limit interpolated
  // values to numeric frame positions; item ids never enter the style.
  return `<span class="mota-item-icon" aria-hidden="true" style="width:${size}px;height:${size}px;background-image:url(&quot;./content/mota-2014/materials/items.png&quot;);background-size:${size}px auto;background-position:0 ${-row * size}px"></span>`
}
