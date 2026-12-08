import type { EquipmentSlot, HeroEquipment, HeroSnapshot } from '../types.js'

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

export interface EquipmentDefinition {
  cls?: string
  canUseItemEffect?: string
  equip?: {
    type?: number
    value?: Partial<Record<'atk' | 'def' | 'mdef', number>>
    percentage?: Record<string, number>
  }
}

/** Only the original game's unconditional, flat-stat gear has a manual swap action. */
export function canSelectEquipment(item: EquipmentDefinition | undefined): boolean {
  return Boolean(
    item?.cls === 'equips' &&
      item.equip?.value &&
      (!item.canUseItemEffect?.trim() || item.canUseItemEffect.trim() === 'true') &&
      !Object.values(item.equip.percentage ?? {}).some(Boolean)
  )
}

/** The hero's saved stats already include their current equipment. Apply only the delta. */
export function equipmentPatch(
  hero: HeroSnapshot,
  itemId: string,
  item: EquipmentDefinition,
  previous: (id: string) => EquipmentDefinition | undefined
): Pick<HeroSnapshot, 'equipment'> & Partial<Pick<HeroSnapshot, 'atk' | 'def' | 'mdef'>> {
  const slot = equipmentSlot(item.equip?.type)
  const equipment = normalizeEquipment(hero.equipment)
  const current = equipment[slot]
  const old = current ? previous(current)?.equip?.value : undefined
  const next = item.equip?.value
  const patch: ReturnType<typeof equipmentPatch> = { equipment: { ...equipment, [slot]: itemId } }
  for (const stat of ['atk', 'def', 'mdef'] as const) {
    const delta = (Number(next?.[stat]) || 0) - (Number(old?.[stat]) || 0)
    if (delta) patch[stat] = hero[stat] + delta
  }
  return patch
}
