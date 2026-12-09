import { useEffect, useState } from 'react'
import { GameCanvas } from './components/GameCanvas'
import { MainMenu, type Difficulty } from './components/MainMenu'
import { SaveSlotsDialog } from './components/SaveSlotsDialog'
import { Settings } from './components/Settings'
import { DevTools } from './components/DevTools'
import { Demo } from './components/Demo'
import { initTower, listSaves, loadGame } from '@modern-mota/render'
import { COMPLETED_ENDING_FLAG, dispatch, eventMachine, State } from '@modern-mota/core'
import './styles/global.css'

export type Screen = 'menu' | 'game' | 'settings' | 'save'

export function App() {
  const [screen, setScreen] = useState<Screen>('menu')
  const [towerReady, setTowerReady] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadSlotId, setLoadSlotId] = useState<number | null>(null)
  const [loadPickerOpen, setLoadPickerOpen] = useState(false)
  const viteEnv = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env
  const showDevTools =
    Boolean(viteEnv?.DEV) && new URLSearchParams(window.location.search).has('dev')

  useEffect(() => {
    if (screen !== 'game' || towerReady || loadError) return undefined
    let cancelled = false
    initTower('mota-2014')
      .then(() => {
        if (cancelled) return
        if (loadSlotId !== null) {
          const save = loadGame(loadSlotId)
          if (!save) throw new Error('存档已不可用，请返回主菜单重新选择。')
          dispatch({ type: 'LOAD_STATE', state: save.data })
        }
        setTowerReady(true)
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err)
          setLoadError(msg)
        }
      })
    return () => {
      cancelled = true
    }
  }, [screen, towerReady, loadError, loadSlotId])

  const backToMenu = () => {
    eventMachine.stop()
    setTowerReady(false)
    setLoadError(null)
    setLoadSlotId(null)
    setScreen('menu')
  }

  const saves = screen === 'menu' ? listSaves() : []
  const latestSave = saves
    .filter((save): save is NonNullable<typeof save> => save !== null)
    .sort((a, b) => b.timestamp - a.timestamp)[0]

  const savedEnding = latestSave?.data.flags[COMPLETED_ENDING_FLAG]

  const startNewGame = (difficulty: Difficulty) => {
    eventMachine.stop()
    dispatch({ type: 'RESET' })
    dispatch({ type: 'SET_FLAG', name: 'hard', value: difficulty })
    setLoadSlotId(null)
    setScreen('game')
  }

  const restartGame = () => {
    const savedDifficulty = State.flags.hard
    eventMachine.stop()
    dispatch({ type: 'RESET' })
    if (savedDifficulty === 1 || savedDifficulty === 2 || savedDifficulty === 3) {
      dispatch({ type: 'SET_FLAG', name: 'hard', value: savedDifficulty })
    }
    setLoadSlotId(null)
    setLoadError(null)
    setTowerReady(false)
  }

  const continueGame = () => {
    if (!latestSave) return
    setLoadSlotId(latestSave.id)
    setScreen('game')
  }

  return (
    <div className="app">
      {screen === 'menu' && (
        <MainMenu
          onStart={startNewGame}
          onContinue={continueGame}
          onLoad={() => setLoadPickerOpen(true)}
          onSettings={() => setScreen('settings')}
          hasSave={Boolean(latestSave)}
          savedEnding={typeof savedEnding === 'string' ? savedEnding : undefined}
        />
      )}
      {screen === 'menu' && loadPickerOpen && (
        <SaveSlotsDialog
          mode="load"
          slots={saves}
          onClose={() => setLoadPickerOpen(false)}
          onSelect={(id) => {
            if (!loadGame(id)) return false
            setLoadSlotId(id)
            setLoadPickerOpen(false)
            setScreen('game')
            return true
          }}
        />
      )}
      {screen === 'settings' && <Settings onClose={() => setScreen('menu')} />}
      {screen === 'game' &&
        (towerReady ? (
          <GameCanvas onBackToMenu={backToMenu} onRestart={restartGame} />
        ) : loadError ? (
          <div
            className="game-screen"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <p style={{ color: '#ff6b6b' }}>数据加载失败</p>
            <pre style={{ maxWidth: 360, fontSize: 12, color: '#999', whiteSpace: 'pre-wrap' }}>
              {loadError}
            </pre>
            <button onClick={backToMenu}>返回菜单</button>
          </div>
        ) : (
          <div
            className="game-screen"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <p>加载中…</p>
          </div>
        ))}
      {showDevTools && <DevTools />}
      {showDevTools && <Demo />}
    </div>
  )
}
