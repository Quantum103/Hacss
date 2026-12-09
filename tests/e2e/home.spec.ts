import { expect, test, type Page } from '@playwright/test'

function drum(page: Page) {
  return page.getByRole('group', { name: 'Барабан активностей' })
}

function activeCard(page: Page) {
  return drum(page).locator('button[aria-current="true"]')
}

function navigation(page: Page) {
  return page.getByRole('navigation', { name: 'Основная навигация' })
}

test('главная выводит барабан и реагирует на клавиатуру и колесо', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Афиша колледжа' })).toBeVisible()
  await expect(activeCard(page)).toHaveAccessibleName(/Кино после пар/)
  const glass = page.locator('canvas')
  await expect(glass).toBeVisible()
  const supportsWebGL = await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('webgl')
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(context)
  })
  if (supportsWebGL) await expect(glass).toHaveAttribute('data-glass-ready', 'true')

  await activeCard(page).focus()
  await page.keyboard.press('ArrowRight')
  await expect(activeCard(page)).toHaveAccessibleName(/Открытая лаборатория/)
  await expect(activeCard(page)).toBeFocused()

  await drum(page).hover()
  await page.mouse.wheel(0, 140)
  if (await page.evaluate(() => document.documentElement.scrollHeight > document.documentElement.clientHeight + 1)) {
    await page.mouse.wheel(140, 0)
  }
  await expect(activeCard(page)).toHaveAccessibleName(/Кубок колледжа/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('сетка и клип ведут к событию, закрытие возвращает фокус при reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(activeCard(page)).toHaveAccessibleName(/Кино после пар/)
  const viewSwitch = navigation(page).getByRole('button', { name: 'Сетка событий' })
  await viewSwitch.click()
  await expect(viewSwitch).toHaveAttribute('aria-pressed', 'true')

  const grid = page.getByRole('group', { name: 'Сетка событий' })
  const cinema = grid.getByRole('button', { name: /Кино после пар/ })
  await expect(grid.getByRole('article')).toHaveCount(7)
  await cinema.click()
  const clip = page.getByRole('dialog', { name: 'Кино после пар' })
  await expect(clip).toBeVisible()
  await expect(clip).toHaveCSS('animation-name', 'none')
  await expect(clip.getByRole('button', { name: 'Закрыть' })).toBeFocused()
  await expect(clip.getByRole('button', { name: 'Оживить постер' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(clip).toHaveCount(0)
  await expect(cinema).toBeFocused()

  await viewSwitch.click()
  await expect(viewSwitch).toHaveAttribute('aria-pressed', 'false')
  await activeCard(page).click()
  const video = clip.locator('video')
  const supportsVideo = await video.evaluate((node) => node instanceof HTMLVideoElement
    && Boolean(node.canPlayType('video/mp4; codecs="avc1.42E01E"')))
  if (supportsVideo) {
    await clip.getByRole('button', { name: 'Оживить постер' }).click()
    await expect.poll(() => video.evaluate((node) => node instanceof HTMLVideoElement
      && !node.paused && node.currentTime > 0)).toBe(true)
    await expect(video).toHaveCSS('transition-duration', '0s')
    await clip.getByRole('button', { name: 'Остановить видео' }).click()
  }
  await clip.getByRole('link', { name: 'Подробнее и запись' }).click()
  await expect(page).toHaveURL(/\/events\/cinema$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Кино после пар' })).toBeVisible()
})

test('навигация ведёт в каталог, к событиям по датам и в кабинет', async ({ page }) => {
  await page.goto('/')
  await navigation(page).getByRole('link', { name: 'Каталог', exact: true }).click()
  await expect(page).toHaveURL(/\/afisha$/)
  await expect(page.getByRole('heading', { name: 'Ближайшие события' })).toBeVisible()

  await page.goBack()
  await navigation(page).getByRole('link', { name: 'По датам', exact: true }).click()
  await expect(page).toHaveURL(/\/afisha\?view=agenda$/)
  await expect(page.getByRole('button', { name: 'По датам' })).toHaveAttribute('aria-pressed', 'true')

  await page.goBack()
  await navigation(page).getByRole('link', { name: 'Войти', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('button', { name: /^Студент / }).click()
  await expect(page).toHaveURL(/\/student$/)
  await page.goto('/')
  await navigation(page).getByRole('link', { name: 'Кабинет', exact: true }).click()
  await expect(page).toHaveURL(/\/student$/)
})

test.describe('барабан на сенсорном экране', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('свайп листает постеры без случайного открытия клипа', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Нативный touch-свайп воспроизводится через CDP')
    await page.goto('/')
    await expect(activeCard(page)).toHaveAccessibleName(/Кино после пар/)
    const area = await drum(page).boundingBox()
    expect(area).not.toBeNull()
    const x = area!.x + area!.width * 0.65
    const y = area!.y + area!.height * 0.5
    const input = await page.context().newCDPSession(page)

    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const shift of [22, 50, 95, 140]) {
      await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - shift, y }] })
    }
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(activeCard(page)).not.toHaveAccessibleName(/Кино после пар/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
})
