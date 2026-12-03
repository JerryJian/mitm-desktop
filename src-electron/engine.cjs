const { EventEmitter } = require('node:events')
const { spawn } = require('node:child_process')
const { existsSync } = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const os = require('node:os')
const { captureSettings, captureArgs } = require('./capture-config.cjs')
const { normalizeNativeOptions } = require('./options.cjs')
const fs = require('node:fs/promises')
const { harUrl } = require('./session.cjs')
const { randomUUID } = require('node:crypto')
const { SystemProxy } = require('./system-proxy.cjs')

const PREFIX = '@mitm-desktop:'

function findExecutable(customPath = '', vendorDir = '') {
  if (customPath) {
    if (!path.isAbsolute(customPath) || !existsSync(customPath)) {
      throw new Error('mitmdump 路径必须是存在的可执行文件的绝对路径。')
    }
    return customPath
  }
  const name = process.platform === 'win32' ? 'mitmdump.exe' : 'mitmdump'
  const candidates = [
    path.join(vendorDir, name),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'mitmproxy', 'bin', name),
    path.join(os.homedir(), '.local', 'bin', name),
    ...((process.env.PATH || '').split(path.delimiter).map(dir => path.join(dir, name))),
  ]
  return candidates.find(candidate => existsSync(candidate)) || name
}

function toHar(flows) {
  const headers = items => items.map(([name, value]) => ({ name, value }))
  const entries = flows.map(flow => {
    const req = flow.request
    const res = flow.response
    const url = harUrl(req)
    const send = req.timestampEnd ? Math.max(0, (req.timestampEnd - req.timestampStart) * 1000) : 0
    const wait = res ? Math.max(0, (res.timestampStart - (req.timestampEnd || req.timestampStart)) * 1000) : 0
    const receive = res?.timestampEnd ? Math.max(0, (res.timestampEnd - res.timestampStart) * 1000) : 0
    return {
      startedDateTime: new Date(req.timestampStart * 1000).toISOString(),
      time: send + wait + receive,
      request: {
        method: req.method, url: url.href, httpVersion: req.httpVersion,
        ...(url.href !== req.url ? { _originalUrl: req.url } : {}),
        cookies: [], headers: headers(req.headers),
        queryString: [...url.searchParams].map(([name, value]) => ({ name, value })),
        headersSize: -1, bodySize: req.bodySize,
        ...(req.bodySize ? { postData: {
          mimeType: req.contentType,
          text: Buffer.from(req.body, 'base64').toString('utf8'),
          comment: 'Decoded UTF-8 preview; may be lossy for binary request bodies.',
        } } : {}),
        ...(req.truncated ? { comment: 'Request body preview truncated to 256 KiB.' } : {}),
      },
      response: {
        status: res?.statusCode || 0, statusText: res?.reason || flow.error || '',
        httpVersion: res?.httpVersion || req.httpVersion, cookies: [],
        headers: headers(res?.headers || []),
        content: {
          size: res?.bodySize || 0, mimeType: res?.contentType || '',
          text: res?.body || '', encoding: 'base64',
          ...(res?.truncated ? { comment: 'Body preview truncated to 256 KiB.' } : {}),
          ...(res?.streamed && !res?.body ? { comment: 'Body was streamed without retained content in this session.' } : {}),
        },
        redirectURL: res?.headers.find(([name]) => name.toLowerCase() === 'location')?.[1] || '',
        headersSize: -1, bodySize: -1,
      },
      cache: {}, timings: { send, wait, receive },
      ...(flow.error ? { comment: flow.error } : {}),
    }
  })
  return { log: { version: '1.2', creator: { name: 'MITM Desktop', version: require('../package.json').version }, entries } }
}

