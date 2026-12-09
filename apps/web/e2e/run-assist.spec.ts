import { expect, test, type Page } from '@playwright/test'

async function startGame(page: Page) {
  await page.goto('/')
  await page.locator('.menu-button--primary').click()
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 30_000 })
  await waitForGame(page)
}

async function waitForGame(page: Page) {
  await page.waitForFunction(() => {
    const win = window as unknown as {
      __gameScene?: { currentFloor?: unknown }
      __gameStore?: unknown
      __towerData?: unknown
    }
    return Boolean(win.__gameScene?.currentFloor && win.__gameStore && win.__towerData)
  })
}

async function saveFirstSlot(page: Page) {
  await page.getByRole('button', { name: '保存游戏' }).click()
  await page
    .getByRole('dialog', { name: '选择存档位' })
    .getByRole('button', { name: '存档 1', exact: true })
    .click()
}

test('hidden run assistance grants only selected resources and requires a manual save', async ({
  page,
}, testInfo) => {
  await startGame(page)
  const current = () =>
    page.evaluate(() => {
      const store = (
        window as unknown as {
          __gameStore: {
            getState: () => {
              state: {
                hero: {
                  money: number
                  exp: number
                  atk: number
                  def: number
                  hp: number
                  keys: Record<string, number>
                }
                floorId: string
                position: { x: number; y: number }
                flags: Record<string, unknown>
              }
            }
          }
        }
      ).__gameStore
      const { hero, floorId, position, flags } = store.getState().state
      return { hero, floorId, position, flags }
    })
  const before = await current()
  await saveFirstSlot(page)
  const savedBefore = await page.evaluate(() => localStorage.getItem('modern-mota-save-0'))
  expect(savedBefore).not.toBeNull()

  await page.getByRole('button', { name: '保存游戏' }).click()
  const saveDialog = page.getByRole('dialog', { name: '选择存档位' })
  const title = saveDialog.getByRole('heading', { name: '选择存档位' })
  const assist = page.getByRole('dialog', { name: '隐藏补给' })
  await expect(assist).toBeHidden()
  await expect(title).toBeVisible()
  const bounds = await title.boundingBox()
  expect(bounds).not.toBeNull()
  const x = Math.round(bounds!.x + bounds!.width / 2)
  const y = Math.round(bounds!.y + bounds!.height / 2)
  const activate = () =>
    testInfo.project.name.includes('mobile') ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)
  for (let n = 0; n < 6; n++) await activate()
  await expect(assist).toBeHidden()
  await activate()
  await expect(assist).toBeVisible()
  expect(await current()).toEqual(before)

  await assist.getByRole('button', { name: '金币 +100' }).click()
  await assist.getByRole('button', { name: '经验 +100' }).click()
  await assist.getByRole('button', { name: '四色钥匙各 +3' }).click()
  const keys = { ...before.hero.keys }
  for (const key of ['yellowKey', 'blueKey', 'redKey', 'greenKey']) keys[key] = (keys[key] ?? 0) + 3
  const after = {
    ...before,
    hero: { ...before.hero, money: before.hero.money + 100, exp: before.hero.exp + 100, keys },
  }
  expect(await current()).toEqual(after)
  expect(await page.evaluate(() => localStorage.getItem('modern-mota-save-0'))).toBe(savedBefore)

  await assist.getByRole('button', { name: '返回游戏' }).click()
  await page.getByRole('button', { name: '保存游戏' }).click()
  await expect(assist).toBeHidden()
  await saveDialog.getByRole('button', { name: '存档 2', exact: true }).click()
  expect(await page.evaluate(() => localStorage.getItem('modern-mota-save-0'))).toBe(savedBefore)

  await page.reload()
  await page.getByRole('button', { name: /继续游戏/ }).click()
  await waitForGame(page)
  await expect.poll(current).toEqual(after)
})
