import { expect, test, type Page } from '@playwright/test'

type Direction = 'up' | 'down' | 'left' | 'right'
type Step = { direction: Direction; x: number; y: number }

async function startGame(page: Page) {
  await page.goto('/')
  await page.locator('.menu-button--primary').click()
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 30_000 })
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __gameScene?: unknown }).__gameScene)
  )
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __towerData?: unknown }).__towerData)
  )
}

async function saveFirstSlot(page: Page) {
  await page.getByRole('button', { name: '保存游戏' }).click()
  await page.getByRole('dialog', { name: '选择存档位' })
    .getByRole('button', { name: '存档 1', exact: true }).click()
}

async function state(page: Page) {
  return page.evaluate(() => {
    const store = (
      window as unknown as {
        __gameStore?: {
          getState: () => {
            state: {
              floorId: string
              position: { x: number; y: number }
              visitedFloors: string[]
              hero: { hp: number }
              battle: unknown
              ui: { modal: string | null; floorMsg: string | null }
              flags: Record<string, unknown>
              tileOverrides: Record<
                string,
                Record<string, { hidden?: boolean; map?: number | string | null }>
              >
            }
          }
        }
      }
    ).__gameStore
    const snapshot = store?.getState().state
    return snapshot
      ? {
          floorId: snapshot.floorId,
          position: snapshot.position,
          visitedFloors: snapshot.visitedFloors,
          modal: snapshot.ui.modal,
          floorMsg: snapshot.ui.floorMsg,
          hp: snapshot.hero.hp,
          battling: Boolean(snapshot.battle),
          flags: snapshot.flags,
          tileOverrides: snapshot.tileOverrides,
        }
      : null
  })
}

async function routeToFloor(page: Page, targetFloorId: string): Promise<Step[]> {
  return page.evaluate((targetFloorId) => {
    const win = window as unknown as {
      __towerData: {
        main: { floorIds: string[] }
        floors: Record<
          string,
          {
            map: number[][]
            changeFloor?: Record<
              string,
              { floorId: string; loc?: [number, number]; stair?: string }
            >
          }
        >
        maps: Record<string, { id: string; cls?: string; canPass?: boolean; doorInfo?: unknown }>
      }
      __gameStore: {
        getState: () => { state: { floorId: string; position: { x: number; y: number } } }
      }
    }
    const data = win.__towerData
    const current = win.__gameStore.getState().state
    const floor = data.floors[current.floorId]
    const floorIds = data.main.floorIds
    const currentIndex = floorIds.indexOf(current.floorId)
    const stairs = Object.entries(floor.changeFloor ?? {})
      .filter(([, change]) => {
        const resolved =
          change.floorId === ':next'
            ? floorIds[currentIndex + 1]
            : change.floorId === ':before'
              ? floorIds[currentIndex - 1]
              : change.floorId
        return resolved === targetFloorId
      })
      .map(([key, change]) => ({
        point: key.split(',').map(Number) as [number, number],
        landing: change.loc,
      }))
    if (stairs.length === 0) throw new Error(`No stair from ${current.floorId} to ${targetFloorId}`)

    const blockedTerrain = new Set([
      'sWallT',
      'sWallL',
      'sWallR',
      'sWallB',
      'sWallTL',
      'sWallTR',
      'sWallBL',
      'sWallBR',
      'sWallTB',
      'sWallLR',
      'sWallBLR',
      'sWallTLR',
      'sWallTBR',
      'sWallTBL',
    ])
    const canEnter = (x: number, y: number) => {
      if (stairs.some(({ point }) => point[0] === x && point[1] === y)) return true
      const tile = floor.map[y]?.[x]
      if (tile === undefined || tile === 0) return true
      const entry = data.maps[String(tile)]
      if (entry?.canPass) return true
      if (tile >= 10000) return false
      if (entry?.doorInfo != null) return false
      if (entry?.cls === 'terrains' && blockedTerrain.has(entry.id)) return false
      return true
    }
    const directions: Array<{ direction: Direction; dx: number; dy: number }> = [
      { direction: 'up', dx: 0, dy: -1 },
      { direction: 'down', dx: 0, dy: 1 },
      { direction: 'left', dx: -1, dy: 0 },
      { direction: 'right', dx: 1, dy: 0 },
    ]
    const queue: Array<{ x: number; y: number; path: Step[] }> = [
      { x: current.position.x, y: current.position.y, path: [] },
    ]
    const seen = new Set([`${current.position.x},${current.position.y}`])
    const startsOnStair = stairs.some(
      ({ point }) => point[0] === current.position.x && point[1] === current.position.y
    )
    while (queue.length) {
      const node = queue.shift()!
      if (
        stairs.some(({ point }) => point[0] === node.x && point[1] === node.y) &&
        (!startsOnStair || node.path.length > 0)
      ) {
        return node.path
      }
      for (const step of directions) {
        const x = node.x + step.dx
        const y = node.y + step.dy
        const key = `${x},${y}`
        if (
          startsOnStair &&
          x === current.position.x &&
          y === current.position.y &&
          node.path.length > 0
        ) {
          return [...node.path, { direction: step.direction, x, y }]
        }
        if (seen.has(key) || !canEnter(x, y)) continue
        seen.add(key)
        queue.push({ x, y, path: [...node.path, { direction: step.direction, x, y }] })
      }
    }
    throw new Error(
      `No route from ${current.floorId} ${current.position.x},${current.position.y} to ${targetFloorId}`
    )
  }, targetFloorId)
}

