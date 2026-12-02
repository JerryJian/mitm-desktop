const { spawn } = require('node:child_process')
const readline = require('node:readline')

const MANAGED = {
  mode: '由抓包方式与附加模式配置。',
  listen_host: '由代理监听地址配置。',
  listen_port: '由代理监听端口配置。',
  confdir: '由桌面应用管理独立的证书和配置目录。',
  server: '由开始 / 停止抓包控制。',
  termlog_verbosity: '桌面通过结构化桥接收集诊断信息。',
  flow_detail: '桌面通过结构化桥接展示流量。',
}

function normalizeNativeOptions(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || JSON.stringify(value).length > 1024 * 1024) {
    throw new Error('无效的原生引擎配置。')
  }
  const normalized = {}
  for (const [key, option] of Object.entries(value)) {
    if (!/^[a-z][a-z0-9_]*$/.test(key) || MANAGED[key]) throw new Error(`选项 ${key} 由桌面应用管理，请使用对应的抓包设置。`)
    if (!(option === null || typeof option === 'string' || typeof option === 'boolean' ||
        (Number.isSafeInteger(option)) || (Array.isArray(option) && option.every(item => typeof item === 'string')))) {
      throw new Error(`选项 ${key} 必须是字符串、整数、布尔值、字符串列表或 null。`)
    }
    normalized[key] = option
  }
  return normalized
}

function validateNativeOptions(values, schema) {
  const normalized = normalizeNativeOptions(values)
  for (const [name, value] of Object.entries(normalized)) {
    const option = Object.hasOwn(schema.options, name) ? schema.options[name] : null
    if (!option) throw new Error(`当前 mitmdump 不支持选项 ${name}。`)
    const type = option.type
    const optional = type.startsWith('optional ')
    const base = type.replace(/^optional /, '')
    const valid = value === null ? optional :
      base === 'bool' ? typeof value === 'boolean' :
      base === 'int' ? Number.isSafeInteger(value) :
      base === 'str' ? typeof value === 'string' :
      base === 'sequence of str' ? Array.isArray(value) && value.every(item => typeof item === 'string') : false
    const choiceValid = value === null || !option.choices?.length ||
      (Array.isArray(value) ? value.every(item => option.choices.includes(item)) : option.choices.includes(value))
    if (!valid || !choiceValid) {
      throw new Error(`选项 ${name} 的值不符合引擎类型 ${type} 或可选值。`)
    }
  }
  return normalized
}

function discoverOptions(command, scriptPath, confdir) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['--options', '--set', `confdir=${confdir}`, '-s', scriptPath], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })
    let metadata
    let errorText = ''
    let size = 0
    let failure
    const timer = setTimeout(() => { failure = new Error('读取引擎选项超时。'); child.kill() }, 20000)
    const lines = readline.createInterface({ input: child.stdout })
    lines.on('line', line => {
      size += line.length
      if (size > 4 * 1024 * 1024) { failure = new Error('引擎选项输出过大。'); child.kill(); return }
      if (line.startsWith('@mitm-options:')) {
        try { metadata = JSON.parse(line.slice(14)) } catch { failure = new Error('引擎选项格式无效。') }
      }
    })
    child.stderr.on('data', chunk => { errorText = (errorText + chunk.toString()).slice(-2000) })
    child.on('error', error => { failure = error })
    child.on('close', code => {
      clearTimeout(timer); lines.close()
      if (failure || code !== 0 || !metadata?.options) {
        reject(failure || new Error(errorText.trim() || '未能读取引擎选项，请检查 mitmdump 路径。'))
      } else {
        for (const [name, option] of Object.entries(metadata.options)) option.managed = MANAGED[name] || null
        resolve(metadata)
      }
    })
  })
}

module.exports = { MANAGED, normalizeNativeOptions, validateNativeOptions, discoverOptions }
