import { createBrowserRouter } from 'react-router-dom'
import { mockMode } from '../lib/config'
import { createRouteDefinitions } from './routes'

export { createRouteDefinitions } from './routes'

export const routeDefinitions = createRouteDefinitions(mockMode)
export const router = createBrowserRouter(routeDefinitions)