async function completeRoute(page: Page, steps: Step[], touch: boolean) {
  const keyboardKey: Record<Direction, string> = {
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
  }
  const buttonIndex: Record<Direction, number> = { up: 0, left: 1, down: 2, right: 3 }
  const dpad = page.locator('.mobile-dpad button')

  for (const step of steps) {
    const originFloor = (await state(page))?.floorId
    if (touch) await dpad.nth(buttonIndex[step.direction]).tap()
    else await page.keyboard.press(keyboardKey[step.direction])

    await expect
      .poll(async () => {
        const snapshot = await state(page)
        if (!snapshot) return false
        return (
          snapshot.floorId !== originFloor ||
          (snapshot.position.x === step.x && snapshot.position.y === step.y)
        )
      })
      .toBe(true)
    const current = await state(page)
    if (current?.modal) {
      for (let i = 0; i < 20 && (await state(page))?.modal; i++) {
        if (touch) await page.locator('.mobile-action').tap()
        else await page.keyboard.press('Enter')
      }
      await expect.poll(async () => (await state(page))?.modal).toBeNull()
    }
  }
}

test('desktop keyboard can enter MT1 and return to MT0 with one atomic landing state', async ({
  page,
}) => {
  await startGame(page)
  const initial = await state(page)
  expect(initial?.flags.hard).toBe(3)
  expect(initial?.tileOverrides.MT0?.['13,3']?.hidden).not.toBe(true)
  const toMt1 = await routeToFloor(page, 'MT1')
  expect(toMt1.length).toBeGreaterThan(0)
  await completeRoute(page, toMt1, false)
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT1')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 13 })

  const toMt0 = await routeToFloor(page, 'MT0')
  await completeRoute(page, toMt0, false)
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT0')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 2 })
  await expect.poll(async () => (await state(page))?.visitedFloors).toEqual(['MT0', 'MT1'])
})

test('desktop enters MT2 on its declared stair and can return through it', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'This scenario requires the desktop project'
  )
  await startGame(page)
  const toMt1 = await routeToFloor(page, 'MT1')
  await completeRoute(page, toMt1, false)
  const toMt2 = await routeToFloor(page, 'MT2')
  await completeRoute(page, toMt2, false)
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT2')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 1 })

  const backToMt1 = await routeToFloor(page, 'MT1')
  await completeRoute(page, backToMt1, false)
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT1')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 1 })
})

test('desktop keeps the sage visible after the first conversation', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'This scenario requires the desktop project'
  )
  await startGame(page)
  await page.evaluate(() => {
    const win = window as unknown as {
      __gameStore: { getState: () => { dispatch: (action: unknown) => void } }
      __gameScene: { tryMove: (direction: 'up' | 'down' | 'left' | 'right') => void }
    }
    win.__gameStore.getState().dispatch({
      type: 'SET_POSITION',
      position: { x: 13, y: 4 },
    })
    win.__gameScene.tryMove('up')
  })
  await expect.poll(async () => (await state(page))?.modal).not.toBeNull()
  for (let i = 0; i < 20 && (await state(page))?.modal; i++) await page.keyboard.press('Enter')
  await expect.poll(async () => (await state(page))?.modal).toBeNull()

  const afterSage = await page.evaluate(() => {
    const snapshot = (
      window as unknown as { __gameStore: { getState: () => { state: unknown } } }
    ).__gameStore.getState().state as {
      flags: Record<string, unknown>
      tileOverrides: Record<string, Record<string, { hidden?: boolean }>>
    }
    return { sageTalked: snapshot.flags.sageTalked, sage: snapshot.tileOverrides.MT0?.['13,3'] }
  })
  expect(afterSage.sageTalked).toBe(true)
  expect(afterSage.sage?.hidden).not.toBe(true)
})

test('Pixel 7 touch controls stay below the game and can enter MT1', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-pixel-7', 'This scenario requires the mobile project')
  await startGame(page)
  const canvasBox = await page.locator('canvas').boundingBox()
  const controlsBox = await page.locator('.mobile-controls').boundingBox()
  expect(canvasBox).not.toBeNull()
  expect(controlsBox).not.toBeNull()
  expect(canvasBox!.y + canvasBox!.height).toBeLessThanOrEqual(controlsBox!.y)

  const toMt1 = await routeToFloor(page, 'MT1')
  await completeRoute(page, toMt1, true)
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT1')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 13 })
})

test('desktop warns before returning with unsaved progress and can save then return', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await startGame(page)
  const initial = (await state(page))?.position
  expect(initial).toEqual({ x: 6, y: 6 })
  await saveFirstSlot(page)
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })

  await page.getByRole('button', { name: '返回主菜单' }).click()
  const dialog = page.getByRole('dialog', { name: '有未保存的进度' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })
  await dialog.getByRole('button', { name: '继续游戏' }).click()
  await expect(dialog).not.toBeVisible()
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })

  await page.getByRole('button', { name: '返回主菜单' }).click()
  await dialog.getByRole('button', { name: '保存并返回' }).click()
  const slots = page.getByRole('dialog', { name: '选择存档位' })
  await slots.getByRole('button', { name: '存档 1', exact: true }).click()
  await slots.getByRole('button', { name: '确认覆盖存档 1' }).click()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })
})

test('desktop Space advances the first main-tower conversation', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await startGame(page)
  await completeRoute(page, await routeToFloor(page, 'MT1'), false)
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('ArrowUp')
    await expect.poll(async () => (await state(page))?.position.y).toBe(12 - i)
    // Keyboard repeat protection intentionally rejects very rapid taps.
    await page.waitForTimeout(185)
  }
  await expect.poll(async () => (await state(page))?.modal).toContain('父亲')
  await page.keyboard.press('Space')
  await expect.poll(async () => (await state(page))?.modal).toContain('晶石')
})

