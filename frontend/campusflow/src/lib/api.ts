import { mockMode } from './config'
import { api as mockApi, ApiError, fieldsOf, messageOf } from './api.mock'
import { api as liveApi } from './api.live'

// The browser demo keeps the original MSW implementation. Integration and
// production builds use the authenticated CAMPUS REST API.
export const api = Object.assign({}, mockApi, mockMode ? {} : liveApi) as typeof mockApi & typeof liveApi
export { ApiError, fieldsOf, messageOf }
