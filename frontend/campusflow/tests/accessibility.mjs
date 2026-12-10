import assert from 'node:assert/strict'
import axe from 'axe-core'
import { chromium, firefox, webkit } from '@playwright/test'

const origin = process.env.CAMPUSFLOW_PREVIEW_URL || 'http://127.0.0.1:4173'
const screens = [
  { route: '/', selector: '[data-drum-stage]' },
  { route: '/afisha', selector: '#featured-title' },
  { route: '/events/cinema', selector: 'main article h1' },
  { route: '/login', selector: '#auth-title' },
  { route: '/register', selector: 'select[name="groupId"]:enabled' },
]

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch()
  try {
    for (const { route, selector } of screens) {
      const page = await browser.newPage()
      try {
        await page.goto(new URL(route, origin).href)
        await page.locator(selector).waitFor()
        await page.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(Array.from(document.images)
            .filter((image) => image.loading !== 'lazy')
            .map((image) => image.decode().catch(() => undefined)))
        })
        await page.addScriptTag({ content: axe.source })
        const violations = await page.evaluate(async () => {
          const result = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          })
          return result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))
        })
        assert.deepEqual(violations, [], `${engine.name()} ${route}`)
        console.log(`axe ${engine.name()} ${route} — OK`)
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
}