test('a player with zero gold can clearly leave the fifth-floor vending machine', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await startGame(page)
  await saveFirstSlot(page)
  // Set an isolated save fixture; open and exit the shop through real controls.
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const raw = localStorage.getItem(key)
    if (!raw) throw new Error('Missing fresh save fixture')
    const save = JSON.parse(raw)
    save.floorId = save.data.floorId = 'MT5'
    save.data.position = { x: 2, y: 2 }
    save.data.hero.money = 0
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT5')
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await state(page))?.modal).toContain('资源不足')
  await expect.poll(async () => (await state(page))?.modal).toContain('离开商店（不购买）')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await state(page))?.modal).toBeNull()
  await expect(page.locator('body')).toContainText('💰 0')
})

test('fifth-floor shop supports two consecutive purchases and exits without a third', async ({ page }, testInfo) => {
  const touch = testInfo.project.name === 'mobile-pixel-7'
  const input = (key: string, label: string) =>
    touch ? page.getByRole('button', { name: label }).tap() : page.keyboard.press(key)
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const save = JSON.parse(localStorage.getItem(key)!)
    save.floorId = save.data.floorId = 'MT5'
    save.data.position = { x: 2, y: 2 }
    save.data.hero.money = 65
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT5')
  const readHero = () => page.evaluate(() => {
    const { hero } = (window as unknown as {
      __gameStore: { getState(): { state: { hero: { atk: number; money: number } } } }
    }).__gameStore.getState().state
    return { atk: hero.atk, money: hero.money }
  })
  const attack = (await readHero()).atk
  await input('ArrowUp', '向上移动')
  await expect.poll(async () => (await state(page))?.modal).toContain('花费20金币')
  await input('ArrowDown', '向下移动')
  await expect.poll(async () => (await state(page))?.modal).toContain('▶ 2. 攻击力3点')
  await expect.poll(async () => (await state(page))?.modal).toContain('当前金币：65')
  await input('Enter', '确认或继续')
  await expect.poll(readHero).toEqual({ atk: attack + 3, money: 45 })
  await expect.poll(async () => (await state(page))?.modal).toContain('花费21金币')
  await expect.poll(async () => (await state(page))?.modal).toContain('▶ 2. 攻击力3点')
  await input('Enter', '确认或继续')
  await expect.poll(readHero).toEqual({ atk: attack + 6, money: 24 })
  await expect.poll(async () => (await state(page))?.modal).toContain('花费22金币')
  await input('ArrowDown', '向下移动')
  await expect.poll(async () => (await state(page))?.modal).toContain('▶ 3. 防御力3点')
  await input('ArrowDown', '向下移动')
  await expect.poll(async () => (await state(page))?.modal).toContain('▶ 0. 离开商店（不购买）')
  await input('Enter', '确认或继续')
  await expect.poll(async () => (await state(page))?.modal).toBeNull()
  await expect.poll(readHero).toEqual({ atk: attack + 6, money: 24 })
})

test('short phone screens keep difficulty and every title action in view', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-pixel-7')
  await page.setViewportSize({ width: 568, height: 320 })
  await page.goto('/')
  for (const viewport of [
    { width: 568, height: 320 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(viewport)
    await expect(page.getByRole('combobox', { name: '难度' })).toBeInViewport({ ratio: 1 })
    for (const name of [/开始攀登/, /继续游戏/, /游戏设置/]) {
      await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    }
  }
})

test('mobile rotation keeps the map inside the window and movement and action usable', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-pixel-7')
  await startGame(page)
  await page.setViewportSize({ width: 844, height: 390 })
  const right = page.getByRole('button', { name: '向右移动' })
  const action = page.getByRole('button', { name: '确认或继续' })
  await expect(right).toBeInViewport({ ratio: 1 })
  await expect(action).toBeInViewport({ ratio: 1 })
  await expect(page.locator('canvas').first()).toBeInViewport({ ratio: 0.99 })
  await right.tap()
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(right).toBeInViewport({ ratio: 1 })
  await expect(action).toBeInViewport({ ratio: 1 })
})

test('MT11 blocks the star tile next to the south entrance without blocking the floor', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const raw = localStorage.getItem(key)
    if (!raw) throw new Error('Missing fresh save fixture')
    const save = JSON.parse(raw)
    save.floorId = save.data.floorId = 'MT11'
    save.data.position = { x: 14, y: 13 }
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT11')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 14, y: 13 })
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 14, y: 13 })
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 13, y: 13 })
})

test('MT12 living red priest deals repulse damage but its defeated tile does not', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const raw = localStorage.getItem(key)
    if (!raw) throw new Error('Missing fresh save fixture')
    const save = JSON.parse(raw)
    save.floorId = save.data.floorId = 'MT12'
    save.data.position = { x: 7, y: 12 }
    save.data.hero.hp = 4000
    save.data.hero.atk = 180
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT12')

  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await state(page))?.hp).toBe(3950)
  await page.evaluate(() => {
    const phases: string[] = []
    const overlay = document.querySelector<HTMLElement>('.mota-battle')!
    Object.assign(overlay, { testedPhases: phases })
    new MutationObserver(() => {
      const phase = overlay.dataset.phase
      if (phase && phases.at(-1) !== phase) phases.push(phase)
    }).observe(overlay, { attributes: true, attributeFilter: ['data-phase'] })
  })
  await page.keyboard.press('d')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 9, y: 12 })
  await expect.poll(async () => (await state(page))?.battling).toBe(false)
  const hpAfterBattle = (await state(page))?.hp
  expect(hpAfterBattle).toBe(3670)
  const overlay = page.locator('.mota-battle')
  expect(
    await overlay.evaluate((el) => (el as HTMLElement & { testedPhases: string[] }).testedPhases)
  ).toEqual(['ready', 'hit', 'result'])
  await expect(overlay.locator('.mota-battle__impact b')).toHaveText('−280 HP')

  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 8, y: 12 })
  expect((await state(page))?.hp).toBe(hpAfterBattle)
})

