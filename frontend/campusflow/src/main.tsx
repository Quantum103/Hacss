import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router-dom'
import '@fontsource-variable/jetbrains-mono'
import { queryClient } from './app/data'
import { router } from './app/router'
import { RouteFailure } from './app/layout'
import { Loading } from './components/ui'
import { mockMode } from './lib/config'
import './styles/global.css'
import './styles/pixel-motion.css'

const mount = document.getElementById('root')
if (!mount) throw new Error('Не найдена точка запуска CampusFlow.')

const root = createRoot(mount)
root.render(<main className="container page-space"><Loading label="Открываем CampusFlow" kind="hero" /></main>)

async function start() {
  if (import.meta.env.MODE !== 'integration' && mockMode) {
    const { startMockApi } = await import('./mocks/browser')
    await startMockApi()
  }
  root.render(<StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>)
}

void start().catch(() => root.render(<RouteFailure />))
