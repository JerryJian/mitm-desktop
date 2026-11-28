import type { Flow } from './types'

const encode = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))
export function demoFlows(): Flow[] {
  const start = Date.now() / 1000 - 45
  const items: [string, string, string, number, string, number][] = [
    ['api.acme.dev', '/v1/projects?limit=20', 'GET', 200, 'application/json', 142],
    ['api.acme.dev', '/v1/user/profile', 'GET', 200, 'application/json', 86],
    ['app.acme.dev', '/dashboard', 'GET', 200, 'text/html', 215],
    ['cdn.acme.dev', '/assets/app.8f2a.js', 'GET', 200, 'application/javascript', 324],
    ['cdn.acme.dev', '/assets/styles.css', 'GET', 304, 'text/css', 42],
    ['api.acme.dev', '/v1/notifications', 'GET', 200, 'application/json', 118],
    ['api.acme.dev', '/v1/projects', 'POST', 201, 'application/json', 267],
    ['fonts.acme.dev', '/inter-latin.woff2', 'GET', 200, 'font/woff2', 63],
    ['api.acme.dev', '/v1/analytics/events', 'POST', 204, 'application/json', 54],
    ['api.acme.dev', '/v1/workspaces', 'GET', 200, 'application/json', 98],
    ['cdn.acme.dev', '/images/avatar.png', 'GET', 200, 'image/png', 77],
    ['api.acme.dev', '/v1/projects/archive', 'GET', 404, 'application/json', 132],
    ['app.acme.dev', '/favicon.svg', 'GET', 200, 'image/svg+xml', 31],
    ['api.acme.dev', '/v1/session/refresh', 'POST', 200, 'application/json', 109],
    ['api.acme.dev', '/v1/health', 'GET', 200, 'application/json', 24],
    ['api.acme.dev', '/v1/search?q=design', 'GET', 200, 'application/json', 186],
  ]
  return items.map(([host, path, method, statusCode, contentType, ms], index) => {
    const timestamp = start + index * 1.7
    const body = statusCode === 204 || statusCode === 304 ? '' : contentType.includes('json')
      ? JSON.stringify(index === 0 ? {
        data: [
          { id: 'prj_8f2a', name: 'Website redesign', status: 'active', members: 8, updated_at: '2026-11-28T09:42:18Z' },
          { id: 'prj_3b7c', name: 'Mobile application', status: 'active', members: 5, updated_at: '2026-11-28T08:31:02Z' },
          { id: 'prj_9d1e', name: 'Design system', status: 'in_review', members: 4, updated_at: '2026-11-27T16:20:45Z' },
        ],
        pagination: { total: 3, limit: 20, has_more: false },
      } : statusCode === 404 ? { error: 'Not found', code: 'RESOURCE_NOT_FOUND' } : { success: true, data: { id: `res_${index}`, status: 'active' } }, null, 2)
      : contentType === 'text/html' ? '<!doctype html>\n<html>\n  <head><title>Acme Dashboard</title></head>\n  <body><main id="app">Welcome to Acme</main></body>\n</html>'
      : contentType.includes('css') ? ':root { color-scheme: light; }\nbody { margin: 0; font-family: Inter, sans-serif; }'
      : contentType.includes('javascript') ? 'export const app = { name: "Acme", version: "2.4.0" };' : '[binary preview]'
    const requestBody = method === 'POST' ? JSON.stringify({ name: 'New project', workspace_id: 'ws_01' }) : ''
    return {
      id: `demo-${index}`, error: null, client: "('127.0.0.1', 52740)", server: "('203.0.113.10', 443)",
      request: {
        method, url: `https://${host}${path}`, host, path, scheme: 'https', port: 443,
        headers: [['Host', host], ['User-Agent', 'Acme/2.4.0'], ['Accept', 'application/json'], ['Accept-Encoding', 'gzip, br']],
        httpVersion: 'HTTP/2.0', body: encode(requestBody), bodySize: new TextEncoder().encode(requestBody).length,
        truncated: false, contentType: requestBody ? 'application/json' : '',
        timestampStart: timestamp, timestampEnd: timestamp + 0.002,
      },
      response: {
        statusCode, reason: statusCode === 200 ? 'OK' : statusCode === 201 ? 'Created' : statusCode === 304 ? 'Not Modified' : statusCode === 204 ? 'No Content' : 'Not Found',
        headers: [['content-type', `${contentType}; charset=utf-8`], ['cache-control', 'no-cache, private'], ['server', 'nginx/1.24.0'], ['x-request-id', `req_7f83a2b${index}`], ['access-control-allow-origin', 'https://app.acme.dev'], ['x-response-time', `${ms}ms`]],
        httpVersion: 'HTTP/2.0', body: encode(body), bodySize: new TextEncoder().encode(body).length,
        truncated: false, contentType, timestampStart: timestamp + ms / 1000 - 0.012, timestampEnd: timestamp + ms / 1000,
      },
    }
  })
}