test('teleport panel filters choices, cancels and preserves wand travel rules', async ({
  page,
}) => {
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const raw = localStorage.getItem(key)
    if (!raw) throw new Error('Missing fresh save fixture')
    const save = JSON.parse(raw)
    save.floorId = save.data.floorId = 'MT8'
    save.data.position = { x: 1, y: 1 }
    save.data.visitedFloors = ['MT5', 'MT8', 'MT10', 'MT17']
    save.data.hero.items = ['fly']
    save.data.values['item:fly'] = 1
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT8')
  const wand = page.locator('button[data-item-select="fly"]')
  const useWand = page
    .getByRole('region', { name: '道具详情' })
    .getByRole('button', { name: '使用', exact: true })
  async function showWand() {
    const toggle = page.getByRole('button', { name: '打开勇者行囊' })
    if (await toggle.isVisible()) await toggle.click()
    await expect(wand).toBeVisible()
    await wand.click()
  }
  const panel = page.getByRole('dialog', { name: '选择传送楼层' })
  const confirm = panel.getByRole('button', { name: '确认传送' })
  const search = panel.getByRole('searchbox', { name: '筛选楼层' })
  async function flyTo(floor: string) {
    await showWand()
    await useWand.click()
    await panel.getByRole('radio', { name: new RegExp(floor + '$') }).check()
    await expect.poll(async () => (await state(page))?.floorId).not.toBe(floor)
    await confirm.click()
    await expect(panel).toBeHidden()
    await expect.poll(async () => (await state(page))?.floorId).toBe(floor)
  }
  await showWand()
  await useWand.click()
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('radio')).toHaveCount(3)
  const tileBoxes = await panel.getByRole('radio').evaluateAll((radios) =>
    radios.map((radio) => {
      const { x, y, width, height } = radio.getBoundingClientRect()
      return { x, y, width, height }
    })
  )
  expect(new Set(tileBoxes.map(({ y }) => y)).size).toBe(1)
  expect(new Set(tileBoxes.map(({ x }) => x)).size).toBe(3)
  expect(tileBoxes.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true)
  await expect(panel.getByRole('radio', { name: /MT8$/ })).toHaveCount(0)
  await expect(confirm).toBeDisabled()
  await search.fill('MT99')
  await expect(panel.getByRole('status')).toHaveText('没有匹配的可传送楼层')
  await search.fill('MT17')
  await expect(panel.getByRole('radio')).toHaveCount(1)
  await panel.getByRole('radio', { name: /MT17$/ }).check()
  await page.keyboard.press('ArrowLeft')
  expect((await state(page))?.position).toEqual({ x: 1, y: 1 })
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  expect((await state(page))?.floorId).toBe('MT8')
  await flyTo('MT5')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 11, y: 1 })
  await flyTo('MT17')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 0, y: 1 })
  await flyTo('MT10')
  await showWand()
  await useWand.click()
  await expect.poll(async () => (await state(page))?.floorMsg).toBe('当前楼层禁止传送离开')
  expect((await state(page))?.floorId).toBe('MT10')
  await expect(panel).toBeHidden()
  await showWand()
})

async function lateFloorFixture(
  page: Page,
  floor: string,
  x: number,
  y: number,
  sealFixture = false,
  inventoryFixture = false
) {
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(
    ({ floor, x, y, sealFixture, inventoryFixture }) => {
      const key = 'modern-mota-save-0'
      const raw = localStorage.getItem(key)
      if (!raw) throw new Error('Missing fresh save fixture')
      const save = JSON.parse(raw)
      save.floorId = save.data.floorId = floor
      save.data.position = { x, y }
      Object.assign(save.data.hero, { hp: 100000, atk: 100000, def: 100000 })
      save.data.hero.keys.greenKey = 1
      if (sealFixture) {
        save.data.flags.黑暗地带谜题 = 5
        save.data.hero.items.push('bomb')
        save.data.values['item:bomb'] = 1
        save.data.collectedTiles.Dark2 = ['2,8']
      }
      if (inventoryFixture) {
        save.data.hero.items = ['cross', 'superPotion']
        save.data.values['item:superPotion'] = 1
      }
      localStorage.setItem(key, JSON.stringify(save))
    },
    { floor, x, y, sealFixture, inventoryFixture }
  )
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(async () => (await state(page))?.floorId).toBe(floor)
}

async function closeLateBossDialogue(page: Page) {
  await expect.poll(async () => Boolean((await state(page))?.modal)).toBe(true)
  for (let i = 0; i < 24; i++) {
    const snapshot = await state(page)
    if (!snapshot?.modal) return
    await page.keyboard.press('Enter')
    await page.waitForTimeout(190)
  }
  await expect.poll(async () => (await state(page))?.modal).toBeNull()
}

test('the MT25 north landing can return to mirror tower before the boss', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await lateFloorFixture(page, 'JX24', 6, 1)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT25')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 5, y: 1 })
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 6, y: 1 })
  // The pre-boss barrier must still block passage into the main tower.
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 6, y: 1 })
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await state(page))?.floorId).toBe('JX24')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 5, y: 1 })
})

test('MT20 boss flag opens the route to MT21', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await lateFloorFixture(page, 'MT20', 7, 3)
  await page.keyboard.press('ArrowDown')
  await closeLateBossDialogue(page)
  await expect.poll(async () => (await state(page))?.flags['20F打开']).toBe(1)
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('ArrowUp')
    await page.waitForTimeout(190)
  }
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT21')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 0 })
})

