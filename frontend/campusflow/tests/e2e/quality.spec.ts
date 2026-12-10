import { mkdir } from 'node:fs/promises'
import axe from 'axe-core'
import { expect, test, type Page } from '@playwright/test'

async function signIn(page: Page, name: RegExp, path: string) {
  await page.goto('/login')
  await page.getByRole('button', { name }).click()
  await expect(page).toHaveURL(new RegExp(`${path}$`))
}

async function checkA11y(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.images)
      .filter((image) => image.loading !== 'lazy')
      .map((image) => image.decode().catch(() => undefined)))
  })
  await page.addScriptTag({ content: axe.source })
  const violations = await page.evaluate(async () => {
    const engine = (window as unknown as { axe: Pick<typeof axe, 'run'> }).axe
    const result = await engine.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    })
    return result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))
  })
  expect(violations).toEqual([])
}

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

test('клавиатура и уменьшенное движение на публичных страницах', async ({ page, browserName }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/afisha')
  await expect(page.getByRole('heading', { name: 'Кино после пар' })).toBeVisible()
  if (browserName === 'webkit') await page.getByRole('link', { name: 'К содержанию' }).focus()
  else await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'К содержанию' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main')).toBeFocused()
  await page.getByRole('link', { name: 'О событии «Кино после пар»' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Кино после пар' })).toBeVisible()
  await expect(page.locator('#main')).toBeFocused()
  expect(await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0)
  await page.getByRole('link', { name: 'Записаться', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Войти в CampusFlow' })).toBeVisible()
})

test('URL фильтров, навигация назад и мобильный поиск', async ({ page }) => {
  await page.goto('/')
  const homeNavigation = page.getByRole('navigation', { name: 'Основная навигация' })
  await expect(homeNavigation).toHaveCount(1)
  await homeNavigation.getByRole('link', { name: 'По датам', exact: true }).click()
  await expect(page).toHaveURL(/\/afisha\?view=agenda$/)
  await expect(page.getByRole('button', { name: 'По датам' })).toHaveAttribute('aria-pressed', 'true')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=agenda')
  await expect(page).toHaveURL(/\/afisha\?view=agenda$/)
  await expect(page.getByRole('button', { name: 'По датам' })).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/#afisha-filters')
  await expect(page).toHaveURL(/\/afisha#afisha-filters$/)
  await expect(page.getByRole('searchbox', { name: 'Поиск событий' })).toBeFocused()
  await page.goto('/afisha')
  await page.getByRole('link', { name: 'Поиск по афише' }).click()
  await expect(page).toHaveURL(/\/afisha#afisha-filters$/)
  await expect(page.getByRole('searchbox', { name: 'Поиск событий' })).toBeFocused()
  await page.getByRole('button', { name: 'Спортивные' }).click()
  await page.getByLabel('Период афиши').selectOption('range')
  await page.getByLabel('Дата с', { exact: true }).fill('2020-01-01')
  await page.getByLabel('Дата по', { exact: true }).fill('2020-01-06')
  await page.getByRole('button', { name: 'Применить даты' }).click()
  await expect(page).toHaveURL(/from=2020-01-01&to=2020-01-06/)
  await expect(page.getByRole('heading', { name: 'Событий не найдено' })).toBeVisible()
  await page.getByRole('button', { name: 'Сбросить фильтры' }).click()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Событий не найдено' })).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Ближайшие события' })).toBeVisible()
  await page.getByRole('button', { name: 'По датам' }).click()
  await expect(page).toHaveURL(/view=agenda/)
  await page.reload()
  await expect(page.getByRole('button', { name: 'По датам' })).toHaveAttribute('aria-pressed', 'true')
  await fits(page)
})

test('кабинеты выдерживают узкий экран, длинные имена и контраст', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await signIn(page, /^Студент /, '/student')
  await checkA11y(page)
  await page.getByRole('link', { name: 'Профиль', exact: true }).click()
  const name = 'Александра '.repeat(8).trim()
  await page.getByLabel('Имя и фамилия').fill(name)
  await page.getByRole('button', { name: 'Сохранить профиль' }).click()
  await expect(page.getByText('Профиль обновлён.')).toBeVisible()
  await fits(page)
  await signIn(page, /^Куратор /, '/curator')
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible()
  await fits(page)
  await checkA11y(page)
  await signIn(page, /^Администратор /, '/admin')
  await expect(page.getByRole('heading', { name: 'Сравнение групп' })).toBeVisible()
  await fits(page)
  await checkA11y(page)
  await page.goto('/admin/events/past-1/participants')
  await expect(page.getByRole('heading', { name: 'Участники' })).toBeVisible()
  await fits(page)
  await checkA11y(page)
})

test('выдача афиши восстанавливается после ошибки и показывает закрытое событие', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('campusflow.mock.fault', 'events:500'))
  await page.goto('/afisha')
  await expect(page.getByRole('alert')).toContainText('Демонстрационная ошибка')
  await page.evaluate(() => sessionStorage.removeItem('campusflow.mock.fault'))
  await page.getByRole('button', { name: 'Повторить' }).click()
  await expect(page.getByRole('heading', { name: 'Кино после пар' })).toBeVisible()
  await page.goto('/events/past-1')
  await expect(page.getByText('Запись закрыта. Событие уже началось.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Записаться', exact: true })).toHaveCount(0)
})

