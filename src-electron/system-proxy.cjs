const { spawn } = require('node:child_process')
const path = require('node:path')
const readline = require('node:readline')

class SystemProxy {
  constructor({ script, confdir, platform = process.platform, spawnProcess = spawn, engineExecutable }) {
    Object.assign(this, { script, confdir, platform, spawnProcess, engineExecutable })
  }

  async start(settings) {
    if (!settings.systemProxy) return
    if (!['win32', 'darwin', 'linux'].includes(this.platform)) throw new Error('当前平台不支持自动设置系统代理。')
    if (!settings.captureProxy) throw new Error('自动设置系统代理需要启用普通代理。')
    const windows = this.platform === 'win32'
    const executable = windows ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : this.engineExecutable(settings.executable)
    const child = this.spawnProcess(executable, windows ? [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script,
      '-BackupPath', path.join(this.confdir, 'system-proxy-backup.json'),
      '-Port', String(settings.port), '-OwnerPid', String(process.pid), '-HostName', settings.listenHost,
    ] : ['-n', '-q', '--set', `confdir=${this.confdir}`, '-s', path.join(path.dirname(this.script), 'system_proxy.py')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8',
      MITM_DESKTOP_PROXY_HOST: settings.listenHost, MITM_DESKTOP_PROXY_PORT: String(settings.port) } })
    this.child = child
    child.stdin.on('error', () => {})
    let stderr = ''
    child.stderr.on('data', data => { stderr = (stderr + data.toString('utf8')).slice(-4000) })
    this.completed = new Promise(resolve => child.once('close', code => {
      if (this.child === child) this.child = null
      resolve({ code, stderr })
    }))
    const lines = readline.createInterface({ input: child.stdout })
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          child.stdin.end('\n')
          reject(new Error('设置 Windows 系统代理超时。'))
        }, 15000)
        const finish = error => { clearTimeout(timer); error ? reject(error) : resolve() }
        lines.on('line', line => { if (line === 'READY') finish() })
        child.once('error', error => finish(error))
        this.completed.then(({ code, stderr }) => finish(new Error(stderr || `系统代理辅助进程退出 (${code})。`)))
      })
    } finally { lines.close() }
  }

  async stop() {
    if (this.child) this.child.stdin.end('\n')
    if (!this.completed) return
    const { code, stderr } = await this.completed
    this.completed = null
    if (stderr || code !== 0) throw new Error(stderr || `系统代理辅助进程退出 (${code})。`)
  }
}

module.exports = { SystemProxy }