test('Dark1 portal only takes the hero to Dark2 after the scripted fight', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await lateFloorFixture(page, 'Dark1', 7, 6)
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 5 })
  expect((await state(page))?.floorId).toBe('Dark1')
  await page.keyboard.press('ArrowDown')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })
  await page.waitForTimeout(185)
  await page.keyboard.press('ArrowDown')
  await closeLateBossDialogue(page)
  await expect
    .poll(async () => (await state(page))?.tileOverrides.Dark1?.['7,5']?.hidden)
    .toBe(false)
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })
  await page.waitForTimeout(185)
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await state(page))?.floorId).toBe('Dark2')
})

test('Dark2 opens the last seal immediately after the sixth bomb target', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await lateFloorFixture(page, 'Dark2', 2, 8, true)
  // The desktop inventory is visible without the compact-layout toggle.
  const toggle = page.getByRole('button', { name: '打开勇者行囊' })
  if (await toggle.isVisible()) await toggle.click()
  const bomb = page.locator('button[data-item-select="bomb"]')
  await expect(bomb).toBeVisible()
  await bomb.click()
  await page
    .getByRole('region', { name: '道具详情' })
    .getByRole('button', { name: '使用', exact: true })
    .click()
  await expect.poll(async () => (await state(page))?.flags.黑暗地带谜题).toBe(6)
  await expect.poll(async () => (await state(page))?.modal).toContain('黑暗大晶石的封印')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await state(page))?.tileOverrides.Dark2?.['7,6']?.map).toBe(0)
})

test('mirror tower visual sample shows the nearby boss estimate without fighting', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await lateFloorFixture(page, 'JX1', 7, 5)
  const threat = page.locator('.mota-threat')
  await expect(threat).toBeVisible()
  await expect(threat).toContainText('Cardinal')
  await expect(threat).toContainText('可无伤击败')
  await expect.poll(async () => (await state(page))?.hp).toBe(100000)
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 5 })
  await expect.poll(async () => (await state(page))?.battling).toBe(false)
})

test('pilot inventory switches views and keeps touch play paused until it closes', async ({
  page,
}, testInfo) => {
  await lateFloorFixture(page, 'JX1', 7, 5, false, true)
  const pilot = page.locator('.mota-hud--pilot')
  const mobile = testInfo.project.name === 'mobile-pixel-7'
  const statusKeys = page.locator('.mota-status__keys')
  const liveKeys = mobile ? page.getByRole('group', { name: '随身钥匙' }) : statusKeys
  if (mobile) {
    await expect(statusKeys).toBeHidden()
    for (const color of ['黄', '蓝', '红']) {
      await expect(liveKeys.getByRole('img', { name: new RegExp(`^${color}钥匙`) })).toBeVisible()
    }
  } else {
    await expect(liveKeys.getByRole('img')).toHaveCount(6)
  }
  await expect(liveKeys.getByRole('img', { name: '绿钥匙 1 把' })).toBeVisible()
  const toggle = pilot.getByRole('button', { name: '打开勇者行囊' })
  if (mobile) await toggle.click()
  const items = pilot.getByRole('button', { name: '道具', exact: true })
  const character = pilot.getByRole('button', { name: '角色', exact: true })
  await expect(items).toHaveAttribute('aria-pressed', 'true')
  const water = pilot.locator('[data-item-select="superPotion"]')
  await expect(water).toBeVisible()
  const icon = water.locator('.mota-item-icon')
  await expect(icon).toHaveCSS('background-image', /materials\/items\.png/)
  await expect(icon).toHaveCSS('background-position', '0px -928px')
  await expect(pilot.locator('.mota-bag__tile').first()).toHaveAttribute(
    'data-item-select',
    'superPotion'
  )
  await character.click()
  await expect(water).toBeHidden()
  await expect(pilot.locator('.mota-hud__vitality')).toContainText('100,000')
  await expect(pilot.locator('.mota-hud__hp-track')).toHaveCount(0)
  await expect(pilot.locator('.mota-key-chip__name').filter({ hasText: '绿钥匙' })).toBeVisible()

  if (mobile) {
    // Move focus off the panel to exercise the board guard rather than keyboard bubbling.
    await character.blur()
    await page.keyboard.press('ArrowUp')
    expect((await state(page))?.position).toEqual({ x: 7, y: 5 })
    expect((await state(page))?.hp).toBe(100000)
    await character.focus()
    await page.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
    await expect(character).toBeHidden()
    await toggle.click()
    await pilot.getByRole('button', { name: '关闭行囊' }).tap()
    await expect(toggle).toBeFocused()
    await toggle.click()
  }

  await items.click()
  const keys = pilot.locator('.mota-bag__keys')
  await expect(keys.getByRole('img', { name: '绿钥匙 1 把' })).toBeVisible()
  await pilot.getByRole('button', { name: '常驻', exact: true }).click()
  await expect(water).toHaveCount(0)
  const passive = pilot.locator('[data-item-select="cross"]')
  await passive.click()
  const detail = pilot.getByRole('region', { name: '道具详情' })
  await expect(detail).toContainText('十字架')
  await expect(detail.getByRole('button', { name: '使用', exact: true })).toHaveCount(0)
  await expect(keys.getByRole('img')).toHaveCount(6)
  await pilot.getByRole('button', { name: '消耗', exact: true }).click()
  await water.press('Enter')
  await expect(water).toHaveAttribute('aria-pressed', 'true')
  await expect(detail).toContainText('圣灵水')
  expect((await state(page))?.hp).toBe(100000)
  await detail.getByRole('button', { name: '使用', exact: true }).click()
  await expect.poll(async () => (await state(page))?.hp).toBe(200000)
  await expect(water).toHaveCount(0)
  expect((await state(page))?.position).toEqual({ x: 7, y: 5 })
  if (mobile) await expect(toggle).toBeFocused()
})