const sizes = [
  [320, 568], [360, 800], [390, 844], [430, 932], [768, 1024], [1024, 768], [1280, 800],
  [1366, 768], [1440, 900], [1920, 1080], [2560, 1440], [3440, 1440], [3840, 2160], [7680, 4320],
]

test('матрица размеров и скриншоты ключевых экранов', async ({ page, browser }, info) => {
  test.skip(process.env.CAMPUSFLOW_SCREENSHOTS !== '1' || info.project.name !== 'chromium', 'Отдельный прогон визуальной приёмки.')
  test.setTimeout(110_000)
  const folder = 'artifacts/screens'
  await mkdir(folder, { recursive: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/afisha')
  await expect(page.getByRole('heading', { name: 'Кино после пар' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await fits(page)
    if (width === 320) {
      const cards = page.locator('#afisha-filters article')
      for (const card of await cards.all()) {
        await card.scrollIntoViewIfNeeded()
        await card.locator('img').evaluate((image: HTMLImageElement) => image.decode())
      }
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    await page.screenshot({ path: `${folder}/afisha-${width}.png`, animations: 'disabled', fullPage: width <= 1440 })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/events/cinema')
  await expect(page.getByRole('heading', { level: 1, name: 'Кино после пар' })).toBeVisible()
  await page.screenshot({ path: `${folder}/event-1440.png`, animations: 'disabled', fullPage: true })
  await signIn(page, /^Куратор /, '/curator')
  await expect(page.getByRole('heading', { name: 'Группа ИС-24' })).toBeVisible()
  await page.screenshot({ path: `${folder}/curator-1440.png`, animations: 'disabled', fullPage: true })
  await signIn(page, /^Администратор /, '/admin')
  await expect(page.getByRole('heading', { name: 'Сравнение групп' })).toBeVisible()
  await page.screenshot({ path: `${folder}/admin-1440.png`, animations: 'disabled', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await fits(page)
  await page.screenshot({ path: `${folder}/admin-390.png`, animations: 'disabled', fullPage: true })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => { document.documentElement.style.zoom = '2' })
  await fits(page)
  for (const [width, height, dpr] of [[844, 390, 2], [390, 844, 3]]) {
    const touch = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true })
    try {
      const screen = await touch.newPage()
      await screen.goto(new URL('/afisha', page.url()).href)
      await expect(screen.getByRole('heading', { name: 'Кино после пар' })).toBeVisible()
      await screen.getByRole('button', { name: 'Спортивные' }).tap()
      await expect(screen.getByRole('link', { name: 'Кубок колледжа 3×3' })).toBeVisible()
      await fits(screen)
      await screen.screenshot({ path: `${folder}/touch-${width}-dpr${dpr}.png`, animations: 'disabled', fullPage: true })
    } finally { await touch.close() }
  }
})
