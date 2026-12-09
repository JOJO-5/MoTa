import { expect, test, type Page } from '@playwright/test'

async function waitForFloor(page: Page, floorId?: string) {
  await page.waitForFunction((target) => {
    const win = window as unknown as {
      __towerData?: unknown
      __gameStore?: unknown
      __gameScene?: { currentFloor?: { floorId: string } }
    }
    const loadedFloor = win.__gameScene?.currentFloor?.floorId
    return Boolean(win.__towerData && win.__gameStore && loadedFloor && (!target || loadedFloor === target))
  }, floorId)
}

test('beginner route explains the MT3 gate without spoiling the path until expanded', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('combobox', { name: '难度' }).selectOption('1')
  await page.locator('.menu-button--primary').click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await waitForFloor(page)
  await page.getByRole('button', { name: '保存游戏' }).click()
  await page.getByRole('button', { name: '存档 1', exact: true }).click()

  const loadAtGate = async (progress: number) => {
    await page.evaluate((progress) => {
      const key = 'modern-mota-save-0'
      const save = JSON.parse(localStorage.getItem(key)!)
      save.floorId = save.data.floorId = 'MT3'
      save.data.position = { x: 7, y: 13 }
      save.data.flags['2F机关'] = progress
      localStorage.setItem(key, JSON.stringify(save))
    }, progress)
    await page.reload()
    await page.getByRole('button', { name: /继续游戏/ }).click()
    await expect(page.locator('canvas').first()).toBeVisible()
    await waitForFloor(page, 'MT3')
  }

  await loadAtGate(3)
  const clickGate = () =>
    page.evaluate(() => {
      const scene = (
        window as unknown as { __gameScene: { navigateToTile(x: number, y: number): boolean } }
      ).__gameScene
      scene.navigateToTile(7, 12)
    })
  await clickGate()
  const clue = page.getByRole('dialog', { name: '主塔 3 层机关门' })
  await expect(clue).toContainText('主塔 2 层机关已激活 3/4')
  const specific = clue.getByText('从主塔 4、7、13 层', { exact: false })
  await expect(specific).toBeHidden()
  await clue.getByText('查看具体楼层（含提示）').click()
  await expect(specific).toBeVisible()
  await expect(clue.getByRole('button', { name: '继续前往' })).toBeHidden()
  await clue.getByRole('button', { name: '关闭' }).click()
  await expect(clue).toBeHidden()

  await loadAtGate(4)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = (
          window as unknown as {
            __gameStore: {
              getState(): {
                state: {
                  tileOverrides: Record<string, Record<string, { hidden?: boolean; map?: unknown }>>
                }
              }
            }
          }
        ).__gameStore
        const door = store.getState().state.tileOverrides.MT3?.['7,12']
        return door?.hidden === true || door?.map === 0
      })
    )
    .toBe(true)
  await clickGate()
  await expect(clue).toBeHidden()
})
