import type { EquipmentSlot, HeroEquipment } from '../types.js'

const LEGACY_SLOTS = ['weapon', 'shield', 'aura', 'armor', 'artifact'] as const

export function equipmentSlot(type: number | undefined): EquipmentSlot {
  return type === undefined ? 'accessory' : (LEGACY_SLOTS[type] ?? 'accessory')
}

export function normalizeEquipment(raw: HeroEquipment | undefined): HeroEquipment {
  const equipment = { ...raw }
  // Before v3, every non-weapon/non-shield item used the same accessory slot.
  // Saved stats already contain the active item's bonus. Move only its slot,
  // never recalculate bonuses or equip items from the owned inventory.
  const oldSlot = (() => {
    switch (equipment.accessory) {
      case 'I362':
        return 'aura'
      case 'I361':
        return 'armor'
      case 'I352':
      case 'I357':
      case 'I358':
        return 'artifact'
      default:
        return undefined
    }
  })()
  if (oldSlot) {
    equipment[oldSlot] ??= equipment.accessory
    delete equipment.accessory
  }
  return equipment
}
