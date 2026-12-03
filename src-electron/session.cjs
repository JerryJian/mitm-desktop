// Captured request targets are data, never navigation destinations. CONNECT,
// WebSocket and failed/incomplete requests may not have a normal HTTP URL.
function validateSession(data) {
  if (data?.format !== 'mitm-desktop-session' || data.version !== 1 ||
      !Array.isArray(data.flows)) throw new Error('不支持的会话格式。')
  const text = value => typeof value === 'string'
  const message = value => value && Array.isArray(value.headers) &&
    value.headers.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(text)) &&
    text(value.body) && text(value.contentType) && text(value.httpVersion) &&
    Number.isFinite(value.bodySize) && value.bodySize >= 0 &&
    Number.isFinite(value.timestampStart) &&
    (value.timestampEnd === null || Number.isFinite(value.timestampEnd)) &&
    typeof value.truncated === 'boolean'
  for (const flow of data.flows) {
    if (!flow || !text(flow.id) || !message(flow.request) ||
        !['method', 'url', 'host', 'path', 'scheme'].every(key => text(flow.request[key])) ||
        !(flow.error === null || text(flow.error)) ||
        (flow.response !== null && (!message(flow.response) || !Number.isInteger(flow.response.statusCode) || !text(flow.response.reason)))) {
      throw new Error('会话文件包含无效的请求数据。')
    }
    if (flow.websocket != null && (!Array.isArray(flow.websocket.messages) ||
        flow.websocket.messages.some(message => !message || !Number.isInteger(message.index) ||
          typeof message.fromClient !== 'boolean' || typeof message.isText !== 'boolean' ||
          typeof message.content !== 'string' || !Number.isFinite(message.timestamp)))) {
      throw new Error('会话文件包含无效的 WebSocket 消息。')
    }
    // A saved pause cannot control an expired connection in a new process.
    flow.breakpoint = null
    if (flow.websocket) { flow.websocket.holding = false; flow.websocket.pending = []; flow.websocket.closed = true }
    if (flow.sse != null) {
      if (typeof flow.sse !== 'object' || typeof flow.sse.closed !== 'boolean' ||
          (flow.sse.error != null && typeof flow.sse.error !== 'string') ||
          (flow.sse.buffered != null && typeof flow.sse.buffered !== 'boolean')) throw new Error('会话文件包含无效的 SSE 状态。')
      flow.sse.closed = true
    }
  }
  return data.flows
}

function harUrl(request) {
  try {
    const url = new URL(request.url)
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && url.hostname) return url
  } catch { /* CONNECT authority or incomplete request target */ }
  const scheme = ['https', 'wss'].includes(request.scheme) || request.method === 'CONNECT' ? 'https' : 'http'
  let host = request.host || 'unknown.invalid'
  if (host.includes(':') && !host.startsWith('[')) host = `[${host}]`
  const port = Number.isInteger(request.port) && request.port > 0 ? `:${request.port}` : ''
  const target = request.method === 'CONNECT' ? '/' : request.path?.startsWith('/') ? request.path : '/'
  try { return new URL(`${scheme}://${host}${port}${target}`) }
  catch { return new URL(`${scheme}://unknown.invalid/`) }
}

module.exports = { validateSession, harUrl }