test('tap route detours around lava, asks for risky steps, and stops if the route changes', async ({
  page,
}) => {
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const save = JSON.parse(localStorage.getItem(key)!)
    save.data.position = { x: 5, y: 6 }
    save.data.hero.hp = 500
    save.data.hero.atk = 1000
    save.data.hero.keys.yellowKey = 1
    const overrides: Record<string, { map: number }> = {}
    for (let y = 5; y <= 8; y++) {
      for (let x = 4; x <= 9; x++) {
        overrides[`${x},${y}`] = { map: x === 4 || x === 9 || y === 5 || y === 8 ? 304 : 0 }
      }
    }
    overrides['6,6'] = { map: 11 }
    overrides['8,6'] = { map: 31 }
    save.data.tileOverrides.MT0 = { ...save.data.tileOverrides.MT0, ...overrides }
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 5, y: 6 })

  async function act(op: 'detour' | 'close-detour' | 'plan' | 'block' | 'door' | 'attack') {
    await page.evaluate((op) => {
      const win = window as unknown as {
        __gameScene: { navigateToTile: (x: number, y: number) => boolean }
        __gameStore: { getState: () => { dispatch: (action: unknown) => void } }
      }
      const { dispatch } = win.__gameStore.getState()
      const set = (x: number, y: number, map: number) =>
        dispatch({ type: 'SET_TILE_OVERRIDE', floorId: 'MT0', x, y, override: { map } })
      if (op === 'detour') win.__gameScene.navigateToTile(8, 6)
      if (op === 'close-detour' || op === 'block' || op === 'door')
        dispatch({ type: 'SET_POSITION', position: { x: 5, y: 6 } })
      if (op === 'close-detour') set(5, 7, 304)
      if (op === 'plan') win.__gameScene.navigateToTile(7, 6)
      if (op === 'block') {
        set(6, 6, 0)
        win.__gameScene.navigateToTile(7, 6)
        set(6, 6, 11)
      }
      if (op === 'door') {
        set(6, 6, 81)
        win.__gameScene.navigateToTile(6, 6)
      }
      if (op === 'attack') {
        set(6, 6, 202)
        win.__gameScene.navigateToTile(6, 6)
      }
    }, op)
  }

  const prompt = page.getByRole('dialog', { name: '这条路线有风险' })
  await act('detour')
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 8, y: 6 })
  await expect.poll(async () => (await state(page))?.hp).toBeGreaterThan(500)
  const afterPickup = (await state(page))!.hp
  await expect(prompt).toBeHidden()

  await act('close-detour')
  await act('plan')
  await expect(prompt).toContainText('熔岩：损失 50 HP')
  await prompt.getByRole('button', { name: '取消' }).click()
  expect((await state(page))?.position).toEqual({ x: 5, y: 6 })
  expect((await state(page))?.hp).toBe(afterPickup)
  await act('plan')
  await prompt.getByRole('button', { name: '继续前往' }).click()
  await expect.poll(async () => (await state(page))?.position).toEqual({ x: 7, y: 6 })
  expect((await state(page))?.hp).toBe(afterPickup - 50)

  await act('block')
  await expect.poll(async () => (await state(page))?.floorMsg).toContain('路线有变化，已停止')
  expect((await state(page))?.position).toEqual({ x: 5, y: 6 })
  expect((await state(page))?.hp).toBe(afterPickup - 50)

  await act('door')
  await expect(prompt).toContainText('开启黄门：消耗黄钥匙×1')
  await prompt.getByRole('button', { name: '继续前往' }).click()
  await expect.poll(async () => (await state(page))?.tileOverrides.MT0?.['6,6']?.map).toBe(0)
  await act('attack')
  await expect.poll(async () => (await state(page))?.floorMsg).toContain('击败')
  expect((await state(page))?.position).toEqual({ x: 6, y: 6 })
  await expect(prompt).toBeHidden()
})

test('a fresh game shows the same grid backpack at the entrance and after climbing', async ({
  page,
}, testInfo) => {
  await startGame(page)
  const mobile = testInfo.project.name === 'mobile-pixel-7'
  const toggle = page.getByRole('button', { name: '打开勇者行囊' })
  const backpack = page.getByRole('region', { name: '勇者行囊' })
  const assertBackpack = async () => {
    if (mobile) await toggle.tap()
    await expect(backpack.getByRole('group', { name: '钥匙栏' })).toBeVisible()
    await expect(backpack.getByRole('group', { name: '物品分类' }).getByRole('button')).toHaveCount(
      4
    )
    await expect(backpack.getByRole('group', { name: '物品格子' })).toBeVisible()
    if (mobile) await backpack.getByRole('button', { name: '关闭行囊' }).tap()
  }
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT0')
  await assertBackpack()
  await completeRoute(page, await routeToFloor(page, 'MT1'), mobile)
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT1')
  await assertBackpack()
})

