function captureSettings(value) {
  const captureProxy = value.captureProxy ?? true
  const captureLocal = value.captureLocal ?? false
  const systemProxy = value.systemProxy ?? false
  const tlsKeyLog = value.tlsKeyLog ?? ''
  if (typeof tlsKeyLog !== 'string' || tlsKeyLog.length > 4096 || /[\r\n\0]/.test(tlsKeyLog) ||
      (tlsKeyLog && !require('node:path').isAbsolute(tlsKeyLog))) throw new Error('TLS 密钥日志必须使用绝对路径。')
  const localTargets = value.localTargets ?? ''
  const upstreamEnabled = value.upstreamEnabled ?? false
  const upstreamUrl = value.upstreamUrl ?? 'http://127.0.0.1:7890'
  const listenHost = value.listenHost ?? '127.0.0.1'
  const extraModes = value.extraModes ?? []
  if (typeof systemProxy !== 'boolean') throw new Error('无效的系统代理设置。')
  if (systemProxy && captureProxy && !['127.0.0.1', 'localhost', '0.0.0.0', '::1', '::', '[::1]', '[::]'].includes(listenHost)) {
    throw new Error('自动系统代理需要监听本机地址或所有接口。')
  }
  if (typeof listenHost !== 'string' || !listenHost.trim() || listenHost.length > 255 || /[\s\0]/.test(listenHost) ||
      !Array.isArray(extraModes) || extraModes.length > 16 ||
      extraModes.some(mode => typeof mode !== 'string' || !mode.trim() || mode.length > 2048 || /[\r\n\0]/.test(mode))) {
    throw new Error('监听地址或附加抓包模式格式不正确。')
  }
  if (typeof captureProxy !== 'boolean' || typeof captureLocal !== 'boolean' ||
      typeof localTargets !== 'string' || localTargets.length > 2048 ||
      /[:@\r\n\0]/.test(localTargets)) throw new Error('无效的抓包模式或应用筛选条件。')
  const targets = localTargets.trim() ? localTargets.split(',').map(item => item.trim()) : []
  if (targets.some(item => !item || item === '!')) throw new Error('请用逗号分隔进程名或 PID，不要填写空项。')
  if (typeof upstreamEnabled !== 'boolean' || typeof upstreamUrl !== 'string' || upstreamUrl.length > 2048) {
    throw new Error('无效的二级代理设置。')
  }
  let normalizedUrl = upstreamUrl.trim()
  if (upstreamEnabled) {
    let url
    try { url = new URL(normalizedUrl) } catch { throw new Error('请填写完整的二级代理地址，例如 http://127.0.0.1:7890。') }
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname ||
        url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
      throw new Error('二级代理仅支持不含账号密码、路径和参数的 HTTP/HTTPS 代理地址。')
    }
    const upstreamPort = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
    if (upstreamPort < 1 || upstreamPort > 65535) throw new Error('二级代理端口必须在 1–65535 之间。')
    if (captureProxy && upstreamPort === value.port &&
        (url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\./.test(url.hostname))) {
      throw new Error('二级代理不能指向本应用自己的监听端口，否则会形成转发循环。')
    }
    normalizedUrl = url.origin
  }
  return { captureProxy, captureLocal, systemProxy, tlsKeyLog, localTargets: targets.join(','), upstreamEnabled, upstreamUrl: normalizedUrl, listenHost, extraModes: extraModes.map(mode => mode.trim()) }
}

function captureArgs(settings) {
  const { captureProxy, captureLocal, localTargets, upstreamEnabled, upstreamUrl, listenHost, extraModes } = captureSettings(settings)
  if (!captureProxy && !captureLocal && !extraModes.length) throw new Error('请至少启用「代理」或「本地应用程序」一种抓包方式，或填写附加模式。')
  const args = []
  // A global listen_port also applies to local/tun during mitmproxy's address
  // validation. Bind only the explicit proxy mode, leaving non-listening modes
  // with no port and additional servers with their own defaults/@port.
  if (captureProxy) args.push('--mode', `${upstreamEnabled ? `upstream:${upstreamUrl}` : 'regular'}@${listenHost}:${settings.port}`)
  if (captureLocal) args.push('--mode', localTargets ? `local:${localTargets}` : 'local')
  for (const mode of extraModes) args.push('--mode', mode)
  if (extraModes.length) args.push('--listen-host', listenHost)
  return args
}

module.exports = { captureSettings, captureArgs }