class ProxyEngine extends EventEmitter {
  constructor({ addonPath, vendorDir, confdir, replayOnly = false }) {
    super()
    this.addonPath = addonPath
    this.vendorDir = vendorDir
    this.confdir = confdir
    this.replayOnly = replayOnly
    this.systemProxy = new SystemProxy({ script: path.join(path.dirname(addonPath), 'system_proxy.ps1'), confdir,
      engineExecutable: executable => findExecutable(executable, vendorDir) })
    this.child = null
    this.flows = new Map()
    this.state = { status: 'stopped', port: 8080, error: null, executable: '' }
    this.logs = []
    this.jobs = new Map()
    this.pending = new Map()
  }

  update(patch) {
    this.state = { ...this.state, ...patch }
    this.emit('state', this.state)
  }

  log(text) {
    if (!text.trim()) return
    const entry = { time: Date.now(), text: text.slice(0, 2000) }
    this.logs = [...this.logs.slice(-99), entry]
    this.emit('log', entry)
  }

  accept(flow) {
    this.flows.set(flow.id, flow)
    this.emit('flow', flow)
  }

  async start({ port = 8080, executable = '', nativeOptions = {}, ...capture } = {}) {
    if (this.child || this.replayEngine || this.state.status === 'starting') throw new Error('代理或独立重发正在运行或正在停止，请稍后重试。')
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('端口必须在 1024–65535 之间。')
    const modes = captureSettings({ port, ...capture })
    const modeArgs = this.replayOnly ? ['-n'] : captureArgs({ port, ...modes })
    const command = findExecutable(executable, this.vendorDir)
    const native = normalizeNativeOptions(nativeOptions)
    if (this.replayOnly) {
      for (const name of ['client_replay', 'server_replay', 'rfile', 'readfile', 'save_stream_file', 'hardump']) delete native[name]
    }
    const scripts = native.scripts || []
    if (!Array.isArray(scripts)) throw new Error('附加脚本 scripts 必须是路径列表。')
    delete native.scripts
    if (modes.upstreamEnabled) { delete native.connection_strategy; delete native.upstream_cert }
    this.update({ status: 'starting', port, executable, ...modes, error: null })
    let runtimeDirectory
    let optionsFile = ''
    try {
      if (Object.keys(native).length) {
        await fs.mkdir(this.confdir, { recursive: true })
        runtimeDirectory = await fs.mkdtemp(path.join(this.confdir, 'desktop-runtime-'))
        optionsFile = path.join(runtimeDirectory, 'options.json')
        await fs.writeFile(optionsFile, JSON.stringify(native), { encoding: 'utf8', mode: 0o600 })
      }
    } catch (error) {
      if (runtimeDirectory) await fs.rm(runtimeDirectory, { recursive: true, force: true })
      this.update({ status: 'error', error: error.message })
      throw error
    }
    return new Promise((resolve, reject) => {
      let settled = false
      let ready = false
      let stderr = ''
      let readyTask = Promise.resolve()
      let finishClose
      this.closed = new Promise(resolve => { finishClose = resolve })
      const child = spawn(command, [
        '-q', ...modeArgs,
        '--set', `confdir=${this.confdir}`,
        '--set', 'termlog_verbosity=error',
        '--set', 'flow_detail=0',
        ...(Object.hasOwn(native, 'stream_large_bodies') ? [] : ['--set', 'stream_large_bodies=2m']),
        ...(Object.hasOwn(native, 'store_streamed_bodies') ? [] : ['--set', 'store_streamed_bodies=true']),
        ...(modes.upstreamEnabled ? ['--set', 'connection_strategy=lazy', '--set', 'upstream_cert=false'] : []),
        ...scripts.flatMap(script => ['-s', script]),
        '-s', this.addonPath,
      ], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env, PYTHONIOENCODING: 'utf-8',
          MITM_DESKTOP_UPSTREAM_PROXY: modes.upstreamEnabled ? modes.upstreamUrl : '',
          MITM_DESKTOP_NATIVE_OPTIONS_FILE: optionsFile,
          ...(modes.tlsKeyLog ? { MITMPROXY_SSLKEYLOGFILE: modes.tlsKeyLog } : {}),
        },
      })
      this.child = child
      child.stdin.on('error', () => { /* child may close stdin during shutdown */ })
      const fail = message => {
        this.update({ status: 'error', error: message })
        if (!settled) { settled = true; reject(new Error(message)) }
      }
      const timer = setTimeout(() => {
        fail('mitmdump 启动超时，请检查可执行文件及代理端口。')
        child.kill()
      }, 30000)
      const lines = readline.createInterface({ input: child.stdout })
      lines.on('line', line => {
        if (!line.startsWith(PREFIX)) { this.log(line); return }
        try {
          const event = JSON.parse(line.slice(PREFIX.length))
          if (event.type === 'ready') {
            if (ready) return
            ready = true
            readyTask = (async () => {
              try {
                await this.systemProxy.start({ port, executable, ...modes, systemProxy: modes.captureProxy && modes.systemProxy })
                clearTimeout(timer)
                if (this.state.status !== 'starting') return
                this.update({ status: 'running' })
                if (!settled) { settled = true; resolve(this.state) }
              } catch (error) {
                clearTimeout(timer)
                fail(error.message)
                child.stdin.end('@mitm-desktop:shutdown\n')
              }
            })()
          } else if (event.type === 'flow') this.accept(event.flow)
          else if (event.type === 'job') { this.jobs.set(event.job.id, event.job); this.emit('job', event.job) }
          else if (event.type === 'command') {
            const pending = this.pending.get(event.id)
            if (pending) {
              this.pending.delete(event.id); clearTimeout(pending.timer)
              event.error ? pending.reject(new Error(event.error)) : pending.resolve(event.result)
            }
          }
          else if (event.type === 'diagnostic') this.log(event.message)
        } catch (error) { this.log(`桥接数据错误: ${error.message}`) }
      })
      child.stderr.on('data', data => {
        stderr = (stderr + data.toString()).slice(-4000)
        this.log(data.toString())
      })
      child.on('error', error => {
        clearTimeout(timer)
        fail(error.code === 'ENOENT' ? '未找到 mitmdump。请安装 mitmproxy 或在设置中指定其路径。' : error.message)
      })
      child.on('close', async code => {
        clearTimeout(timer)
        await readyTask
        let restoreError
        try { await this.systemProxy.stop() } catch (error) { restoreError = error.message; this.log(restoreError) }
        lines.close()
        for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('引擎已退出。')) }
        this.pending.clear()
        for (const [id, flow] of this.flows) if (flow.breakpoint || (flow.sse && !flow.sse.closed)) {
          this.accept({ ...flow, breakpoint: null, ...(flow.sse ? { sse: { ...flow.sse, closed: true } } : {}) })
        }
        for (const [id, job] of this.jobs) if (['running', 'stopping'].includes(job.status)) {
          const stopped = { ...job, status: 'cancelled', finishedAt: Date.now() / 1000 }
          this.jobs.set(id, stopped); this.emit('job', stopped)
        }
        if (runtimeDirectory) fs.rm(runtimeDirectory, { recursive: true, force: true }).catch(error => this.log(error.message))
        if (this.child === child) this.child = null
        if (restoreError) fail(restoreError)
        else if (this.state.status === 'stopping') this.update({ status: 'stopped', error: null })
        else if (ready && code === 0) this.update({ status: 'stopped', error: null })
        else if (this.state.status !== 'error') fail(stderr.trim() || `mitmdump 意外退出 (${code})。`)
        if (!ready && !settled) fail(stderr.trim() || 'mitmdump 未能启动。')
        finishClose()
      })
    })
  }

  async stop() {
    if (this.replayEngine) await this.replayEngine.stop()
    const child = this.child
    if (!child) { await this.systemProxy.stop(); this.update({ status: 'stopped', error: null }); return this.state }
    this.update({ status: 'stopping' })
    await new Promise(resolve => {
      const timer = setTimeout(() => child.kill(), 5000)
      child.once('close', () => { clearTimeout(timer); resolve() })
      child.stdin.end('@mitm-desktop:shutdown\n')
    })
    await this.closed
    return this.state
  }

  control(command) {
    if (command?.action === 'cancelReplay' && this.replayEngine) return this.replayEngine.control(command)
    if (!this.child || this.state.status !== 'running') return Promise.reject(new Error('请先开始抓包，调试操作需要运行中的引擎。'))
    if (!command || !['configure', 'status', 'replay', 'cancelReplay', 'resolve', 'serverReplay', 'websocket'].includes(command.action)) return Promise.reject(new Error('无效的引擎操作。'))
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('引擎操作超时，请查看日志。')) }, 15000)
      this.pending.set(id, { resolve, reject, timer })
      this.child.stdin.write(JSON.stringify({ ...command, id }) + '\n', error => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error) }
      })
    })
  }
  async replay(command, settings) {
    if (command?.action !== 'replay') throw new Error('无效的重发操作。')
    if (this.state.status === 'running') return this.control(command)
    if (this.child || this.replayEngine) throw new Error('引擎正在切换或已有独立重发任务，请稍后重试。')
    const runner = new ProxyEngine({ addonPath: this.addonPath, vendorDir: this.vendorDir, confdir: this.confdir, replayOnly: true })
    this.replayEngine = runner
    runner.on('flow', flow => this.accept(flow))
    runner.on('job', job => { this.jobs.set(job.id, job); this.emit('job', job) })
    runner.on('log', entry => this.log(entry.text))
    try {
      await runner.start({ ...settings, captureProxy: false, captureLocal: false, systemProxy: false, extraModes: [] })
      const result = await runner.control(command)
      const job = await new Promise((resolve, reject) => {
        const cleanup = () => { runner.off('job', changed); runner.off('state', exited) }
        const changed = job => {
          if (job?.id === result.job.id && ['completed', 'failed', 'cancelled'].includes(job.status)) { cleanup(); resolve(job) }
        }
        const exited = state => {
          if (['stopped', 'error'].includes(state.status)) { cleanup(); reject(new Error(state.error || '独立重发引擎已退出。')) }
        }
        runner.on('job', changed); runner.on('state', exited)
        changed(runner.jobs.get(result.job.id))
        exited(runner.state)
      })
      if (job.status !== 'completed') throw new Error(job.error || '独立重发任务已取消。')
      return { ...result, job }
    } finally {
      try { await runner.stop() } finally { this.replayEngine = null }
    }
  }
  dataTask(task, executable = '') {
    return new Promise((resolve, reject) => {
      const child = spawn(findExecutable(executable, this.vendorDir), [
        '-n', '-q', '--set', `confdir=${this.confdir}`, '-s', path.join(path.dirname(this.addonPath), 'desktop_worker.py'),
      ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
      let stdout = '', stderr = ''
      const timer = setTimeout(() => child.kill(), 30000)
      child.stdout.on('data', data => { stdout += data.toString() })
      child.stderr.on('data', data => { stderr = (stderr + data.toString()).slice(-4000) })
      child.stdin.on('error', () => {})
      child.on('error', error => { clearTimeout(timer); reject(error) })
      child.on('close', () => {
        clearTimeout(timer)
        try {
          const line = stdout.split('\n').find(line => line.startsWith('@mitm-worker:'))
          if (!line) throw new Error(stderr || '离线操作失败或超时。')
          const value = JSON.parse(line.slice('@mitm-worker:'.length))
          if (value.error) throw new Error(value.error)
          resolve(value.result)
        } catch (error) { reject(error) }
      })
      child.stdin.end(JSON.stringify(task) + '\n')
    })
  }

  clear() { this.flows.clear() }
  snapshot() { return { state: this.state, flows: [...this.flows.values()], logs: this.logs, jobs: [...this.jobs.values()] } }
}

module.exports = { ProxyEngine, toHar, findExecutable }