test('phone quickbar exposes held tools without opening the full backpack', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-pixel-7')
  await startGame(page)
  const bar = page.getByRole('complementary', { name: '地图快捷栏' })
  const book = bar.getByRole('button', { name: '查看怪物手册' })
  const fly = bar.getByRole('button', { name: '打开楼层传送' })
  const bag = page.getByRole('button', { name: '打开勇者行囊' })
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('img', { name: /黄钥匙/ })).toBeVisible()
  await expect(book).toBeHidden()
  await expect(fly).toBeHidden()

  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const save = JSON.parse(localStorage.getItem(key)!)
    save.floorId = save.data.floorId = 'MT8'
    save.data.position = { x: 1, y: 1 }
    save.data.visitedFloors = ['MT5', 'MT8']
    save.data.hero.items = ['book', 'fly', 'bomb']
    save.data.hero.keys = { yellowKey: 5, blueKey: 2, redKey: 1 }
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT8')
  await expect(bag).toHaveAttribute('aria-expanded', 'false')
  await expect(bar.getByRole('img', { name: '黄钥匙 5 把' })).toBeVisible()
  await expect(bar.getByRole('button')).toHaveCount(2)

  await page.setViewportSize({ width: 320, height: 640 })
  const board = (await page.locator('canvas').first().boundingBox())!
  const narrow = (await bar.boundingBox())!
  expect(narrow.x).toBeGreaterThanOrEqual(0)
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(320)
  expect(narrow.y).toBeGreaterThanOrEqual(board.y + board.height - 1)

  await book.tap()
  await expect(page.locator('.mota-enemy-guide')).toBeVisible()
  await expect(fly).toBeDisabled()
  await page.getByRole('button', { name: '关闭怪物档案' }).tap()
  await expect(page.locator('.mota-enemy-guide')).toBeHidden()
  await expect(fly).toBeEnabled()

  await page.setViewportSize({ width: 844, height: 390 })
  const wideBoard = (await page.locator('canvas').first().boundingBox())!
  const wideBar = (await bar.boundingBox())!
  expect(wideBar.x).toBeGreaterThanOrEqual(wideBoard.x + wideBoard.width - 1)
  expect(wideBar.y + wideBar.height).toBeLessThan(390)
  await fly.tap()
  const picker = page.getByRole('dialog', { name: '选择传送楼层' })
  await expect(picker).toBeVisible()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT8')
  await picker.getByRole('radio', { name: /MT5$/ }).check()
  await picker.getByRole('button', { name: '确认传送' }).tap()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT5')
})

test('map hero changes art when facing all four directions', async ({ page }, testInfo) => {
  await startGame(page)
  const readFrame = () => page.evaluate(() => {
    const win = window as unknown as { __gameScene: { heroSprite: {
      sprite: { texture: { key: string }; frame: { name: string | number } }
    } } }
    const sprite = win.__gameScene.heroSprite.sprite
    return { texture: sprite.texture.key, frame: Number(sprite.frame.name) }
  })
  const touch = testInfo.project.name === 'mobile-pixel-7'
  for (const [label, key, frame] of [
    ['向右移动', 'ArrowRight', 2],
    ['向上移动', 'ArrowUp', 3],
    ['向左移动', 'ArrowLeft', 1],
    ['向下移动', 'ArrowDown', 0],
  ] as const) {
    if (touch) await page.getByRole('button', { name: label }).tap()
    else await page.keyboard.press(key)
    await expect.poll(readFrame).toEqual({ texture: 'map-hero-four-way', frame })
    if (!touch) await page.waitForTimeout(185)
  }
})

test('the heart mirror scrolls to the last enemy stats without clipping the panel', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile-pixel-7'
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const save = JSON.parse(localStorage.getItem(key)!)
    save.floorId = save.data.floorId = 'MT10'
    save.data.position = { x: 6, y: 6 }
    save.data.hero.items = ['book']
    localStorage.setItem(key, JSON.stringify(save))
  })
  if (mobile) await page.setViewportSize({ width: 320, height: 568 })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await expect.poll(async () => (await state(page))?.floorId).toBe('MT10')
  if (mobile) {
    await page.getByRole('button', { name: '查看怪物手册' }).tap()
  } else {
    const board = (await page.locator('.game-container').boundingBox())!
    const hud = (await page.locator('.mota-hud').boundingBox())!
    expect(board.width).toBeGreaterThan(480)
    expect(hud.x).toBeGreaterThanOrEqual(board.x + board.width)
    await page.locator('[data-item-select="book"]').click()
    await page.locator('.mota-bag__use').click()
  }
  const guide = page.getByRole('dialog', { name: '心镜怪物档案' })
  const list = guide.getByRole('region', { name: '怪物数值列表' })
  const last = list.locator('article').last()
  const stats = last.locator('dl')
  await expect(list).toBeVisible()
  await expect(stats).not.toBeInViewport({ ratio: 1 })

  if (mobile) {
    const cdp = await page.context().newCDPSession(page)
    try {
      const rect = (await list.boundingBox())!
      const scrollTop = () => list.evaluate((node) => node.scrollTop)
      const before = await scrollTop()
      const x = Math.round(rect.x + rect.width / 2)
      const bottom = Math.round(rect.y + rect.height - 16)
      const top = Math.round(rect.y + 12)
      const swipe = async () => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: bottom }] })
        for (let step = 1; step <= 8; step++) {
          const y = Math.round(bottom + (top - bottom) * step / 8)
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        // Let Chromium commit the native pan before starting the next finger gesture.
        await page.waitForTimeout(90)
      }
      await swipe()
      await expect.poll(scrollTop).toBeGreaterThan(before)
      const maxSwipes = await list.evaluate((node) => Math.ceil(node.scrollHeight / (node.clientHeight * 0.5)) + 2)
      for (let attempt = 0; attempt < maxSwipes; attempt++) {
        const atBottom = await list.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop <= 2)
        if (atBottom) break
        await swipe()
      }
    } finally {
      await cdp.detach()
    }
  } else {
    await list.hover()
    await page.mouse.wheel(0, 5000)
  }
  await expect(stats).toBeInViewport({ ratio: 1 })
  await expect(stats).toContainText('生命')
  await expect(stats).toContainText('攻击')
  await expect(stats).toContainText('防御')
  await expect(stats.locator('dd').first()).toHaveCSS('font-size', '18px')
  await expect(stats.locator('.mota-enemy-guide__reward dd')).toHaveCSS('font-size', '14px')
  if (mobile) await guide.getByRole('button', { name: '关闭怪物档案' }).tap()
  else await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()
})

