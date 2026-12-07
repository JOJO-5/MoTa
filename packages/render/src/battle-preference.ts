const QUICK_BATTLE_KEY = 'modern-mota-quick-battle'

export function getQuickBattle(): boolean {
  try {
    return globalThis.localStorage?.getItem(QUICK_BATTLE_KEY) === 'true'
  } catch {
    return false
  }
}

export function setQuickBattle(enabled: boolean): boolean {
  try {
    if (!globalThis.localStorage) return false
    globalThis.localStorage.setItem(QUICK_BATTLE_KEY, String(enabled))
    return true
  } catch {
    return false
  }
}
