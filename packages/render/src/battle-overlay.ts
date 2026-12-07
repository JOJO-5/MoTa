import { endBattle, gameStore, type BattleSnapshot, type HeroSnapshot } from '@modern-mota/core'
import type { Enemy } from '@modern-mota/data'
import { getBattleEnemyPortraitStyle } from './modern-assets.js'
import { getQuickBattle } from './battle-preference.js'

// Legacy named bosses protected from single-use removal. This changes presentation only.
const BOSS_IDS = new Set([
  'octopus',
  'dragon',
  'blackKing',
  'E334',
  'E337',
  'E398',
  'E402',
  'E428',
  'E440',
  'E446',
  'E470',
  'E472',
  'E494',
])

export const BATTLE_TIMING = {
  normal: { hit: 145, result: 410, finish: 850 },
  boss: { hit: 225, result: 650, finish: 1450 },
  quick: { hit: 0, result: 0, finish: 240 },
} as const

const formatHp = (value: number) => Math.max(0, value).toLocaleString('zh-CN')
const percent = (value: number, maximum: number) =>
  Math.min(100, Math.max(0, (value / Math.max(1, maximum)) * 100))

export class BattleOverlay {
  private readonly container: HTMLElement
  private activeBattle: BattleSnapshot | null = null
  private timers: Array<ReturnType<typeof setTimeout>> = []
  private transient = false

  constructor(host: HTMLElement) {
    this.container = document.createElement('div')
    this.container.className = 'mota-battle'
    this.container.setAttribute('role', 'status')
    this.container.style.display = 'none'
    host.appendChild(this.container)
  }

  get isPresenting() {
    return this.activeBattle !== null
  }

  update(battle: BattleSnapshot | null, hero: HeroSnapshot, enemy?: Enemy, transient = false) {
    if (!battle) {
      // Scripted battles may start and end in a single game update. Their captured
      // snapshot is presented independently, without extending the core event.
      if (!this.transient && this.activeBattle) this.hide()
      return
    }
    if (battle === this.activeBattle) return
    this.hide()
    this.activeBattle = battle
    this.transient = transient

    const mode = getQuickBattle() ? 'quick' : BOSS_IDS.has(battle.enemyId) ? 'boss' : 'normal'
    const timing = BATTLE_TIMING[mode]
    const enemyName = battle.enemyName ?? enemy?.name ?? battle.enemyId
    const enemyMax = battle.enemyHpMax ?? enemy?.hp ?? Math.max(1, battle.enemyHp)
    const heroBefore = battle.heroHpBefore ?? hero.hp
    const heroAfter = battle.heroHpAfter ?? hero.hp
    const heroScale = Math.max(hero.hpMax, heroBefore, heroAfter)
    const outcome = battle.outcome ?? (battle.enemyHp <= 0 ? 'victory' : 'defeat')
    const resultText =
      outcome === 'victory' ? '战斗胜利' : outcome === 'stalemate' ? '无法破防' : '挑战失败'
    const lostHp = Math.max(0, heroBefore - heroAfter)
    const damageText =
      lostHp > 0 ? `−${formatHp(lostHp)} HP` : outcome === 'victory' ? '无伤' : '未损失生命'

    this.container.dataset.outcome = outcome
    this.container.dataset.mode = mode
    this.container.dataset.phase = 'ready'
    this.container.innerHTML = `
      <div class="mota-battle__veil"></div>
      <div class="mota-battle__card">
        <div class="mota-battle__kicker">${mode === 'boss' ? '首领战' : '交战'} · ${battle.turns} 回合</div>
        <div class="mota-battle__duel">
          <section class="mota-battle__fighter mota-battle__fighter--enemy">
            <div class="mota-battle__portrait-frame">
              <div class="mota-battle__enemy-portrait" style='${getBattleEnemyPortraitStyle(battle.enemyId)}'></div>
            </div>
            <span class="mota-battle__role">怪物</span><strong></strong>
            <div class="mota-battle__statline"><span>攻 ${battle.enemyAtk ?? enemy?.atk ?? 0}</span><span>防 ${battle.enemyDef ?? enemy?.def ?? 0}</span></div>
            <div class="mota-battle__life" aria-hidden="true"><i></i></div>
            <small></small>
          </section>
          <div class="mota-battle__impact"><span aria-hidden="true">VS</span><b></b></div>
          <section class="mota-battle__fighter mota-battle__fighter--hero">
            <div class="mota-battle__portrait-frame"><div class="mota-battle__hero-portrait"></div></div>
            <span class="mota-battle__role">勇者</span><strong>菲利安</strong>
            <div class="mota-battle__statline"><span>攻 ${battle.heroAtk ?? hero.atk}</span><span>防 ${battle.heroDef ?? hero.def}</span></div>
            <div class="mota-battle__life" aria-hidden="true"><i></i></div>
            <small></small>
          </section>
        </div>
        <div class="mota-battle__result"></div>
        <div class="mota-battle__quick-damage"></div>
      </div>
    `
    this.container.querySelector('.mota-battle__fighter--enemy strong')!.textContent = enemyName
    const reads = (enemyHp: number, heroHp: number) => {
      const set = (fighter: string, hp: number, max: number) => {
        const section = this.container.querySelector(`.mota-battle__fighter--${fighter}`)!
        section.querySelector<HTMLElement>('i')!.style.width = `${percent(hp, max)}%`
        section.querySelector('small')!.textContent = `生命 ${formatHp(hp)}`
      }
      set('enemy', enemyHp, enemyMax)
      set('hero', heroHp, heroScale)
    }
    const advance = (phase: 'hit' | 'result') => {
      if (this.activeBattle !== battle) return
      this.container.dataset.phase = phase
      reads(battle.enemyHp, heroAfter)
      this.container.querySelector('.mota-battle__impact b')!.textContent = damageText
      if (phase === 'result') {
        this.container.querySelector('.mota-battle__result')!.textContent =
          mode === 'quick' ? `${enemyName} · ${resultText}` : resultText
        if (mode === 'quick')
          this.container.querySelector('.mota-battle__quick-damage')!.textContent = damageText
      }
    }

    reads(enemyMax, heroBefore)
    this.container.style.display = 'flex'
    if (mode === 'quick') advance('result')
    else {
      this.timers.push(setTimeout(() => advance('hit'), timing.hit))
      this.timers.push(setTimeout(() => advance('result'), timing.result))
    }
    this.timers.push(
      setTimeout(() => {
        if (this.activeBattle !== battle) return
        this.hide()
        if (!transient && gameStore.getState().state.battle === battle) endBattle()
      }, timing.finish)
    )
  }

  cancel() {
    this.hide()
  }

  private hide() {
    this.timers.forEach(clearTimeout)
    this.timers = []
    this.activeBattle = null
    this.transient = false
    this.container.style.display = 'none'
  }

  destroy() {
    this.hide()
    this.container.remove()
  }
}