test('the map HUD shows actual current HP without an artificial maximum', async ({ page }) => {
  await startGame(page)
  const hp = page.locator('.mota-ui-top-rail .mota-hp-text')
  await expect(hp).toBeVisible()
  await expect(hp).toHaveText(/^生命 [\d,]+$/)
  await lateFloorFixture(page, 'Dark2', 7, 2)
  await expect(hp).toHaveText('生命 100,000')
  await expect(page.locator('.mota-hp-fill')).toHaveCount(0)
})

test('three save slots preserve a legacy clear and only overwrite the confirmed slot', async ({ page }) => {
  await startGame(page)
  await saveFirstSlot(page)
  const keys = ['modern-mota-save-0', 'modern-mota-save-1', 'modern-mota-save-2']
  const raw = () => page.evaluate((slots) => slots.map((key) => localStorage.getItem(key)), keys)
  const legacy = await page.evaluate((key) => {
    const save = JSON.parse(localStorage.getItem(key)!)
    save.version = 2
    save.data.hero.hp = 20800
    save.data.flags.__motaCompletedEnding = '寒冰杖通关'
    const value = JSON.stringify(save)
    localStorage.setItem(key, value)
    return value
  }, keys[0])

  await page.reload()
  await expect(page.getByText('已通关', { exact: true })).toBeVisible()
  await page.locator('.menu-button--primary').click()
  await expect(page.locator('canvas').first()).toBeVisible()

  const dialog = page.getByRole('dialog', { name: '选择存档位' })
  const open = () => page.getByRole('button', { name: '保存游戏' }).click()
  const choose = (slot: number) => dialog.getByRole('button', { name: `存档 ${slot}`, exact: true }).click()
  await open()
  await expect(dialog.locator('.save-slots-list button')).toHaveCount(3)
  await choose(1)
  await expect(dialog.getByRole('status')).toContainText('已通关')
  expect(await raw()).toEqual([legacy, null, null])
  await dialog.getByRole('button', { name: '取消覆盖' }).click()
  await choose(2)
  expect((await raw())[0]).toEqual(legacy)
  expect((await raw())[1]).not.toBeNull()

  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await state(page))?.position.x).toBe(7)
  await open()
  await choose(3)
  const full = await raw()
  expect(full.every(Boolean)).toBe(true)

  await open()
  await choose(2)
  expect(await raw()).toEqual(full)
  await dialog.getByRole('button', { name: '确认覆盖存档 2' }).click()
  const overwritten = await raw()
  expect(overwritten[0]).toEqual(legacy)
  expect(overwritten[2]).toEqual(full[2])
  expect(JSON.parse(overwritten[1]!).data.position.x).toBe(7)
  expect(overwritten[1]).not.toEqual(full[1])

  await page.reload()
  await page.getByRole('button', { name: /读取存档/ }).click()
  const read = page.getByRole('dialog', { name: '读取存档' })
  await read.getByRole('button', { name: '存档 1', exact: true }).click()
  await expect.poll(async () => (await state(page))?.hp).toBe(20800)
})

test('desktop character panel scrolls to all equipment at a short viewport', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium')
  await page.setViewportSize({ width: 1094, height: 701 })
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const save = JSON.parse(localStorage.getItem(key)!)
    save.data.hero.equipment = {
      weapon: 'I496',
      shield: 'I497',
      artifact: 'I357',
      aura: 'I362',
      armor: 'I361',
    }
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await page.getByRole('button', { name: '角色', exact: true }).click()
  const pane = page.locator('.mota-hud__scroll')
  const cards = page.locator('.mota-hud__equipment-card')
  await expect(cards).toHaveCount(5)
  const toolbar = page.locator('.mota-hud__toolbar')
  const toolbarTop = (await toolbar.boundingBox())?.y
  await pane.locator('.mota-hud__vitality').hover()
  await page.mouse.wheel(0, 1200)
  await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(cards.last()).toBeInViewport({ ratio: 1 })
  expect((await toolbar.boundingBox())?.y).toBe(toolbarTop)
  await page.getByRole('button', { name: '道具', exact: true }).click()
  await expect(page.locator('.mota-bag__keys')).toBeVisible()
})

test('narrow portrait keeps the backpack clear of the floor title and save button', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-pixel-7')
  await page.setViewportSize({ width: 320, height: 568 })
  await startGame(page)
  await saveFirstSlot(page)
  await page.evaluate(() => {
    const key = 'modern-mota-save-0'
    const save = JSON.parse(localStorage.getItem(key)!)
    save.floorId = save.data.floorId = 'Dark2'
    save.data.position = { x: 7, y: 13 }
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).tap()
  const bag = page.getByRole('button', { name: '打开勇者行囊' })
  const save = page.getByRole('button', { name: '保存游戏' })
  const title = page.locator('.mota-floor-name')
  await expect(title).toContainText('黑暗地带')
  const [b, s, t] = await Promise.all([bag.boundingBox(), save.boundingBox(), title.boundingBox()])
  if (!b || !s || !t) throw new Error('Expected a visible bag, save button and floor name')
  expect(b.height).toBeGreaterThanOrEqual(44)
  expect(b.y + b.height).toBeLessThanOrEqual(t.y)
  expect(s.x + s.width).toBeLessThan(b.x)
  await bag.tap()
  await expect(page.getByRole('button', { name: '关闭行囊' })).toBeVisible()
  await page.getByRole('button', { name: '关闭行囊' }).tap()
  await save.tap()
  await expect(page.getByRole('dialog', { name: '选择存档位' })).toBeVisible()
})
