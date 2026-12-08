import {
  canSelectEquipment,
  equipmentSlot,
  isSupportedUsableItem,
  normalizeEquipment,
  type EquipmentDefinition,
  type HeroSnapshot,
} from '@modern-mota/core'

export interface ItemDefinition extends EquipmentDefinition {
  name?: string
  text?: string
  useItemEffect?: string
}

export interface EquipmentView {
  id: string
  slot: string
  name: string
  description: string
}

export type InventoryGroup = 'consumable' | 'permanent' | 'equipment'

export interface InventoryItemView {
  id: string
  name: string
  description: string
  count: number
  category: string
  group: InventoryGroup
  usable: boolean
  availability: 'usable' | 'passive' | 'unavailable'
}

const SLOT_LABELS = {
  weapon: '武器',
  shield: '盾牌',
  aura: '灵气',
  armor: '铠甲',
  artifact: '神器',
  accessory: '饰品',
} as const

function safeItemText(item: ItemDefinition | undefined, fallback: string) {
  return {
    name: item?.name?.trim() || fallback,
    description: item?.text?.trim() || '暂无说明',
  }
}

function itemCategory(cls: string | undefined): string {
  if (cls === 'tools') return '消耗道具'
  if (cls === 'constants') return '永久道具'
  return '重要道具'
}

export function buildInventoryView(
  hero: HeroSnapshot,
  values: Record<string, number>,
  items: Record<string, ItemDefinition>
): { equipment: EquipmentView[]; items: InventoryItemView[] } {
  const equipped = normalizeEquipment(hero.equipment)
  const equipment = (Object.keys(SLOT_LABELS) as Array<keyof typeof SLOT_LABELS>).flatMap(
    (slot) => {
      const id = equipped[slot]
      if (!id) return []
      const text = safeItemText(items[id], '未知装备')
      return [{ id, slot: SLOT_LABELS[slot], ...text }]
    }
  )

  const inventoryIds = [...hero.items]
  for (const [key, count] of Object.entries(values)) {
    if (!key.startsWith('item:') || count <= 0) continue
    const id = key.slice('item:'.length)
    if (!inventoryIds.includes(id)) inventoryIds.push(id)
  }

  const inventory = inventoryIds.map((id): InventoryItemView => {
    const definition = items[id]
    const text = safeItemText(definition, '未知道具')
    const current = equipped[equipmentSlot(definition?.equip?.type)]
    const usable = isSupportedUsableItem(id) ||
      (canSelectEquipment(definition) && current !== id && (!current || canSelectEquipment(items[current])))
    const availability: InventoryItemView['availability'] = usable
      ? 'usable'
      : definition?.useItemEffect?.trim()
        ? 'unavailable'
        : 'passive'
    return {
      id,
      ...text,
      count: Math.max(1, Number(values[`item:${id}`]) || 0),
      category: itemCategory(definition?.cls),
      group:
        definition?.cls === 'tools'
          ? 'consumable'
          : definition?.cls === 'equips' || equipment.some((equippedItem) => equippedItem.id === id)
            ? 'equipment'
            : 'permanent',
      usable,
      availability,
    }
  })

  return { equipment, items: inventory }
}
