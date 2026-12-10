import { FetchInterceptor } from '@mswjs/interceptors/fetch'
import { apiBase } from '../lib/config'
import { makeHandlers } from './handlers'
import { createRepository } from './repository'
import { createService } from './service'

export async function startMockApi() {
  const service = createService(createRepository())
  const base = new URL(apiBase || window.location.origin, window.location.origin).href.replace(/\/+$/, '')
  const handlers = makeHandlers(service, base)
  const container = navigator.serviceWorker
  const script = '/mockServiceWorker.js'

  if (import.meta.env.DEV && container && window.isSecureContext) {
    try {
      const current = await container.getRegistration()
      const existing = current?.active || current?.waiting || current?.installing
      // Some secondary tabs can see an installed worker without being controlled by it.
      // Starting MSW in that state would reload the document until it gains a controller.
      if (container.controller || !existing) {
        const { setupWorker } = await import('msw/browser')
        const worker = setupWorker(...handlers)
        await worker.start({ serviceWorker: { url: script }, onUnhandledRequest: 'bypass', quiet: true })
        return
      }
    } catch {
      // An unavailable worker uses the same handlers in this tab.
    }
  }

  const interceptor = new FetchInterceptor()
  const apiRoot = new URL(`${base}/api/`)
  interceptor.on('request', async ({ request, requestId, controller }) => {
    const url = new URL(request.url)
    if (url.origin !== apiRoot.origin || !url.pathname.startsWith(apiRoot.pathname)) return

    for (const handler of handlers) {
      if (request.signal.aborted) return
      const result = await handler.run({ request, requestId })
      if (result?.response) {
        if (!request.signal.aborted) controller.respondWith(result.response)
        return
      }
    }

    controller.respondWith(Response.json({ code: 'NOT_FOUND', message: 'Запрос не найден.' }, { status: 404 }))
  })
  interceptor.apply()
}
